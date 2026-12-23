import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  TimelineSchema,
  type AspectRatio,
  type Scene,
  type StyleTokens,
  type TimedWord,
  type Timeline,
} from '../src/types/timeline.js';
import { probeMedia } from './ffmpegClipper.js';
import { getConfiguredModels, getGeminiClient, runWithGeminiBackoff } from './geminiConfig.js';

const execFileAsync = promisify(execFile);

export interface StoryBeat {
  label: string;
  headline: string;
  narration: string;
  visualPrompt?: string;
}

export interface PipelineStageReport {
  stage: 'writer' | 'fact-policy' | 'voice' | 'visuals' | 'editor' | 'reviewer';
  status: 'ok' | 'warn' | 'skipped';
  detail: string;
}

const DEFAULT_VOICES = {
  en: 'en-US-AndrewNeural',
  hi: 'hi-IN-MadhurNeural',
};

function stripFences(raw: string): string {
  const t = raw.trim();
  const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return m ? m[1].trim() : t;
}

/**
 * STAGE 1: Writer
 * Generates a crisp 4-beat animated story script using configured Gemini models
 * with exponential backoff; falls back cleanly to a structured local draft on 503/429.
 */
async function draftStoryBeats(
  prompt: string,
  language: 'en' | 'hi'
): Promise<{ title: string; beats: StoryBeat[]; engine: 'gemini' | 'local-tools' }> {
  const ai = getGeminiClient();
  if (ai) {
    const langRule =
      language === 'hi'
        ? 'Write narration in natural spoken Hindi (Devanagari). Headlines can be short 2-3 word Hinglish or Hindi.'
        : 'Write narration in crisp, punchy spoken English. Headlines 2-3 words max.';

    try {
      const { result: parsed } = await runWithGeminiBackoff(
        async (model) => {
          const resp = await ai.models.generateContent({
            model,
            contents: [
              {
                text: `Turn this idea into a 20-30 second animated editorial story Short (4 beats total: Hook, Shift, Insight, Takeaway).
Idea: "${prompt}"
${langRule}
Return ONLY valid JSON:
{
  "title": "short punchy title #Shorts",
  "beats": [
    { "label": "hook", "headline": "2-3 WORDS", "narration": "1 short spoken sentence.", "visualPrompt": "minimal editorial illustration, no text" },
    { "label": "shift", "headline": "2-3 WORDS", "narration": "1 short spoken sentence.", "visualPrompt": "minimal editorial illustration, no text" },
    { "label": "insight", "headline": "2-3 WORDS", "narration": "1 short spoken sentence.", "visualPrompt": "minimal editorial illustration, no text" },
    { "label": "takeaway", "headline": "2-3 WORDS", "narration": "1 short spoken sentence.", "visualPrompt": "minimal editorial illustration, no text" }
  ]
}`,
              },
            ],
            config: { responseMimeType: 'application/json', temperature: 0.45 },
          });
          return JSON.parse(stripFences(resp.text || '{}')) as {
            title?: string;
            beats?: StoryBeat[];
          };
        },
        { models: getConfiguredModels().all, maxBackoffAttempts: 2 }
      );

      if (Array.isArray(parsed.beats) && parsed.beats.length >= 3) {
        return {
          title: String(parsed.title || prompt.slice(0, 48)).slice(0, 90),
          beats: parsed.beats.slice(0, 4).map((b, i) => ({
            label: String(b.label || `beat-${i + 1}`),
            headline: String(b.headline || 'KEY IDEA').slice(0, 26),
            narration: String(b.narration || '').trim(),
            visualPrompt: b.visualPrompt ? String(b.visualPrompt).slice(0, 180) : undefined,
          })),
          engine: 'gemini',
        };
      }
    } catch {
      // fall through cleanly to deterministic local draft
    }
  }

  const clean = prompt.trim().slice(0, 180);
  const words = clean.split(/\s+/).filter(Boolean);
  const hero = words.slice(0, 3).join(' ').toUpperCase() || 'BIG IDEA';
  if (language === 'hi') {
    return {
      title: `${clean.slice(0, 45)} #Shorts`,
      engine: 'local-tools',
      beats: [
        { label: 'hook', headline: hero.slice(0, 20), narration: `${clean}.` },
        { label: 'shift', headline: 'असल सच', narration: 'ज्यादातर लोग यहीं पर सबसे बड़ी गलती करते हैं।' },
        { label: 'insight', headline: 'नया तरीका', narration: 'फोकस और क्लेरिटी से नतीजे दस गुना बेहतर होते हैं।' },
        { label: 'takeaway', headline: 'आज से शुरू', narration: 'एक छोटा कदम आज ही उठाइए और फर्क देखिए।' },
      ],
    };
  }
  return {
    title: `${clean.slice(0, 45)} #Shorts`,
    engine: 'local-tools',
    beats: [
      { label: 'hook', headline: hero.slice(0, 20), narration: `Here is the truth about ${clean}.` },
      { label: 'shift', headline: 'THE MISTAKE', narration: 'Most people stay busy instead of building real leverage.' },
      { label: 'insight', headline: 'CORE SHIFT', narration: 'When you simplify your system, results compound fast.' },
      { label: 'takeaway', headline: 'START NOW', narration: 'Pick one focused move today and stick with it.' },
    ],
  };
}

/**
 * STAGE 2: Fact / Policy Check
 * Screens for risky medical/financial guarantee phrasing, copyright watermarks,
 * and overly repetitive phrasing before rendering.
 */
function runFactPolicyCheck(beats: StoryBeat[]): { status: 'ok' | 'warn'; notes: string[] } {
  const notes: string[] = [];
  const full = beats.map((b) => `${b.headline} ${b.narration}`).join(' ').toLowerCase();

  if (/\b(guaranteed|100% cure|get rich quick|risk-free money)\b/.test(full)) {
    notes.push('Detected strong guarantee claim — consider softening wording for YouTube policy.');
  }
  if (/@p4van\.visuals|spotify/.test(full)) {
    notes.push('Remove third-party handles or Spotify references.');
  }
  const uniqueHeadlines = new Set(beats.map((b) => b.headline.trim().toLowerCase()));
  if (uniqueHeadlines.size < beats.length) {
    notes.push('Repeated beat headlines detected — vary wording to avoid templated content.');
  }

  return {
    status: notes.length > 0 ? 'warn' : 'ok',
    notes,
  };
}

/**
 * STAGE 3: Voice Synthesis (`edge-tts` primary, local `kokoro` fallback if installed).
 */
async function synthesizeVoice(
  text: string,
  outMp3Path: string,
  voice: string
): Promise<{ engine: 'edge-tts' | 'kokoro' }> {
  try {
    await execFileAsync(
      'python',
      ['-m', 'edge_tts', '--voice', voice, '--text', text, '--write-media', outMp3Path],
      { timeout: 60000 }
    );
    return { engine: 'edge-tts' };
  } catch (edgeErr) {
    // Fallback to local Kokoro if available
    try {
      const wavPath = outMp3Path.replace(/\.mp3$/i, '.wav');
      await execFileAsync(
        'python',
        [
          '-c',
          `import sys, soundfile as sf; from kokoro import KPipeline; pipe = KPipeline(lang_code='a'); gen = pipe(sys.argv[1], voice='af_heart'); audio = [a for _,_,a in gen]; import numpy as np; sf.write(sys.argv[2], np.concatenate(audio), 24000)`,
          text,
          wavPath,
        ],
        { timeout: 90000 }
      );
      await execFileAsync('ffmpeg', ['-y', '-i', wavPath, '-c:a', 'libmp3lame', '-b:a', '128k', outMp3Path], {
        timeout: 30000,
      });
      await fs.unlink(wavPath).catch(() => undefined);
      return { engine: 'kokoro' };
    } catch {
      const msg = edgeErr instanceof Error ? edgeErr.message : String(edgeErr);
      throw new Error(`Voice synthesis failed (edge-tts and optional local Kokoro unavailable): ${msg}`);
    }
  }
}

/**
 * STAGE 4: Visual Asset Generation (Cloudflare Workers AI FLUX free tier — 10k neurons/day).
 * Returns local file URL when configured, or undefined (never invents an image).
 */
async function generateCloudflareFluxImage(options: {
  prompt: string;
  outPath: string;
  serverOrigin: string;
}): Promise<string | undefined> {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  if (!accountId || !apiToken) return undefined;

  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/@cf/black-forest-labs/flux-1-schnell`;
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: `Editorial minimalist collage illustration, warm off-white background #F5F2EB, charcoal ink, single terracotta red accent, NO text, NO letters: ${options.prompt}`,
      }),
    });
    if (!resp.ok) return undefined;
    const data = (await resp.json()) as { result?: { image?: string } };
    const b64 = data.result?.image;
    if (!b64) return undefined;
    await fs.writeFile(options.outPath, Buffer.from(b64, 'base64'));
    return `${options.serverOrigin}/exports/${path.basename(options.outPath)}`;
  } catch {
    return undefined;
  }
}

/**
 * Builds a complete voiced AI Story `Timeline` through all 6 stages:
 *   Writer -> Fact/Policy check -> Voice -> Visuals -> Editor -> Reviewer
 * Supports optional `renderMode` ('2d' | '3d') and optional `dropInClipUrl`.
 */
export async function createAnimatedStoryTimeline(options: {
  prompt: string;
  language: 'en' | 'hi';
  aspect: AspectRatio;
  style: StyleTokens;
  exportsDir: string;
  serverOrigin: string;
  renderMode?: '2d' | '3d';
  dropInClipUrl?: string;
}): Promise<{
  timeline: Timeline;
  voiceUrl: string;
  title: string;
  beats: StoryBeat[];
  engine: 'gemini' | 'local-tools';
  pipelineStages: PipelineStageReport[];
  renderMode: '2d' | '3d';
}> {
  await fs.mkdir(options.exportsDir, { recursive: true });
  const pipelineStages: PipelineStageReport[] = [];

  // Stage 1: Writer
  const { title, beats, engine } = await draftStoryBeats(options.prompt, options.language);
  pipelineStages.push({
    stage: 'writer',
    status: 'ok',
    detail: `Drafted ${beats.length} beats via ${engine}.`,
  });

  // Stage 2: Fact / Policy Check
  const policy = runFactPolicyCheck(beats);
  pipelineStages.push({
    stage: 'fact-policy',
    status: policy.status,
    detail: policy.notes.length > 0 ? policy.notes.join(' ') : 'No policy or repetition issues flagged.',
  });

  // Stage 3: Voice
  const fullNarration = beats.map((b) => b.narration).join(' ');
  const storyId = `story-${Date.now()}`;
  const voiceFile = `${storyId}-voice.mp3`;
  const voicePath = path.join(options.exportsDir, voiceFile);
  const voiceName = DEFAULT_VOICES[options.language] || DEFAULT_VOICES.en;

  const voiceResult = await synthesizeVoice(fullNarration, voicePath, voiceName);
  const probe = await probeMedia(voicePath);
  const voiceDur = Number(Math.max(8, probe.durationSec || 16).toFixed(2));
  const outroDur = 2.4;
  const totalDur = Number((voiceDur + outroDur).toFixed(2));
  pipelineStages.push({
    stage: 'voice',
    status: 'ok',
    detail: `Synthesized ${voiceDur.toFixed(1)}s audio via ${voiceResult.engine} (${voiceName}).`,
  });

  // Stage 4: Visuals (optional Cloudflare FLUX + optional user drop-in clip)
  const fluxImgPath = path.join(options.exportsDir, `${storyId}-flux.png`);
  const fluxUrl = await generateCloudflareFluxImage({
    prompt: beats[2]?.visualPrompt || beats[0]?.headline || options.prompt,
    outPath: fluxImgPath,
    serverOrigin: options.serverOrigin,
  });
  const visualDetail = fluxUrl
    ? 'Generated editorial artwork via Cloudflare Workers AI FLUX.'
    : options.dropInClipUrl
      ? 'Using creator drop-in clip slot.'
      : 'Using clean Remotion editorial graphics (set CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN for free FLUX images).';
  pipelineStages.push({
    stage: 'visuals',
    status: fluxUrl || options.dropInClipUrl ? 'ok' : 'skipped',
    detail: visualDetail,
  });

  // Stage 5: Editor (allocate beat durations proportionally to spoken word count)
  const counts = beats.map((b) => Math.max(1, b.narration.split(/\s+/).filter(Boolean).length));
  const totalWords = counts.reduce((a, b) => a + b, 0);

  const ranges: { from: number; to: number }[] = [];
  let cursor = 0;
  for (let i = 0; i < beats.length; i += 1) {
    const span =
      i === beats.length - 1
        ? Number((voiceDur - cursor).toFixed(2))
        : Number(((counts[i] / totalWords) * voiceDur).toFixed(2));
    const safeTo = Number(Math.max(cursor + 1.5, Math.min(voiceDur, cursor + span)).toFixed(2));
    ranges.push({ from: Number(cursor.toFixed(2)), to: safeTo });
    cursor = safeTo;
  }

  const words: TimedWord[] = [];
  beats.forEach((beat, idx) => {
    const r = ranges[idx];
    const ws = beat.narration.split(/\s+/).filter(Boolean);
    const step = (r.to - r.from) / Math.max(1, ws.length);
    ws.forEach((w, wIdx) => {
      words.push({
        word: w,
        startSec: Number((r.from + wIdx * step).toFixed(2)),
        endSec: Number((r.from + (wIdx + 1) * step).toFixed(2)),
      });
    });
  });

  const scenes: Scene[] = [];
  if (beats[0]) {
    scenes.push({
      id: 'story-1-hook',
      type: 'collage',
      from: ranges[0].from,
      to: ranges[0].to,
      topLabel: beats[0].label,
      hero: beats[0].headline.toUpperCase(),
      bottomLabel: '',
      cutoutUrl: fluxUrl,
      popItems: ['hook', 'focus', 'watch'],
    });
  }
  if (beats[1]) {
    const span = ranges[1].to - ranges[1].from;
    scenes.push({
      id: 'story-2-board',
      type: 'board',
      from: ranges[1].from,
      to: ranges[1].to,
      connectOrder: true,
      spreadFromCenter: true,
      nodes: [
        { id: 'sb1', text: beats[0]?.headline || 'Start', x: -340, y: -30, tone: 'dark' },
        { id: 'sb2', text: beats[1].headline, x: 180, y: 110, tone: 'accent' },
        { id: 'sb3', text: beats[2]?.headline || 'Next', x: 700, y: -20, tone: 'dark' },
      ],
      camera: {
        keyframes: [
          { at: 0, x: -300, y: -20, scale: 0.94 },
          { at: Number((span * 0.5).toFixed(2)), x: 180, y: 100, scale: 1.04 },
          { at: Number(Math.max(0.5, span - 0.25).toFixed(2)), x: 680, y: -10, scale: 1.06 },
        ],
      },
    });
  }
  if (beats[2]) {
    const parts = beats[2].headline.split(/\s+/);
    scenes.push({
      id: 'story-3-reveal',
      type: 'image-reveal',
      from: ranges[2].from,
      to: ranges[2].to,
      leftWord: parts[0] || 'mind',
      rightWord: parts.slice(1).join(' ') || 'shift',
      imageUrl: fluxUrl,
      accentScribble: true,
    });
  }
  if (beats[3]) {
    scenes.push({
      id: 'story-4-type',
      type: 'typography',
      from: ranges[3].from,
      to: ranges[3].to,
      leadText: beats[3].narration.split(/\s+/).slice(0, 5).join(' '),
      heroPhrase: beats[3].headline.toLowerCase(),
      motifLabels: ['habit', 'focus', 'win'],
    });
  }
  scenes.push({
    id: 'story-5-outro',
    type: 'outro',
    from: voiceDur,
    to: totalDur,
    handle: options.style.handle || '@cutcraft',
    cta: 'Follow for daily stories',
  });

  const voiceUrl = `${options.serverOrigin}/exports/${voiceFile}`;
  const timeline = TimelineSchema.parse({
    aspect: options.aspect,
    fps: 30,
    source: options.dropInClipUrl || voiceUrl,
    clipTitle: title,
    style: options.style,
    words,
    scenes,
  });
  pipelineStages.push({
    stage: 'editor',
    status: 'ok',
    detail: `Assembled ${scenes.length} validated scenes (${totalDur.toFixed(1)}s, mode=${options.renderMode || '2d'}).`,
  });

  // Stage 6: Reviewer
  const reviewOk = totalDur >= 8 && scenes.length >= 4 && probe.hasAudio;
  pipelineStages.push({
    stage: 'reviewer',
    status: reviewOk ? 'ok' : 'warn',
    detail: reviewOk
      ? `Passed: ${totalDur.toFixed(1)}s, ${scenes.length} scenes, real audio track present.`
      : `Review warning: duration=${totalDur.toFixed(1)}s, scenes=${scenes.length}, hasAudio=${probe.hasAudio}.`,
  });

  return {
    timeline,
    voiceUrl,
    title,
    beats,
    engine,
    pipelineStages,
    renderMode: options.renderMode || '2d',
  };
}
