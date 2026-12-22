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
  writeAssSubtitles,
  type YouTubeLinkDescriptor,
} from './server/ffmpegClipper.js';
import {
  writeOpenFilmProjectHtml,
  writeOpenFilmVtt,
} from './server/openfilmProtocol.js';
import {
  generateClipCaptionsWithGemini,
  generateGeminiBroll,
  reviewClipWithGemini,
  scoutPodcastWithGemini,
  scoutYouTubeLinkWithGemini,
} from './server/podcastAgents.js';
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
const BROLL_DIR = path.resolve(__dirname, 'broll');
const EXPORTS_DIR = path.resolve(__dirname, 'exports');
const WORK_DIR = path.resolve(EXPORTS_DIR, '.clip-work');
const YOUTUBE_TOKEN_PATH = path.resolve(__dirname, '.youtube-token.json');

const MEDIA_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.mp3', '.m4a', '.wav']);
const pendingOAuthStates = new Map<string, number>();

async function ensureStudioDirs() {
  await Promise.all([
    fs.mkdir(RAW_VIDEO_DIR, { recursive: true }),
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
app.use('/exports', express.static(EXPORTS_DIR, { acceptRanges: true }));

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
 * Runs OpenFilm parts-only section fetch (if YouTube link) + Agent 2 (Kinetic Captions)
 * + Agent 3 (Optional Gemini Veo/Image B-Roll) + FFmpeg 9:16 Delivery
 * + OpenFilm Protocol 0.1 `film.html` & `.vtt` export + Agent 4 (Gemini Vision QA).
 */
app.post('/api/clips/render', async (req, res) => {
  let tempSliceToClean: string | null = null;
  try {
    await ensureStudioDirs();
    const {
      sourceFilename,
      title = 'Podcast Highlight #Shorts',
      startSec,
      endSec,
      layout = 'center',
      captionLanguage = 'auto',
      captionTheme = 'amber-bold',
      burnCaptions = true,
      includeBroll = false,
      brollPrompt = '',
      customCues,
    } = req.body ?? {};

    if (typeof sourceFilename !== 'string' || !sourceFilename.trim()) {
      return res.status(400).json({ ok: false, error: 'Missing sourceFilename.' });
    }
    const safeSource = sanitizeMediaFilename(sourceFilename);
    const sourcePath = path.join(RAW_VIDEO_DIR, safeSource);
    await fs.access(sourcePath);

    const sSec = Math.max(0, Number(startSec) || 0);
    const eSec = Math.max(sSec + 4, Math.min(sSec + MAX_SHORT_SEC, Number(endSec) || sSec + 38));
    const safeLayout: FramingLayout =
      layout === 'split-2up' || layout === 'blur-pad' ? layout : 'center';
    const safeLang: CaptionLanguageMode =
      captionLanguage === 'hi' || captionLanguage === 'en' ? captionLanguage : 'auto';
    const safeTheme: CaptionTheme =
      captionTheme === 'clean-white' ||
      captionTheme === 'studio-box' ||
      captionTheme === 'editorial-contrast'
        ? captionTheme
        : 'amber-bold';

    // Resolve media input: for 2-hour YouTube links, fetch ONLY the 30-59s section via HTTP byte-ranges!
    let workingVideoPath = sourcePath;
    let clipInSec = sSec;
    let clipOutSec = eSec;
    const isYtLink = safeSource.endsWith('.ytlink.json');
    let sidecarTranscript: TranscriptSegment[] = [];

    if (isYtLink) {
      const desc = JSON.parse(await fs.readFile(sourcePath, 'utf8')) as YouTubeLinkDescriptor;
      if (desc.transcriptFile) {
        try {
          sidecarTranscript = JSON.parse(
            await fs.readFile(path.join(RAW_VIDEO_DIR, desc.transcriptFile), 'utf8')
          ) as TranscriptSegment[];
        } catch {
          sidecarTranscript = [];
        }
      }
      const section = await downloadYouTubeClipSection({
        youtubeUrl: desc.youtubeUrl,
        youtubeId: desc.youtubeId,
        startSec: sSec,
        endSec: eSec,
        workDir: WORK_DIR,
      });
      workingVideoPath = section.sliceVideoPath;
      tempSliceToClean = section.sliceVideoPath;
      clipInSec = section.relativeStartSec;
      clipOutSec = section.relativeEndSec;
    }

    const clipId = `short-${Date.now()}`;
    const mp4Filename = `${clipId}.mp4`;
    const outputVideoPath = path.join(EXPORTS_DIR, mp4Filename);
    const contactSheetName = `${clipId}-sheet.jpg`;
    const contactSheetPath = path.join(EXPORTS_DIR, contactSheetName);
    const assPath = path.join(EXPORTS_DIR, `${clipId}.ass`);
    const vttName = `${clipId}.vtt`;
    const vttPath = path.join(EXPORTS_DIR, vttName);
    const openfilmName = `${clipId}.film.html`;
    const openfilmPath = path.join(EXPORTS_DIR, openfilmName);

    // Step 1: Agent 2 — Reuse sidecar transcript when available (0 tokens, ~15s faster!), else Gemini audio
    let cues: CaptionCue[] = [];
    if (Array.isArray(customCues) && customCues.length > 0) {
      cues = customCues;
    } else if (burnCaptions) {
      if (sidecarTranscript.length > 0 && safeLang !== 'hi') {
        cues = sliceTranscriptToCues(sidecarTranscript, sSec, eSec);
      }
      if (cues.length === 0) {
        const capResult = await generateClipCaptionsWithGemini({
          videoPath: workingVideoPath,
          startSec: clipInSec,
          endSec: clipOutSec,
          languageMode: safeLang,
          workDir: WORK_DIR,
        });
        cues = capResult.cues;
      }
    }

    if (burnCaptions && cues.length > 0) {
      await writeAssSubtitles(cues, assPath, safeTheme);
      await writeOpenFilmVtt(cues, vttPath);
    }

    // Step 2: Agent 3 — Optional Gemini Veo / Gemini Image-Motion B-Roll Cutaway
    let brollVideoPath: string | undefined;
    let brollUrl: string | undefined;
    let brollEngine: RenderedShortRecord['brollEngine'] = 'none';
    if (includeBroll && String(brollPrompt || '').trim()) {
      const broll = await generateGeminiBroll({
        prompt: String(brollPrompt).trim(),
        brollDir: BROLL_DIR,
        clipId,
      });
      if (broll.brollMp4Path) {
        brollVideoPath = broll.brollMp4Path;
        brollUrl = `/broll/${encodeURIComponent(path.basename(broll.brollMp4Path))}`;
      }
      brollEngine = broll.engine;
    }

    // Build stark white editorial cutaway card windows matching EditorialCard dialogue timing
    const editorialCardWindows =
      safeTheme === 'editorial-contrast'
        ? cues
            .filter((_, idx) => idx > 0 && idx % 6 === 2)
            .map((c) => ({ start: c.start, end: c.end }))
        : undefined;

    // Step 3: FFmpeg 9:16 Cut + Reframe + Editorial Cards + B-Roll + ASS Burn + -14 LUFS Loudness
    const renderedProbe = await renderPodcastShort({
      inputVideoPath: workingVideoPath,
      outputVideoPath,
      contactSheetPath,
      startSec: clipInSec,
      endSec: clipOutSec,
      layout: safeLayout,
      assPath: burnCaptions && cues.length > 0 ? assPath : undefined,
      brollVideoPath,
      editorialContrast: safeTheme === 'editorial-contrast',
      editorialCardWindows,
    });

    // Emit OpenFilm Protocol 0.1 `film.html` composition linking media via W3C #t=in,out
    await writeOpenFilmProjectHtml({
      htmlPath: openfilmPath,
      title: String(title),
      mediaSrc: isYtLink ? `./${mp4Filename}` : `/raw-video/${encodeURIComponent(safeSource)}`,
      mediaFragmentStartSec: isYtLink ? 0 : sSec,
      mediaFragmentEndSec: isYtLink ? renderedProbe.durationSec : eSec,
      layout: safeLayout,
      captionTheme: safeTheme,
      cues,
      brollSrc: brollUrl,
    });

    // Step 4: Agent 4 — Gemini Multimodal Vision QA & YouTube Shorts SEO
    const review = await reviewClipWithGemini({
      probe: renderedProbe,
      contactSheetPath,
      candidateTitle: String(title),
      cues,
    });

    const record: RenderedShortRecord = {
      id: clipId,
      sourceFilename: safeSource,
      mp4Filename,
      mp4Url: `/exports/${mp4Filename}`,
      openfilmUrl: `/exports/${openfilmName}`,
      vttUrl: cues.length > 0 ? `/exports/${vttName}` : undefined,
      contactSheetUrl: `/exports/${contactSheetName}`,
      brollUrl,
      brollEngine,
      startSec: sSec,
      endSec: eSec,
      layout: safeLayout,
      captionTheme: safeTheme,
      cues,
      review,
      createdAt: new Date().toISOString(),
    };

    await fs.writeFile(
      path.join(EXPORTS_DIR, `${clipId}-record.json`),
      JSON.stringify(record, null, 2),
      'utf8'
    );

    return res.json({ ok: true, record });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to render podcast Short.',
    });
  } finally {
    if (tempSliceToClean) {
      await fs.unlink(tempSliceToClean).catch(() => undefined);
    }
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

app.post('/api/youtube/upload', async (req, res) => {
  try {
    const {
      filename,
      title = 'Podcast Highlight #Shorts',
      description = '',
      tags = ['Shorts', 'Podcast'],
      privacyStatus = 'private',
      selfDeclaredMadeForKids = false,
      containsSyntheticMedia = false,
    } = req.body ?? {};

    if (typeof filename !== 'string' || !filename.trim()) {
      return res.status(400).json({ ok: false, error: 'Select a rendered .mp4 file from exports/.' });
    }
    const safeName = sanitizeMediaFilename(filename);
    const videoFilePath = path.join(EXPORTS_DIR, safeName);
    await fs.access(videoFilePath);

    const safePrivacy =
      privacyStatus === 'public' || privacyStatus === 'unlisted' ? privacyStatus : 'private';

    const uploaded = await uploadVideoToYouTube({
      tokenPath: YOUTUBE_TOKEN_PATH,
      videoFilePath,
      title: String(title),
      description: String(description),
      tags: Array.isArray(tags) ? tags.map(String) : [],
      privacyStatus: safePrivacy,
      selfDeclaredMadeForKids: Boolean(selfDeclaredMadeForKids),
      containsSyntheticMedia: Boolean(containsSyntheticMedia),
    });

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
  });
}

void startServer();
