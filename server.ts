import 'dotenv/config';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  MAX_SHORT_SEC,
  type CaptionCue,
  type CaptionLanguageMode,
  type CaptionTheme,
  type FramingLayout,
  type PodcastAnalysis,
  type PodcastSourceFile,
  type RenderedShortRecord,
  type TranscriptSegment,
} from './src/types/studio.js';
import {
  downloadYouTubeClipSection,
  importYouTubePodcastLink,
  probeMedia,
  renderPodcastShort,
  sanitizeMediaFilename,
  sliceTranscriptToCues,
  transcribeWithFasterWhisper,
  writeAssSubtitles,
  type YouTubeLinkDescriptor,
} from './server/ffmpegClipper.js';
import {
  analyzeClipVisuals,
  buildReferenceStyleProfile,
} from './server/visualAnalysis.js';
import {
  analyzeReferenceStyleVideo,
  renderShortPipeline,
  runChatTurn,
} from './server/chatAgent.js';
import {
  generateTimelineWithDirector,
  listStylePresets,
  patchTimelineFromChat,
} from './server/directorAgent.js';
import { createAnimatedStoryTimeline } from './server/storyGenerator.js';
import {
  TimelineSchema,
  getCompositionDimensions,
  getTimelineDurationSec,
  type TimedWord,
  type Timeline,
} from './src/types/timeline.js';
import {
  generateClipCaptionsWithGemini,
  generateGeminiBroll,
  reviewClipWithGemini,
  scoutPodcastWithGemini,
  scoutYouTubeLinkWithGemini,
} from './server/podcastAgents.js';
import { verifyConfiguredGeminiModels } from './server/geminiConfig.js';
import {
  assertUploadAllowedByRights,
  createJob,
  getDefaultScheduledMode,
  readJobs,
  setJobRightsAnswer,
  updateJobState,
  type JobMode,
  type JobState,
  type RightsAnswer,
} from './server/jobStore.js';
import {
  buildYouTubeAuthUrl,
  createOAuthState,
  deleteYouTubeVideo,
  exchangeCodeForYouTubeToken,
  getYouTubeOAuthConfig,
  listMyYouTubeVideos,
  readStoredYouTubeToken,
  updateYouTubeVideoPrivacy,
  uploadVideoToYouTube,
} from './server/youtubeApi.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const isProd = process.env.NODE_ENV === 'production';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash';

const RAW_VIDEO_DIR = path.resolve(__dirname, 'raw-video');
const STYLE_DIR = path.resolve(__dirname, 'style-reference');
const BROLL_DIR = path.resolve(__dirname, 'broll');
const EXPORTS_DIR = path.resolve(__dirname, 'exports');
const WORK_DIR = path.resolve(EXPORTS_DIR, '.clip-work');
const YOUTUBE_TOKEN_PATH = path.resolve(__dirname, '.youtube-token.json');

const MEDIA_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.mp3', '.m4a', '.wav']);
const pendingOAuthStates = new Map<string, number>();

async function ensureStudioDirs() {
  await Promise.all([
    fs.mkdir(RAW_VIDEO_DIR, { recursive: true }),
    fs.mkdir(STYLE_DIR, { recursive: true }),
    fs.mkdir(BROLL_DIR, { recursive: true }),
    fs.mkdir(EXPORTS_DIR, { recursive: true }),
    fs.mkdir(WORK_DIR, { recursive: true }),
  ]);
}

const app = express();
app.use(express.json({ limit: '8mb' }));

// Security: block /api/* over public Cloudflare tunnels + enforce same-origin CSRF protection
app.use('/api', (req, res, next) => {
  if (req.headers['cf-connecting-ip'] || req.headers['cf-ray']) {
    return res.status(403).json({
      ok: false,
      error: 'API routes are restricted to localhost and blocked over public tunnels.',
    });
  }

  const isMutating =
    req.method === 'POST' ||
    req.method === 'PUT' ||
    req.method === 'PATCH' ||
    req.method === 'DELETE';

  if (isMutating) {
    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (fetchSite === 'cross-site') {
      return res.status(403).json({
        ok: false,
        error: 'Cross-site request blocked by Sec-Fetch-Site policy.',
      });
    }

    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.trim()) {
      const allowedOrigins = new Set([
        `http://127.0.0.1:${PORT}`,
        `http://localhost:${PORT}`,
      ]);
      if (!allowedOrigins.has(origin.trim().replace(/\/$/, ''))) {
        return res.status(403).json({
          ok: false,
          error: `Cross-site request blocked from Origin: ${origin}`,
        });
      }
    }
  }
  return next();
});

// Serve media folders with byte-range streaming for smooth scrubbing
app.use('/raw-video', express.static(RAW_VIDEO_DIR, { acceptRanges: true }));
app.use('/broll', express.static(BROLL_DIR, { acceptRanges: true }));
app.use(
  '/exports',
  (req, res, next) => {
    if (req.query.download === '1') {
      const name = path.basename(req.path);
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    }
    next();
  },
  express.static(EXPORTS_DIR, { acceptRanges: true })
);

app.get('/api/health', (_req, res) => {
  const hasGeminiKey = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  res.json({
    ok: true,
    geminiOnly: true,
    aiConfigured: hasGeminiKey,
    provider: 'gemini',
    model: GEMINI_MODEL,
  });
});

/**
 * Lists uploaded / imported long-form podcasts in raw-video/ + any cached Gemini analysis.
 */
app.get('/api/podcasts', async (_req, res) => {
  try {
    await ensureStudioDirs();
    const entries = await fs.readdir(RAW_VIDEO_DIR, { withFileTypes: true });
    const mediaFiles = entries.filter(
      (e) => e.isFile() && MEDIA_EXTS.has(path.extname(e.name).toLowerCase())
    );
    const ytLinkFiles = entries.filter(
      (e) => e.isFile() && e.name.endsWith('.ytlink.json')
    );

    const podcasts: PodcastSourceFile[] = [];
    const analyses: Record<string, PodcastAnalysis> = {};

    // 1. Linked YouTube Podcasts (OpenFilm zero-copy link descriptors)
    for (const entry of ytLinkFiles) {
      const fullPath = path.join(RAW_VIDEO_DIR, entry.name);
      try {
        const [stat, rawJson] = await Promise.all([
          fs.stat(fullPath),
          fs.readFile(fullPath, 'utf8'),
        ]);
        const desc = JSON.parse(rawJson) as YouTubeLinkDescriptor;
        podcasts.push({
          filename: entry.name,
          displayTitle: desc.title,
          channelTitle: desc.channelTitle,
          sourceType: 'youtube-link',
          youtubeId: desc.youtubeId,
          youtubeUrl: desc.youtubeUrl,
          thumbnailUrl: desc.thumbnailUrl,
          hasTranscript: desc.hasTranscript,
          localUrl: desc.youtubeUrl,
          sizeBytes: 0,
          durationSec: desc.durationSec,
          width: desc.width || 1920,
          height: desc.height || 1080,
          hasAudio: true,
          updatedAt: desc.createdAt || stat.mtime.toISOString(),
        });

        const analysisPath = path.join(RAW_VIDEO_DIR, `${entry.name}.analysis.json`);
        try {
          const cached = JSON.parse(await fs.readFile(analysisPath, 'utf8')) as PodcastAnalysis;
          analyses[entry.name] = cached;
        } catch {
          // not scouted yet
        }
      } catch {
        // skip invalid descriptor
      }
    }

    // 2. Local uploaded podcast files
    for (const entry of mediaFiles) {
      const fullPath = path.join(RAW_VIDEO_DIR, entry.name);
      try {
        const [stat, probe] = await Promise.all([fs.stat(fullPath), probeMedia(fullPath)]);
        podcasts.push({
          filename: entry.name,
          displayTitle: entry.name,
          sourceType: 'local-file',
          localUrl: `/raw-video/${encodeURIComponent(entry.name)}`,
          sizeBytes: stat.size,
          durationSec: probe.durationSec,
          width: probe.width,
          height: probe.height,
          hasAudio: probe.hasAudio,
          updatedAt: stat.mtime.toISOString(),
        });

        const analysisPath = path.join(RAW_VIDEO_DIR, `${entry.name}.analysis.json`);
        try {
          const cached = JSON.parse(await fs.readFile(analysisPath, 'utf8')) as PodcastAnalysis;
          analyses[entry.name] = cached;
        } catch {
          // not scouted yet
        }
      } catch {
        // skip unreadable partial file
      }
    }

    podcasts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return res.json({ ok: true, podcasts, analyses });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to list podcasts.',
    });
  }
});

/**
 * Streams a local long-form podcast file directly to raw-video/ (no RAM buffering,
 * supports multi-GB 2-hour 1080p podcast uploads).
 */
app.post('/api/podcasts/upload', async (req, res) => {
  let targetPath = '';
  try {
    await ensureStudioDirs();
    const rawName = String(req.query.filename || `podcast-${Date.now()}.mp4`);
    const ext = path.extname(rawName).toLowerCase();
    const safeExt = MEDIA_EXTS.has(ext) ? ext : '.mp4';
    const base = sanitizeMediaFilename(path.basename(rawName, ext), '');
    const filename = `${base}${safeExt}`;
    targetPath = path.join(RAW_VIDEO_DIR, filename);

    await pipeline(req, fsSync.createWriteStream(targetPath));
    const stat = await fs.stat(targetPath);
    if (stat.size === 0) {
      await fs.unlink(targetPath).catch(() => undefined);
      return res.status(400).json({ ok: false, error: 'Empty media upload.' });
    }
    const probe = await probeMedia(targetPath);

    return res.json({
      ok: true,
      podcast: {
        filename,
        displayTitle: filename,
        sourceType: 'local-file',
        localUrl: `/raw-video/${encodeURIComponent(filename)}`,
        sizeBytes: stat.size,
        durationSec: probe.durationSec,
        width: probe.width,
        height: probe.height,
        hasAudio: probe.hasAudio,
        updatedAt: new Date().toISOString(),
      } satisfies PodcastSourceFile,
    });
  } catch (err) {
    if (targetPath) {
      await fs.unlink(targetPath).catch(() => undefined);
    }
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to upload podcast.',
    });
  }
});

/**
 * Downloads a YouTube podcast / interview URL into raw-video/ via yt-dlp.
 */
/**
 * Links a YouTube podcast / interview URL in ~4-6 seconds (zero multi-GB download!)
 * using OpenFilm's linked-media + sidecar word-timed transcript pattern.
 */
app.post('/api/podcasts/import-youtube', async (req, res) => {
  try {
    await ensureStudioDirs();
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!url) {
      return res.status(400).json({ ok: false, error: 'Paste a YouTube video URL.' });
    }
    const desc = await importYouTubePodcastLink(url, RAW_VIDEO_DIR);

    return res.json({
      ok: true,
      podcast: {
        filename: desc.filename,
        displayTitle: desc.title,
        channelTitle: desc.channelTitle,
        sourceType: 'youtube-link',
        youtubeId: desc.youtubeId,
        youtubeUrl: desc.youtubeUrl,
        thumbnailUrl: desc.thumbnailUrl,
        hasTranscript: desc.hasTranscript,
        localUrl: desc.youtubeUrl,
        sizeBytes: 0,
        durationSec: desc.durationSec,
        width: desc.width,
        height: desc.height,
        hasAudio: true,
        updatedAt: desc.createdAt,
      } satisfies PodcastSourceFile,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'YouTube podcast import failed.',
    });
  }
});

/**
 * Runs Agent 1 (Gemini Manager & Podcast Scout) on a linked YouTube episode or local file.
 */
app.post('/api/podcasts/scout', async (req, res) => {
  try {
    await ensureStudioDirs();
    const { filename, focusPrompt = '', forceRefresh = false } = req.body ?? {};
    if (typeof filename !== 'string' || !filename.trim()) {
      return res.status(400).json({ ok: false, error: 'Select a podcast file first.' });
    }
    const safeName = sanitizeMediaFilename(filename);
    const sourcePath = path.join(RAW_VIDEO_DIR, safeName);
    await fs.access(sourcePath);

    const cachePath = path.join(RAW_VIDEO_DIR, `${safeName}.analysis.json`);
    if (!forceRefresh) {
      try {
        const cached = JSON.parse(await fs.readFile(cachePath, 'utf8')) as PodcastAnalysis;
        if (cached && Array.isArray(cached.candidates) && cached.candidates.length > 0) {
          return res.json({ ok: true, analysis: cached, cached: true });
        }
      } catch {
        // run fresh analysis
      }
    }

    let analysis: PodcastAnalysis;
    if (safeName.endsWith('.ytlink.json')) {
      const descriptor = JSON.parse(
        await fs.readFile(sourcePath, 'utf8')
      ) as YouTubeLinkDescriptor;
      analysis = await scoutYouTubeLinkWithGemini({
        descriptor,
        rawVideoDir: RAW_VIDEO_DIR,
        workDir: WORK_DIR,
        focusPrompt: String(focusPrompt || ''),
      });
    } else {
      analysis = await scoutPodcastWithGemini({
        videoPath: sourcePath,
        sourceFilename: safeName,
        workDir: WORK_DIR,
        focusPrompt: String(focusPrompt || ''),
      });
    }

    await fs.writeFile(cachePath, JSON.stringify(analysis, null, 2), 'utf8');
    return res.json({ ok: true, analysis, cached: false });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gemini Podcast Scout failed.',
    });
  }
});

/**
 * Unified OpenFilm-style Chat Orchestrator (`POST /api/chat`).
 * Handles pasting YouTube URLs, scouting, selecting clips, tweaking style/length/layout,
 * and uploading to YouTube from a single natural-language turn.
 */
app.post('/api/chat', async (req, res) => {
  try {
    await ensureStudioDirs();
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      return res.status(400).json({ ok: false, error: 'Type a message or paste a YouTube URL.' });
    }
    const result = await runChatTurn({
      message,
      sourceFilename: typeof req.body?.sourceFilename === 'string' ? req.body.sourceFilename : undefined,
      selectedCandidateId:
        typeof req.body?.selectedCandidateId === 'string' ? req.body.selectedCandidateId : undefined,
      activeRenderedId:
        typeof req.body?.activeRenderedId === 'string' ? req.body.activeRenderedId : undefined,
      activeTheme:
        req.body?.activeTheme === 'amber-bold' ||
        req.body?.activeTheme === 'clean-white' ||
        req.body?.activeTheme === 'studio-box' ||
        req.body?.activeTheme === 'editorial-contrast'
          ? req.body.activeTheme
          : 'editorial-contrast',
      activeLayout:
        req.body?.activeLayout === 'split-2up' || req.body?.activeLayout === 'blur-pad'
          ? req.body.activeLayout
          : 'center',
      rawVideoDir: RAW_VIDEO_DIR,
      brollDir: BROLL_DIR,
      exportsDir: EXPORTS_DIR,
      workDir: WORK_DIR,
      youtubeTokenPath: YOUTUBE_TOKEN_PATH,
    });
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Chat turn failed.',
    });
  }
});

/**
 * Streams an uploaded reference editing-style video, inspects 3 frames with Gemini Vision,
 * and returns a reusable StyleProfile.
 */
app.post('/api/styles/analyze', async (req, res) => {
  let tempPath = '';
  try {
    await ensureStudioDirs();
    const rawName = String(req.query.filename || `ref-style-${Date.now()}.mp4`);
    const ext = path.extname(rawName).toLowerCase();
    const safeExt = MEDIA_EXTS.has(ext) ? ext : '.mp4';
    const base = sanitizeMediaFilename(path.basename(rawName, ext), '');
    tempPath = path.join(WORK_DIR, `style-${Date.now()}-${base}${safeExt}`);

    await pipeline(req, fsSync.createWriteStream(tempPath));
    const stat = await fs.stat(tempPath);
    if (stat.size === 0) {
      return res.status(400).json({ ok: false, error: 'Empty reference video.' });
    }
    const profile = await analyzeReferenceStyleVideo({
      videoPath: tempPath,
      originalFilename: rawName,
      styleDir: STYLE_DIR,
    });
    return res.json({ ok: true, profile });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Style analysis failed.',
    });
  } finally {
    if (tempPath) {
      await fs.unlink(tempPath).catch(() => undefined);
    }
  }
});

/**
 * Multi-frame ReferenceStyleProfile extracted from style-reference/reference.mp4 (cached).
 */
app.get('/api/styles/reference-profile', async (_req, res) => {
  try {
    const refPath = path.join(STYLE_DIR, 'reference.mp4');
    await fs.access(refPath);
    const profile = await buildReferenceStyleProfile({
      referenceVideoPath: refPath,
      cacheDir: path.join(STYLE_DIR, '.cache'),
    });
    return res.json({ ok: true, profile });
  } catch (err) {
    return res.status(404).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Reference video not found in style-reference/reference.mp4',
    });
  }
});

/**
 * REAL MOTION PIPELINE (`POST /api/motion/prepare`):
 * Materializes the ACTUAL selected podcast clip starting at local time 0:00,
 * extracts real word timings, analyzes shot cuts, loads ReferenceStyleProfile,
 * and invokes the Gemini Director Agent to generate a validated clip-specific Timeline.
 */
app.post('/api/motion/prepare', async (req, res) => {
  try {
    await ensureStudioDirs();
    const {
      sourceFilename,
      title = 'Podcast Clip',
      startSec = 0,
      endSec = 40,
      aspect = '16:9',
      styleId = 'editorial-warm',
      userNote = '',
      fastLocal = false,
    } = req.body ?? {};

    if (typeof sourceFilename !== 'string' || !sourceFilename.trim()) {
      return res.status(400).json({ ok: false, error: 'Select a podcast source first.' });
    }

    const safeSource = sanitizeMediaFilename(sourceFilename);
    const sourcePath = path.join(RAW_VIDEO_DIR, safeSource);
    await fs.access(sourcePath);

    const sSec = Math.max(0, Number(startSec) || 0);
    const eSec = Math.max(sSec + 4, Math.min(sSec + MAX_SHORT_SEC, Number(endSec) || sSec + 40));
    const clipDur = Number((eSec - sSec).toFixed(2));

    const clipWorkDir = path.join(RAW_VIDEO_DIR, 'work');
    await fs.mkdir(clipWorkDir, { recursive: true });
    // Deterministic cache key so re-clicking the same clip reuses the local slice instantly!
    const sourceStem = safeSource.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    const localClipName = `clip-${sourceStem}-${Math.round(sSec)}-${Math.round(eSec)}.mp4`;
    const localClipPath = path.join(clipWorkDir, localClipName);
    const localClipUrl = `/raw-video/work/${localClipName}`;

    // Step 1: Materialize ONLY the selected clip starting at local time 0:00 (cached if already downloaded)
    let cachedExists = false;
    try {
      const existingStat = await fs.stat(localClipPath);
      cachedExists = existingStat.size > 50_000;
    } catch {
      cachedExists = false;
    }

    let transcriptSegments: TranscriptSegment[] = [];
    if (safeSource.endsWith('.ytlink.json')) {
      const desc = JSON.parse(await fs.readFile(sourcePath, 'utf8')) as YouTubeLinkDescriptor;
      if (desc.transcriptFile) {
        try {
          transcriptSegments = JSON.parse(
            await fs.readFile(path.join(RAW_VIDEO_DIR, desc.transcriptFile), 'utf8')
          ) as TranscriptSegment[];
        } catch {
          transcriptSegments = [];
        }
      }
      if (!cachedExists) {
        const section = await downloadYouTubeClipSection({
          youtubeUrl: desc.youtubeUrl,
          youtubeId: desc.youtubeId,
          startSec: sSec,
          endSec: eSec,
          workDir: clipWorkDir,
        });
        await fs.rename(section.sliceVideoPath, localClipPath);
      }
    } else if (!cachedExists) {
      // Trim local podcast file cleanly with -threads 1 -preset ultrafast so clip starts at t=0
      const { execFile } = await import('node:child_process');
      const { promisify } = await import('node:util');
      await promisify(execFile)(
        'ffmpeg',
        [
          '-y',
          '-ss',
          sSec.toFixed(2),
          '-t',
          clipDur.toFixed(2),
          '-i',
          sourcePath,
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
          '-movflags',
          '+faststart',
          localClipPath,
        ],
        { timeout: 120000 }
      );
    }

    const clipProbe = await probeMedia(localClipPath);
    const actualDur = Number(Math.max(4, clipProbe.durationSec || clipDur).toFixed(2));

    // Step 2: Build real word-level timings relative to clip local time 0
    const words: TimedWord[] = [];
    for (const seg of transcriptSegments) {
      if (seg.endSec <= sSec || seg.startSec >= eSec) continue;
      for (const w of seg.words || []) {
        if (w.endSec <= sSec || w.startSec >= eSec) continue;
        words.push({
          word: w.word,
          startSec: Number(Math.max(0, w.startSec - sSec).toFixed(3)),
          endSec: Number(Math.min(actualDur, w.endSec - sSec).toFixed(3)),
          speaker: seg.speaker,
        });
      }
    }

    // Fallback to faster-whisper (`word_timestamps=True`) if transcript lacked real word timing
    if (words.length < 4) {
      try {
        const fwSegs = await transcribeWithFasterWhisper(localClipPath);
        for (const seg of fwSegs) {
          for (const w of seg.words || []) {
            words.push({
              word: w.word,
              startSec: w.startSec,
              endSec: Math.min(actualDur, w.endSec),
              speaker: seg.speaker,
            });
          }
        }
      } catch {
        // Explicit transparency: leave words empty instead of fabricating timings
      }
    }

    // Step 3: Shot detection + cached ReferenceStyleProfile
    const visualAnalysis = await analyzeClipVisuals(localClipPath);
    let referenceStyle = undefined;
    try {
      const refPath = path.join(STYLE_DIR, 'reference.mp4');
      await fs.access(refPath);
      referenceStyle = await buildReferenceStyleProfile({
        referenceVideoPath: refPath,
        cacheDir: path.join(STYLE_DIR, '.cache'),
      });
    } catch {
      referenceStyle = undefined;
    }

    const presets = await listStylePresets(path.join(STYLE_DIR, 'presets'));
    const chosenStyle =
      presets.find((p) => p.id === styleId) ||
      presets[0] || {
        id: 'editorial-warm',
        name: 'Editorial Warm',
        backgroundDark: '#070708',
        backgroundLight: '#F5F2EB',
        inkDark: '#161618',
        inkLight: '#F5F2EB',
        accent: '#D9483B',
        handle: '@cutcraft',
      };

    // Step 4: Fast local tool-first mode skips Gemini 503 latency completely
    const dirResult = fastLocal
      ? {
          timeline: (await import('./server/directorAgent.js')).buildTimelineFromTools({
            sourceUrl: `http://${HOST}:${PORT}${localClipUrl}`,
            clipTitle: String(title),
            sourceStartSec: sSec,
            sourceEndSec: eSec,
            durationSec: actualDur,
            aspect: aspect === '9:16' ? '9:16' : '16:9',
            words,
            visualAnalysis,
            style: chosenStyle,
          }),
          engine: 'local-tools' as const,
          note: 'Fast local mode: built directly from FFmpeg shots, word timings, and template preset (0 Gemini wait).',
        }
      : await generateTimelineWithDirector({
          sourceUrl: `http://${HOST}:${PORT}${localClipUrl}`,
          clipTitle: String(title),
          sourceStartSec: sSec,
          sourceEndSec: eSec,
          durationSec: actualDur,
          aspect: aspect === '9:16' ? '9:16' : '16:9',
          words,
          visualAnalysis,
          referenceStyle,
          style: chosenStyle,
          userNote: String(userNote || ''),
        });

    return res.json({
      ok: true,
      timeline: dirResult.timeline,
      engine: dirResult.engine,
      note: dirResult.note,
      localClipUrl,
      visualAnalysis,
      wordCount: words.length,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to prepare motion timeline for clip.',
    });
  }
});

/**
 * $0 Animated Story Generator (`POST /api/story/create`):
 * Prompt -> 4-beat story script -> real `edge-tts` voiceover (EN/HI) ->
 * animated Remotion motion timeline (collage -> board -> image-reveal -> typography -> outro).
 */
app.post('/api/story/create', async (req, res) => {
  try {
    await ensureStudioDirs();
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      return res.status(400).json({ ok: false, error: 'Enter a story topic or idea.' });
    }
    const language: 'en' | 'hi' = req.body?.language === 'hi' ? 'hi' : 'en';
    const aspect: '9:16' | '16:9' = req.body?.aspect === '16:9' ? '16:9' : '9:16';
    const styleId = typeof req.body?.styleId === 'string' ? req.body.styleId : 'editorial-warm';

    const presets = await listStylePresets(path.join(STYLE_DIR, 'presets'));
    const chosenStyle =
      presets.find((p) => p.id === styleId) ||
      presets[0] || {
        id: 'editorial-warm',
        name: 'Editorial Warm',
        backgroundDark: '#070708',
        backgroundLight: '#F5F2EB',
        inkDark: '#161618',
        inkLight: '#F5F2EB',
        accent: '#D9483B',
        handle: '@cutcraft',
      };

    const result = await createAnimatedStoryTimeline({
      prompt,
      language,
      aspect,
      style: chosenStyle,
      exportsDir: EXPORTS_DIR,
      serverOrigin: `http://${HOST}:${PORT}`,
    });

    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Animated story generation failed.',
    });
  }
});

/**
 * All 16 built-in Capish/AutoClip templates + custom presets from style-reference/presets/.
 */
app.get('/api/templates', async (_req, res) => {
  const presets = await listStylePresets(path.join(STYLE_DIR, 'presets'));
  return res.json({ ok: true, templates: presets });
});

/**
 * Named JSON style presets (colors, fonts, handle — replaces 3-frame theme guessing).
 */
app.get('/api/styles/presets', async (_req, res) => {
  const presets = await listStylePresets(path.join(STYLE_DIR, 'presets'));
  return res.json({ ok: true, presets });
});

/**
 * Director Agent: generates a Zod-validated Remotion Timeline JSON from word timings.
 */
app.post('/api/timeline/generate', async (req, res) => {
  try {
    await ensureStudioDirs();
    const {
      sourceUrl = '',
      durationSec = 41.6,
      aspect = '16:9',
      words = [],
      styleId = 'editorial-warm',
      userNote = '',
    } = req.body ?? {};
    const presets = await listStylePresets(path.join(STYLE_DIR, 'presets'));
    const chosenStyle =
      presets.find((p) => p.id === styleId) ||
      presets[0] || {
        id: 'editorial-warm',
        name: 'Editorial Warm',
        backgroundDark: '#070708',
        backgroundLight: '#F5F2EB',
        inkDark: '#161618',
        inkLight: '#F5F2EB',
        accent: '#D9483B',
        handle: '@cutcraft',
      };

    const dirResult = await generateTimelineWithDirector({
      sourceUrl: String(sourceUrl || ''),
      durationSec: Number(durationSec) || 41.6,
      aspect: aspect === '9:16' ? '9:16' : '16:9',
      words: Array.isArray(words) ? words : [],
      style: chosenStyle,
      userNote: String(userNote || ''),
    });
    return res.json({
      ok: true,
      timeline: dirResult.timeline,
      engine: dirResult.engine,
      note: dirResult.note,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Director timeline generation failed.',
    });
  }
});

/**
 * Targeted chat edit on a single scene (returns new validated Timeline for Undo stack).
 */
app.post('/api/timeline/patch', (req, res) => {
  try {
    const timeline = TimelineSchema.parse(req.body?.timeline);
    const instruction = String(req.body?.instruction || '').trim();
    if (!instruction) {
      return res.status(400).json({ ok: false, error: 'Provide a timeline edit instruction.' });
    }
    const result = patchTimelineFromChat(timeline, instruction);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Timeline patch failed.',
    });
  }
});

let cachedRemotionBundle: string | null = null;

/**
 * Renders a validated Timeline using the exact same Remotion composition as @remotion/player.
 */
app.post('/api/timeline/render', async (req, res) => {
  try {
    await ensureStudioDirs();
    const timeline: Timeline = TimelineSchema.parse(req.body?.timeline);
    const clipId = `motion-${Date.now()}`;
    const outPath = path.join(EXPORTS_DIR, `${clipId}.mp4`);

    const [{ bundle }, { selectComposition, renderMedia }] = await Promise.all([
      import('@remotion/bundler'),
      import('@remotion/renderer'),
    ]);

    if (!cachedRemotionBundle) {
      cachedRemotionBundle = await bundle({
        entryPoint: path.resolve(__dirname, 'remotion', 'index.ts'),
        webpackOverride: (cfg) => cfg,
      });
    }
    const bundleLocation = cachedRemotionBundle;
    const composition = await selectComposition({
      serveUrl: bundleLocation,
      id: 'MotionPodcast',
      inputProps: { timeline },
    });
    const dims = getCompositionDimensions(timeline.aspect);
    const dur = getTimelineDurationSec(timeline);

    let lastPct = -1;
    await renderMedia({
      composition: {
        ...composition,
        width: dims.width,
        height: dims.height,
        durationInFrames: Math.max(1, Math.round(dur * timeline.fps)),
      },
      serveUrl: bundleLocation,
      codec: 'h264',
      concurrency: 1,
      x264Preset: 'ultrafast',
      crf: 24,
      // Exact integer 720p scale (1920*(2/3)=1280, 1080*(2/3)=720; 9:16: 1080*(2/3)=720, 1920*(2/3)=1280)
      scale: req.body?.fullRes ? 1 : 2 / 3,
      // Cap Chrome offthread video frame cache to prevent ERR_BLOB_OUT_OF_MEMORY
      offthreadVideoCacheSizeInBytes: 64 * 1024 * 1024,
      // CRITICAL: Remotion's bundled FFmpeg ignores concurrency=1 and spawns threads=24 -> x264 malloc OOM!
      // Inject `-threads 1` right before the output path so libx264 uses ~25MB instead of ~700MB.
      ffmpegOverride: ({ type, args }) => {
        if (type === 'pre-stitcher' || type === 'stitcher') {
          const out = args[args.length - 1];
          return [...args.slice(0, -1), '-threads', '1', out];
        }
        return args;
      },
      outputLocation: outPath,
      inputProps: { timeline },
      onProgress: ({ progress }) => {
        const pct = Math.floor(progress * 100);
        if (pct >= lastPct + 20) {
          lastPct = pct;
          console.log(`[Remotion Render ${clipId}] ${pct}%`);
        }
      },
    });

    await fs.writeFile(
      path.join(EXPORTS_DIR, `${clipId}-timeline.json`),
      JSON.stringify(timeline, null, 2),
      'utf8'
    );

    return res.json({
      ok: true,
      mp4Url: `/exports/${clipId}.mp4`,
      mp4Filename: `${clipId}.mp4`,
      timelineUrl: `/exports/${clipId}-timeline.json`,
      specs: { width: dims.width, height: dims.height, durationSec: dur, fps: timeline.fps },
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Remotion render failed.',
    });
  }
});

/**
 * Renders a clip using the shared OpenFilm parts-only + FFmpeg + Gemini QA pipeline.
 */
app.post('/api/clips/render', async (req, res) => {
  try {
    await ensureStudioDirs();
    const {
      sourceFilename,
      title = 'Podcast Highlight #Shorts',
      startSec,
      endSec,
      layout = 'center',
      captionLanguage = 'auto',
      captionTheme = 'editorial-contrast',
      burnCaptions = true,
      includeBroll = false,
      brollPrompt = '',
      customCues,
    } = req.body ?? {};

    if (typeof sourceFilename !== 'string' || !sourceFilename.trim()) {
      return res.status(400).json({ ok: false, error: 'Missing sourceFilename.' });
    }

    const safeLayout: FramingLayout =
      layout === 'split-2up' || layout === 'blur-pad' ? layout : 'center';
    const safeLang: CaptionLanguageMode =
      captionLanguage === 'hi' || captionLanguage === 'en' ? captionLanguage : 'auto';
    const safeTheme: CaptionTheme =
      captionTheme === 'clean-white' ||
      captionTheme === 'studio-box' ||
      captionTheme === 'amber-bold'
        ? captionTheme
        : 'editorial-contrast';

    const record = await renderShortPipeline({
      sourceFilename,
      title: String(title),
      startSec: Number(startSec) || 0,
      endSec: Number(endSec) || Number(startSec || 0) + 36,
      layout: safeLayout,
      captionLanguage: safeLang,
      captionTheme: safeTheme,
      burnCaptions: Boolean(burnCaptions),
      includeBroll: Boolean(includeBroll),
      brollPrompt: String(brollPrompt || ''),
      customCues: Array.isArray(customCues) ? (customCues as CaptionCue[]) : undefined,
      rawVideoDir: RAW_VIDEO_DIR,
      brollDir: BROLL_DIR,
      exportsDir: EXPORTS_DIR,
      workDir: WORK_DIR,
    });

    return res.json({ ok: true, record });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to render podcast Short.',
    });
  }
});

/**
 * Unified Generated Videos Library (`GET /api/exports/library`):
 * Scans exports/ for EVERY rendered MP4 (Motion Remotion renders, FFmpeg Shorts, proofs)
 * with exact timestamp, size, download URL (`?download=1`), and optional metadata.
 */
app.get('/api/exports/library', async (_req, res) => {
  try {
    await ensureStudioDirs();
    const entries = await fs.readdir(EXPORTS_DIR, { withFileTypes: true });
    const mp4Files = entries.filter(
      (e) => e.isFile() && e.name.toLowerCase().endsWith('.mp4')
    );

    const items = [];
    for (const file of mp4Files) {
      const fullPath = path.join(EXPORTS_DIR, file.name);
      const stat = await fs.stat(fullPath);
      if (stat.size < 10_000) continue;

      const base = file.name.replace(/\.mp4$/i, '');
      const kind = file.name.startsWith('motion-')
        ? 'motion'
        : file.name.startsWith('proof-')
          ? 'proof'
          : 'short';

      let title = base;
      let durationSec = 0;
      let width = 0;
      let height = 0;
      let qaScore: number | undefined;
      let uploadedUrl: string | undefined;
      let uploadedPrivacy: string | undefined;
      let timelineUrl: string | undefined;
      let openfilmUrl: string | undefined;

      // Enrich from *-record.json (FFmpeg Shorts)
      try {
        const rec = JSON.parse(
          await fs.readFile(path.join(EXPORTS_DIR, `${base}-record.json`), 'utf8')
        ) as RenderedShortRecord;
        title = rec.review?.youtubeTitle || title;
        durationSec = rec.review?.specs?.durationSec || 0;
        width = rec.review?.specs?.width || 0;
        height = rec.review?.specs?.height || 0;
        qaScore = rec.review?.overallScore;
        uploadedUrl = rec.uploadedUrl;
        uploadedPrivacy = rec.uploadedPrivacy;
        openfilmUrl = rec.openfilmUrl;
      } catch {
        // enrich from *-timeline.json (Remotion Motion renders)
        try {
          const tl = JSON.parse(
            await fs.readFile(path.join(EXPORTS_DIR, `${base}-timeline.json`), 'utf8')
          ) as Timeline;
          title = tl.clipTitle || `${tl.style?.name || 'Motion'} (${tl.aspect})`;
          durationSec = getTimelineDurationSec(tl);
          const dims = getCompositionDimensions(tl.aspect);
          width = dims.width;
          height = dims.height;
          timelineUrl = `/exports/${base}-timeline.json`;
        } catch {
          // plain mp4 file
        }
      }

      if (!durationSec || !width) {
        try {
          const probe = await probeMedia(fullPath);
          durationSec = probe.durationSec;
          width = probe.width;
          height = probe.height;
        } catch {
          // leave 0
        }
      }

      items.push({
        filename: file.name,
        title,
        kind,
        sizeBytes: stat.size,
        durationSec,
        width,
        height,
        qaScore,
        mp4Url: `/exports/${encodeURIComponent(file.name)}`,
        downloadUrl: `/exports/${encodeURIComponent(file.name)}?download=1`,
        timelineUrl,
        openfilmUrl,
        uploadedUrl,
        uploadedPrivacy,
        createdAt: stat.mtime.toISOString(),
      });
    }

    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return res.json({ ok: true, videos: items });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to list generated videos.',
    });
  }
});

/**
 * Deletes a generated MP4 and its sidecar metadata safely (strict filename regex, no path traversal).
 */
app.delete('/api/exports/:filename', async (req, res) => {
  try {
    const raw = String(req.params.filename || '');
    const clean = path.basename(raw);
    if (!/^[a-zA-Z0-9._-]+\.mp4$/i.test(clean)) {
      return res.status(400).json({ ok: false, error: 'Invalid video filename.' });
    }
    const base = clean.replace(/\.mp4$/i, '');
    await Promise.all([
      fs.unlink(path.join(EXPORTS_DIR, clean)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${base}-record.json`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${base}-timeline.json`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${base}-sheet.jpg`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${base}.ass`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${base}.vtt`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${base}.film.html`)).catch(() => undefined),
    ]);
    return res.json({ ok: true, deleted: clean });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete video.',
    });
  }
});

app.get('/api/clips', async (_req, res) => {
  try {
    await ensureStudioDirs();
    const entries = await fs.readdir(EXPORTS_DIR, { withFileTypes: true });
    const jsonFiles = entries.filter((e) => e.isFile() && e.name.endsWith('-record.json'));
    const records: RenderedShortRecord[] = [];

    for (const f of jsonFiles) {
      try {
        const raw = await fs.readFile(path.join(EXPORTS_DIR, f.name), 'utf8');
        records.push(JSON.parse(raw) as RenderedShortRecord);
      } catch {
        // ignore invalid record
      }
    }
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return res.json({ ok: true, clips: records });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to list rendered Shorts.',
    });
  }
});

app.delete('/api/podcasts/:filename', async (req, res) => {
  try {
    await ensureStudioDirs();
    const safeName = sanitizeMediaFilename(req.params.filename);
    if (!safeName) return res.status(400).json({ ok: false, error: 'Invalid filename.' });
    const fullPath = path.join(RAW_VIDEO_DIR, safeName);
    const toRemove = [fullPath, `${fullPath}.analysis.json`];

    if (safeName.endsWith('.ytlink.json')) {
      try {
        const desc = JSON.parse(await fs.readFile(fullPath, 'utf8')) as YouTubeLinkDescriptor;
        if (desc.transcriptFile) {
          toRemove.push(path.join(RAW_VIDEO_DIR, sanitizeMediaFilename(desc.transcriptFile)));
        }
      } catch {
        // ignore parse failure
      }
    }
    await Promise.all(toRemove.map((p) => fs.unlink(p).catch(() => undefined)));
    return res.json({ ok: true, deleted: safeName });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete podcast.',
    });
  }
});

/**
 * Deletes a rendered Short and its sidecar artifacts.
 */
app.delete('/api/clips/:id', async (req, res) => {
  try {
    const cleanId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanId) return res.status(400).json({ ok: false, error: 'Invalid clip id.' });
    await Promise.all([
      fs.unlink(path.join(EXPORTS_DIR, `${cleanId}.mp4`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${cleanId}.ass`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${cleanId}.vtt`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${cleanId}.film.html`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${cleanId}-sheet.jpg`)).catch(() => undefined),
      fs.unlink(path.join(EXPORTS_DIR, `${cleanId}-record.json`)).catch(() => undefined),
    ]);
    return res.json({ ok: true });
  } catch {
    return res.status(404).json({ ok: false, error: 'Clip not found.' });
  }
});

/**
 * Direct Google YouTube Data API v3 OAuth, Channel Management & Upload Routes
 */
app.get('/api/youtube/oauth/status', async (_req, res) => {
  const cfg = getYouTubeOAuthConfig();
  const stored = await readStoredYouTubeToken(YOUTUBE_TOKEN_PATH);
  return res.json({
    ok: true,
    configured: cfg.configured,
    connected: Boolean(stored?.refresh_token),
    channel: stored?.channel || null,
    redirectUri: cfg.redirectUri,
  });
});

app.get('/api/youtube/oauth/start', (_req, res) => {
  const cfg = getYouTubeOAuthConfig();
  if (!cfg.configured) {
    return res.status(500).send('YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are not set in .env');
  }
  const state = createOAuthState();
  pendingOAuthStates.set(state, Date.now() + 10 * 60_000);
  return res.redirect(buildYouTubeAuthUrl(state));
});

app.get('/api/youtube/oauth/callback', async (req, res) => {
  try {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const errParam = typeof req.query.error === 'string' ? req.query.error : '';

    if (errParam) return res.status(400).send(`Google OAuth error: ${errParam}`);

    const expiresAt = pendingOAuthStates.get(state);
    pendingOAuthStates.delete(state);
    if (!code || !expiresAt || Date.now() > expiresAt) {
      return res.status(400).send('Invalid or expired OAuth state. Try connecting again.');
    }

    const stored = await exchangeCodeForYouTubeToken(code, YOUTUBE_TOKEN_PATH);
    const channelName = stored.channel?.title || 'YouTube Channel';
    return res.send(`<!doctype html><html><body style="font-family:Inter,system-ui;background:#141415;color:#ededed;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
      <div style="text-align:center;max-width:400px;padding:24px;border:1px solid rgba(237,237,237,0.1);border-radius:12px;background:#19191b">
        <h2 style="font-size:16px;font-weight:500;color:#4cc38a;margin:0 0 8px">YouTube account connected</h2>
        <p style="font-size:13px;color:#a1a1a6;margin:0 0 12px">Channel: <strong style="color:#ededed">${channelName.replace(/</g, '&lt;')}</strong></p>
        <p style="font-size:12px;color:#85858b">Return to CutCraft Studio to publish Shorts.</p>
        <script>if (window.opener) { window.opener.postMessage({ type: 'youtube-oauth-connected' }, window.location.origin); setTimeout(() => window.close(), 1000); }</script>
      </div></body></html>`);
  } catch (err) {
    return res.status(500).send(`YouTube OAuth failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
  }
});

app.post('/api/youtube/oauth/disconnect', async (_req, res) => {
  await fs.unlink(YOUTUBE_TOKEN_PATH).catch(() => undefined);
  return res.json({ ok: true });
});

app.get('/api/youtube/videos', async (_req, res) => {
  try {
    const videos = await listMyYouTubeVideos(YOUTUBE_TOKEN_PATH);
    return res.json({ ok: true, videos });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to list channel videos.',
    });
  }
});

app.patch('/api/youtube/videos/:videoId/privacy', async (req, res) => {
  try {
    const videoId = req.params.videoId.replace(/[^a-zA-Z0-9_-]/g, '');
    const privacyStatus = req.body?.privacyStatus;
    if (!videoId || (privacyStatus !== 'private' && privacyStatus !== 'unlisted' && privacyStatus !== 'public')) {
      return res.status(400).json({ ok: false, error: 'Provide valid videoId and privacyStatus.' });
    }
    const updated = await updateYouTubeVideoPrivacy(YOUTUBE_TOKEN_PATH, videoId, privacyStatus);
    return res.json({ ok: true, updated });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update privacy.',
    });
  }
});

app.post('/api/youtube/videos/make-all-private', async (_req, res) => {
  try {
    const videos = await listMyYouTubeVideos(YOUTUBE_TOKEN_PATH);
    const updated: string[] = [];
    for (const v of videos) {
      if (v.videoId && v.privacyStatus !== 'private') {
        await updateYouTubeVideoPrivacy(YOUTUBE_TOKEN_PATH, v.videoId, 'private');
        updated.push(v.videoId);
      }
    }
    return res.json({ ok: true, updatedCount: updated.length, updatedIds: updated });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Bulk privacy update failed.',
    });
  }
});

app.delete('/api/youtube/videos/:videoId', async (req, res) => {
  try {
    const videoId = req.params.videoId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!videoId) return res.status(400).json({ ok: false, error: 'Invalid videoId.' });
    const result = await deleteYouTubeVideo(YOUTUBE_TOKEN_PATH, videoId);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete video.',
    });
  }
});

const JOBS_STORE_PATH = path.resolve(__dirname, 'data', 'jobs.json');

app.get('/api/jobs', async (_req, res) => {
  try {
    const jobs = await readJobs(JOBS_STORE_PATH);
    return res.json({
      ok: true,
      todayDefaultMode: getDefaultScheduledMode(),
      quotaNote: 'YouTube videos.insert default quota: 100 calls/day. OAuth "Testing" mode expires refresh tokens after 7 days — publish the OAuth app in Google Cloud Console when ready.',
      jobs,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to load jobs.' });
  }
});

app.post('/api/jobs', async (req, res) => {
  try {
    const mode: JobMode = req.body?.mode === 'ai_video' ? 'ai_video' : req.body?.mode === 'clip' ? 'clip' : getDefaultScheduledMode();
    const job = await createJob(JOBS_STORE_PATH, {
      mode,
      title: String(req.body?.title || `Untitled ${mode} draft`).slice(0, 120),
      sourceFilename: typeof req.body?.sourceFilename === 'string' ? req.body.sourceFilename : undefined,
      rightsAnswer:
        req.body?.rightsAnswer === 'yes' || req.body?.rightsAnswer === 'no'
          ? req.body.rightsAnswer
          : 'unasked',
      containsSyntheticMedia: Boolean(req.body?.containsSyntheticMedia),
    });
    return res.json({ ok: true, job });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to create job.' });
  }
});

app.patch('/api/jobs/:id/rights', async (req, res) => {
  try {
    const answer: RightsAnswer =
      req.body?.answer === 'yes' || req.body?.answer === 'no' ? req.body.answer : 'unasked';
    const job = await setJobRightsAnswer(JOBS_STORE_PATH, req.params.id, answer);
    return res.json({ ok: true, job });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to update rights.' });
  }
});

app.patch('/api/jobs/:id/state', async (req, res) => {
  try {
    const nextState = String(req.body?.state || '') as JobState;
    const job = await updateJobState(JOBS_STORE_PATH, req.params.id, nextState, {
      mp4Filename: typeof req.body?.mp4Filename === 'string' ? req.body.mp4Filename : undefined,
      error: typeof req.body?.error === 'string' ? req.body.error : undefined,
    });
    return res.json({ ok: true, job });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to update job state.' });
  }
});

app.post('/api/youtube/upload', async (req, res) => {
  try {
    const {
      filename,
      clipId,
      jobId,
      title = 'Podcast Highlight #Shorts',
      description = '',
      tags = ['Shorts', 'Podcast'],
      selfDeclaredMadeForKids = false,
      containsSyntheticMedia = false,
    } = req.body ?? {};

    if (typeof filename !== 'string' || !filename.trim()) {
      return res.status(400).json({ ok: false, error: 'Select a rendered .mp4 file from exports/.' });
    }
    const safeName = sanitizeMediaFilename(filename);
    const videoFilePath = path.join(EXPORTS_DIR, safeName);
    await fs.access(videoFilePath);

    // Phase 4: Enforce stored podcast ownership/permission rights check before uploading.
    if (typeof jobId === 'string' && jobId.trim()) {
      const jobs = await readJobs(JOBS_STORE_PATH);
      const matched = jobs.find((j) => j.id === jobId.trim());
      assertUploadAllowedByRights(matched);
    }

    // SECURITY INVARIANT: All uploads are forced PRIVATE.
    // Publishing publicly is ONLY permitted via the Approve & Publish button calling
    // PATCH /api/youtube/videos/:videoId/privacy.
    const uploaded = await uploadVideoToYouTube({
      tokenPath: YOUTUBE_TOKEN_PATH,
      videoFilePath,
      title: String(title),
      description: String(description),
      tags: Array.isArray(tags) ? tags.map(String) : [],
      privacyStatus: 'private',
      selfDeclaredMadeForKids: Boolean(selfDeclaredMadeForKids),
      containsSyntheticMedia: Boolean(containsSyntheticMedia),
    });

    if (typeof clipId === 'string' && clipId.trim()) {
      const cleanId = clipId.replace(/[^a-zA-Z0-9_-]/g, '');
      const recordPath = path.join(EXPORTS_DIR, `${cleanId}-record.json`);
      try {
        const rec = JSON.parse(await fs.readFile(recordPath, 'utf8')) as RenderedShortRecord;
        rec.uploadedVideoId = uploaded.videoId;
        rec.uploadedUrl = uploaded.url;
        rec.uploadedPrivacy = 'private';
        await fs.writeFile(recordPath, JSON.stringify(rec, null, 2), 'utf8');
      } catch {
        // optional record update
      }
    }

    return res.json({ ok: true, uploaded });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Direct YouTube upload failed.',
    });
  }
});

async function startServer() {
  await ensureStudioDirs();
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`CutCraft Podcast Studio listening on http://${HOST}:${PORT}`);
    void verifyConfiguredGeminiModels().then((check) => {
      if (!check.ok && check.error) {
        console.warn(`[Gemini Startup Check] ${check.error}`);
      }
    });
  });
}

void startServer();
