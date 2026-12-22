import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';
import {
  MAX_SHORT_SEC,
  type CaptionCue,
  type CaptionLanguageMode,
  type CaptionTheme,
  type ChatActivityStep,
  type ClipCandidate,
  type FramingLayout,
  type PodcastAnalysis,
  type PodcastSourceFile,
  type RenderedShortRecord,
  type StyleProfile,
  type TranscriptSegment,
} from '../src/types/studio.js';
import {
  downloadYouTubeClipSection,
  importYouTubePodcastLink,
  probeMedia,
  renderPodcastShort,
  sanitizeMediaFilename,
  sliceTranscriptToCues,
  writeAssSubtitles,
  type YouTubeLinkDescriptor,
} from './ffmpegClipper.js';
import { writeOpenFilmProjectHtml, writeOpenFilmVtt } from './openfilmProtocol.js';
import {
  generateClipCaptionsWithGemini,
  generateGeminiBroll,
  reviewClipWithGemini,
  scoutPodcastWithGemini,
  scoutYouTubeLinkWithGemini,
} from './podcastAgents.js';
import { uploadVideoToYouTube } from './youtubeApi.js';

const execFileAsync = promisify(execFile);

const TEXT_MODELS = [
  process.env.GEMINI_MODEL || 'gemini-3.5-flash',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
];

function extractYouTubeUrl(text: string): string | null {
  const match = text.match(/https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^\s]+|shorts\/[^\s]+|live\/[^\s]+)|youtu\.be\/[^\s]+)/i);
  return match ? match[0].replace(/[),.;]+$/, '') : null;
}

function getGeminiClient(): GoogleGenAI | null {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({ apiKey: key });
}

export interface ParsedChatIntent {
  action: 'import_and_scout' | 'render_clip' | 'upload_youtube' | 'explain';
  clipIndex?: number; // 1-based
  durationSec?: number;
  layout?: FramingLayout;
  captionTheme?: CaptionTheme;
  captionLanguage?: CaptionLanguageMode;
  includeBroll?: boolean;
  privacyStatus?: 'private';
  autoRenderTop?: boolean;
  focusPrompt?: string;
}

/**
 * Parses a natural-language chat message into a studio intent.
 * SECURITY INVARIANT: uploads are ALWAYS hardcoded to `privacyStatus: 'private'`.
 * Making a video public is only possible via the explicit Approve & Publish gate
 * (`PATCH /api/youtube/videos/:videoId/privacy`).
 */
export async function parseIntentWithGemini(options: {
  message: string;
  hasPodcast: boolean;
  candidateCount: number;
  hasRenderedClip: boolean;
  hasYouTubeUrl: boolean;
}): Promise<ParsedChatIntent> {
  const msg = options.message.toLowerCase();

  const clipNumMatch = msg.match(/\b(?:clip|option|pick|number|#)\s*([1-5])\b/);
  const durMatch = msg.match(/\b([1-5]\d)\s*(?:s|sec|secs|second|seconds)\b/);
  const explicitLayout: FramingLayout | undefined =
    /split|2[- ]?up|two[- ]?speaker/.test(msg)
      ? 'split-2up'
      : /blur|pad/.test(msg)
        ? 'blur-pad'
        : /center|single|solo/.test(msg)
          ? 'center'
          : undefined;
  const explicitTheme: CaptionTheme | undefined =
    /editorial|contrast|white card|ref(?:erence)? style/.test(msg)
      ? 'editorial-contrast'
      : /amber|yellow|gold/.test(msg)
        ? 'amber-bold'
        : /box|dark box/.test(msg)
          ? 'studio-box'
          : /clean white|minimal white/.test(msg)
            ? 'clean-white'
            : undefined;
  const explicitLang: CaptionLanguageMode | undefined =
    /hindi|devanagari/.test(msg) ? 'hi' : /\benglish\b/.test(msg) ? 'en' : undefined;
  const wantsUpload = /\b(?:upload|publish|post to youtube)\b/.test(msg);
  const wantsRender =
    /\b(?:render|cut|clip|make|create|export|generate|switch|change|re-?render|tweak)\b/.test(msg);
  const wantsBroll = /\bb[- ]?roll\b/.test(msg);

  if (options.hasYouTubeUrl) {
    return {
      action: 'import_and_scout',
      autoRenderTop: /\b(?:render|cut|make|create|export|viral clip|best clip|short)\b/.test(msg),
      durationSec: durMatch ? Math.min(MAX_SHORT_SEC, Number(durMatch[1])) : undefined,
      layout: explicitLayout,
      captionTheme: explicitTheme,
      captionLanguage: explicitLang,
      includeBroll: wantsBroll,
      focusPrompt: options.message.replace(/https?:\/\/\S+/g, '').trim() || undefined,
    };
  }

  if (wantsUpload && options.hasRenderedClip) {
    return {
      action: 'upload_youtube',
      privacyStatus: 'private',
    };
  }

  if (
    options.hasPodcast &&
    (wantsRender || clipNumMatch || durMatch || explicitLayout || explicitTheme || explicitLang)
  ) {
    return {
      action: 'render_clip',
      clipIndex: clipNumMatch ? Number(clipNumMatch[1]) : 1,
      durationSec: durMatch ? Math.min(MAX_SHORT_SEC, Number(durMatch[1])) : undefined,
      layout: explicitLayout,
      captionTheme: explicitTheme,
      captionLanguage: explicitLang,
      includeBroll: wantsBroll,
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return { action: options.hasPodcast ? 'render_clip' : 'explain', clipIndex: 1 };
  }

  try {
    const resp = await ai.models.generateContent({
      model: TEXT_MODELS[0],
      contents: [
        {
          text: `User message: "${options.message}"
Context: hasPodcast=${options.hasPodcast}, candidateCount=${options.candidateCount}, hasRenderedClip=${options.hasRenderedClip}.
Classify the user's intent for a podcast-to-Shorts studio. Return ONLY JSON:
{"action":"import_and_scout|render_clip|upload_youtube|explain","clipIndex":1,"durationSec":null,"layout":null,"captionTheme":null,"captionLanguage":null,"autoRenderTop":false}`,
        },
      ],
      config: { responseMimeType: 'application/json', temperature: 0.1 },
    });
    const parsed = JSON.parse((resp.text || '{}').trim()) as ParsedChatIntent;
    return {
      action:
        parsed.action === 'render_clip' ||
        parsed.action === 'upload_youtube' ||
        parsed.action === 'import_and_scout'
          ? parsed.action
          : 'explain',
      clipIndex: parsed.clipIndex || undefined,
      durationSec: parsed.durationSec || undefined,
      layout: explicitLayout || parsed.layout || undefined,
      captionTheme: explicitTheme || parsed.captionTheme || undefined,
      captionLanguage: explicitLang || parsed.captionLanguage || undefined,
      privacyStatus: 'private',
      autoRenderTop: Boolean(parsed.autoRenderTop),
    };
  } catch {
    return { action: 'explain' };
  }
}

/**
 * Extracts a 3-frame contact sheet from an uploaded reference video and asks Gemini Vision
 * to derive a reusable StyleProfile matching our CutCraft themes/layouts.
 */
export async function analyzeReferenceStyleVideo(options: {
  videoPath: string;
  originalFilename: string;
  styleDir: string;
}): Promise<StyleProfile> {
  await fs.mkdir(options.styleDir, { recursive: true });
  const probe = await probeMedia(options.videoPath);
  const dur = Math.max(2, probe.durationSec || 10);
  const step = Math.max(0.8, dur / 4);
  const sheetPath = path.join(options.styleDir, `ref-${Date.now()}-sheet.jpg`);

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      options.videoPath,
      '-vf',
      `fps=1/${step.toFixed(2)},scale=360:-2,tile=3x1`,
      '-frames:v',
      '1',
      sheetPath,
    ],
    { timeout: 45000 }
  );

  const ai = getGeminiClient();
  let profile: StyleProfile = {
    id: `style-${Date.now()}`,
    name: path.basename(options.originalFilename, path.extname(options.originalFilename)).slice(0, 36),
    captionTheme: 'editorial-contrast',
    recommendedLayout: probe.width > probe.height ? 'split-2up' : 'center',
    summary: 'High-contrast dark studio look with clean minimal captions and stark cutaway accents.',
    sourceFilename: options.originalFilename,
  };

  try {
    if (ai) {
      const b64 = (await fs.readFile(sheetPath)).toString('base64');
      for (const model of Array.from(new Set(TEXT_MODELS))) {
        try {
          const resp = await ai.models.generateContent({
            model,
            contents: [
              { inlineData: { mimeType: 'image/jpeg', data: b64 } },
              {
                text: `Analyze this reference video editing style from its 3 frames (${probe.width}x${probe.height}, ${dur.toFixed(1)}s).
Map it to our closest preset:
- captionTheme: "editorial-contrast" (dark moody + minimal white sans / white cutaway cards), "amber-bold" (bold yellow/amber highlight captions), "clean-white" (classic white outlined captions), or "studio-box" (white text inside dark pill box).
- recommendedLayout: "split-2up" (two speakers), "center" (single focused speaker), or "blur-pad" (wide graphics/slides).
Return ONLY valid JSON:
{"name":"short style name","captionTheme":"editorial-contrast","recommendedLayout":"split-2up","summary":"1-2 sentence editing style description"}`,
              },
            ],
            config: { responseMimeType: 'application/json', temperature: 0.25 },
          });
          const data = JSON.parse((resp.text || '{}').trim()) as Partial<StyleProfile>;
          profile = {
            id: profile.id,
            name: String(data.name || profile.name).slice(0, 40),
            captionTheme:
              data.captionTheme === 'amber-bold' ||
              data.captionTheme === 'clean-white' ||
              data.captionTheme === 'studio-box'
                ? data.captionTheme
                : 'editorial-contrast',
            recommendedLayout:
              data.recommendedLayout === 'split-2up' || data.recommendedLayout === 'blur-pad'
                ? data.recommendedLayout
                : 'center',
            summary: String(data.summary || profile.summary),
            sourceFilename: options.originalFilename,
          };
          break;
        } catch {
          // try next model
        }
      }
    }
  } finally {
    await fs.unlink(sheetPath).catch(() => undefined);
  }

  await fs.writeFile(
    path.join(options.styleDir, `${profile.id}.json`),
    JSON.stringify(profile, null, 2),
    'utf8'
  );
  return profile;
}

/**
 * Shared render pipeline helper used by both `/api/clips/render` and `/api/chat`.
 */
export async function renderShortPipeline(options: {
  sourceFilename: string;
  title: string;
  startSec: number;
  endSec: number;
  layout: FramingLayout;
  captionLanguage: CaptionLanguageMode;
  captionTheme: CaptionTheme;
  burnCaptions: boolean;
  includeBroll: boolean;
  brollPrompt?: string;
  customCues?: CaptionCue[];
  rawVideoDir: string;
  brollDir: string;
  exportsDir: string;
  workDir: string;
}): Promise<RenderedShortRecord> {
  let tempSliceToClean: string | null = null;
  try {
    const safeSource = sanitizeMediaFilename(options.sourceFilename);
    const sourcePath = path.join(options.rawVideoDir, safeSource);
    await fs.access(sourcePath);

    const sSec = Math.max(0, Number(options.startSec) || 0);
    const eSec = Math.max(sSec + 4, Math.min(sSec + MAX_SHORT_SEC, Number(options.endSec) || sSec + 36));
    const isYtLink = safeSource.endsWith('.ytlink.json');

    let workingVideoPath = sourcePath;
    let clipInSec = sSec;
    let clipOutSec = eSec;
    let sidecarTranscript: TranscriptSegment[] = [];

    if (isYtLink) {
      const desc = JSON.parse(await fs.readFile(sourcePath, 'utf8')) as YouTubeLinkDescriptor;
      if (desc.transcriptFile) {
        try {
          sidecarTranscript = JSON.parse(
            await fs.readFile(path.join(options.rawVideoDir, desc.transcriptFile), 'utf8')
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
        workDir: options.workDir,
      });
      workingVideoPath = section.sliceVideoPath;
      tempSliceToClean = section.sliceVideoPath;
      clipInSec = section.relativeStartSec;
      clipOutSec = section.relativeEndSec;
    }

    const clipId = `short-${Date.now()}`;
    const mp4Filename = `${clipId}.mp4`;
    const outputVideoPath = path.join(options.exportsDir, mp4Filename);
    const contactSheetName = `${clipId}-sheet.jpg`;
    const contactSheetPath = path.join(options.exportsDir, contactSheetName);
    const assPath = path.join(options.exportsDir, `${clipId}.ass`);
    const vttName = `${clipId}.vtt`;
    const vttPath = path.join(options.exportsDir, vttName);
    const openfilmName = `${clipId}.film.html`;
    const openfilmPath = path.join(options.exportsDir, openfilmName);

    let cues: CaptionCue[] = [];
    if (Array.isArray(options.customCues) && options.customCues.length > 0) {
      cues = options.customCues;
    } else if (options.burnCaptions) {
      if (sidecarTranscript.length > 0 && options.captionLanguage !== 'hi') {
        cues = sliceTranscriptToCues(sidecarTranscript, sSec, eSec);
      }
      // If transcript cues are missing or too sparse (< ~1 cue per 4s), re-transcribe from the audio slice
      const minExpectedCues = Math.max(4, Math.floor((eSec - sSec) / 4));
      if (cues.length < minExpectedCues) {
        const capResult = await generateClipCaptionsWithGemini({
          videoPath: workingVideoPath,
          startSec: clipInSec,
          endSec: clipOutSec,
          languageMode: options.captionLanguage,
          workDir: options.workDir,
        });
        if (capResult.cues.length > cues.length) {
          cues = capResult.cues;
        }
      }
    }

    if (options.burnCaptions && cues.length > 0) {
      await writeAssSubtitles(cues, assPath, options.captionTheme);
      await writeOpenFilmVtt(cues, vttPath);
    }

    let brollVideoPath: string | undefined;
    let brollUrl: string | undefined;
    let brollEngine: RenderedShortRecord['brollEngine'] = 'none';
    if (options.includeBroll && String(options.brollPrompt || '').trim()) {
      const broll = await generateGeminiBroll({
        prompt: String(options.brollPrompt).trim(),
        brollDir: options.brollDir,
        clipId,
      });
      if (broll.brollMp4Path) {
        brollVideoPath = broll.brollMp4Path;
        brollUrl = `/broll/${encodeURIComponent(path.basename(broll.brollMp4Path))}`;
      }
      brollEngine = broll.engine;
    }

    const renderedProbe = await renderPodcastShort({
      inputVideoPath: workingVideoPath,
      outputVideoPath,
      contactSheetPath,
      startSec: clipInSec,
      endSec: clipOutSec,
      layout: options.layout,
      assPath: options.burnCaptions && cues.length > 0 ? assPath : undefined,
      brollVideoPath,
      editorialContrast: options.captionTheme === 'editorial-contrast',
    });

    await writeOpenFilmProjectHtml({
      htmlPath: openfilmPath,
      title: options.title,
      mediaSrc: isYtLink ? `./${mp4Filename}` : `/raw-video/${encodeURIComponent(safeSource)}`,
      mediaFragmentStartSec: isYtLink ? 0 : sSec,
      mediaFragmentEndSec: isYtLink ? renderedProbe.durationSec : eSec,
      layout: options.layout,
      captionTheme: options.captionTheme,
      cues,
      brollSrc: brollUrl,
    });

    const review = await reviewClipWithGemini({
      probe: renderedProbe,
      contactSheetPath,
      candidateTitle: options.title,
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
      layout: options.layout,
      captionTheme: options.captionTheme,
      cues,
      review,
      createdAt: new Date().toISOString(),
    };

    await fs.writeFile(
      path.join(options.exportsDir, `${clipId}-record.json`),
      JSON.stringify(record, null, 2),
      'utf8'
    );
    return record;
  } finally {
    if (tempSliceToClean) {
      await fs.unlink(tempSliceToClean).catch(() => undefined);
    }
  }
}

/**
 * Main OpenFilm-style single-turn Chat Orchestrator (`POST /api/chat`).
 */
export async function runChatTurn(options: {
  message: string;
  sourceFilename?: string;
  selectedCandidateId?: string;
  activeRenderedId?: string;
  activeTheme: CaptionTheme;
  activeLayout: FramingLayout;
  rawVideoDir: string;
  brollDir: string;
  exportsDir: string;
  workDir: string;
  youtubeTokenPath: string;
}): Promise<{
  reply: string;
  steps: ChatActivityStep[];
  podcast?: PodcastSourceFile;
  analysis?: PodcastAnalysis;
  renderedClip?: RenderedShortRecord;
  uploaded?: { videoId: string; url: string; privacyStatus: string };
  activeTheme?: CaptionTheme;
  activeLayout?: FramingLayout;
}> {
  const steps: ChatActivityStep[] = [];
  const ytUrl = extractYouTubeUrl(options.message);

  let currentSource = options.sourceFilename ? sanitizeMediaFilename(options.sourceFilename) : '';
  let podcast: PodcastSourceFile | undefined;
  let analysis: PodcastAnalysis | undefined;

  if (currentSource) {
    try {
      analysis = JSON.parse(
        await fs.readFile(path.join(options.rawVideoDir, `${currentSource}.analysis.json`), 'utf8')
      ) as PodcastAnalysis;
    } catch {
      analysis = undefined;
    }
  }

  const intent = await parseIntentWithGemini({
    message: options.message,
    hasPodcast: Boolean(currentSource),
    candidateCount: analysis?.candidates?.length || 0,
    hasRenderedClip: Boolean(options.activeRenderedId),
    hasYouTubeUrl: Boolean(ytUrl),
  });

  const nextTheme: CaptionTheme = intent.captionTheme || options.activeTheme || 'editorial-contrast';

  // Flow 1: Paste a YouTube podcast URL -> Link (0 MB) + Scout + optional auto-render #1
  if (intent.action === 'import_and_scout' && ytUrl) {
    const t0 = Date.now();
    const desc = await importYouTubePodcastLink(ytUrl, options.rawVideoDir);
    currentSource = desc.filename;
    podcast = {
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
    };
    steps.push({
      label: 'Linked podcast',
      status: 'done',
      detail: `${Math.round(desc.durationSec / 60)}m · 0 MB (${((Date.now() - t0) / 1000).toFixed(1)}s)`,
    });

    const t1 = Date.now();
    analysis = await scoutYouTubeLinkWithGemini({
      descriptor: desc,
      rawVideoDir: options.rawVideoDir,
      workDir: options.workDir,
      focusPrompt: intent.focusPrompt,
    });
    await fs.writeFile(
      path.join(options.rawVideoDir, `${currentSource}.analysis.json`),
      JSON.stringify(analysis, null, 2),
      'utf8'
    );
    steps.push({
      label: 'Scouted viral clips',
      status: 'done',
      detail: `${analysis.candidates.length} picks · ${analysis.modelUsed} (${((Date.now() - t1) / 1000).toFixed(1)}s)`,
    });

    if (intent.autoRenderTop && analysis.candidates[0]) {
      const top = analysis.candidates[0];
      const useLayout = intent.layout || top.recommendedLayout || options.activeLayout;
      const endSec = intent.durationSec
        ? Math.min(top.startSec + intent.durationSec, top.startSec + MAX_SHORT_SEC)
        : top.endSec;
      const t2 = Date.now();
      const renderedClip = await renderShortPipeline({
        sourceFilename: currentSource,
        title: top.title,
        startSec: top.startSec,
        endSec,
        layout: useLayout,
        captionLanguage: intent.captionLanguage || 'auto',
        captionTheme: nextTheme,
        burnCaptions: true,
        includeBroll: Boolean(intent.includeBroll),
        brollPrompt: top.brollPrompt,
        rawVideoDir: options.rawVideoDir,
        brollDir: options.brollDir,
        exportsDir: options.exportsDir,
        workDir: options.workDir,
      });
      steps.push({
        label: 'Rendered #1 Short',
        status: 'done',
        detail: `${renderedClip.review.specs.durationSec.toFixed(1)}s · QA ${renderedClip.review.overallScore}/100 (${((Date.now() - t2) / 1000).toFixed(1)}s)`,
      });

      return {
        reply: `Linked "${desc.title}", found ${analysis.candidates.length} viral moments (skipping the intro trailer), and rendered clip #1 in ${nextTheme} style. Pick any other clip below or ask for edits like "make it 35s" or "upload as private".`,
        steps,
        podcast,
        analysis,
        renderedClip,
        activeTheme: nextTheme,
        activeLayout: useLayout,
      };
    }

    return {
      reply: `Linked "${desc.title}" and found ${analysis.candidates.length} viral moments across the episode. Click any card below to cut and render it in ${nextTheme} style.`,
      steps,
      podcast,
      analysis,
      activeTheme: nextTheme,
    };
  }

  // Flow 2: Upload active rendered Short to YouTube (ALWAYS private — publish only via Approve & Publish button)
  if (intent.action === 'upload_youtube' && options.activeRenderedId) {
    const cleanId = options.activeRenderedId.replace(/[^a-zA-Z0-9_-]/g, '');
    const recordPath = path.join(options.exportsDir, `${cleanId}-record.json`);
    const record = JSON.parse(await fs.readFile(recordPath, 'utf8')) as RenderedShortRecord;
    const uploaded = await uploadVideoToYouTube({
      tokenPath: options.youtubeTokenPath,
      videoFilePath: path.join(options.exportsDir, record.mp4Filename),
      title: record.review.youtubeTitle,
      description: record.review.youtubeDescription,
      tags: record.review.youtubeTags,
      privacyStatus: 'private',
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: record.brollEngine !== 'none',
    });
    const updatedRecord: RenderedShortRecord = {
      ...record,
      uploadedVideoId: uploaded.videoId,
      uploadedUrl: uploaded.url,
      uploadedPrivacy: 'private',
    };
    await fs.writeFile(recordPath, JSON.stringify(updatedRecord, null, 2), 'utf8');
    steps.push({
      label: 'Uploaded to YouTube (private)',
      status: 'done',
      detail: `private · ${uploaded.videoId}`,
    });
    return {
      reply: `Uploaded "${uploaded.title}" to YouTube as PRIVATE for safety: ${uploaded.url}\nUse the "Approve & Publish" button in the preview bar to make it public.`,
      steps,
      renderedClip: updatedRecord,
      uploaded,
    };
  }

  // Flow 3: Render / re-render a clip from the active podcast
  if (intent.action === 'render_clip' && currentSource) {
    if (!analysis || !analysis.candidates?.length) {
      const sourcePath = path.join(options.rawVideoDir, currentSource);
      if (currentSource.endsWith('.ytlink.json')) {
        const desc = JSON.parse(await fs.readFile(sourcePath, 'utf8')) as YouTubeLinkDescriptor;
        analysis = await scoutYouTubeLinkWithGemini({
          descriptor: desc,
          rawVideoDir: options.rawVideoDir,
          workDir: options.workDir,
        });
      } else {
        analysis = await scoutPodcastWithGemini({
          videoPath: sourcePath,
          sourceFilename: currentSource,
          workDir: options.workDir,
        });
      }
      await fs.writeFile(
        path.join(options.rawVideoDir, `${currentSource}.analysis.json`),
        JSON.stringify(analysis, null, 2),
        'utf8'
      );
      steps.push({
        label: 'Scouted viral clips',
        status: 'done',
        detail: `${analysis.candidates.length} picks`,
      });
    }

    const byId = options.selectedCandidateId
      ? analysis.candidates.find((c) => c.id === options.selectedCandidateId)
      : undefined;
    const byIdx =
      intent.clipIndex && intent.clipIndex >= 1
        ? analysis.candidates[intent.clipIndex - 1]
        : undefined;
    const chosen: ClipCandidate = byIdx || byId || analysis.candidates[0];

    const useLayout: FramingLayout = intent.layout || chosen.recommendedLayout || options.activeLayout;
    const endSec = intent.durationSec
      ? Math.min(chosen.startSec + intent.durationSec, chosen.startSec + MAX_SHORT_SEC)
      : chosen.endSec;

    const t0 = Date.now();
    const renderedClip = await renderShortPipeline({
      sourceFilename: currentSource,
      title: chosen.title,
      startSec: chosen.startSec,
      endSec,
      layout: useLayout,
      captionLanguage: intent.captionLanguage || 'auto',
      captionTheme: nextTheme,
      burnCaptions: true,
      includeBroll: Boolean(intent.includeBroll),
      brollPrompt: chosen.brollPrompt,
      rawVideoDir: options.rawVideoDir,
      brollDir: options.brollDir,
      exportsDir: options.exportsDir,
      workDir: options.workDir,
    });
    steps.push({
      label: 'Rendered Short',
      status: 'done',
      detail: `${renderedClip.review.specs.durationSec.toFixed(1)}s · ${useLayout} · ${nextTheme} (${((Date.now() - t0) / 1000).toFixed(1)}s)`,
    });

    return {
      reply: `Ready: "${renderedClip.review.youtubeTitle}" (${renderedClip.review.specs.durationSec.toFixed(1)}s, QA ${renderedClip.review.overallScore}/100). Say "make it 35s", "switch to center crop", "use amber captions", or "upload as private".`,
      steps,
      analysis,
      renderedClip,
      activeTheme: nextTheme,
      activeLayout: useLayout,
    };
  }

  return {
    reply: currentSource
      ? `Active podcast is ready. Say "cut clip 1", "make it 35s in editorial contrast style", "upload as private", or paste a new YouTube podcast link.`
      : `Paste a YouTube podcast link or attach a video below, optionally attach a reference editing-style video, and tell me what clip you want.`,
    steps,
    analysis,
    activeTheme: nextTheme,
  };
}
