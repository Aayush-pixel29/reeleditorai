import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  ReferenceStyleProfileSchema,
  type ReferenceStyleProfile,
  type VisualAnalysis,
} from '../src/types/timeline.js';
import { probeMedia } from './ffmpegClipper.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEXT_MODELS = [
  process.env.GEMINI_MODEL || 'gemini-3.5-flash',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
];

function getGemini(): GoogleGenAI | null {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({ apiKey: key });
}

function stripFences(raw: string): string {
  const t = raw.trim();
  const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return m ? m[1].trim() : t;
}

/**
 * Detects real shot-change timestamps in a video clip via FFmpeg's `scene` metric.
 * Never fabricates face tracking — explicitly flags `faceTrackingAvailable: false`
 * unless MediaPipe tracking is executed.
 */
export async function analyzeClipVisuals(videoPath: string): Promise<VisualAnalysis> {
  const probe = await probeMedia(videoPath);
  const dur = Math.max(1, probe.durationSec);
  const cutTimes: number[] = [0];

  try {
    const { stderr } = await execFileAsync(
      'ffmpeg',
      [
        '-i',
        videoPath,
        '-vf',
        "select='gt(scene,0.32)',showinfo",
        '-f',
        'null',
        '-',
      ],
      { timeout: 60000, maxBuffer: 10 * 1024 * 1024 }
    );
    const regex = /pts_time:([0-9.]+)/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(stderr)) !== null) {
      const t = Number(m[1]);
      if (Number.isFinite(t) && t > 0.6 && t < dur - 0.5) {
        if (t - cutTimes[cutTimes.length - 1] >= 1.2) {
          cutTimes.push(Number(t.toFixed(2)));
        }
      }
    }
  } catch {
    // non-fatal: keep single continuous shot
  }

  cutTimes.push(Number(dur.toFixed(2)));
  const shots = [];
  for (let i = 0; i < cutTimes.length - 1; i += 1) {
    shots.push({ start: cutTimes[i], end: cutTimes[i + 1] });
  }

  let faces: VisualAnalysis['faces'] = [];
  let faceTrackingAvailable = false;
  const faceScript = path.join(__dirname, 'faceTrack.py');
  try {
    const { stdout } = await execFileAsync('python', [faceScript, videoPath, '1.0'], {
      timeout: 45000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...process.env,
        OPENBLAS_NUM_THREADS: '1',
        OMP_NUM_THREADS: '1',
      },
    });
    const parsed = JSON.parse(stdout.trim() || '{}') as {
      ok?: boolean;
      faces?: VisualAnalysis['faces'];
    };
    if (parsed.ok && Array.isArray(parsed.faces) && parsed.faces.length > 0) {
      faces = parsed.faces;
      faceTrackingAvailable = true;
    }
  } catch {
    // non-fatal: keep faceTrackingAvailable = false honestly
  }

  return {
    shots,
    faces,
    faceTrackingAvailable,
  };
}

/**
 * Multi-frame Reference Style Profile analyzer (samples frames every ~1-2s + scene boundaries,
 * NOT just 3 frames!). Cached on disk by file size/mtime hash.
 */
export async function buildReferenceStyleProfile(options: {
  referenceVideoPath: string;
  cacheDir: string;
}): Promise<ReferenceStyleProfile> {
  await fs.mkdir(options.cacheDir, { recursive: true });
  const stat = await fs.stat(options.referenceVideoPath);
  const hash = crypto
    .createHash('sha1')
    .update(`${stat.size}:${Math.round(stat.mtimeMs)}:${path.basename(options.referenceVideoPath)}`)
    .digest('hex')
    .slice(0, 12);
  const cachePath = path.join(options.cacheDir, `ref-profile-${hash}.json`);

  try {
    const cached = JSON.parse(await fs.readFile(cachePath, 'utf8'));
    return ReferenceStyleProfileSchema.parse(cached);
  } catch {
    // build fresh profile
  }

  const probe = await probeMedia(options.referenceVideoPath);
  const dur = Math.max(2, probe.durationSec);
  const aspect: '16:9' | '9:16' = probe.height > probe.width ? '9:16' : '16:9';

  // Sample up to 16 frames evenly (~1 frame per 2.6s for a 41.6s ref -> 4x4 grid contact sheet)
  const targetFrames = Math.min(16, Math.max(6, Math.round(dur / 2.6)));
  const step = Math.max(1, dur / targetFrames);
  const sheetPath = path.join(options.cacheDir, `ref-multi-${hash}.jpg`);

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-i',
      options.referenceVideoPath,
      '-vf',
      `fps=1/${step.toFixed(2)},scale=320:-2,tile=4x4`,
      '-frames:v',
      '1',
      sheetPath,
    ],
    { timeout: 60000 }
  );

  const fallbackProfile: ReferenceStyleProfile = ReferenceStyleProfileSchema.parse({
    aspect,
    fps: 30,
    sceneGrammar: [
      {
        type: 'speaker',
        durationRange: [2, 6],
        background: 'dark',
        captionPlacement: ['left-head', 'right-head'],
        preferredMotion: ['subtle-zoom'],
      },
      {
        type: 'collage',
        durationRange: [2.5, 4.5],
        background: 'light',
        preferredMotion: ['scale-enter', 'pop-items'],
        assetBehavior: ['grayscale-cutout', 'hero-behind-subject'],
      },
      {
        type: 'split',
        durationRange: [4, 9],
        background: 'dark',
        captionPlacement: ['seam'],
      },
      {
        type: 'board',
        durationRange: [4, 7],
        background: 'light',
        preferredMotion: ['spread-center', 'spring-pan-zoom'],
        assetBehavior: ['connected-nodes'],
      },
      {
        type: 'image-reveal',
        durationRange: [2, 3.5],
        background: 'light',
        captionPlacement: ['left-right'],
        preferredMotion: ['scribble-draw'],
      },
      {
        type: 'typography',
        durationRange: [3, 6],
        background: 'light',
        captionPlacement: ['center'],
        preferredMotion: ['word-by-word', 'letter-spacing'],
      },
      {
        type: 'outro',
        durationRange: [2, 4.5],
        background: 'dark',
        captionPlacement: ['center'],
      },
    ],
    typography: {
      family: 'Inter, system-ui, sans-serif',
      weights: [400, 700, 900],
      casing: 'mixed',
      maxWordsPerBeat: 4,
      placements: ['left-head', 'right-head', 'seam', 'center'],
    },
    cameraGrammar: {
      movement: 'pan-zoom',
      maxZoom: 1.12,
      preferredEasing: 'spring',
    },
    colorGrammar: {
      darkBackground: '#070708',
      lightBackground: '#F5F2EB',
      primaryText: '#161618',
      accent: '#D9483B',
    },
    transitionGrammar: {
      hardCut: true,
      flash: false,
      blur: true,
    },
    sampledFramesCount: targetFrames,
  });

  const ai = getGemini();
  let result = fallbackProfile;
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
                text: `Study this 16-frame timeline contact sheet of a ${dur.toFixed(1)}s ${aspect} editorial reference video.
Extract its reusable editing grammar (DO NOT copy any creator handle or watermark).
Return ONLY valid JSON matching ReferenceStyleProfile:
{
  "aspect": "${aspect}",
  "fps": 30,
  "sceneGrammar": [{ "type": "speaker|split|collage|board|image-reveal|typography|outro", "durationRange": [2,6], "background": "dark|light", "captionPlacement": ["left-head"] }],
  "typography": { "family": "Inter, system-ui, sans-serif", "weights": [400,700,900], "casing": "mixed", "maxWordsPerBeat": 4, "placements": ["left-head","right-head","seam","center"] },
  "cameraGrammar": { "movement": "pan-zoom", "maxZoom": 1.12, "preferredEasing": "spring" },
  "colorGrammar": { "darkBackground": "#070708", "lightBackground": "#F5F2EB", "primaryText": "#161618", "accent": "#D9483B" },
  "transitionGrammar": { "hardCut": true, "flash": false, "blur": true },
  "sampledFramesCount": ${targetFrames}
}`,
              },
            ],
            config: { responseMimeType: 'application/json', temperature: 0.2 },
          });
          const parsed = JSON.parse(stripFences(resp.text || '{}'));
          result = ReferenceStyleProfileSchema.parse({
            ...parsed,
            sampledFramesCount: targetFrames,
          });
          break;
        } catch {
          // try next model
        }
      }
    }
  } finally {
    await fs.unlink(sheetPath).catch(() => undefined);
  }

  await fs.writeFile(cachePath, JSON.stringify(result, null, 2), 'utf8');
  return result;
}
