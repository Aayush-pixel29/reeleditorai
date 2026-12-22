import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI, createPartFromUri } from '@google/genai';
import {
  MAX_SHORT_SEC,
  type CaptionCue,
  type CaptionLanguageMode,
  type ClipCandidate,
  type ClipQaReview,
  type PodcastAnalysis,
  type TranscriptSegment,
} from '../src/types/studio.js';
import {
  animateImageToBrollMp4,
  downloadYouTubeLowBitrateAudio,
  extractAudioProxy,
  extractAudioSlice,
  probeMedia,
  type MediaProbeInfo,
  type YouTubeLinkDescriptor,
} from './ffmpegClipper.js';

const TEXT_MODELS = [
  process.env.GEMINI_MODEL || 'gemini-3.5-flash',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
];

const IMAGE_MODELS = [
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image',
  'gemini-2.5-flash-image',
];

function requireGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw Object.assign(
      new Error('GEMINI_API_KEY is required in .env (0-token fake mode has been removed).'),
      { status: 503, code: 'NO_GEMINI_KEY' }
    );
  }
  return new GoogleGenAI({ apiKey });
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

async function callGeminiJson<T>(options: {
  systemInstruction: string;
  contents: unknown[];
  temperature?: number;
}): Promise<{ data: T; modelUsed: string }> {
  const ai = requireGeminiClient();
  const models = Array.from(new Set(TEXT_MODELS));
  let lastError: unknown = null;

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const resp = await ai.models.generateContent({
          model,
          contents: options.contents as never,
          config: {
            systemInstruction: options.systemInstruction,
            responseMimeType: 'application/json',
            temperature: options.temperature ?? 0.4,
          },
        });
        const cleaned = stripJsonFences(resp.text || '{}');
        const parsed = JSON.parse(cleaned) as T;
        return { data: parsed, modelUsed: model };
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[Gemini] ${model} attempt ${attempt + 1} failed: ${msg.slice(0, 140)}`);
        if (msg.includes('404') || msg.includes('NOT_FOUND')) break;
        if (
          (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('429')) &&
          attempt === 0
        ) {
          await new Promise((r) => setTimeout(r, 1100));
          continue;
        }
        break;
      }
    }
  }

  const msg = lastError instanceof Error ? lastError.message : String(lastError || 'Gemini request failed');
  throw new Error(`Gemini multi-agent call failed: ${msg}`);
}

function normalizeCandidates(
  rawCandidates: ClipCandidate[] | undefined,
  durationSec: number
): ClipCandidate[] {
  return (rawCandidates || []).map((c, idx) => {
    const s = Math.max(0, Math.min(durationSec - 4, Number(c.startSec) || 0));
    const rawEnd = Number(c.endSec) || Math.min(durationSec, s + 38);
    // Enforce crisp Shorts window using shared MAX_SHORT_SEC
    const clampedEnd = Math.min(s + MAX_SHORT_SEC, rawEnd);
    const e = Math.max(s + 4, Math.min(durationSec, clampedEnd));
    const layout =
      c.recommendedLayout === 'split-2up' || c.recommendedLayout === 'blur-pad'
        ? c.recommendedLayout
        : 'center';
    return {
      id: c.id || `clip-${idx + 1}`,
      rank: idx + 1,
      title: String(c.title || `Clip ${idx + 1} #Shorts`),
      hook: String(c.hook || ''),
      startSec: Number(s.toFixed(1)),
      endSec: Number(e.toFixed(1)),
      viralScore: Math.min(99, Math.max(50, Number(c.viralScore) || 85)),
      whyItWorks: String(c.whyItWorks || ''),
      recommendedLayout: layout,
      brollPrompt: String(
        c.brollPrompt || 'cinematic studio microphone and moody warm rim light, vertical 9:16'
      ),
      youtubeTags: Array.isArray(c.youtubeTags)
        ? c.youtubeTags.map(String)
        : ['Shorts', 'Podcast'],
    } satisfies ClipCandidate;
  });
}

/**
 * AGENT 1A: Fast 2-Hour Linked YouTube Podcast Scout (OpenFilm Transcript-First Mode)
 * Analyzes an entire 2+ hour YouTube podcast in ~5–8 seconds using its word-timed
 * sidecar transcript (0 MB video download!), with low-bitrate audio fallback if uncaptioned.
 */
export async function scoutYouTubeLinkWithGemini(options: {
  descriptor: YouTubeLinkDescriptor;
  rawVideoDir: string;
  workDir: string;
  focusPrompt?: string;
}): Promise<PodcastAnalysis> {
  const { descriptor } = options;
  const totalDur = Math.max(15, Math.round(descriptor.durationSec || 3600));
  const minClip = totalDur >= 60 ? 30 : 12;
  const maxClip = Math.min(58, totalDur);
  const isWide = descriptor.width >= descriptor.height;

  let sidecarSegments: TranscriptSegment[] = [];
  if (descriptor.transcriptFile) {
    try {
      const raw = await fs.readFile(
        path.join(options.rawVideoDir, descriptor.transcriptFile),
        'utf8'
      );
      sidecarSegments = JSON.parse(raw) as TranscriptSegment[];
    } catch {
      sidecarSegments = [];
    }
  }

  // Fallback if YouTube video has zero captions at all: pull low-bitrate audio stream and run audio scout
  if (sidecarSegments.length === 0) {
    await fs.mkdir(options.workDir, { recursive: true });
    const tempAudio = path.join(options.workDir, `yt-audio-${descriptor.youtubeId}-${Date.now()}.m4a`);
    try {
      await downloadYouTubeLowBitrateAudio(descriptor.youtubeUrl, tempAudio);
      return await scoutPodcastWithGemini({
        videoPath: tempAudio,
        sourceFilename: descriptor.filename,
        workDir: options.workDir,
        focusPrompt: options.focusPrompt,
        overrideDimensions: { width: descriptor.width, height: descriptor.height },
      });
    } finally {
      await fs.unlink(tempAudio).catch(() => undefined);
    }
  }

  // For long episodes (>10 min), skip cold-open trailer montage (first 180s) & outro (last 120s)
  const skipIntroSec = totalDur > 600 ? 180 : 0;
  const skipOutroCutoff = totalDur > 600 ? totalDur - 120 : totalDur;
  const bodySegments = sidecarSegments.filter(
    (seg) => seg.startSec >= skipIntroSec && seg.endSec <= skipOutroCutoff
  );
  const effectiveSegments = bodySegments.length >= 15 ? bodySegments : sidecarSegments;

  // Format full 2+ hour timestamped transcript compactly (~25k-35k tokens for 2.5 hours — well inside Gemini 1M context)
  const formattedTranscript = effectiveSegments
    .map((seg) => `[${seg.startSec.toFixed(1)}s - ${seg.endSec.toFixed(1)}s] ${seg.text}`)
    .join('\n')
    .slice(0, 320_000);

  const systemInstruction = `You are the Manager & Podcast Scout Agent for a YouTube Shorts clipping studio.
You are analyzing the complete timestamped transcript of "${descriptor.title}" by ${descriptor.channelTitle} (total duration: ${totalDur} seconds; video dimensions: ${descriptor.width}x${descriptor.height}).
1. Summarize the episode in 2 sentences and identify the primary spoken language (e.g. Hindi, Hinglish, English) and approximate speaker count.
2. Select the TOP 5 highest-retention YouTube Shorts moments (${minClip} to ${maxClip} seconds each) spread across the REAL conversation.
   - STRICTLY IGNORE opening trailers, cold-open montage teasers, sponsor reads, intro music, and outro plug sections.
   - Do NOT cluster picks in the first 5 minutes — pull insights from different chapters across the full ${Math.round(totalDur / 60)}-minute episode.
   - Pick moments with an immediate 2-second hook, counter-intuitive insight, emotional turning point, story, or framework.
   - Start and end timestamps (in seconds) MUST align accurately with the [startSec - endSec] markers in the transcript and stay strictly between ${minClip}s and ${maxClip}s long.
   - Choose recommendedLayout: "${isWide ? 'split-2up' : 'center'}" for two-speaker back-and-forth dialogue on wide 16:9 video, "center" for a solo focused monologue, or "blur-pad" when wide visual context matters.
   - Write a vivid visual brollPrompt (in English, no text inside image) for a 4-second vertical 9:16 AI cutaway.

Return ONLY valid JSON matching:
{
  "episodeSummary": "2-sentence summary",
  "detectedLanguage": "Hindi | Hinglish | English",
  "speakersCount": 2,
  "candidates": [
    {
      "id": "clip-1",
      "rank": 1,
      "title": "punchy YouTube Short title #Shorts",
      "hook": "the opening hook line",
      "startSec": 420.0,
      "endSec": 465.0,
      "viralScore": 95,
      "whyItWorks": "specific retention reason",
      "recommendedLayout": "split-2up",
      "brollPrompt": "cinematic vertical 9:16 visual illustrating the topic, moody studio lighting, no text",
      "youtubeTags": ["Shorts", "Podcast"]
    }
  ]
}`;

  const userPrompt = options.focusPrompt?.trim()
    ? `Creator focus note: ${options.focusPrompt.trim()}\n\nFull Timestamped Episode Transcript:\n${formattedTranscript}`
    : `Find the 5 strongest 30-58s viral YouTube Shorts across this entire podcast episode.\n\nFull Timestamped Episode Transcript:\n${formattedTranscript}`;

  const { data, modelUsed } = await callGeminiJson<{
    episodeSummary?: string;
    detectedLanguage?: string;
    speakersCount?: number;
    candidates?: ClipCandidate[];
  }>({
    systemInstruction,
    contents: [{ text: userPrompt }],
    temperature: 0.35,
  });

  return {
    sourceFilename: descriptor.filename,
    durationSec: totalDur,
    episodeSummary: String(data.episodeSummary || `${descriptor.title} analyzed by Gemini.`),
    detectedLanguage: String(data.detectedLanguage || 'Auto'),
    speakersCount: Math.max(1, Number(data.speakersCount) || 2),
    modelUsed,
    analyzedAt: new Date().toISOString(),
    // Keep top 120 transcript preview segments in the JSON response so payload stays light
    transcript: sidecarSegments.slice(0, 120),
    candidates: normalizeCandidates(data.candidates, totalDur),
  };
}

/**
 * AGENT 1B: Local Media Multimodal Audio Scout
 * Listens to a local uploaded podcast file via compact 20kbps mono 16kHz MP3 proxy.
 */
export async function scoutPodcastWithGemini(options: {
  videoPath: string;
  sourceFilename: string;
  workDir: string;
  focusPrompt?: string;
  overrideDimensions?: { width: number; height: number };
}): Promise<PodcastAnalysis> {
  const ai = requireGeminiClient();
  await fs.mkdir(options.workDir, { recursive: true });
  const probe = await probeMedia(options.videoPath);
  if (!probe.hasAudio) {
    throw new Error('Selected video has no audio track to analyze.');
  }

  const width = options.overrideDimensions?.width || probe.width;
  const height = options.overrideDimensions?.height || probe.height;

  const proxyMp3 = path.join(options.workDir, `proxy-${Date.now()}.mp3`);
  await extractAudioProxy(options.videoPath, proxyMp3);
  const proxyStat = await fs.stat(proxyMp3);

  let audioPart: unknown;
  let uploadedFileName: string | null = null;

  try {
    if (proxyStat.size <= 14 * 1024 * 1024) {
      const b64 = (await fs.readFile(proxyMp3)).toString('base64');
      audioPart = { inlineData: { mimeType: 'audio/mp3', data: b64 } };
    } else {
      const uploaded = await ai.files.upload({
        file: proxyMp3,
        config: { mimeType: 'audio/mp3' },
      });
      uploadedFileName = uploaded.name || null;
      audioPart = createPartFromUri(uploaded.uri || '', uploaded.mimeType || 'audio/mp3');
    }

    const totalDur = Math.max(10, Math.round(probe.durationSec));
    const minClip = totalDur >= 45 ? 25 : Math.max(8, Math.floor(totalDur * 0.45));
    const maxClip = Math.min(60, totalDur);
    const isWide = width > height;

    const systemInstruction = `You are the Manager & Podcast Scout Agent for a YouTube Shorts clipping studio.
Listen carefully to the full podcast/video audio (total duration: ${totalDur} seconds; video dimensions: ${width}x${height}).
1. Summarize the episode and identify the spoken language (e.g. Hindi, Hinglish, English) and approximate speaker count.
2. Produce a clean timestamped transcript covering the key spoken segments across the episode.
3. Select the TOP ${totalDur >= 75 ? '3 to 5' : '1 to 3'} highest-retention YouTube Shorts moments (${minClip} to ${maxClip} seconds each).
   - Pick moments with an immediate 2-second hook, strong insight, debate, story twist, or emotional punchline.
   - Start and end timestamps MUST snap cleanly to natural sentence boundaries within [0, ${totalDur}].
   - Choose recommendedLayout: "${isWide ? 'split-2up' : 'center'}" when two speakers converse on a wide shot, "center" for a single centered speaker, or "blur-pad" when full wide slides/context matter.
   - Write a vivid visual brollPrompt (in English, no text inside image) for a 4-second AI B-roll cutaway illustrating what the speaker describes.

Return ONLY valid JSON matching:
{
  "episodeSummary": "2-sentence summary",
  "detectedLanguage": "Hindi | Hinglish | English",
  "speakersCount": 2,
  "transcript": [
    { "startSec": 0.0, "endSec": 8.4, "speaker": "Speaker 1", "text": "exact spoken line" }
  ],
  "candidates": [
    {
      "id": "clip-1",
      "rank": 1,
      "title": "punchy YouTube Short title #Shorts",
      "hook": "the opening hook line",
      "startSec": 12.0,
      "endSec": 48.5,
      "viralScore": 94,
      "whyItWorks": "specific retention reason",
      "recommendedLayout": "center",
      "brollPrompt": "cinematic vertical 9:16 visual illustrating the topic, moody studio lighting, no text",
      "youtubeTags": ["Shorts", "Podcast", "HindiPodcast"]
    }
  ]
}`;

    const userPrompt = options.focusPrompt?.trim()
      ? `Creator focus note: ${options.focusPrompt.trim()}. Find the strongest viral Shorts clips from this recording.`
      : 'Analyze this podcast recording and extract the highest-retention YouTube Shorts clips.';

    const { data, modelUsed } = await callGeminiJson<{
      episodeSummary?: string;
      detectedLanguage?: string;
      speakersCount?: number;
      transcript?: PodcastAnalysis['transcript'];
      candidates?: ClipCandidate[];
    }>({
      systemInstruction,
      contents: [audioPart, { text: userPrompt }],
      temperature: 0.35,
    });

    return {
      sourceFilename: options.sourceFilename,
      durationSec: probe.durationSec,
      episodeSummary: String(data.episodeSummary || 'Podcast analyzed by Gemini.'),
      detectedLanguage: String(data.detectedLanguage || 'Auto'),
      speakersCount: Math.max(1, Number(data.speakersCount) || 1),
      modelUsed,
      analyzedAt: new Date().toISOString(),
      transcript: Array.isArray(data.transcript) ? data.transcript : [],
      candidates: normalizeCandidates(data.candidates, probe.durationSec),
    };
  } finally {
    await fs.unlink(proxyMp3).catch(() => undefined);
    if (uploadedFileName) {
      await ai.files.delete({ name: uploadedFileName }).catch(() => undefined);
    }
  }
}

/**
 * AGENT 2: Clip Editor & Kinetic Caption Agent
 * Listens to the exact cut audio slice and emits tightly synced 2–5 word caption cues.
 */
export async function generateClipCaptionsWithGemini(options: {
  videoPath: string;
  startSec: number;
  endSec: number;
  languageMode: CaptionLanguageMode;
  workDir: string;
}): Promise<{ cues: CaptionCue[]; modelUsed: string }> {
  await fs.mkdir(options.workDir, { recursive: true });
  const sliceMp3 = path.join(options.workDir, `slice-${Date.now()}.mp3`);
  await extractAudioSlice(options.videoPath, options.startSec, options.endSec, sliceMp3);

  try {
    const b64 = (await fs.readFile(sliceMp3)).toString('base64');
    const clipDur = Math.max(3, options.endSec - options.startSec);
    const langDirective =
      options.languageMode === 'hi'
        ? 'Write every caption cue in natural Hindi (Devanagari script).'
        : options.languageMode === 'en'
          ? 'Write every caption cue in punchy English.'
          : 'Write every caption cue in the exact language spoken (use Devanagari for Hindi, Latin for English words in Hinglish if natural).';

    const systemInstruction = `You are the Kinetic Caption Timing Agent for a YouTube Shorts editor.
Listen to this ${clipDur.toFixed(1)}-second clip audio (timestamps start at 0.0 and end at ${clipDur.toFixed(1)}).
Break the speech into fast, high-retention 2 to 5 word caption cues synced accurately to the speaker's voice.
${langDirective}
Return ONLY valid JSON:
{
  "cues": [
    { "start": 0.1, "end": 1.6, "text": "2-5 punchy words" }
  ]
}`;

    const { data, modelUsed } = await callGeminiJson<{ cues?: CaptionCue[] }>({
      systemInstruction,
      contents: [
        { inlineData: { mimeType: 'audio/mp3', data: b64 } },
        { text: 'Transcribe and time kinetic short-form captions for this clip.' },
      ],
      temperature: 0.2,
    });

    const cues = (data.cues || [])
      .map((c) => ({
        start: Math.max(0, Math.min(clipDur - 0.2, Number(c.start) || 0)),
        end: Math.max(0.3, Math.min(clipDur, Number(c.end) || 0)),
        text: String(c.text || '').trim(),
      }))
      .filter((c) => c.text.length > 0 && c.end > c.start);

    return { cues, modelUsed };
  } finally {
    await fs.unlink(sliceMp3).catch(() => undefined);
  }
}

/**
 * AGENT 3: Gemini Video / B-Roll Cutaway Agent
 */
export async function generateGeminiBroll(options: {
  prompt: string;
  brollDir: string;
  clipId: string;
}): Promise<{
  brollMp4Path?: string;
  engine: 'gemini-veo' | 'gemini-image-motion' | 'none';
  note?: string;
}> {
  const ai = requireGeminiClient();
  await fs.mkdir(options.brollDir, { recursive: true });
  const stamp = Date.now();
  const outMp4 = path.join(options.brollDir, `broll-${options.clipId}-${stamp}.mp4`);

  try {
    let op = await ai.models.generateVideos({
      model: 'veo-2.0-generate-001',
      source: {
        prompt: `${options.prompt}. Vertical 9:16 cinematography, smooth camera motion, no text.`,
      },
      config: {
        aspectRatio: '9:16',
        numberOfVideos: 1,
      },
    });
    const deadline = Date.now() + 120_000;
    while (!op.done && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 5000));
      op = await ai.operations.getVideosOperation({ operation: op });
    }
    const videoUri = op.response?.generatedVideos?.[0]?.video?.uri;
    if (videoUri) {
      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      const sep = videoUri.includes('?') ? '&' : '?';
      const resp = await fetch(`${videoUri}${sep}key=${encodeURIComponent(apiKey)}`);
      if (resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.length > 20_000) {
          await fs.writeFile(outMp4, buf);
          return { brollMp4Path: outMp4, engine: 'gemini-veo' };
        }
      }
    }
  } catch {
    // Key does not have Veo allowlist/billing -> proceed to Gemini native image + motion
  }

  let lastErr: unknown = null;
  for (const imgModel of IMAGE_MODELS) {
    try {
      const resp = await ai.models.generateContent({
        model: imgModel,
        contents: `Create a vertical 9:16 cinematic podcast B-roll illustration (no words, no letters, no watermarks): ${options.prompt}`,
        config: {
          responseModalities: ['IMAGE', 'TEXT'],
        },
      });
      const parts = resp.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p) => p.inlineData?.data);
      if (imgPart?.inlineData?.data) {
        const pngPath = path.join(options.brollDir, `broll-${options.clipId}-${stamp}.png`);
        await fs.writeFile(pngPath, Buffer.from(imgPart.inlineData.data, 'base64'));
        await animateImageToBrollMp4(pngPath, outMp4, 4);
        await fs.unlink(pngPath).catch(() => undefined);
        return { brollMp4Path: outMp4, engine: 'gemini-image-motion' };
      }
    } catch (err) {
      lastErr = err;
    }
  }

  const errMsg = lastErr instanceof Error ? lastErr.message : String(lastErr || '');
  if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('limit: 0')) {
    return {
      engine: 'none',
      note: 'Veo & Gemini Image models have limit: 0 on AI Studio Free Tier (enable billing for AI B-roll cutaways); rendered podcast Short cleanly without cutaway.',
    };
  }

  return {
    engine: 'none',
    note: `B-roll skipped (${errMsg.slice(0, 140)})`,
  };
}

/**
 * AGENT 4: Multimodal QA Reviewer & YouTube SEO Agent
 */
export async function reviewClipWithGemini(options: {
  probe: MediaProbeInfo;
  contactSheetPath: string;
  candidateTitle: string;
  cues: CaptionCue[];
}): Promise<ClipQaReview> {
  const hardPass =
    options.probe.width === 1080 &&
    options.probe.height === 1920 &&
    options.probe.hasAudio &&
    options.probe.durationSec >= 5 &&
    options.probe.sizeBytes > 40_000;

  const contents: unknown[] = [];
  try {
    const imgB64 = (await fs.readFile(options.contactSheetPath)).toString('base64');
    contents.push({ inlineData: { mimeType: 'image/jpeg', data: imgB64 } });
  } catch {
    // proceed with transcript + probe if contact sheet missing
  }

  const transcriptSample = options.cues.map((c) => c.text).join(' ').slice(0, 900);
  contents.push({
    text: `Draft title: ${options.candidateTitle}
Rendered specs: ${options.probe.width}x${options.probe.height}, ${options.probe.durationSec.toFixed(1)}s, audio=${options.probe.hasAudio}
Spoken captions: ${transcriptSample}`,
  });

  const systemInstruction = `You are the QA Reviewer & YouTube Shorts SEO Agent.
Inspect the 3-frame contact sheet of the rendered 9:16 podcast Short and its spoken transcript.
Score hook strength, 9:16 visual framing, and caption clarity (0-10 each, overallScore 0-100), give a 1-sentence verdict, and write an optimized YouTube Shorts title (ending with #Shorts, max 95 chars), description, and 5-8 tags.
Return ONLY valid JSON:
{
  "overallScore": 91,
  "hookScore": 9,
  "framingScore": 9,
  "captionScore": 9,
  "verdict": "Crisp 9:16 framing with legible captions and strong opening hook",
  "youtubeTitle": "string #Shorts",
  "youtubeDescription": "string",
  "youtubeTags": ["Shorts", "Podcast"]
}`;

  const { data, modelUsed } = await callGeminiJson<{
    overallScore?: number;
    hookScore?: number;
    framingScore?: number;
    captionScore?: number;
    verdict?: string;
    youtubeTitle?: string;
    youtubeDescription?: string;
    youtubeTags?: string[];
  }>({
    systemInstruction,
    contents,
    temperature: 0.3,
  });

  const requireNum = (val: unknown, name: string, min: number, max: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < min || n > max) {
      throw new Error(`Gemini QA omitted valid numeric "${name}" score (received: ${String(val)}).`);
    }
    return n;
  };

  const overallScore = requireNum(data.overallScore, 'overallScore', 0, 100);
  const hookScore = requireNum(data.hookScore, 'hookScore', 0, 10);
  const framingScore = requireNum(data.framingScore, 'framingScore', 0, 10);
  const captionScore = requireNum(data.captionScore, 'captionScore', 0, 10);

  if (!data.verdict || !String(data.verdict).trim()) {
    throw new Error('Gemini QA omitted a verdict string.');
  }

  return {
    passed: hardPass,
    overallScore,
    hookScore,
    framingScore,
    captionScore,
    verdict: hardPass
      ? String(data.verdict).trim()
      : `Failed technical delivery check (${options.probe.width}x${options.probe.height}, ${options.probe.durationSec.toFixed(1)}s, audio=${options.probe.hasAudio}).`,
    youtubeTitle: String(data.youtubeTitle || options.candidateTitle).slice(0, 100),
    youtubeDescription: String(data.youtubeDescription || transcriptSample),
    youtubeTags: Array.isArray(data.youtubeTags)
      ? data.youtubeTags.map(String)
      : ['Shorts', 'Podcast'],
    modelUsed,
    specs: options.probe,
  };
}
