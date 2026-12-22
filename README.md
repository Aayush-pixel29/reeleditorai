# CutCraft — Gemini Multi-Agent Podcast-to-Shorts Studio

A single-page, local-first podcast clipper built with **React 19 + Vite + Express + FFmpeg** and a **100% Gemini multi-agent pipeline (`@google/genai`)**.

## Multi-Agent Roles (Gemini-Only)

1. **Manager & Podcast Scout (`gemini-3.5-flash` Multimodal Audio):** Listens directly to the episode audio proxy, summarizes the conversation, detects language & speakers, and ranks the highest-retention 30–60s viral moments with timestamps and 9:16 layout picks.
2. **Kinetic Caption Agent (`gemini-3.5-flash`):** Listens to the exact cut audio slice and generates 2–5 word phrase-synced `.ass` kinetic captions (spoken language, Hindi Devanagari, or English).
3. **Visual B-Roll Agent (`veo-2.0-generate-001` / `gemini-3.1-flash-image` + FFmpeg Motion):** Optional 4-second 9:16 AI B-roll visual cutaway illustrating what the speaker describes while preserving original podcast speech.
4. **FFmpeg Delivery & Vision QA Agent (`ffmpeg` + `ffprobe` + `gemini-3.5-flash` Vision):** Cuts the clip, reframes (`center`, `split-2up` two-speaker stack, or `blur-pad`), burns `.ass` captions, normalizes audio to `-14 LUFS`, inspects a 3-frame contact sheet with Gemini Vision, and drafts YouTube `#Shorts` metadata.

## Project Structure

```text
reeleditorai/
├── src/
│   ├── App.tsx                    # Unified single-page broadcast clipper workspace
│   ├── components/ChannelDrawer.tsx # Slide-over YouTube OAuth & video privacy manager
│   └── types/studio.ts            # Shared TypeScript contracts
├── server/
│   ├── podcastAgents.ts           # 4-agent Gemini orchestrator (Scout, Captions, B-Roll, QA)
│   ├── ffmpegClipper.ts           # Safe execFile FFmpeg/FFprobe/yt-dlp operations
│   └── youtubeApi.ts              # Google OAuth 2.0 & YouTube Data API v3 upload/manage
├── scripts/auto.ts                # Unattended CLI runner (`npm run auto -- <file-or-url>`)
├── server.ts                      # Express server (127.0.0.1:3000) with CSRF & tunnel guards
├── raw-video/                     # Long-form source podcasts (media gitignored)
├── broll/                         # Generated 9:16 Gemini B-roll cutaways (media gitignored)
└── exports/                       # Rendered 1080x1920 Shorts, ASS captions & QA records
```

## Quick Start

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:3000`, upload a long-form podcast or paste a YouTube URL, click **Find best viral clips**, and click **Render 9:16 Short**.
