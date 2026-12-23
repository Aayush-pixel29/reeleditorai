# AGENTS.md: ReelEditorAI ("CutCraft") studio

Read this fully, then read README.md and the code before changing anything. Facts about APIs and policies were checked on 23 Dec 2026. Re-check them before relying on them.

## 1. Product

One local web app (http://127.0.0.1:3000) with one chat and two modes:

- **Clip mode:** user gives a podcast link or file -> find best moments -> edit in our style -> preview -> approve -> YouTube.
- **AI video mode:** user gives a topic (or says "pick one") -> script -> voice -> visuals -> preview -> approve -> YouTube.

Layout: history and library on the left, chat in the middle, live preview with timeline and captions on the right. Default schedule: alternate days (clip, AI video, clip...). The user can override in chat.

## 2. Hard rules
- Extend this repo. Do NOT rewrite it or swap the stack (React 19, Vite, Express, Remotion, FFmpeg, @google/genai).
- Free services only. No paid API, no card-required service. If something needs money, stop and say so.
- Nothing goes public without the user pressing Approve & Publish. Upload as private first.
- Never invent data: no fake word timings, face positions, render success or upload status. Show the error.
- Before clipping, ask: "Do you own this podcast or have permission to clip it?" Store the answer. No = no upload.
- Never copy another creator's handle, logo or watermark. The reference belongs to @p4van.visuals; copy the style only.
- Secrets stay in .env. Keep the existing CSRF and tunnel guards.
- Shell is Windows PowerShell. Python runs in .venv.

## 3. Already in the repo (verify, then keep)

Chat agent and panel, Remotion live preview, 7 scene types, style JSON presets, yt-dlp import, YouTube json3 / faster-whisper word timings, FFmpeg cutting, -14 LUFS audio, YouTube OAuth, private upload and publish, low-memory render settings, GitHub Actions cloud render. `tsc --noEmit` passed on the 23 Dec commit.

## 4. Gaps to fix, in this order

Finish and test one phase before starting the next.

### Phase 1: clip quality
- Face detection (MediaPipe or OpenCV YuNet, run locally). Today `faceTrackingAvailable` is false and crops are fixed at 0.5 / 0.28 / 0.72.
- Captions: today `SpeakerScene.tsx` shows 3-word chunks that alternate sides. Change to the reference behaviour (section 5).
- Music: add a `music/` folder with a `licenses.json` (track, source, licence, attribution). Mix under speech with FFmpeg sidechain ducking.
- Add `requirements.txt` for the Python tools.

### Phase 2: cleanup
- Remove the `veo-2.0-generate-001` call in `server/podcastAgents.ts`. Video generation has no free API tier.
- Model names come from `.env`. At startup, list available models and fail clearly if the configured one is missing.
- On HTTP 429: back off, then fall back to a Flash-Lite model. Cache transcripts and analysis on disk.

### Phase 3: AI video mode (build on `server/storyGenerator.ts`)
- Writer -> Fact/Policy check -> Voice -> Visuals -> Editor -> Reviewer.
- 2D: Remotion motion graphics plus images.
- 3D: `@remotion/three` scenes (stylised 3D, not photoreal AI footage).
- Images: Cloudflare Workers AI `@cf/black-forest-labs/flux-1-schnell` (10,000 free neurons/day). Fallback: Pexels/Pixabay.
- Voice: keep `edge-tts` (unofficial, may break); add Kokoro (local) as fallback.
- Optional "drop-in clip" slot: user generates clips by hand (e.g. Google Flow free daily credits) and uploads them.

### Phase 4: publish and schedule
- Job states: `queued -> analysing -> editing -> rendering -> needs_review -> approved -> uploaded -> published / failed`. Persist them.
- Windows Task Scheduler creates the day's draft only up to `needs_review`.
- Read `status.privacyStatus` back after upload. Google's docs conflict on whether unaudited projects are locked private.
- Set `status.containsSyntheticMedia` for realistic AI content.
- OAuth consent screen: "Testing" status expires refresh tokens after 7 days. Tell the user to publish the app.
- `videos.insert` default quota: 100 calls/day.

## 5. Style: editorial-contrast

Measured from the reference: 41.6 s, 16:9, 30 fps, -14 LUFS.

- Near-black studio footage alternating with off-white (`#f6f6f6`) graphic cards.
- Small thin sans captions (looks like Poppins), placed left and right of the speaker's head at the same time. Example: "So what" on the left, "should I do?" on the right.
- Words appear one by one, timed to speech; the incoming word fades from grey.
- Key phrase goes huge and bold ("INCREDIBLE IDEAS"), partly behind a black-and-white cut-out figure.
- Two speakers can be composited side by side with the caption on the seam.
- Cards: cut-out collages, small image stacks, scribble overlay on a head, lots of empty space.
- Slow push-in on speaker shots. New visual roughly every 2 to 4 s.
- Own handle moves between corners; short outro card.

Presets: 16:9 (matches the reference) and 9:16 for Shorts. In 9:16, captions go above and below the face.

## 6. Picking clips

Score each candidate 0-10 on: hook in first 3 s, makes sense on its own, one clear idea, emotion or surprise, clean ending. Show the top 5 with timestamps, transcript and reason; the user chooses. Length 30-60 s. A score is a guess, not a promise of views. Later, compare scores with YouTube Analytics and adjust.

## 7. YouTube monetisation guardrails
- Reused content needs real added value (commentary, substantial edits, context). Permission alone is not enough.
- Mass-produced, templated videos are not monetisable, including AI ones.
- So: rotate layouts, add an original hook or take to every video, and warn if a draft is too similar to recent uploads.
- Do not use Spotify audio. Its developer policy bans syncing recordings to video. Use YouTube Audio Library or Pixabay tracks downloaded by the user.

## 8. Chat behaviour
- "Today I want podcast clips" -> ask for link or file and the rights question -> show 5 candidates -> render the chosen ones.
- "Make an AI video" -> ask topic, 2D or 3D, and length (skip what was already said) -> show script -> render.
- Edits in plain words ("bigger captions", "change music") patch the timeline JSON and update the preview.

## 9. Definition of done for each phase

`npm run lint` passes, one real end-to-end run succeeds, the MP4 plays and downloads, and you report what you did not test. Commit per phase.
