import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';
import {
  TimelineSchema,
  type AspectRatio,
  type Scene,
  type StyleTokens,
  type TimedWord,
  type Timeline,
} from '../src/types/timeline.js';
import { probeMedia } from './ffmpegClipper.js';

const execFileAsync = promisify(execFile);

export interface StoryBeat {
  label: string;
  headline: string;
  narration: string;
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
 * Generates a crisp 4-beat animated story script.
 * Uses Gemini when healthy; falls back cleanly to a structured local beat splitter
 * so Gemini 503 spikes never block story video creation.
 */
async function draftStoryBeats(
  prompt: string,
  language: 'en' | 'hi'
): Promise<{ title: string; beats: StoryBeat[]; engine: 'gemini' | 'local-tools' }> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    const ai = new GoogleGenAI({ apiKey });
    const langRule =
      language === 'hi'
        ? 'Write narration in natural spoken Hindi (Devanagari). Headlines can be short 2-3 word Hinglish or Hindi.'
        : 'Write narration in crisp, punchy spoken English. Headlines 2-3 words max.';

    for (const model of ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash']) {
      try {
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
    { "label": "hook", "headline": "2-3 WORDS", "narration": "1 short spoken sentence." },
    { "label": "shift", "headline": "2-3 WORDS", "narration": "1 short spoken sentence." },
    { "label": "insight", "headline": "2-3 WORDS", "narration": "1 short spoken sentence." },
    { "label": "takeaway", "headline": "2-3 WORDS", "narration": "1 short spoken sentence." }
  ]
}`,
            },
          ],
          config: { responseMimeType: 'application/json', temperature: 0.45 },
        });
        const parsed = JSON.parse(stripFences(resp.text || '{}')) as {
          title?: string;
          beats?: StoryBeat[];
        };
        if (Array.isArray(parsed.beats) && parsed.beats.length >= 3) {
          return {
            title: String(parsed.title || prompt.slice(0, 48)).slice(0, 90),
            beats: parsed.beats.slice(0, 4).map((b, i) => ({
              label: String(b.label || `beat-${i + 1}`),
              headline: String(b.headline || 'KEY IDEA').slice(0, 26),
              narration: String(b.narration || '').trim(),
            })),
            engine: 'gemini',
          };
        }
      } catch {
        // try next model or fall back cleanly
      }
    }
  }

  // Deterministic local fallback — never blocks on 503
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
 * Generates real neural voiceover MP3 via `edge-tts` (free, zero API quota).
 */
async function synthesizeEdgeTts(
  text: string,
  outMp3Path: string,
  voice: string
): Promise<void> {
  await execFileAsync(
    'python',
    [
      '-m',
      'edge_tts',
      '--voice',
      voice,
      '--text',
      text,
      '--write-media',
      outMp3Path,
    ],
    { timeout: 60000 }
  );
}

/**
 * Builds a complete voiced Animated Story `Timeline` backed by a real `edge-tts`
 * narration MP3 (0 video blob overhead = fast Remotion rendering!).
 */
export async function createAnimatedStoryTimeline(options: {
  prompt: string;
  language: 'en' | 'hi';
  aspect: AspectRatio;
  style: StyleTokens;
  exportsDir: string;
  serverOrigin: string;
}): Promise<{
  timeline: Timeline;
  voiceUrl: string;
  title: string;
  beats: StoryBeat[];
  engine: 'gemini' | 'local-tools';
}> {
  await fs.mkdir(options.exportsDir, { recursive: true });
  const { title, beats, engine } = await draftStoryBeats(options.prompt, options.language);
  const fullNarration = beats.map((b) => b.narration).join(' ');

  const storyId = `story-${Date.now()}`;
  const voiceFile = `${storyId}-voice.mp3`;
  const voicePath = path.join(options.exportsDir, voiceFile);
  const voiceName = DEFAULT_VOICES[options.language] || DEFAULT_VOICES.en;

  await synthesizeEdgeTts(fullNarration, voicePath, voiceName);
  const probe = await probeMedia(voicePath);
  const voiceDur = Number(Math.max(8, probe.durationSec || 16).toFixed(2));
  const outroDur = 2.4;
  const totalDur = Number((voiceDur + outroDur).toFixed(2));

  // Allocate beat durations proportionally to spoken word count (synced cleanly to real voice length)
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
    source: voiceUrl,
    clipTitle: title,
    style: options.style,
    words,
    scenes,
  });

  return { timeline, voiceUrl, title, beats, engine };
}
