/**
 * CutCraft CLI — Unattended Gemini Multi-Agent Podcast-to-Shorts Pipeline (`npm run auto`)
 *
 * Usage:
 *   npm run auto -- <path-or-youtube-url> [--broll]
 *
 * Uses OpenFilm's zero-copy link + transcript-first scouting + parts-only section download
 * so 2-3 hour YouTube podcasts scout & render a 1080x1920 Short in ~20-35 seconds!
 */
import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { PodcastAnalysis, RenderedShortRecord } from '../src/types/studio.js';
import {
  downloadYouTubeClipSection,
  importYouTubePodcastLink,
  isAllowedYouTubeUrl,
  renderPodcastShort,
  sanitizeMediaFilename,
  writeAssSubtitles,
  type YouTubeLinkDescriptor,
} from '../server/ffmpegClipper.js';
import {
  writeOpenFilmProjectHtml,
  writeOpenFilmVtt,
} from '../server/openfilmProtocol.js';
import {
  generateClipCaptionsWithGemini,
  generateGeminiBroll,
  reviewClipWithGemini,
  scoutPodcastWithGemini,
  scoutYouTubeLinkWithGemini,
} from '../server/podcastAgents.js';

const ROOT_DIR = path.resolve(process.cwd());
const RAW_VIDEO_DIR = path.join(ROOT_DIR, 'raw-video');
const BROLL_DIR = path.join(ROOT_DIR, 'broll');
const EXPORTS_DIR = path.join(ROOT_DIR, 'exports');
const WORK_DIR = path.join(EXPORTS_DIR, '.clip-work');

async function resolveInputPodcast(
  arg?: string
): Promise<{ mode: 'youtube-link'; desc: YouTubeLinkDescriptor } | { mode: 'local'; filePath: string }> {
  await fs.mkdir(RAW_VIDEO_DIR, { recursive: true });
  if (arg && isAllowedYouTubeUrl(arg)) {
    console.log(`[Import] Linking YouTube podcast metadata + sidecar transcript (0 MB video download): ${arg}`);
    const desc = await importYouTubePodcastLink(arg, RAW_VIDEO_DIR);
    return { mode: 'youtube-link', desc };
  }
  if (arg) {
    const direct = path.isAbsolute(arg) ? arg : path.resolve(ROOT_DIR, arg);
    const inRaw = path.join(RAW_VIDEO_DIR, sanitizeMediaFilename(arg));
    try {
      await fs.access(direct);
      if (direct.endsWith('.ytlink.json')) {
        const desc = JSON.parse(await fs.readFile(direct, 'utf8')) as YouTubeLinkDescriptor;
        return { mode: 'youtube-link', desc };
      }
      return { mode: 'local', filePath: direct };
    } catch {
      await fs.access(inRaw);
      if (inRaw.endsWith('.ytlink.json')) {
        const desc = JSON.parse(await fs.readFile(inRaw, 'utf8')) as YouTubeLinkDescriptor;
        return { mode: 'youtube-link', desc };
      }
      return { mode: 'local', filePath: inRaw };
    }
  }
  const entries = await fs.readdir(RAW_VIDEO_DIR);
  const ytFirst = entries.find((f) => f.endsWith('.ytlink.json'));
  if (ytFirst) {
    const desc = JSON.parse(
      await fs.readFile(path.join(RAW_VIDEO_DIR, ytFirst), 'utf8')
    ) as YouTubeLinkDescriptor;
    return { mode: 'youtube-link', desc };
  }
  const first = entries.find((f) => /\.(mp4|mov|webm|mkv|mp3|m4a)$/i.test(f));
  if (!first) {
    throw new Error('Place a podcast video/audio in raw-video/ or pass a YouTube URL to `npm run auto -- <url>`.');
  }
  return { mode: 'local', filePath: path.join(RAW_VIDEO_DIR, first) };
}

async function main() {
  const args = process.argv.slice(2);
  const includeBroll = args.includes('--broll');
  const targetArg = args.find((a) => !a.startsWith('--'));

  await Promise.all([
    fs.mkdir(RAW_VIDEO_DIR, { recursive: true }),
    fs.mkdir(BROLL_DIR, { recursive: true }),
    fs.mkdir(EXPORTS_DIR, { recursive: true }),
    fs.mkdir(WORK_DIR, { recursive: true }),
  ]);

  const resolved = await resolveInputPodcast(targetArg);
  const sourceFilename =
    resolved.mode === 'youtube-link' ? resolved.desc.filename : path.basename(resolved.filePath);

  console.log(`\n=== CutCraft Gemini Podcast Clipper — Source: ${sourceFilename} ===`);

  console.log('[1/4 Scout Agent] Gemini analyzing episode and ranking viral moments...');
  let analysis: PodcastAnalysis;
  if (resolved.mode === 'youtube-link') {
    analysis = await scoutYouTubeLinkWithGemini({
      descriptor: resolved.desc,
      rawVideoDir: RAW_VIDEO_DIR,
      workDir: WORK_DIR,
    });
  } else {
    analysis = await scoutPodcastWithGemini({
      videoPath: resolved.filePath,
      sourceFilename,
      workDir: WORK_DIR,
    });
  }

  await fs.writeFile(
    path.join(RAW_VIDEO_DIR, `${sourceFilename}.analysis.json`),
    JSON.stringify(analysis, null, 2),
    'utf8'
  );

  const top = analysis.candidates[0];
  if (!top) {
    throw new Error('Gemini Scout returned 0 clip candidates.');
  }
  console.log(
    `[1/4 Scout Agent] Selected #1 Clip (${top.viralScore}/99): "${top.title}" [${top.startSec}s - ${top.endSec}s, layout=${top.recommendedLayout}]`
  );

  let workingVideoPath = resolved.mode === 'local' ? resolved.filePath : '';
  let clipInSec = top.startSec;
  let clipOutSec = top.endSec;
  let tempSliceToClean: string | null = null;

  try {
    if (resolved.mode === 'youtube-link') {
      console.log(
        `[Section Fetch] Downloading ONLY [${top.startSec}s - ${top.endSec}s] slice via HTTPS byte-range...`
      );
      const section = await downloadYouTubeClipSection({
        youtubeUrl: resolved.desc.youtubeUrl,
        youtubeId: resolved.desc.youtubeId,
        startSec: top.startSec,
        endSec: top.endSec,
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
    const contactSheetPath = path.join(EXPORTS_DIR, `${clipId}-sheet.jpg`);
    const assPath = path.join(EXPORTS_DIR, `${clipId}.ass`);
    const vttPath = path.join(EXPORTS_DIR, `${clipId}.vtt`);
    const openfilmPath = path.join(EXPORTS_DIR, `${clipId}.film.html`);

    console.log('[2/4 Caption Agent] Timing kinetic captions with Gemini...');
    const { cues } = await generateClipCaptionsWithGemini({
      videoPath: workingVideoPath,
      startSec: clipInSec,
      endSec: clipOutSec,
      languageMode: 'auto',
      workDir: WORK_DIR,
    });
    if (cues.length > 0) {
      await writeAssSubtitles(cues, assPath, 'amber-bold');
      await writeOpenFilmVtt(cues, vttPath);
    }
    console.log(`[2/4 Caption Agent] Generated ${cues.length} synced caption cues.`);

    let brollVideoPath: string | undefined;
    let brollUrl: string | undefined;
    let brollEngine: RenderedShortRecord['brollEngine'] = 'none';
    if (includeBroll) {
      console.log('[3/4 B-Roll Agent] Generating Gemini 9:16 AI B-roll cutaway...');
      const broll = await generateGeminiBroll({
        prompt: top.brollPrompt,
        brollDir: BROLL_DIR,
        clipId,
      });
      if (broll.brollMp4Path) {
        brollVideoPath = broll.brollMp4Path;
        brollUrl = `/broll/${path.basename(broll.brollMp4Path)}`;
        brollEngine = broll.engine;
        console.log(`[3/4 B-Roll Agent] Ready (${broll.engine}): ${broll.brollMp4Path}`);
      } else {
        console.log(`[3/4 B-Roll Agent] ${broll.note || 'Skipped'}`);
      }
    } else {
      console.log('[3/4 B-Roll Agent] Skipped (pass --broll to enable Gemini B-roll cutaway).');
    }

    console.log(
      '[4/4 FFmpeg + OpenFilm + Vision QA] Cutting 1080x1920, burning captions, -14 LUFS, emitting film.html...'
    );
    const probe = await renderPodcastShort({
      inputVideoPath: workingVideoPath,
      outputVideoPath,
      contactSheetPath,
      startSec: clipInSec,
      endSec: clipOutSec,
      layout: top.recommendedLayout,
      assPath: cues.length > 0 ? assPath : undefined,
      brollVideoPath,
    });

    await writeOpenFilmProjectHtml({
      htmlPath: openfilmPath,
      title: top.title,
      mediaSrc: `./${mp4Filename}`,
      mediaFragmentStartSec: 0,
      mediaFragmentEndSec: probe.durationSec,
      layout: top.recommendedLayout,
      captionTheme: 'amber-bold',
      cues,
      brollSrc: brollUrl,
    });

    const review = await reviewClipWithGemini({
      probe,
      contactSheetPath,
      candidateTitle: top.title,
      cues,
    });

    const record: RenderedShortRecord = {
      id: clipId,
      sourceFilename,
      mp4Filename,
      mp4Url: `/exports/${mp4Filename}`,
      openfilmUrl: `/exports/${clipId}.film.html`,
      vttUrl: cues.length > 0 ? `/exports/${clipId}.vtt` : undefined,
      contactSheetUrl: `/exports/${clipId}-sheet.jpg`,
      brollUrl,
      brollEngine,
      startSec: top.startSec,
      endSec: top.endSec,
      layout: top.recommendedLayout,
      captionTheme: 'amber-bold',
      cues,
      review,
      createdAt: new Date().toISOString(),
    };

    const recordPath = path.join(EXPORTS_DIR, `${clipId}-record.json`);
    await fs.writeFile(recordPath, JSON.stringify(record, null, 2), 'utf8');

    console.log(`\n[Done] ${outputVideoPath}`);
    console.log(
      `  Specs:    ${probe.width}x${probe.height} | ${probe.durationSec.toFixed(1)}s | Audio=${probe.hasAudio} | QA=${review.overallScore}/100`
    );
    console.log(`  Title:    ${review.youtubeTitle}`);
    console.log(`  OpenFilm: ${openfilmPath}`);
    console.log(`  Record:   ${recordPath}`);
  } finally {
    if (tempSliceToClean) {
      await fs.unlink(tempSliceToClean).catch(() => undefined);
    }
  }
}

void main().catch((err) => {
  console.error('[CutCraft Auto Error]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
