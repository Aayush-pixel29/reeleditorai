import fs from 'node:fs/promises';
import type { CaptionCue, CaptionTheme, FramingLayout } from '../src/types/studio.js';

const OPENFILM_CUT_NOTE =
  'NOTE Each cue is one subtitle, as cut by hand in OpenFilm Studio.';

function formatVttTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(totalMs / 3_600_000);
  const m = Math.floor(totalMs / 60_000) % 60;
  const s = Math.floor(totalMs / 1000) % 60;
  const ms = totalMs % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Writes an OpenFilm-compatible WebVTT sidecar transcript (`transcripts.mjs` format).
 */
export async function writeOpenFilmVtt(
  cues: CaptionCue[],
  vttPath: string
): Promise<void> {
  const blocks = cues
    .filter((c) => c.text.trim().length > 0 && c.end > c.start)
    .map(
      (c) =>
        `${formatVttTimestamp(c.start)} --> ${formatVttTimestamp(c.end)}\n${escapeHtml(c.text.trim())}`
    );

  const body = `WEBVTT\n\n${OPENFILM_CUT_NOTE}\n\n${blocks.join('\n\n')}\n`;
  await fs.writeFile(vttPath, body, 'utf8');
}

/**
 * Emits an OpenFilm Protocol 0.1 (`plugins/film/SPEC.md`) `film.html` composition
 * using W3C Media Fragments (`#t=in,out`), `--of-fill`, `overrides` JSON, and a
 * deterministic `window.film = { frame(t) }` kinetic caption layer.
 */
export async function writeOpenFilmProjectHtml(options: {
  htmlPath: string;
  title: string;
  mediaSrc: string;
  mediaFragmentStartSec: number;
  mediaFragmentEndSec: number;
  layout: FramingLayout;
  captionTheme: CaptionTheme;
  cues: CaptionCue[];
  brollSrc?: string;
}): Promise<void> {
  const dur = Math.max(1, Number((options.mediaFragmentEndSec - options.mediaFragmentStartSec).toFixed(2)));
  const fillMode = options.layout === 'blur-pad' ? 'blur' : 'cover';
  const overridesJson = JSON.stringify([
    {
      prop: 'layout',
      value: options.layout,
      captionTheme: options.captionTheme,
    },
  ]);

  const cuesJson = JSON.stringify(
    options.cues.map((c) => ({
      start: Number(c.start.toFixed(2)),
      end: Number(c.end.toFixed(2)),
      text: c.text,
    }))
  );

  const accentColor =
    options.captionTheme === 'amber-bold' ? '#f59e0b' : '#ededed';
  const boxBg =
    options.captionTheme === 'studio-box'
      ? 'rgba(20, 20, 21, 0.84)'
      : 'transparent';

  const brollSection = options.brollSrc
    ? `\n  <!-- Track 2: Gemini AI B-Roll Cutaway (1.5s – 5.5s) -->
  <section id="broll" style="position:fixed;inset:0;pointer-events:none">
    <video src="${escapeHtml(options.brollSrc)}#t=0,4" at="1.5" duration="4" muted style="width:100%;height:100%;object-fit:cover"></video>
  </section>`
    : '';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=1080, height=1920">
  <meta name="openfilm:protocol" content="0.1">
  <meta name="openfilm:fps" content="30">
  <title>${escapeHtml(options.title)}</title>
  <style>
    html, body {
      margin: 0;
      width: 1080px;
      height: 1920px;
      background: #141415;
      overflow: hidden;
      font-family: Inter, system-ui, sans-serif;
    }
    #caption-pill {
      position: fixed;
      left: 80px;
      right: 80px;
      bottom: 320px;
      text-align: center;
      font-size: 64px;
      font-weight: 800;
      line-height: 1.18;
      color: ${accentColor};
      background: ${boxBg};
      padding: 16px 28px;
      border-radius: 18px;
      text-shadow: 0 4px 18px rgba(0, 0, 0, 0.85);
      pointer-events: none;
    }
  </style>
</head>
<body>
  <!-- Track 1: Linked Source Media via W3C Media Fragment (#t=in,out) -->
  <section id="footage">
    <video
      src="${escapeHtml(options.mediaSrc)}#t=${options.mediaFragmentStartSec.toFixed(2)},${options.mediaFragmentEndSec.toFixed(2)}"
      at="0"
      duration="${dur}"
      style="width:1080px;height:1920px;object-fit:${fillMode};--of-fill:${fillMode}"
      overrides='${escapeHtml(overridesJson)}'
    ></video>
  </section>${brollSection}

  <!-- Track 3: Deterministic Frame-Exact Kinetic Captions (OpenFilm window.film.frame) -->
  <section id="captions" at="0" duration="${dur}">
    <div id="caption-pill"></div>
  </section>

  <script>
    const CUES = ${cuesJson};
    const pill = document.getElementById('caption-pill');
    function renderAt(t) {
      const active = CUES.find((c) => t >= c.start && t <= c.end);
      if (!pill) return;
      pill.textContent = active ? active.text : '';
      pill.style.opacity = active ? '1' : '0';
    }
    // OpenFilm Protocol 0.1 deterministic frame hook
    window.film = {
      duration: ${dur},
      fps: 30,
      frame(t) {
        renderAt(t);
      }
    };
    const vid = document.querySelector('#footage video');
    if (vid) {
      vid.addEventListener('timeupdate', () => {
        renderAt(Math.max(0, vid.currentTime - ${options.mediaFragmentStartSec.toFixed(2)}));
      });
    }
  </script>
</body>
</html>
`;

  await fs.writeFile(options.htmlPath, html, 'utf8');
}
