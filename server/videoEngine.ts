import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface StudioDirs {
  rawVideoDir: string;
  styleRefDir: string;
  exportsDir: string;
}

export interface EngineToolStatus {
  available: boolean;
  detail: string;
}

export interface EngineCapabilities {
  ffmpeg: EngineToolStatus;
  hyperframes: EngineToolStatus;
  whisper: EngineToolStatus;
  edgeTts: EngineToolStatus;
}

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg']);
const STYLE_EXTS = new Set(['.mp4', '.mov', '.webm', '.cube', '.json', '.txt', '.md']);

export function sanitizeSafeFilename(raw: string, fallbackExt = '.mp4'): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._-]/g, '-');
  if (!base || base === '.' || base === '..') {
    return `output-${Date.now()}${fallbackExt}`;
  }
  return base;
}

async function checkCommand(cmd: string, args: string[]): Promise<EngineToolStatus> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { timeout: 8000 });
    const firstLine = (stdout || stderr || '').split(/\r?\n/)[0]?.trim() || 'installed';
    return { available: true, detail: firstLine };
  } catch {
    return { available: false, detail: 'not installed' };
  }
}

/**
 * Checks local node_modules/hyperframes/package.json first (avoids Windows npx.cmd EINVAL).
 */
async function checkHyperframes(): Promise<EngineToolStatus> {
  try {
    const pkgPath = path.resolve(process.cwd(), 'node_modules', 'hyperframes', 'package.json');
    const raw = await fs.readFile(pkgPath, 'utf8');
    const pkg = JSON.parse(raw) as { version?: string };
    return { available: true, detail: `hyperframes ${pkg.version || 'installed'}` };
  } catch {
    return checkCommand(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['--no-install', 'hyperframes', '--version']);
  }
}

/**
 * Checks faster-whisper via pip metadata (fast, low-memory; avoids cold-starting ctranslate2).
 */
async function checkWhisper(): Promise<EngineToolStatus> {
  try {
    const { stdout } = await execFileAsync('python', ['-m', 'pip', 'show', 'faster-whisper'], {
      timeout: 8000,
    });
    const versionMatch = stdout.match(/^Version:\s*(.+)$/m);
    if (versionMatch) {
      return { available: true, detail: `faster-whisper ${versionMatch[1].trim()}` };
    }
    return { available: false, detail: 'not installed' };
  } catch {
    return { available: false, detail: 'not installed' };
  }
}

/**
 * Probes availability of FFmpeg, HyperFrames CLI, faster-whisper, and edge-tts.
 */
export async function probeEngineCapabilities(): Promise<EngineCapabilities> {
  const [ffmpeg, hyperframes, whisper, edgeTts] = await Promise.all([
    checkCommand('ffmpeg', ['-version']),
    checkHyperframes(),
    checkWhisper(),
    checkCommand('python', ['-m', 'edge_tts', '--version']),
  ]);

  return { ffmpeg, hyperframes, whisper, edgeTts };
}

/**
 * Lists media files in raw-video, style-reference, or exports.
 */
export async function listFolderFiles(dirPath: string, kind: 'raw' | 'style' | 'export') {
  await fs.mkdir(dirPath, { recursive: true });
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const allowed =
    kind === 'style' ? STYLE_EXTS : new Set([...VIDEO_EXTS, ...AUDIO_EXTS]);

  const items = await Promise.all(
    entries
      .filter((e) => e.isFile() && allowed.has(path.extname(e.name).toLowerCase()))
      .map(async (e) => {
        const stat = await fs.stat(path.join(dirPath, e.name));
        return {
          filename: e.name,
          sizeBytes: stat.size,
          updatedAt: stat.mtime.toISOString(),
        };
      })
  );

  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return items;
}

/**
 * Generates an MP3 voiceover using Microsoft Edge TTS (python -m edge_tts).
 */
export async function generateEdgeTts(
  text: string,
  voice: string,
  rate: string,
  outputPath: string
): Promise<void> {
  await execFileAsync(
    'python',
    [
      '-m',
      'edge_tts',
      '--text',
      text,
      '--voice',
      voice || 'en-US-AndrewNeural',
      '--rate',
      rate || '+0%',
      '--write-media',
      outputPath,
    ],
    { timeout: 45000 }
  );
}

/**
 * Transcribes a video or audio file into timestamped subtitle cues using faster-whisper.
 */
export async function transcribeWithWhisper(
  inputPath: string,
  modelSize = 'tiny'
): Promise<{ start: number; end: number; text: string }[]> {
  const pyScript = [
    'import json, sys',
    'from faster_whisper import WhisperModel',
    'model = WhisperModel(sys.argv[2], device="cpu", compute_type="int8", cpu_threads=1)',
    'segments, _ = model.transcribe(sys.argv[1], beam_size=1)',
    'out = [{"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()} for s in segments if s.text.strip()]',
    'print(json.dumps(out))',
  ].join('; ');

  const { stdout } = await execFileAsync('python', ['-c', pyScript, inputPath, modelSize], {
    timeout: 180000,
    maxBuffer: 10 * 1024 * 1024,
  });

  const parsed = JSON.parse(stdout.trim() || '[]');
  return Array.isArray(parsed) ? parsed : [];
}

/**
 * Processes a raw video with FFmpeg: trims, crops/scales to 9:16 (1080x1920), and optionally muxes TTS audio.
 */
export async function processShortWithFfmpeg(options: {
  inputVideoPath: string;
  outputVideoPath: string;
  audioPath?: string;
  trimStart?: number;
  duration?: number;
}): Promise<void> {
  const args: string[] = ['-y'];

  if (typeof options.trimStart === 'number' && options.trimStart > 0) {
    args.push('-ss', String(options.trimStart));
  }
  args.push('-i', options.inputVideoPath);

  if (options.audioPath) {
    args.push('-i', options.audioPath);
  }

  if (typeof options.duration === 'number' && options.duration > 0) {
    args.push('-t', String(options.duration));
  }

  args.push(
    '-vf',
    'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p'
  );

  if (options.audioPath) {
    args.push('-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-shortest');
  } else {
    args.push('-c:a', 'aac');
  }

  args.push('-movflags', '+faststart', options.outputVideoPath);

  await execFileAsync('ffmpeg', args, { timeout: 180000 });
}

/**
 * Renders a HyperFrames HTML composition to MP4 in exports/.
 */
export async function renderHyperframesComposition(
  projectDir: string,
  outputVideoPath: string
): Promise<void> {
  const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  await execFileAsync(
    npxBin,
    ['hyperframes', 'render', '--project', projectDir, '--output', outputVideoPath],
    { timeout: 180000, shell: process.platform === 'win32' }
  );
}
