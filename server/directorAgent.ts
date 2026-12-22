import fs from 'node:fs/promises';
import path from 'node:path';
import {
  CUT_CRAFT_TEMPLATES,
  findTemplateByIdOrName,
} from '../src/data/templates.js';
import {
  TimelineSchema,
  type AspectRatio,
  type ReferenceStyleProfile,
  type Scene,
  type SpeakerTurn,
  type StyleTokens,
  type TimedWord,
  type Timeline,
  type VisualAnalysis,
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

import { GoogleGenAI } from '@google/genai';

export async function listStylePresets(presetsDir: string): Promise<StyleTokens[]> {
  const fromDisk: StyleTokens[] = [];
  try {
    const entries = await fs.readdir(presetsDir, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith('.json')) continue;
      try {
        const raw = JSON.parse(await fs.readFile(path.join(presetsDir, e.name), 'utf8'));
        fromDisk.push(raw as StyleTokens);
      } catch {
        // skip invalid preset file
      }
    }
  } catch {
    // ignore missing dir
  }
  // Merge built-in 16 Capish/AutoClip templates with any custom presets on disk
  const byId = new Map<string, StyleTokens>();
  for (const t of CUT_CRAFT_TEMPLATES) {
    byId.set(t.id, {
      id: t.id,
      name: t.name,
      backgroundDark: t.backgroundDark,
      backgroundLight: t.backgroundLight,
      inkDark: t.inkDark,
      inkLight: t.inkLight,
      accent: t.accent,
      handle: t.handle,
    });
  }
  for (const d of fromDisk) {
    byId.set(d.id, d);
  }
  return Array.from(byId.values());
}

/**
 * Gemini Director Agent:
 * Takes real clip duration, word timestamps, speaker turns, visual shot analysis,
 * ReferenceStyleProfile, and style preset -> outputs strictly validated `Timeline` JSON.
 * Enforces no overlaps, no gaps, valid camera keyframes, and no scene < 1.5s.
 */
export async function generateTimelineWithDirector(options: {
  sourceUrl: string;
  clipTitle?: string;
  sourceStartSec?: number;
  sourceEndSec?: number;
  durationSec: number;
  aspect: AspectRatio;
  words: TimedWord[];
  speakerTurns?: SpeakerTurn[];
  visualAnalysis?: VisualAnalysis;
  referenceStyle?: ReferenceStyleProfile;
  style: StyleTokens;
  userNote?: string;
}): Promise<Timeline> {
  const ai = requireGemini();
  const dur = Number(Math.max(4, options.durationSec).toFixed(2));
  const compactWords = options.words
    .slice(0, 260)
    .map((w) => `[${w.startSec.toFixed(2)}-${w.endSec.toFixed(2)}] ${w.word}`)
    .join(' ');

  const shotsSummary = options.visualAnalysis?.shots?.length
    ? JSON.stringify(options.visualAnalysis.shots.slice(0, 20))
    : '[]';
  const refGrammar = options.referenceStyle
    ? JSON.stringify({
        sceneGrammar: options.referenceStyle.sceneGrammar,
        cameraGrammar: options.referenceStyle.cameraGrammar,
        typography: options.referenceStyle.typography,
      })
    : 'Standard editorial grammar: alternate dark studio speaker/split with warm off-white collage/board/typography cards.';

  const systemInstruction = `You are the Motion-Graphics Director Agent for ReelEditorAI (CutCraft).
Design an editorial podcast timeline JSON covering EXACTLY [0, ${dur}] seconds with NO overlaps, NO gaps, and NO scene shorter than 1.5 seconds.
Do NOT hardcode 41.6s — the LAST scene's "to" MUST equal ${dur}.
Use the ReferenceStyleProfile grammar as your visual rulebook (do NOT copy any third-party handle or watermark):
${refGrammar}

Available scene types:
- "speaker": { id, type:"speaker", from, to, who:"Host"|"Guest", captionPlacement:"sides"|"lower"|"mic", cropX:0.5, cropY:0.4, zoom:1.0 } (DEFAULT for single-speaker statement)
- "split": { id, type:"split", from, to, leftLabel:"Host", rightLabel:"Guest", leftCropX:0.28, rightCropX:0.72, seamCaption:"short phrase", zoom:1.0 } (for back-and-forth)
- "collage": { id, type:"collage", from, to, topLabel:"short lead", hero:"BIG PUNCHLINE", bottomLabel:"optional", popItems:["a","b","c"] } (for ONE punchline phrase)
- "board": { id, type:"board", from, to, connectOrder:true, spreadFromCenter:true, nodes:[{id:"n1",text:"idea 1",x:-360,y:-40,tone:"dark"},{id:"n2",text:"idea 2",x:180,y:100,tone:"accent"},{id:"n3",text:"idea 3",x:720,y:-20,tone:"dark"}], camera:{keyframes:[{at:0,x:-300,y:-20,scale:0.95},{at:2.2,x:180,y:100,scale:1.05}]} } (camera "at" MUST be between 0 and (to - from)!)
- "image-reveal": { id, type:"image-reveal", from, to, leftWord:"word1", rightWord:"word2", accentScribble:true } (for a strong visual metaphor)
- "typography": { id, type:"typography", from, to, leadText:"short lead", heroPhrase:"key concept", motifLabels:["a","b","c"] } (for a named concept reveal)
- "outro": { id, type:"outro", from, to, handle:"${options.style.handle}", cta:"Daily podcast breakdowns" } (final 2-4s)

Prefer 2-7s scene durations. Do NOT create a new scene every sentence.
Return ONLY valid JSON:
{ "aspect": "${options.aspect}", "fps": 30, "scenes": [ ... ] }`;

  let feedback = '';
  let lastError = 'Director failed to return valid JSON.';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const prompt = [
      options.userNote ? `Creator direction: ${options.userNote}` : '',
      `Clip duration: ${dur}s. Aspect: ${options.aspect}.`,
      `Detected visual shot cuts: ${shotsSummary}`,
      `Word-timed transcript (local time 0..${dur}s):\n${compactWords || '(no word timings supplied)'}`,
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
          clipTitle: options.clipTitle,
          sourceStartSec: options.sourceStartSec,
          sourceEndSec: options.sourceEndSec,
          style: options.style,
          words: options.words,
          speakerTurns: options.speakerTurns,
          scenes: raw.scenes || [],
        };
        const parsed = TimelineSchema.parse(candidate);
        const tooShort = parsed.scenes.find((s) => s.to - s.from < 1.5 - 0.05);
        if (tooShort) {
          throw new Error(
            `Scene "${tooShort.id}" is shorter than 1.5s (${(tooShort.to - tooShort.from).toFixed(2)}s).`
          );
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
 * Targeted scene patcher for chat edits. Leaves all untouched scenes intact so
 * the UI keeps a clean immutable Undo stack.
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

  // Named template switch (Capish + AutoClip 16-template library)
  const matchedTpl = findTemplateByIdOrName(instruction);
  if (matchedTpl) {
    next.style = {
      id: matchedTpl.id,
      name: matchedTpl.name,
      backgroundDark: matchedTpl.backgroundDark,
      backgroundLight: matchedTpl.backgroundLight,
      inkDark: matchedTpl.inkDark,
      inkLight: matchedTpl.inkLight,
      accent: matchedTpl.accent,
      handle: next.style.handle || matchedTpl.handle,
    };
    changes.push(`applied template "${matchedTpl.name}"`);
  }

  // Accent color patch (#RRGGBB)
  const hexMatch = instruction.match(/#([0-9a-fA-F]{6})\b/);
  if (hexMatch && /color|accent/.test(msg)) {
    next.style.accent = `#${hexMatch[1].toUpperCase()}`;
    changes.push(`updated accent color to ${next.style.accent}`);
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

  // Board travel speed adjustment
  if (/board/.test(msg) && /sooner|faster/.test(msg)) {
    next.scenes = next.scenes.map((s) => {
      if (s.type !== 'board' || !s.camera?.keyframes) return s;
      const faster = s.camera.keyframes.map((kf, i) =>
        i === 0 ? kf : { ...kf, at: Number(Math.max(0.4, kf.at * 0.72).toFixed(2)) }
      );
      return { ...s, camera: { keyframes: faster } };
    });
    changes.push('made board camera travel sooner');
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

  // Remove scene N while keeping timeline contiguous
  if (/\bremove\b|\bdelete\b/.test(msg) && targetIdx >= 0 && next.scenes.length > 1) {
    const removed = next.scenes[targetIdx];
    const removedDur = removed.to - removed.from;
    next.scenes.splice(targetIdx, 1);
    if (targetIdx < next.scenes.length) {
      next.scenes[targetIdx].from = Number(Math.max(0, next.scenes[targetIdx].from - removedDur).toFixed(2));
      for (let i = targetIdx + 1; i < next.scenes.length; i += 1) {
        next.scenes[i].from = Number(next.scenes[i - 1].to.toFixed(2));
        next.scenes[i].to = Number(Math.max(next.scenes[i].from + 1.5, next.scenes[i].to - removedDur).toFixed(2));
      }
    } else if (next.scenes[targetIdx - 1]) {
      next.scenes[targetIdx - 1].to = Number((next.scenes[targetIdx - 1].to + removedDur).toFixed(2));
    }
    changes.push(`removed scene ${targetIdx + 1} (${removed.id})`);
    const validated = TimelineSchema.parse(next);
    return { timeline: validated, summary: changes.join(', ') };
  }

  // Outro duration tweak ("make the outro 2 seconds")
  const outroDurMatch = msg.match(/outro.*?(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)/);
  if (outroDurMatch) {
    const desired = Math.max(1.5, Math.min(8, Number(outroDurMatch[1])));
    const outroIdx = next.scenes.findIndex((s) => s.type === 'outro');
    if (outroIdx > 0) {
      const outro = next.scenes[outroIdx];
      const newFrom = Number((outro.to - desired).toFixed(2));
      if (newFrom > next.scenes[outroIdx - 1].from + 1.5) {
        next.scenes[outroIdx - 1].to = newFrom;
        next.scenes[outroIdx].from = newFrom;
        changes.push(`set outro duration to ${desired}s`);
      }
    }
  }

  if (targetIdx >= 0 && !/\bremove\b|\bdelete\b/.test(msg)) {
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

    if (/caption/.test(msg) && scene.type === 'speaker') {
      next.scenes[targetIdx] = {
        ...scene,
        captionPlacement: /mic/.test(msg) ? 'mic' : /lower|bottom/.test(msg) ? 'lower' : 'sides',
      };
      changes.push(`updated caption placement on scene ${targetIdx + 1}`);
    }
  }

  if (changes.length === 0) {
    throw new Error(
      'Could not match a timeline edit from that message. Try "zoom on guest at 0:11", "switch to 9:16", "make scene 2 collage", "remove scene 4", "make the board travel sooner", or "change accent color to #2563EB".'
    );
  }

  const validated = TimelineSchema.parse(next);
  return { timeline: validated, summary: changes.join(', ') };
}
