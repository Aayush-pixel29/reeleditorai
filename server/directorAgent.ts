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
  process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-2.5-flash',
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
 * Deterministic Tool-First Timeline Builder:
 * Uses REAL local tool outputs (FFmpeg shot cuts, real word timings from yt-dlp/faster-whisper,
 * selected Template preset, and clip duration) to build a clean, Zod-validated Timeline
 * WITHOUT overloading or blocking on Gemini when it spikes 503.
 */
export function buildTimelineFromTools(options: {
  sourceUrl: string;
  clipTitle?: string;
  sourceStartSec?: number;
  sourceEndSec?: number;
  durationSec: number;
  aspect: AspectRatio;
  words: TimedWord[];
  speakerTurns?: SpeakerTurn[];
  visualAnalysis?: VisualAnalysis;
  style: StyleTokens;
}): Timeline {
  const dur = Number(Math.max(4, options.durationSec).toFixed(2));
  const outroDur = dur >= 10 ? 2.5 : 0;
  const bodyEnd = Number((dur - outroDur).toFixed(2));

  // Derive natural scene breakpoints from real FFmpeg shots, falling back to clean 5–7s beats
  const rawCuts: number[] = [0];
  const realShots = options.visualAnalysis?.shots || [];
  if (realShots.length >= 2) {
    for (const s of realShots) {
      if (s.end > rawCuts[rawCuts.length - 1] + 2.5 && s.end < bodyEnd - 2.0) {
        rawCuts.push(Number(s.end.toFixed(2)));
      }
    }
  }
  if (rawCuts.length < 3) {
    const step = bodyEnd >= 24 ? 6.0 : Math.max(3.5, bodyEnd / 4);
    for (let t = step; t < bodyEnd - 2.0; t += step) {
      rawCuts.push(Number(t.toFixed(2)));
    }
  }
  rawCuts.push(bodyEnd);

  const phraseIn = (from: number, to: number, fallback: string, maxWords = 4): string => {
    const slice = options.words
      .filter((w) => w.startSec >= from - 0.1 && w.startSec < to)
      .slice(0, maxWords)
      .map((w) => w.word)
      .join(' ')
      .trim();
    return slice || fallback;
  };

  const scenes: Scene[] = [];
  const totalSegs = rawCuts.length - 1;

  // Derive real face-tracked crops when available (never invent coordinates)
  const averageFaceCenter = (
    speakerName: string | undefined,
    from: number,
    to: number,
    fallbackX: number,
    fallbackY: number
  ): { x: number; y: number } => {
    const tracks = options.visualAnalysis?.faces || [];
    if (!options.visualAnalysis?.faceTrackingAvailable || tracks.length === 0) {
      return { x: fallbackX, y: fallbackY };
    }
    const target =
      (speakerName && tracks.find((t) => t.speaker.toLowerCase() === speakerName.toLowerCase())) ||
      tracks[0];
    const pts = target.track.filter((p) => p.time >= from - 0.5 && p.time <= to + 0.5);
    const pool = pts.length > 0 ? pts : target.track;
    if (pool.length === 0) return { x: fallbackX, y: fallbackY };
    const x = pool.reduce((acc, p) => acc + p.x, 0) / pool.length;
    const y = pool.reduce((acc, p) => acc + p.y, 0) / pool.length;
    return {
      x: Number(Math.max(0.08, Math.min(0.92, x)).toFixed(3)),
      y: Number(Math.max(0.12, Math.min(0.88, y)).toFixed(3)),
    };
  };

  for (let i = 0; i < totalSegs; i += 1) {
    const from = rawCuts[i];
    const to = rawCuts[i + 1];
    const id = `s${i + 1}`;
    const span = to - from;
    const centerFace = averageFaceCenter('A', from, to, 0.5, 0.38);
    const leftFace = averageFaceCenter('Left', from, to, 0.28, 0.36);
    const rightFace = averageFaceCenter('Right', from, to, 0.72, 0.36);

    if (i === 0) {
      scenes.push({
        id,
        type: 'speaker',
        from,
        to,
        who: 'Host',
        captionPlacement: options.aspect === '16:9' ? 'sides' : 'lower',
        cropX: centerFace.x,
        cropY: centerFace.y,
        zoom: 1.0,
      });
    } else if (i === 1 && totalSegs >= 4) {
      const heroText = phraseIn(from, to, options.clipTitle || 'KEY INSIGHT', 3).toUpperCase();
      scenes.push({
        id,
        type: 'collage',
        from,
        to,
        topLabel: phraseIn(Math.max(0, from - 2), from, 'remember this', 3),
        hero: heroText.slice(0, 26),
        popItems: ['focus', 'shift', 'action'],
      });
    } else if (i === Math.floor(totalSegs / 2) && span >= 3.5) {
      const mid = Number(((from + to) / 2).toFixed(2));
      scenes.push({
        id,
        type: 'board',
        from,
        to,
        connectOrder: true,
        spreadFromCenter: true,
        nodes: [
          { id: `${id}-n1`, text: phraseIn(from, mid, 'First point', 2), x: -340, y: -30, tone: 'dark' },
          { id: `${id}-n2`, text: phraseIn(mid, to, 'Core insight', 2), x: 180, y: 110, tone: 'accent' },
          { id: `${id}-n3`, text: phraseIn(Math.min(to, mid + 1.2), to, 'Next move', 2), x: 700, y: -20, tone: 'dark' },
        ],
        camera: {
          keyframes: [
            { at: 0, x: -300, y: -20, scale: 0.94 },
            { at: Number((span * 0.48).toFixed(2)), x: 180, y: 100, scale: 1.04 },
            { at: Number(Math.max(0.5, span - 0.3).toFixed(2)), x: 680, y: -15, scale: 1.06 },
          ],
        },
      });
    } else if (i === totalSegs - 1 && totalSegs >= 5) {
      const concept = phraseIn(from, to, 'the real edge', 4);
      scenes.push({
        id,
        type: 'typography',
        from,
        to,
        leadText: 'The takeaway is',
        heroPhrase: concept.slice(0, 32),
        motifLabels: ['clarity', 'habit', 'edge'],
      });
    } else if (i % 2 === 1) {
      scenes.push({
        id,
        type: 'split',
        from,
        to,
        leftLabel: 'Host',
        rightLabel: 'Guest',
        leftCropX: leftFace.x,
        rightCropX: rightFace.x,
        seamCaption: phraseIn(from, to, '', 5) || undefined,
        zoom: 1.0,
      });
    } else {
      scenes.push({
        id,
        type: 'speaker',
        from,
        to,
        who: 'Guest',
        captionPlacement: options.aspect === '16:9' ? 'sides' : 'lower',
        cropX: centerFace.x,
        cropY: centerFace.y,
        zoom: 1.04,
      });
    }
  }

  if (outroDur > 0) {
    scenes.push({
      id: `s${scenes.length + 1}-outro`,
      type: 'outro',
      from: bodyEnd,
      to: dur,
      handle: options.style.handle || '@cutcraft',
      cta: 'Daily podcast breakdowns',
    });
  }

  return TimelineSchema.parse({
    aspect: options.aspect,
    fps: 30,
    source: options.sourceUrl,
    clipTitle: options.clipTitle,
    sourceStartSec: options.sourceStartSec,
    sourceEndSec: options.sourceEndSec,
    style: options.style,
    words: options.words,
    speakerTurns: options.speakerTurns,
    scenes,
  });
}

/**
 * Gemini Director Agent (Tool-First, AI-Light):
 * Tries Gemini across all fallback models (including 503/429 spikes).
 * If Gemini is temporarily UNAVAILABLE (503), gracefully returns the deterministic
 * tool-driven Timeline built from real FFmpeg shots + word timings + Template preset.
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
}): Promise<{ timeline: Timeline; engine: 'gemini' | 'local-tools'; note?: string }> {
  const ai = (() => {
    try {
      return requireGemini();
    } catch {
      return null;
    }
  })();

  if (!ai) {
    return {
      timeline: buildTimelineFromTools(options),
      engine: 'local-tools',
      note: 'Built directly with local tools (FFmpeg shots + real word timings + template).',
    };
  }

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
- "speaker": { id, type:"speaker", from, to, who:"Host"|"Guest", captionPlacement:"sides"|"lower"|"mic", cropX:0.5, cropY:0.4, zoom:1.0 }
- "split": { id, type:"split", from, to, leftLabel:"Host", rightLabel:"Guest", leftCropX:0.28, rightCropX:0.72, seamCaption:"short phrase", zoom:1.0 }
- "collage": { id, type:"collage", from, to, topLabel:"short lead", hero:"BIG PUNCHLINE", bottomLabel:"optional", popItems:["a","b","c"] }
- "board": { id, type:"board", from, to, connectOrder:true, spreadFromCenter:true, nodes:[{id:"n1",text:"idea 1",x:-360,y:-40,tone:"dark"},{id:"n2",text:"idea 2",x:180,y:100,tone:"accent"},{id:"n3",text:"idea 3",x:720,y:-20,tone:"dark"}], camera:{keyframes:[{at:0,x:-300,y:-20,scale:0.95},{at:2.2,x:180,y:100,scale:1.05}]} }
- "image-reveal": { id, type:"image-reveal", from, to, leftWord:"word1", rightWord:"word2", accentScribble:true }
- "typography": { id, type:"typography", from, to, leadText:"short lead", heroPhrase:"key concept", motifLabels:["a","b","c"] }
- "outro": { id, type:"outro", from, to, handle:"${options.style.handle}", cta:"Daily podcast breakdowns" }

Prefer 2-7s scene durations. Return ONLY valid JSON:
{ "aspect": "${options.aspect}", "fps": 30, "scenes": [ ... ] }`;

  let feedback = '';
  let lastError = 'Director failed to return valid JSON.';

  for (const model of Array.from(new Set(TEXT_MODELS))) {
    const prompt = [
      options.userNote ? `Creator direction: ${options.userNote}` : '',
      `Clip duration: ${dur}s. Aspect: ${options.aspect}.`,
      `Detected visual shot cuts: ${shotsSummary}`,
      `Word-timed transcript (local time 0..${dur}s):\n${compactWords || '(no word timings supplied)'}`,
      feedback ? `PREVIOUS VALIDATION ERROR — FIX EXACTLY:\n${feedback}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const resp = await ai.models.generateContent({
        model,
        contents: [{ text: prompt }],
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          temperature: 0.3,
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
      return { timeline: parsed, engine: 'gemini' };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.warn(`[Director] ${model} failed: ${lastError.slice(0, 140)}`);
      // On 503/429/404, ALWAYS try the next model in TEXT_MODELS instead of bailing out!
      if (!lastError.includes('503') && !lastError.includes('UNAVAILABLE') && !lastError.includes('429')) {
        feedback = lastError;
      }
      continue;
    }
  }

  // Graceful Tool-First fallback: never block the user when Gemini spikes 503
  return {
    timeline: buildTimelineFromTools(options),
    engine: 'local-tools',
    note: `Built with local tools (FFmpeg shots + real word timings + template) because Gemini returned temporary 503/error.`,
  };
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
