import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  CaptionCue,
  CaptionTheme,
  FramingLayout,
  TranscriptSegment,
  WordTiming,
} from '../src/types/studio.js';

const execFileAsync = promisify(execFile);

export interface MediaProbeInfo {
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
  sizeBytes: number;
}

export interface YouTubeLinkDescriptor {
  kind: 'youtube-link';
  filename: string;
  youtubeId: string;
  youtubeUrl: string;
  title: string;
  channelTitle: string;
  durationSec: number;
  width: number;
  height: number;
  thumbnailUrl: string;
  hasTranscript: boolean;
  transcriptFile?: string;
  createdAt: string;
}

export function sanitizeMediaFilename(raw: string, fallbackExt = '.mp4'): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._-]/g, '-');
  if (!base || base === '.' || base === '..') {
    return `media-${Date.now()}${fallbackExt}`;
  }
  return base;
}

export function isAllowedYouTubeUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase();
    return (
      h === 'youtube.com' ||
      h === 'www.youtube.com' ||
      h === 'm.youtube.com' ||
      h === 'youtu.be'
    );
  } catch {
    return false;
  }
}

export async function probeMedia(filePath: string): Promise<MediaProbeInfo> {
  const stat = await fs.stat(filePath);
  const { stdout } = await execFileAsync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,width,height',
      '-show_entries',
      'format=duration',
      '-of',
      'json',
      filePath,
    ],
    { timeout: 25000 }
  );
  const parsed = JSON.parse(stdout || '{}') as {
    streams?: { codec_type?: string; width?: number; height?: number }[];
    format?: { duration?: string };
  };
  const streams = parsed.streams || [];
  const video = streams.find((s) => s.codec_type === 'video');
  const hasAudio = streams.some((s) => s.codec_type === 'audio');
  return {
    durationSec: Number.parseFloat(parsed.format?.duration || '0') || 0,
    width: video?.width || 0,
    height: video?.height || 0,
    hasAudio,
    sizeBytes: stat.size,
  };
}

/**
 * Parses YouTube json3 timed captions into deduplicated TranscriptSegments while
 * PRESERVING exact per-word timing (`tStartMs + tOffsetMs`). Handles overlapping
 * rolling captions without duplicate words.
 */
export function parseYouTubeJson3Transcript(rawJson: string): TranscriptSegment[] {
  const parsed = JSON.parse(rawJson) as {
    events?: {
      tStartMs?: number;
      dDurationMs?: number;
      segs?: { utf8?: string; tOffsetMs?: number }[];
    }[];
  };
  const events = Array.isArray(parsed.events) ? parsed.events : [];

  const cleanWord = (raw: string) =>
    raw
      .replace(/>>+/g, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\([^)]*(?:music|applause|laughter|sfx|cheering)[^)]*\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

  // Extract flat stream of real word timings
  const rawWords: WordTiming[] = [];
  for (const ev of events) {
    if (!Array.isArray(ev.segs) || typeof ev.tStartMs !== 'number') continue;
    const evStartMs = ev.tStartMs;
    const evDurMs = Math.max(200, ev.dDurationMs || 1500);

    for (let i = 0; i < ev.segs.length; i += 1) {
      const seg = ev.segs[i];
      const text = seg.utf8 || '';
      if (!text.trim() || text === '\n') continue;

      const offsetMs = typeof seg.tOffsetMs === 'number' ? seg.tOffsetMs : 0;
      const tokenStartSec = (evStartMs + offsetMs) / 1000;
      const nextSeg = ev.segs[i + 1];
      const nextOffsetMs =
        nextSeg && typeof nextSeg.tOffsetMs === 'number' ? nextSeg.tOffsetMs : evDurMs;
      const tokenEndSec = Math.max(tokenStartSec + 0.08, (evStartMs + nextOffsetMs) / 1000);

      const pieces = cleanWord(text).split(/\s+/).filter(Boolean);
      if (pieces.length === 0) continue;

      const pieceSpan = (tokenEndSec - tokenStartSec) / pieces.length;
      pieces.forEach((word, pIdx) => {
        const wStart = Number((tokenStartSec + pIdx * pieceSpan).toFixed(3));
        const wEnd = Number(Math.max(wStart + 0.05, tokenStartSec + (pIdx + 1) * pieceSpan).toFixed(3));
        rawWords.push({ word, startSec: wStart, endSec: wEnd });
      });
    }
  }

  // Sort chronologically and dedupe rolling caption overlaps
  rawWords.sort((a, b) => a.startSec - b.startSec);
  const words: WordTiming[] = [];
  for (const w of rawWords) {
    const prev = words[words.length - 1];
    if (
      prev &&
      prev.word.toLowerCase() === w.word.toLowerCase() &&
      Math.abs(w.startSec - prev.startSec) < 0.35
    ) {
      continue;
    }
    words.push(w);
  }

  // Also strip short overlapping n-gram echoes across rolling event boundaries (e.g. "a b c" + "b c d")
  const dedupedWords: WordTiming[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    const recent = dedupedWords.slice(-3);
    const dupIdx = recent.findIndex(
      (r) =>
        r.word.toLowerCase() === w.word.toLowerCase() &&
        w.startSec - r.startSec < 0.8 &&
        w.startSec >= r.startSec
    );
    if (dupIdx !== -1 && i > 0) {
      // Only skip if identical timestamp window echo
      if (Math.abs(w.startSec - recent[dupIdx].startSec) < 0.3) continue;
    }
    dedupedWords.push(w);
  }

  // Clamp endSec so each word ends before or at the next word's start
  for (let i = 0; i < dedupedWords.length - 1; i += 1) {
    if (dedupedWords[i].endSec > dedupedWords[i + 1].startSec) {
      dedupedWords[i].endSec = Number(
        Math.max(dedupedWords[i].startSec + 0.04, dedupedWords[i + 1].startSec).toFixed(3)
      );
    }
  }

  // Group word timings into readable ~6–8s sentence segments WITH real word timings intact
  const segments: TranscriptSegment[] = [];
  let bucket: WordTiming[] = [];
  for (const w of dedupedWords) {
    bucket.push(w);
    const span = w.endSec - bucket[0].startSec;
    if (span >= 6.5 || /[.?!।]$/.test(w.word)) {
      segments.push({
        startSec: Number(bucket[0].startSec.toFixed(2)),
        endSec: Number(w.endSec.toFixed(2)),
        speaker: 'Podcast',
        text: bucket.map((x) => x.word).join(' '),
        words: bucket,
      });
      bucket = [];
    }
  }
  if (bucket.length > 0) {
    segments.push({
      startSec: Number(bucket[0].startSec.toFixed(2)),
      endSec: Number(bucket[bucket.length - 1].endSec.toFixed(2)),
      speaker: 'Podcast',
      text: bucket.map((x) => x.word).join(' '),
      words: bucket,
    });
  }

  return segments;
}

/**
 * Transcribes local media or uncaptioned YouTube slices using `faster-whisper`
 * with `word_timestamps=True`. Fails explicitly if unavailable — never fabricates timings.
 */
export async function transcribeWithFasterWhisper(
  mediaPath: string,
  modelSize = 'base'
): Promise<TranscriptSegment[]> {
  const pyScript = [
    'import json, sys',
    'from faster_whisper import WhisperModel',
    'model = WhisperModel(sys.argv[2], device="cpu", compute_type="int8")',
    'segs, _ = model.transcribe(sys.argv[1], word_timestamps=True)',
    'out = []',
    'for s in segs:',
    '  words = [{"word": w.word.strip(), "startSec": round(float(w.start), 3), "endSec": round(float(w.end), 3)} for w in (s.words or []) if w.word.strip()]',
    '  out.append({"startSec": round(float(s.start), 2), "endSec": round(float(s.end), 2), "speaker": "Podcast", "text": s.text.strip(), "words": words})',
    'print(json.dumps(out, ensure_ascii=False))',
  ].join('\n');

  const { stdout } = await execFileAsync(
    'python',
    ['-c', pyScript, mediaPath, modelSize],
    {
      timeout: 300000,
      maxBuffer: 20 * 1024 * 1024,
      env: { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' },
    }
  );
  const parsed = JSON.parse(stdout.trim() || '[]') as TranscriptSegment[];
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('faster-whisper returned no word-timed transcript segments.');
  }
  return parsed;
}

/**
 * Slices an existing sidecar transcript into short 2–5 word kinetic CaptionCues
 * using REAL per-word timestamps when present (no even spacing fabrication!).
 */
export function sliceTranscriptToCues(
  segments: TranscriptSegment[],
  startSec: number,
  endSec: number
): CaptionCue[] {
  const clipDur = Math.max(1, endSec - startSec);
  const allWords: WordTiming[] = [];

  for (const seg of segments) {
    if (seg.endSec <= startSec || seg.startSec >= endSec) continue;
    if (Array.isArray(seg.words) && seg.words.length > 0) {
      for (const w of seg.words) {
        if (w.endSec <= startSec || w.startSec >= endSec) continue;
        allWords.push({
          word: w.word,
          startSec: Math.max(0, w.startSec - startSec),
          endSec: Math.min(clipDur, w.endSec - startSec),
        });
      }
    }
  }

  if (allWords.length > 0) {
    const cues: CaptionCue[] = [];
    for (let i = 0; i < allWords.length; i += 4) {
      const chunk = allWords.slice(i, i + 4);
      const start = Number(chunk[0].startSec.toFixed(2));
      const end = Number(Math.max(start + 0.15, chunk[chunk.length - 1].endSec).toFixed(2));
      cues.push({
        start,
        end,
        text: chunk.map((c) => c.word).join(' '),
      });
    }
    return cues;
  }

  // No real per-word timings present -> fail caller fallback cleanly (do not fabricate spacing)
  return [];
}

/**
 * OpenFilm-style Zero-Copy YouTube Podcast Import:
 * Fetches episode metadata + word-timed captions in ~4–6 seconds WITHOUT downloading
 * multi-gigabyte 2-hour video streams upfront.
 */
export async function importYouTubePodcastLink(
  url: string,
  rawVideoDir: string
): Promise<YouTubeLinkDescriptor> {
  if (!isAllowedYouTubeUrl(url)) {
    throw new Error('Only youtube.com and youtu.be URLs are supported.');
  }
  await fs.mkdir(rawVideoDir, { recursive: true });

  const { stdout } = await execFileAsync(
    'python',
    [
      '-m',
      'yt_dlp',
      '--no-playlist',
      '--skip-download',
      '--js-runtimes',
      'node',
      '-J',
      url.trim(),
    ],
    { timeout: 60000, maxBuffer: 35 * 1024 * 1024 }
  );

  type CaptionFormatEntry = { ext?: string; url?: string };
  const meta = JSON.parse(stdout.trim() || '{}') as {
    id?: string;
    title?: string;
    channel?: string;
    uploader?: string;
    duration?: number;
    width?: number;
    height?: number;
    thumbnail?: string;
    webpage_url?: string;
    subtitles?: Record<string, CaptionFormatEntry[]>;
    automatic_captions?: Record<string, CaptionFormatEntry[]>;
  };

  const youtubeId = (meta.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!youtubeId) {
    throw new Error('Could not resolve YouTube video ID from URL.');
  }

  // Pick ONE native json3 track (manual subtitles or *-orig auto-captions, avoiding tlang= 429s)
  const manualSubs = meta.subtitles || {};
  const autoSubs = meta.automatic_captions || {};
  const candidateTracks: CaptionFormatEntry[][] = [];

  // Original spoken language ONLY — never pick an arbitrary translated subtitle (e.g. Arabic)
  const origKey = Object.keys(autoSubs).find((k) => k.endsWith('-orig'));
  const spoken = origKey?.replace(/-orig$/, '') || (meta as { language?: string }).language || 'en';
  for (const list of [
    origKey ? autoSubs[origKey] : undefined, // has per-word timing
    autoSubs[spoken],
    manualSubs[spoken],
    manualSubs.en,
    manualSubs.hi,
  ]) {
    if (Array.isArray(list)) candidateTracks.push(list);
  }

  let json3Url = '';
  for (const list of candidateTracks) {
    const found = list.find((f) => f.ext === 'json3' && f.url && !f.url.includes('tlang='));
    if (found?.url) {
      json3Url = found.url;
      break;
    }
  }
  if (!json3Url) {
    for (const list of candidateTracks) {
      const found = list.find((f) => f.ext === 'json3' && f.url);
      if (found?.url) {
        json3Url = found.url;
        break;
      }
    }
  }

  let transcriptSegments: TranscriptSegment[] = [];
  if (json3Url) {
    try {
      const resp = await fetch(json3Url);
      if (resp.ok) {
        const rawSub = await resp.text();
        transcriptSegments = parseYouTubeJson3Transcript(rawSub);
      }
    } catch {
      transcriptSegments = [];
    }
  }

  const descriptorFilename = `yt-${youtubeId}.ytlink.json`;
  const transcriptFilename = `yt-${youtubeId}.transcript.json`;

  if (transcriptSegments.length > 0) {
    await fs.writeFile(
      path.join(rawVideoDir, transcriptFilename),
      JSON.stringify(transcriptSegments, null, 2),
      'utf8'
    );
  }

  const descriptor: YouTubeLinkDescriptor = {
    kind: 'youtube-link',
    filename: descriptorFilename,
    youtubeId,
    youtubeUrl: meta.webpage_url || `https://www.youtube.com/watch?v=${youtubeId}`,
    title: meta.title || `YouTube Podcast (${youtubeId})`,
    channelTitle: meta.channel || meta.uploader || 'YouTube',
    durationSec: Number(meta.duration) || 0,
    width: Number(meta.width) || 1920,
    height: Number(meta.height) || 1080,
    thumbnailUrl: meta.thumbnail || `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
    hasTranscript: transcriptSegments.length > 0,
    transcriptFile: transcriptSegments.length > 0 ? transcriptFilename : undefined,
    createdAt: new Date().toISOString(),
  };

  await fs.writeFile(
    path.join(rawVideoDir, descriptorFilename),
    JSON.stringify(descriptor, null, 2),
    'utf8'
  );

  return descriptor;
}

/**
 * OpenFilm `partsProxy` pattern:
 * Downloads ONLY the requested [startSec, endSec] clip window (+1s safety handles)
 * using HTTPS byte-range DASH streams (avoiding multi-GB HLS full-episode downloads!).
 * Returns the local slice MP4 path and the relative start offset inside that slice.
 */
export async function downloadYouTubeClipSection(options: {
  youtubeUrl: string;
  youtubeId: string;
  startSec: number;
  endSec: number;
  workDir: string;
}): Promise<{ sliceVideoPath: string; relativeStartSec: number; relativeEndSec: number }> {
  await fs.mkdir(options.workDir, { recursive: true });
  const padStart = Math.max(0, Math.floor(options.startSec - 1));
  const padEnd = Math.ceil(options.endSec + 1);
  const dur = Math.max(5, options.endSec - options.startSec);

  const stamp = Date.now();
  const slicePath = path.join(
    options.workDir,
    `yt-slice-${options.youtubeId}-${padStart}-${padEnd}-${stamp}.mp4`
  );

  await execFileAsync(
    'python',
    [
      '-m',
      'yt_dlp',
      '--no-playlist',
      '--js-runtimes',
      'node',
      // Prefer H.264 (avc1) HTTPS DASH byte-range streams for fastest seek + decode
      '-f',
      'bv*[height<=1080][protocol=https][vcodec^=avc1]+ba[protocol=https][ext=m4a]/bv*[height<=1080][protocol=https][ext=mp4]+ba[protocol=https][ext=m4a]/bv*[height<=1080][protocol=https]+ba[protocol=https]/bv*[height<=1080]+ba/b',
      '--download-sections',
      `*${padStart}-${padEnd}`,
      '--merge-output-format',
      'mp4',
      '-o',
      slicePath,
      options.youtubeUrl,
    ],
    { timeout: 180000, maxBuffer: 10 * 1024 * 1024 }
  );

  const relStart = Math.max(0, options.startSec - padStart);
  return {
    sliceVideoPath: slicePath,
    relativeStartSec: relStart,
    relativeEndSec: relStart + dur,
  };
}

/**
 * Fallback low-bitrate audio-only download if a YouTube video has zero auto-captions
 * and cannot be read directly via Gemini YouTube URL.
 */
export async function downloadYouTubeLowBitrateAudio(
  youtubeUrl: string,
  outAudioPath: string
): Promise<void> {
  await execFileAsync(
    'python',
    [
      '-m',
      'yt_dlp',
      '--no-playlist',
      '--js-runtimes',
      'node',
      '-f',
      'ba[abr<=64][protocol=https]/ba[protocol=https]/worstaudio',
      '-o',
      outAudioPath,
      youtubeUrl,
    ],
    { timeout: 180000, maxBuffer: 10 * 1024 * 1024 }
  );
}

/**
 * Extracts a compact mono 16kHz 20kbps MP3 proxy of a local podcast (~9 MB/hour)
 * so even 2-hour local MP4 uploads analyze quickly via Gemini.
 */
export async function extractAudioProxy(inputPath: string, outputMp3Path: string): Promise<void> {
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '20k',
      outputMp3Path,
    ],
    { timeout: 180000 }
  );
}

/**
 * Extracts the exact audio slice for a selected clip range so Gemini Caption Agent
 * produces phrase-exact relative timestamps.
 */
export async function extractAudioSlice(
  inputPath: string,
  startSec: number,
  endSec: number,
  outputMp3Path: string
): Promise<void> {
  const dur = Math.max(3, endSec - startSec);
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-ss',
      startSec.toFixed(2),
      '-i',
      inputPath,
      '-t',
      dur.toFixed(2),
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '64k',
      outputMp3Path,
    ],
    { timeout: 90000 }
  );
}

function formatAssTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.floor((clamped - Math.floor(clamped)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '')
    .replace(/[{}]/g, '')
    .replace(/\r?\n/g, '\\N')
    .trim();
}

/**
 * Writes a 1080x1920 SubStation Alpha (.ass) file for crisp burned kinetic captions
 * (supports Hindi Devanagari + English via FFmpeg libass/harfbuzz).
 */
export async function writeAssSubtitles(
  cues: CaptionCue[],
  assPath: string,
  theme: CaptionTheme
): Promise<void> {
  const isEditorial = theme === 'editorial-contrast';
  const styleLine = isEditorial
    ? // Editorial reference style: crisp minimal white sans on dark studio (clean outline, no boxy glow)
      'Style: Default,Arial,52,&H00F6F6F6,&H00FFFFFF,&H00070708,&H50070708,0,0,0,0,100,100,0.4,0,1,2.2,1,2,96,96,410,1'
    : theme === 'amber-bold'
      ? 'Style: Default,Arial,74,&H0015B9FA,&H00FFFFFF,&H00000000,&H90000000,-1,0,0,0,100,100,0,0,1,6,2,2,80,80,350,1'
      : theme === 'studio-box'
        ? 'Style: Default,Arial,66,&H00FFFFFF,&H00FFFFFF,&H20141415,&HC8141415,-1,0,0,0,100,100,0,0,3,18,0,2,80,80,350,1'
        : 'Style: Default,Arial,72,&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,-1,0,0,0,100,100,0,0,1,6,2,2,80,80,350,1';

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1080',
    'PlayResY: 1920',
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    styleLine,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  // Removed random idx % 6 === 2 white card hack; real editorial cards live in Remotion (Phase 2/3)
  const events: string[] = cues
    .filter((c) => c.text && c.end > c.start)
    .map((c) => `Dialogue: 0,${formatAssTime(c.start)},${formatAssTime(c.end)},Default,,0,0,0,,{\\fad(60,40)}${escapeAssText(c.text)}`);

  await fs.writeFile(assPath, [...header, ...events, ''].join('\n'), 'utf8');
}

/**
 * Animates a Gemini-generated still image into a smooth 1080x1920 30fps B-roll MP4 cutaway.
 */
export async function animateImageToBrollMp4(
  imagePath: string,
  outMp4Path: string,
  durationSec = 4
): Promise<void> {
  const frames = Math.max(60, Math.round(durationSec * 30));
  const vf = [
    'scale=1240:2204:force_original_aspect_ratio=increase',
    'crop=1240:2204',
    `zoompan=z='min(zoom+0.0012,1.14)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=30`,
    'format=yuv420p',
  ].join(',');

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-loop',
      '1',
      '-i',
      imagePath,
      '-vf',
      vf,
      '-t',
      String(durationSec),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-threads',
      '1',
      '-crf',
      '21',
      '-an',
      outMp4Path,
    ],
    { timeout: 120000 }
  );
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^([A-Za-z]):/, '$1\\:');
}

/**
 * Cuts, reframes (center / split-2up / blur-pad), composites optional Gemini B-roll,
 * burns .ass kinetic captions, and normalizes podcast audio to -14 LUFS.
 */
export async function renderPodcastShort(options: {
  inputVideoPath: string;
  outputVideoPath: string;
  contactSheetPath: string;
  startSec: number;
  endSec: number;
  layout: FramingLayout;
  assPath?: string;
  brollVideoPath?: string;
  editorialContrast?: boolean;
  editorialCardWindows?: { start: number; end: number }[];
}): Promise<MediaProbeInfo> {
  const duration = Math.max(5, options.endSec - options.startSec);
  const probe = await probeMedia(options.inputVideoPath);
  const hasVideo = probe.width > 0 && probe.height > 0;

  let baseLayoutFilter: string;
  if (!hasVideo) {
    baseLayoutFilter = `[0:a]showwaves=s=960x360:mode=cline:colors=#f59e0b|#ededed:rate=30[waves];color=c=#141415:s=1080x1920:r=30:d=${duration.toFixed(2)}[bg];[bg][waves]overlay=60:780:shortest=1[vbase]`;
  } else if (options.layout === 'split-2up' && probe.width > probe.height) {
    baseLayoutFilter = [
      '[0:v]fps=30,split=2[vl][vr]',
      '[vl]crop=iw/2:ih:0:0,scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960[top]',
      '[vr]crop=iw/2:ih:iw/2:0,scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960[bot]',
      '[top][bot]vstack=inputs=2,drawbox=x=0:y=958:w=1080:h=4:color=#141415@1:t=fill[vbase]',
    ].join(';');
  } else if (options.layout === 'blur-pad') {
    baseLayoutFilter = [
      '[0:v]fps=30,split=2[bgsrc][fgsrc]',
      '[bgsrc]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:4,eq=brightness=-0.18[bg]',
      '[fgsrc]scale=1080:1920:force_original_aspect_ratio=decrease[fg]',
      '[bg][fg]overlay=(W-w)/2:(H-h)/2[vbase]',
    ].join(';');
  } else {
    baseLayoutFilter =
      '[0:v]fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[vbase]';
  }

  const filterParts = [baseLayoutFilter];
  let currentLabel = 'vbase';

  if (options.editorialContrast) {
    // Moody dark-studio look only — no random drawbox blanking over speech
    filterParts.push(`[${currentLabel}]eq=contrast=1.14:brightness=-0.04:saturation=0.92[vgraded]`);
    currentLabel = 'vgraded';
  }

  const args: string[] = [
    '-y',
    '-ss',
    options.startSec.toFixed(2),
    '-t',
    duration.toFixed(2),
    '-i',
    options.inputVideoPath,
  ];

  if (options.brollVideoPath) {
    args.push('-itsoffset', '1.5', '-i', options.brollVideoPath);
    filterParts.push(
      '[1:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[vbroll]',
      `[${currentLabel}][vbroll]overlay=0:0:eof_action=pass:enable='between(t,1.5,5.5)'[vwithbroll]`
    );
    currentLabel = 'vwithbroll';
  }

  if (options.assPath) {
    const escapedAss = escapeFfmpegFilterPath(options.assPath);
    filterParts.push(`[${currentLabel}]ass='${escapedAss}',format=yuv420p[vout]`);
  } else {
    filterParts.push(`[${currentLabel}]format=yuv420p[vout]`);
  }

  filterParts.push('[0:a]loudnorm=I=-14:TP=-1.5:LRA=11[aout]');

  args.push(
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-threads',
    '1',
    '-crf',
    '23',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '44100',
    '-movflags',
    '+faststart',
    options.outputVideoPath
  );

  await execFileAsync('ffmpeg', args, { timeout: 240000 });

  const step = Math.max(1, duration / 3.2);
  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      options.outputVideoPath,
      '-vf',
      `fps=1/${step.toFixed(2)},scale=360:640,tile=3x1`,
      '-frames:v',
      '1',
      options.contactSheetPath,
    ],
    { timeout: 30000 }
  ).catch(() => undefined);

  return probeMedia(options.outputVideoPath);
}

/**
 * Mixes a royalty-free music bed (from music/ folder, YouTube Audio Library / Pixabay only)
 * under speech using FFmpeg sidechaincompress ducking, then normalizes to -14 LUFS.
 */
export async function mixBackgroundMusicWithDucking(options: {
  inputVideoPath: string;
  musicTrackPath: string;
  outputVideoPath: string;
  musicVolume?: number;
}): Promise<MediaProbeInfo> {
  const vol = Math.max(0.05, Math.min(0.45, options.musicVolume ?? 0.18));
  const filter = [
    `[1:a]volume=${vol.toFixed(2)},aloop=loop=-1:size=2e+09[bed]`,
    `[0:a]asplit=2[voice_main][voice_sc]`,
    `[bed][voice_sc]sidechaincompress=threshold=0.03:ratio=8:attack=15:release=250[ducked]`,
    `[voice_main][ducked]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-14:TP=-1.5:LRA=11[aout]`,
  ].join(';');

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      options.inputVideoPath,
      '-i',
      options.musicTrackPath,
      '-filter_complex',
      filter,
      '-map',
      '0:v',
      '-map',
      '[aout]',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ar',
      '44100',
      '-movflags',
      '+faststart',
      options.outputVideoPath,
    ],
    { timeout: 180000 }
  );

  return probeMedia(options.outputVideoPath);
}
