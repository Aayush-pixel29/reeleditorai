# CutCraft Studio — YouTube Shorts & Story Video Editor

A local-first YouTube Shorts and story video studio built with **React 19 + Vite + Express**, integrating **Gemini AI (`gemini-3.5-flash-lite`)**, **Edge TTS (Hindi & English)**, **FFmpeg**, **faster-whisper**, **HyperFrames**, and direct **YouTube Data API v3** OAuth & uploads.

## Folder Structure

```text
reeleditorai/
├── src/
│   ├── components/       # Story Generator, Raw Editor, Video Monitor, Content Queue, YouTube Manager, Settings
│   ├── data/             # Presets & 15-day Hindi moral-story YouTube Shorts calendar
│   ├── engine/           # Local 0-token brain, canvas renderer, audio synth, MP4 exporter
│   └── types/            # Shared TypeScript definitions
├── server/
│   ├── videoEngine.ts    # FFmpeg, HyperFrames, faster-whisper, and Edge TTS wrappers
│   └── youtubeApi.ts     # Direct Google OAuth 2.0, resumable uploads, privacy & delete APIs
├── server.ts             # Express API server & Vite middleware (defaults to 127.0.0.1:3000)
├── raw-video/            # Drop source clips here (media ignored by git)
├── style-reference/      # Reference clips & extracted JSON style profile (media ignored by git)
├── exports/              # Rendered Shorts & TTS MP3 output (ignored by git)
├── wrangler.jsonc        # Cloudflare Workers static frontend configuration
└── .env.example          # Environment variable template (no real secrets)
```

## Quick Start

1. **Install Node dependencies**
   ```bash
   npm install
   ```

2. **Install optional Python / CLI video engine tools**
   - **FFmpeg & FFprobe** (on `PATH`)
   - **Edge TTS:** `pip install edge-tts`
   - **Whisper:** `pip install faster-whisper`
   - **HyperFrames:** installed via `npm install` (`devDependency`)

3. **Configure environment**
   Copy `.env.example` to `.env` and fill in your own keys:
   ```env
   GEMINI_API_KEY="your-gemini-api-key"
   GEMINI_MODEL="gemini-3.5-flash-lite"

   YOUTUBE_CLIENT_ID="your-google-oauth-client-id"
   YOUTUBE_CLIENT_SECRET="your-google-oauth-client-secret"
   YOUTUBE_REDIRECT_URI="http://127.0.0.1:3000/api/youtube/oauth/callback"

   PORT=3000
   HOST=127.0.0.1
   ```
   > In Google Cloud Console, enable **YouTube Data API v3**, add `https://www.googleapis.com/auth/youtube` under **Data Access**, and add your YouTube channel Gmail under **Audience → Test users**.

4. **Run locally**
   ```bash
   npm run dev
   ```
   Open `http://127.0.0.1:3000` for full API access (AI scripts, Edge TTS Hindi voiceover, YouTube OAuth login, video management, and direct MP4 uploads).

## Scripts

- `npm run dev` — start Express + Vite dev server
- `npm run lint` — TypeScript type check (`tsc --noEmit`)
- `npm run build` — build production frontend into `dist/`

## Security Notes

- `.env`, `.youtube-token.json`, and generated media files (`*.mp4`, `*.webm`, `*.mp3`) are excluded via `.gitignore`.
- `/api/*` routes are blocked when accessed via Cloudflare tunnel headers (`cf-connecting-ip` / `cf-ray`) so only static media is exposed if tunneled.
- `server/videoEngine.ts` uses `execFile` with sanitized basenames rather than interpolated shell strings.
