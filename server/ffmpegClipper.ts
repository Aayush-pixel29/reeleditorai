import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  CaptionCue,
  CaptionTheme,
  FramingLayout,
  TranscriptSegment,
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
 * Parses YouTube json3 timed captions into deduplicated, clean TranscriptSegments
 * (strips speaker chevrons ">>", sound markers like "[music]", and overlapping repeats).
 */
export function parseYouTubeJson3Transcript(rawJson: string): TranscriptSegment[] {
  const parsed = JSON.parse(rawJson) as {
    events?: {
      tStartMs?: number;
      dDurationMs?: number;
      segs?: { utf8?: string }[];
    }[];
  };
  const events = Array.isArray(parsed.events) ? parsed.events : [];
  const seenKeys = new Set<string>();
  const segments: TranscriptSegment[] = [];

  let bucketText = '';
  let bucketStart = -1;
  let bucketEnd = 0;
  let lastCleanText = '';

  for (const ev of events) {
    if (!Array.isArray(ev.segs) || typeof ev.tStartMs !== 'number') continue;
    const rawLine = ev.segs
      .map((s) => s.utf8 || '')
      .join('')
      .replace(/>>+/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]*(?:music|applause|laughter|sfx|cheering)[^)]*\)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawLine) continue;

    // Dedupe identical start timestamps and immediate repeat fragments
    const startSec = ev.tStartMs / 1000;
    const dedupeKey = `${Math.floor(ev.tStartMs / 250)}:${rawLine.toLowerCase()}`;
    if (seenKeys.has(dedupeKey) || rawLine.toLowerCase() === lastCleanText.toLowerCase()) {
      continue;
    }
    seenKeys.add(dedupeKey);
    lastCleanText = rawLine;

    const endSec = (ev.tStartMs + (ev.dDurationMs || 2500)) / 1000;

    if (bucketStart < 0) {
      bucketStart = startSec;
    }
    // Avoid duplicating tail overlap from rolling auto-captions
    if (bucketText && bucketText.toLowerCase().endsWith(rawLine.toLowerCase())) {
      bucketEnd = Math.max(bucketEnd, endSec);
      continue;
    }

    bucketText = bucketText ? `${bucketText} ${rawLine}` : rawLine;
    bucketEnd = Math.max(endSec, startSec + 0.5);

    if (bucketEnd - bucketStart >= 6.5 || /[.?!।]$/.test(rawLine)) {
      segments.push({
        startSec: Number(bucketStart.toFixed(1)),
        endSec: Number(bucketEnd.toFixed(1)),
        speaker: 'Podcast',
        text: bucketText.trim(),
      });
      bucketText = '';
      bucketStart = -1;
    }
  }

  if (bucketText.trim() && bucketStart >= 0) {
    segments.push({
      startSec: Number(bucketStart.toFixed(1)),
      endSec: Number(bucketEnd.toFixed(1)),
      speaker: 'Podcast',
      text: bucketText.trim(),
    });
  }

  return segments;
}

/**
 * Slices an existing sidecar transcript into short 2–5 word kinetic CaptionCues
 * for [startSec, endSec] with zero extra API calls.
 */
export function sliceTranscriptToCues(
  segments: TranscriptSegment[],
  startSec: number,
  endSec: number
): CaptionCue[] {
  const clipDur = Math.max(1, endSec - startSec);
  const cues: CaptionCue[] = [];

  for (const seg of segments) {
    if (seg.endSec <= startSec || seg.startSec >= endSec) continue;
    const relStart = Math.max(0, seg.startSec - startSec);
    const relEnd = Math.min(clipDur, seg.endSec - startSec);
    const span = relEnd - relStart;
    if (span < 0.25) continue;

    const words = seg.text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    const chunkSize = words.length <= 5 ? words.length : 4;
    const chunks: string[] = [];
    for (let i = 0; i < words.length; i += chunkSize) {
      chunks.push(words.slice(i, i + chunkSize).join(' '));
    }
    const perChunk = span / chunks.length;
    chunks.forEach((text, idx) => {
      const cStart = relStart + idx * perChunk;
      const cEnd = Math.min(clipDur, cStart + perChunk);
      if (cEnd - cStart >= 0.2) {
        cues.push({
          start: Number(cStart.toFixed(2)),
          end: Number(cEnd.toFixed(2)),
          text,
        });
      }
    });
  }

  return cues;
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

  for (const [lang, list] of Object.entries(manualSubs)) {
    if (lang !== 'live_chat' && Array.isArray(list)) candidateTracks.push(list);
  }
  for (const [lang, list] of Object.entries(autoSubs)) {
    if (lang.endsWith('-orig') && Array.isArray(list)) candidateTracks.push(list);
  }
  for (const preferred of ['hi', 'en', 'en-US', 'en-IN']) {
    if (Array.isArray(autoSubs[preferred])) candidateTracks.push(autoSubs[preferred]);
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

  const editorialCardStyle =
    'Style: EditorialCard,Arial,88,&H00111113,&H00111113,&H00F6F6F6,&H00F6F6F6,-1,0,0,0,100,100,1.2,0,1,0,0,5,90,90,0,1';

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
    ...(isEditorial ? [editorialCardStyle] : []),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events: string[] = [];
  const validCues = cues.filter((c) => c.text && c.end > c.start);
  validCues.forEach((c, idx) => {
    const clean = escapeAssText(c.text);
    // In editorial-contrast mode, punch in a stark white keyword card every ~5 cues for visual contrast
    if (isEditorial && idx > 0 && idx % 6 === 2) {
      const hero = escapeAssText(c.text.toUpperCase());
      events.push(
        `Dialogue: 2,${formatAssTime(c.start)},${formatAssTime(c.end)},EditorialCard,,0,0,0,,{\\fad(45,35)}${hero}`
      );
    } else {
      events.push(
        `Dialogue: 0,${formatAssTime(c.start)},${formatAssTime(c.end)},Default,,0,0,0,,{\\fad(60,40)}${clean}`
      );
    }
  });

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
    // Moody dark-studio look + stark off-white editorial cutaway card windows
    filterParts.push(`[${currentLabel}]eq=contrast=1.14:brightness=-0.04:saturation=0.92[vgraded]`);
    currentLabel = 'vgraded';
    const windows = options.editorialCardWindows || [];
    if (windows.length > 0) {
      const enableExpr = windows
        .map((w) => `between(t,${w.start.toFixed(2)},${w.end.toFixed(2)})`)
        .join('+');
      filterParts.push(
        `[${currentLabel}]drawbox=x=0:y=0:w=iw:h=ih:color=#f6f6f6@1:t=fill:enable='${enableExpr}'[vedit]`
      );
      currentLabel = 'vedit';
    }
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
    'veryfast',
    '-threads',
    '0',
    '-crf',
    '22',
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
