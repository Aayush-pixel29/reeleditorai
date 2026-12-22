import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  TimelineSchema,
  type AspectRatio,
  type Scene,
  type StyleTokens,
  type TimedWord,
  type Timeline,
} from '../src/types/timeline.js';

const TEXT_MODELS = [
  process.env.GEMINI_MODEL || 'gemini-3.5-flash',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
];

function requireGemini(): GoogleGenAI {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is required in .env for the Director agent.');
  }
  return new GoogleGenAI({ apiKey: key });
}

function stripFences(raw: string): string {
  const t = raw.trim();
  const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return m ? m[1].trim() : t;
}

export async function listStylePresets(presetsDir: string): Promise<StyleTokens[]> {
  try {
    const entries = await fs.readdir(presetsDir, { withFileTypes: true });
    const presets: StyleTokens[] = [];
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(await fs.readFile(path.join(presetsDir, e.name), 'utf8'));
        presets.push(raw as StyleTokens);
      } catch {
        // skip invalid preset file
      }
    }
    return presets;
  } catch {
    return [];
  }
}

/**
 * Gemini Director Agent:
 * Takes real word-timed transcript + clip duration + style preset, outputs strictly
 * validated `Timeline` JSON. Enforces no overlaps, no gaps, and no scene < 1.5s.
 * Retries ONCE with the exact Zod error message, then fails visibly.
 */
export async function generateTimelineWithDirector(options: {
  sourceUrl: string;
  durationSec: number;
  aspect: AspectRatio;
  words: TimedWord[];
  style: StyleTokens;
  userNote?: string;
}): Promise<Timeline> {
  const ai = requireGemini();
  const dur = Number(Math.max(4, options.durationSec).toFixed(2));
  const compactWords = options.words
    .slice(0, 260)
    .map((w) => `[${w.startSec.toFixed(2)}-${w.endSec.toFixed(2)}] ${w.word}`)
    .join(' ');

  const systemInstruction = `You are the Motion-Graphics Director Agent for CutCraft.
Design an editorial podcast timeline JSON covering EXACTLY [0, ${dur}] seconds with NO overlaps, NO gaps, and NO scene shorter than 1.5 seconds.
Available scene types (choose strictly from these):
- "speaker": { id, type:"speaker", from, to, who:"Host"|"Guest", captionPlacement:"sides"|"lower", cropX:0.5, cropY:0.4, zoom:1.0 } (DEFAULT for single speaker on black)
- "split": { id, type:"split", from, to, leftLabel:"Host", rightLabel:"Guest", leftCropX:0.28, rightCropX:0.72, seamCaption:"short phrase", zoom:1.0 } (for back-and-forth)
- "collage": { id, type:"collage", from, to, topLabel:"short lead", hero:"BIG PUNCHLINE", bottomLabel:"optional", popItems:["a","b","c"] } (for ONE punchline phrase)
- "board": { id, type:"board", from, to, connectOrder:true, spreadFromCenter:true, nodes:[{id:"n1",text:"idea 1",x:-360,y:-40,tone:"dark"},{id:"n2",text:"idea 2",x:180,y:100,tone:"accent"},{id:"n3",text:"idea 3",x:720,y:-20,tone:"dark"}] } (for a chain of 2-4 connected ideas)
- "image-reveal": { id, type:"image-reveal", from, to, leftWord:"word1", rightWord:"word2", accentScribble:true } (for a visual metaphor)
- "typography": { id, type:"typography", from, to, leadText:"short lead", heroPhrase:"key concept", motifLabels:["a","b","c"] } (for a key concept reveal)
- "outro": { id, type:"outro", from, to, handle:"${options.style.handle}", cta:"Daily podcast breakdowns" } (final 2-4s)

Return ONLY valid JSON:
{ "aspect": "${options.aspect}", "fps": 30, "scenes": [ ... ] }`;

  let feedback = '';
  let lastError = 'Director failed to return valid JSON.';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const prompt = [
      options.userNote ? `Creator direction: ${options.userNote}` : '',
      `Clip duration: ${dur}s. Aspect: ${options.aspect}.`,
      `Word-timed transcript:\n${compactWords || '(no words supplied)'}`,
      feedback ? `PREVIOUS VALIDATION ERROR — FIX EXACTLY:\n${feedback}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    for (const model of Array.from(new Set(TEXT_MODELS))) {
      try {
        const resp = await ai.models.generateContent({
          model,
          contents: [{ text: prompt }],
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            temperature: attempt === 0 ? 0.35 : 0.1,
          },
        });
        const raw = JSON.parse(stripFences(resp.text || '{}')) as {
          aspect?: AspectRatio;
          fps?: number;
          scenes?: Scene[];
        };
        const candidate: Timeline = {
          aspect: options.aspect,
          fps: 30,
          source: options.sourceUrl,
          style: options.style,
          words: options.words,
          scenes: raw.scenes || [],
        };
        const parsed = TimelineSchema.parse(candidate);
        const tooShort = parsed.scenes.find((s) => s.to - s.from < 1.5 - 0.05);
        if (tooShort) {
          throw new Error(`Scene "${tooShort.id}" is shorter than 1.5s (${(tooShort.to - tooShort.from).toFixed(2)}s).`);
        }
        return parsed;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (lastError.includes('404') || lastError.includes('NOT_FOUND')) continue;
        feedback = lastError;
        break;
      }
    }
  }

  throw new Error(`Director agent failed validation after retry: ${lastError}`);
}

/**
 * Targeted scene patcher for chat edits (e.g. "zoom on guest at 0:11",
 * "switch to 9:16", "make scene 2 collage", "change handle to @myname").
 * Returns a new validated Timeline leaving all untouched scenes intact.
 */
export function patchTimelineFromChat(
  timeline: Timeline,
  instruction: string
): { timeline: Timeline; summary: string } {
  const msg = instruction.toLowerCase();
  const next: Timeline = structuredClone(timeline);
  const changes: string[] = [];

  // Aspect ratio toggle
  if (/\b9:16|vertical|short\b/.test(msg) && next.aspect !== '9:16') {
    next.aspect = '9:16';
    changes.push('switched aspect to 9:16');
  } else if (/\b16:9|landscape|wide\b/.test(msg) && next.aspect !== '16:9') {
    next.aspect = '16:9';
    changes.push('switched aspect to 16:9');
  }

  // Handle update
  const handleMatch = instruction.match(/@([a-zA-Z0-9._-]{2,30})/);
  if (handleMatch) {
    const newHandle = `@${handleMatch[1]}`;
    next.style.handle = newHandle;
    next.scenes = next.scenes.map((s) =>
      s.type === 'outro' ? { ...s, handle: newHandle } : s
    );
    changes.push(`updated handle to ${newHandle}`);
  }

  // Locate target scene by timestamp ("at 0:11" / "at 11s") or index ("scene 2")
  const tsMatch = msg.match(/(?:at\s+)?(\d+):(\d{2})/) || msg.match(/\bat\s+(\d+(?:\.\d+)?)\s*s\b/);
  const idxMatch = msg.match(/\bscene\s*(\d+)\b/);

  let targetIdx = -1;
  if (tsMatch) {
    const sec =
      tsMatch[2] !== undefined
        ? Number(tsMatch[1]) * 60 + Number(tsMatch[2])
        : Number(tsMatch[1]);
    targetIdx = next.scenes.findIndex((s) => sec >= s.from && sec <= s.to);
  } else if (idxMatch) {
    const n = Number(idxMatch[1]) - 1;
    if (n >= 0 && n < next.scenes.length) targetIdx = n;
  }

  if (targetIdx >= 0) {
    const scene = next.scenes[targetIdx];
    if (/\bzoom\b/.test(msg)) {
      if (scene.type === 'speaker' || scene.type === 'split') {
        const nextZoom = Math.min(2.0, Number((scene.zoom + 0.2).toFixed(2)));
        next.scenes[targetIdx] = { ...scene, zoom: nextZoom };
        changes.push(`zoomed scene ${targetIdx + 1} (${scene.id}) to ${nextZoom}x`);
      }
      if (scene.type === 'speaker' && /guest/.test(msg)) {
        next.scenes[targetIdx] = {
          ...(next.scenes[targetIdx] as Extract<Scene, { type: 'speaker' }>),
          cropX: 0.72,
          who: 'Guest',
        };
        changes.push('centered crop on guest');
      } else if (scene.type === 'speaker' && /host/.test(msg)) {
        next.scenes[targetIdx] = {
          ...(next.scenes[targetIdx] as Extract<Scene, { type: 'speaker' }>),
          cropX: 0.28,
          who: 'Host',
        };
        changes.push('centered crop on host');
      }
    }

    if (/\bcollage\b/.test(msg)) {
      next.scenes[targetIdx] = {
        id: scene.id,
        type: 'collage',
        from: scene.from,
        to: scene.to,
        hero: 'KEY IDEA',
        topLabel: 'remember',
        popItems: ['insight', 'spark', 'action'],
      };
      changes.push(`converted scene ${targetIdx + 1} to collage`);
    } else if (/\bsplit\b/.test(msg)) {
      next.scenes[targetIdx] = {
        id: scene.id,
        type: 'split',
        from: scene.from,
        to: scene.to,
        leftLabel: 'Host',
        rightLabel: 'Guest',
        leftCropX: 0.28,
        rightCropX: 0.72,
        zoom: 1.0,
      };
      changes.push(`converted scene ${targetIdx + 1} to split`);
    }
  }

  if (changes.length === 0) {
    throw new Error(
      'Could not match a timeline edit from that message. Try "zoom on guest at 0:11", "switch to 9:16", "make scene 2 collage", or "handle @yourname".'
    );
  }

  const validated = TimelineSchema.parse(next);
  return { timeline: validated, summary: changes.join(', ') };
}
