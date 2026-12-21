import 'dotenv/config';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  generateEdgeTts,
  listFolderFiles,
  probeEngineCapabilities,
  processShortWithFfmpeg,
  renderHyperframesComposition,
  sanitizeSafeFilename,
  transcribeWithWhisper,
} from './server/videoEngine.js';
import {
  buildYouTubeAuthUrl,
  createOAuthState,
  deleteYouTubeVideo,
  exchangeCodeForYouTubeToken,
  getYouTubeOAuthConfig,
  listMyYouTubeVideos,
  readStoredYouTubeToken,
  updateYouTubeVideoPrivacy,
  uploadVideoToYouTube,
} from './server/youtubeApi.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const isProd = process.env.NODE_ENV === 'production';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const OLLAMA_URL = (process.env.OLLAMA_URL || '').trim();
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2';
const ALLOW_LOCAL_MCP = process.env.ALLOW_LOCAL_MCP !== 'false';

const ALLOWED_MCP_TOOLS = new Set([
  'publish_youtube_short',
  'publish_youtube_video',
  'create_video_draft',
  'list_channel_videos',
  'get_video_analytics',
  'update_video_metadata',
  'schedule_youtube_short',
]);

const app = express();
app.use(express.json({ limit: '4mb' }));

// Block /api/* when accessed through a public cloudflared tunnel so only /exports/* is exposed
app.use('/api', (req, res, next) => {
  if (req.headers['cf-connecting-ip'] || req.headers['cf-ray']) {
    return res.status(403).json({
      ok: false,
      error: 'API routes are restricted to localhost and blocked over public tunnels.',
    });
  }
  return next();
});

const EXPORTS_DIR = path.resolve(__dirname, 'exports');
const RAW_VIDEO_DIR = path.resolve(__dirname, 'raw-video');
const STYLE_REF_DIR = path.resolve(__dirname, 'style-reference');
const YOUTUBE_TOKEN_PATH = path.resolve(__dirname, '.youtube-token.json');
const pendingOAuthStates = new Map<string, number>();

async function ensureExportsDir() {
  await Promise.all([
    fs.mkdir(EXPORTS_DIR, { recursive: true }),
    fs.mkdir(RAW_VIDEO_DIR, { recursive: true }),
    fs.mkdir(STYLE_REF_DIR, { recursive: true }),
  ]);
}

function sanitizeExportFilename(raw: string): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._-]/g, '-');
  if (!base.endsWith('.mp4') && !base.endsWith('.webm')) {
    return `${base || 'short'}.mp4`;
  }
  return base;
}

// Serve studio media folders (supports byte-range requests)
app.use(
  '/exports',
  express.static(EXPORTS_DIR, {
    acceptRanges: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.mp4')) res.setHeader('Content-Type', 'video/mp4');
      if (filePath.endsWith('.webm')) res.setHeader('Content-Type', 'video/webm');
    },
  })
);
app.use('/raw-video', express.static(RAW_VIDEO_DIR, { acceptRanges: true }));
app.use('/style-reference', express.static(STYLE_REF_DIR, { acceptRanges: true }));

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({ apiKey });
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function isPrivateOrMetadataIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 169 && b === 254) return true; // cloud metadata / link-local
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 0) return true;
    if (a === 127) return !ALLOW_LOCAL_MCP;
    return false;
  }
  const lower = clean.toLowerCase();
  if (lower === '::1') return !ALLOW_LOCAL_MCP;
  if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  return false;
}

async function isSafeMcpUrl(raw: string): Promise<boolean> {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host.startsWith('169.254.')
    ) {
      return false;
    }
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return ALLOW_LOCAL_MCP;
    }
    if (net.isIP(host)) {
      return !isPrivateOrMetadataIp(host);
    }
    const resolved = await dns.lookup(host, { all: true }).catch(() => []);
    if (resolved.length === 0) return false;
    return resolved.every((entry) => !isPrivateOrMetadataIp(entry.address));
  } catch {
    return false;
  }
}

async function generateCompactJson(
  systemInstruction: string,
  userInput: string
): Promise<{ rawText: string; provider: 'gemini' | 'ollama' }> {
  const ai = getGeminiClient();
  if (ai) {
    const candidates = Array.from(
      new Set([GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash-lite'])
    );
    let lastError: unknown = null;

    for (const model of candidates) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: userInput,
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              temperature: 0.7,
            },
          });
          const rawText = stripJsonFences(response.text || '{}');
          return { rawText, provider: 'gemini' };
        } catch (err: unknown) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('429');
          const isMissingModel = msg.includes('404') || msg.includes('NOT_FOUND');
          if (isMissingModel) break; // jump immediately to next fallback model
          if (isTransient && attempt === 0) {
            await new Promise((r) => setTimeout(r, 900));
            continue;
          }
          break;
        }
      }
    }

    const msg = lastError instanceof Error ? lastError.message : String(lastError || 'Gemini unavailable');
    if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
      throw Object.assign(
        new Error('Gemini is temporarily busy (high demand spike). Wait a few seconds and retry, or switch to Local (0t) mode.'),
        { code: 'HIGH_DEMAND', status: 503 }
      );
    }
    throw lastError;
  }

  if (OLLAMA_URL) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      const resp = await fetch(`${OLLAMA_URL.replace(/\/$/, '')}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: OLLAMA_MODEL,
          stream: false,
          format: 'json',
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userInput },
          ],
        }),
      });
      if (!resp.ok) {
        throw new Error(`Ollama responded with HTTP ${resp.status}`);
      }
      const data = await resp.json();
      const rawText = stripJsonFences(data?.message?.content || '{}');
      return { rawText, provider: 'ollama' };
    } finally {
      clearTimeout(timeout);
    }
  }

  throw Object.assign(
    new Error(
      'No cloud AI key or local Ollama server configured. Switch to 0-Token Local Mode to keep creating offline with zero limits.'
    ),
    { code: 'NO_API_KEY', status: 503 }
  );
}

/**
 * Parses either a standard JSON-RPC response or an MCP Streamable HTTP SSE stream.
 */
async function parseMcpResponse(rpcResponse: Response): Promise<Record<string, unknown>> {
  const contentType = rpcResponse.headers.get('content-type') || '';
  const bodyText = await rpcResponse.text();

  if (contentType.includes('text/event-stream') || bodyText.startsWith('event:') || bodyText.startsWith('data:')) {
    const dataLines = bodyText
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    for (let i = dataLines.length - 1; i >= 0; i -= 1) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
        // continue
      }
    }
    return {};
  }

  try {
    return JSON.parse(bodyText);
  } catch {
    return {};
  }
}

async function sendMcpJsonRpc(
  serverUrl: string,
  authToken: string | undefined,
  method: string,
  params: Record<string, unknown>,
  timeoutMs: number
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const effectiveToken = (typeof authToken === 'string' && authToken.trim()) || process.env.MCP_AUTH_TOKEN || '';

  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (effectiveToken) {
    baseHeaders.Authorization = `Bearer ${effectiveToken}`;
  }

  try {
    // Try MCP Streamable HTTP initialize first if server uses sessions (non-fatal if stateless)
    let sessionId: string | null = null;
    try {
      const initResp = await fetch(serverUrl, {
        method: 'POST',
        headers: baseHeaders,
        redirect: 'error',
        signal: controller.signal,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'init-1',
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'cutcraft-studio', version: '1.0.0' },
          },
        }),
      });
      sessionId = initResp.headers.get('mcp-session-id');
    } catch {
      // Stateless JSON-RPC servers may ignore or reject initialize; continue directly
    }

    const callHeaders = sessionId
      ? { ...baseHeaders, 'Mcp-Session-Id': sessionId }
      : baseHeaders;

    const rpcResponse = await fetch(serverUrl, {
      method: 'POST',
      headers: callHeaders,
      redirect: 'error',
      signal: controller.signal,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params,
      }),
    });

    const data = await parseMcpResponse(rpcResponse);
    return { status: rpcResponse.status, ok: rpcResponse.ok, data };
  } finally {
    clearTimeout(timeout);
  }
}

app.get('/api/health', (_req, res) => {
  const hasGeminiKey = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  res.json({
    ok: true,
    aiConfigured: hasGeminiKey || Boolean(OLLAMA_URL),
    provider: hasGeminiKey ? 'gemini' : OLLAMA_URL ? 'ollama' : 'local-only',
    model: hasGeminiKey ? GEMINI_MODEL : OLLAMA_URL ? OLLAMA_MODEL : '0-token-local',
  });
});

/**
 * Ultra-low-token multi-part cartoon story planner.
 * Generates ONLY compact scene instructions (JSON) so visual animation
 * renders locally at 0 image/video API tokens.
 */
app.post('/api/ai/plan-story', async (req, res) => {
  try {
    const { prompt, partsCount = 1, style = 'lofi-anime', language = 'hi' } = req.body ?? {};
    if (typeof prompt !== 'string' || prompt.trim().length < 3) {
      return res.status(400).json({ error: 'Provide a story idea of at least 3 characters.' });
    }

    const safeParts = Math.min(5, Math.max(1, Number(partsCount) || 1));
    const langInstruction =
      language === 'hi'
        ? 'Write all narration, hook, cliffhanger/lesson, title, and caption in natural conversational Hindi (Devanagari script) suitable for Hindi Edge TTS voiceover, with a meaningful moral/life lesson.'
        : 'Write all narration, hook, and lesson in punchy English with a meaningful life lesson.';
    const systemInstruction = `You are a concise YouTube Shorts & moral-story video director. ${langInstruction} Return ONLY valid JSON matching this schema for a ${safeParts === 1 ? 'complete standalone 1-video story with a strong moral lesson' : `${safeParts}-part story series`} in "${style}" style:
{
  "title": "string",
  "characterName": "string",
  "characterArchetype": "robot|fox|detective|cat|traveler|astronaut|ninja|wizard|chef",
  "musicMood": "midnight-lofi|indie-upbeat|mystery-pulse|warm-acoustic|retro-synth|cartoon-plucks",
  "parts": [
    {
      "partNumber": 1,
      "title": "string",
      "hook": "string",
      "cliffhanger": "string",
      "caption": "string",
      "hashtags": ["#tag"],
      "scenes": [
        {
          "backdrop": "tokyo-rain|midnight-cafe|metro-station|rooftop-sunset|forest-lanterns|neon-alley|cozy-bedroom|desert-highway|space-nebula|snowy-temple|ocean-sunset",
          "mood": "curious|happy|determined|surprised|calm|mysterious",
          "action": "idle|walk|run|jump|float|think|celebrate",
          "camera": "zoom-in|zoom-out|pan-left|pan-right|gentle-float|dramatic-push",
          "weather": "none|rain|fireflies|snow|sparkles|speedlines",
          "prop": "vinyl|lantern|ramen|key|umbrella|letter|compass|none",
          "narration": "6-12 punchy words",
          "headline": "optional 2-4 word card"
        }
      ]
    }
  ]
}
Each part MUST have exactly 3 scenes connecting directly to the next part.`;

    const userInput = `Story idea: ${prompt.trim().slice(0, 280)}. Parts: ${safeParts}. Keep total text tight to minimize tokens.`;
    const { rawText, provider } = await generateCompactJson(systemInstruction, userInput);

    let plan: unknown;
    try {
      plan = JSON.parse(rawText);
    } catch {
      return res.status(502).json({
        code: 'INVALID_JSON',
        error: 'AI returned malformed JSON. Switch to 0-Token Local Mode to generate instantly.',
      });
    }

    const promptTokens = provider === 'ollama' ? 0 : estimateTokens(systemInstruction + userInput);
    const outputTokens = provider === 'ollama' ? 0 : estimateTokens(rawText);

    return res.json({
      plan,
      provider,
      usage: {
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    });
  } catch (err: unknown) {
    const customErr = err as { code?: string; status?: number; message?: string };
    const message = customErr?.message || 'Failed to generate AI story plan.';
    const status =
      customErr?.status ||
      (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
        ? 429
        : message.includes('403') || message.includes('API_KEY_INVALID')
          ? 403
          : 500);
    return res.status(status).json({
      code: customErr?.code || (status === 429 ? 'QUOTA_EXCEEDED' : 'AI_ERROR'),
      error: message,
    });
  }
});

/**
 * Ultra-low-token Raw Video Edit Directive parser.
 * Converts natural language editing requests into structured timeline/grade/caption patches.
 */
app.post('/api/ai/edit-raw', async (req, res) => {
  try {
    const { instruction, duration = 12 } = req.body ?? {};
    if (typeof instruction !== 'string' || instruction.trim().length < 2) {
      return res.status(400).json({ error: 'Enter an editing instruction.' });
    }

    const safeDur = Math.max(2, Math.min(300, Number(duration) || 12));
    const systemInstruction = `You are a terse video editing command compiler. Given a user prompt and clip duration (${safeDur}s), emit ONLY valid JSON matching:
{
  "summary": "short description of edits applied",
  "trimStart": 0,
  "trimEnd": ${safeDur},
  "playbackRate": 1.0,
  "gradePreset": "none|cinematic-warm|noir-contrast|vintage-film|vibrant-reel|cool-midnight",
  "zoom": 1.0,
  "fontFamily": "optional CSS font name",
  "subtitleColor": "optional hex",
  "subtitleBoxStyle": "none|shadow|solid-box|highlight-word|outline-bold",
  "musicTrackId": "none|midnight-lofi|indie-upbeat|mystery-pulse|warm-acoustic|retro-synth|cartoon-plucks",
  "overlayHeadline": "optional short title",
  "subtitles": [{"start": 0.2, "end": 3.5, "text": "punchy line"}]
}
Only include fields relevant to the edit request.`;

    const userInput = `Clip duration: ${safeDur}s. Edit request: ${instruction.trim().slice(0, 260)}`;
    const { rawText, provider } = await generateCompactJson(systemInstruction, userInput);

    let patch: unknown;
    try {
      patch = JSON.parse(rawText);
    } catch {
      return res.status(502).json({
        code: 'INVALID_JSON',
        error: 'AI returned malformed edit JSON. Use 0-Token Local Edit Mode instead.',
      });
    }

    const promptTokens = provider === 'ollama' ? 0 : estimateTokens(systemInstruction + userInput);
    const outputTokens = provider === 'ollama' ? 0 : estimateTokens(rawText);

    return res.json({
      patch,
      provider,
      usage: {
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    });
  } catch (err: unknown) {
    const customErr = err as { code?: string; status?: number; message?: string };
    const message = customErr?.message || 'Failed to parse edit directive.';
    const status =
      customErr?.status ||
      (message.includes('429') || message.includes('RESOURCE_EXHAUSTED') ? 429 : 500);
    return res.status(status).json({
      code: customErr?.code || (status === 429 ? 'QUOTA_EXCEEDED' : 'AI_ERROR'),
      error: message,
    });
  }
});

/**
 * YouTube MCP JSON-RPC Bridge: tests connectivity to a user-provided
 * Model Context Protocol server endpoint (`tools/list`).
 */
app.post('/api/youtube-mcp/test', async (req, res) => {
  try {
    const { serverUrl, authToken } = req.body ?? {};
    if (typeof serverUrl !== 'string' || !(await isSafeMcpUrl(serverUrl))) {
      return res.status(400).json({
        connected: false,
        error: 'Provide a valid public http(s):// or local MCP server URL.',
      });
    }

    const result = await sendMcpJsonRpc(serverUrl, authToken, 'tools/list', {}, 8000);
    if (!result.ok) {
      return res.status(502).json({
        connected: false,
        error: `MCP server responded with HTTP ${result.status}.`,
      });
    }

    const rpcResult = result.data?.result as { tools?: unknown[] } | undefined;
    const tools = Array.isArray(rpcResult?.tools) ? rpcResult.tools : [];
    return res.json({
      connected: true,
      tools,
      endpoint: serverUrl,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Could not reach MCP endpoint.';
    return res.status(502).json({
      connected: false,
      error: message,
    });
  }
});

/**
 * YouTube MCP Tool Action: invokes an allowlisted YouTube MCP tool
 * (`publish_youtube_short`, `publish_youtube_video`, `list_channel_videos`, `get_video_analytics`, etc.).
 */
app.post('/api/youtube-mcp/publish', async (req, res) => {
  try {
    const { serverUrl, authToken, toolName = 'publish_youtube_short', payload } = req.body ?? {};
    if (typeof serverUrl !== 'string' || !(await isSafeMcpUrl(serverUrl))) {
      return res.status(400).json({
        ok: false,
        error: 'Configure a reachable YouTube MCP server URL before invoking tools.',
      });
    }
    if (typeof toolName !== 'string' || !ALLOWED_MCP_TOOLS.has(toolName)) {
      return res.status(400).json({
        ok: false,
        error: `Tool "${String(toolName)}" is not in the YouTube MCP allowlist.`,
      });
    }

    // 60s timeout to accommodate YouTube Data API video upload & processing
    const result = await sendMcpJsonRpc(
      serverUrl,
      authToken,
      'tools/call',
      {
        name: toolName,
        arguments: payload ?? {},
      },
      60000
    );

    const rpcError = result.data?.error as { message?: string } | undefined;
    if (!result.ok || rpcError) {
      return res.status(502).json({
        ok: false,
        error: rpcError?.message || `MCP call failed with HTTP ${result.status}.`,
      });
    }

    return res.json({ ok: true, result: result.data?.result ?? result.data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'MCP tool call failed.';
    return res.status(502).json({ ok: false, error: message });
  }
});

/**
 * Direct Google YouTube Data API v3 OAuth & Upload Routes
 */
app.get('/api/youtube/oauth/status', async (_req, res) => {
  const cfg = getYouTubeOAuthConfig();
  const stored = await readStoredYouTubeToken(YOUTUBE_TOKEN_PATH);
  return res.json({
    ok: true,
    configured: cfg.configured,
    connected: Boolean(stored?.refresh_token),
    channel: stored?.channel || null,
    redirectUri: cfg.redirectUri,
  });
});

app.get('/api/youtube/oauth/start', (_req, res) => {
  const cfg = getYouTubeOAuthConfig();
  if (!cfg.configured) {
    return res.status(500).send('YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are not set in .env');
  }
  const state = createOAuthState();
  pendingOAuthStates.set(state, Date.now() + 10 * 60_000);
  return res.redirect(buildYouTubeAuthUrl(state));
});

app.get('/api/youtube/oauth/callback', async (req, res) => {
  try {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const errParam = typeof req.query.error === 'string' ? req.query.error : '';

    if (errParam) {
      return res.status(400).send(`Google OAuth error: ${errParam}`);
    }
    const expiresAt = pendingOAuthStates.get(state);
    pendingOAuthStates.delete(state);
    if (!code || !expiresAt || Date.now() > expiresAt) {
      return res.status(400).send('Invalid or expired OAuth state. Please try connecting again.');
    }

    const stored = await exchangeCodeForYouTubeToken(code, YOUTUBE_TOKEN_PATH);
    const channelName = stored.channel?.title || 'Your YouTube Channel';
    return res.send(`<!doctype html><html><body style="font-family:system-ui;background:#0b0e14;color:#e2e8f0;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
      <div style="text-align:center;max-width:420px;padding:24px;border:1px solid #1e293b;border-radius:12px;background:#111622">
        <h2 style="color:#34d399;margin:0 0 8px">YouTube Connected!</h2>
        <p style="font-size:14px;color:#94a3b8;margin:0 0 16px">Authorized channel: <strong style="color:#fff">${channelName.replace(/</g, '&lt;')}</strong></p>
        <p style="font-size:12px;color:#64748b">You can close this tab and return to CutCraft Studio.</p>
        <script>if (window.opener) { window.opener.postMessage({ type: 'youtube-oauth-connected' }, '*'); setTimeout(() => window.close(), 1200); }</script>
      </div></body></html>`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'OAuth callback failed';
    return res.status(500).send(`YouTube OAuth failed: ${msg}`);
  }
});

app.get('/api/youtube/videos', async (_req, res) => {
  try {
    const videos = await listMyYouTubeVideos(YOUTUBE_TOKEN_PATH);
    return res.json({ ok: true, videos });
  } catch (err: unknown) {
    return res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to list videos.' });
  }
});

app.patch('/api/youtube/videos/:videoId/privacy', async (req, res) => {
  try {
    const videoId = req.params.videoId.replace(/[^a-zA-Z0-9_-]/g, '');
    const privacyStatus = req.body?.privacyStatus;
    if (!videoId || (privacyStatus !== 'private' && privacyStatus !== 'unlisted' && privacyStatus !== 'public')) {
      return res.status(400).json({ ok: false, error: 'Provide valid videoId and privacyStatus.' });
    }
    const updated = await updateYouTubeVideoPrivacy(YOUTUBE_TOKEN_PATH, videoId, privacyStatus);
    return res.json({ ok: true, updated });
  } catch (err: unknown) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to update privacy.' });
  }
});

app.post('/api/youtube/videos/make-all-private', async (_req, res) => {
  try {
    const videos = await listMyYouTubeVideos(YOUTUBE_TOKEN_PATH);
    const updated: string[] = [];
    for (const v of videos) {
      if (v.videoId && v.privacyStatus !== 'private') {
        await updateYouTubeVideoPrivacy(YOUTUBE_TOKEN_PATH, v.videoId, 'private');
        updated.push(v.videoId);
      }
    }
    return res.json({ ok: true, updatedCount: updated.length, updatedIds: updated });
  } catch (err: unknown) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Bulk privacy update failed.' });
  }
});

app.delete('/api/youtube/videos/:videoId', async (req, res) => {
  try {
    const videoId = req.params.videoId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!videoId) return res.status(400).json({ ok: false, error: 'Invalid videoId.' });
    const result = await deleteYouTubeVideo(YOUTUBE_TOKEN_PATH, videoId);
    return res.json({ ok: true, ...result });
  } catch (err: unknown) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to delete video.' });
  }
});

app.post('/api/youtube/oauth/disconnect', async (_req, res) => {
  try {
    await fs.unlink(YOUTUBE_TOKEN_PATH).catch(() => undefined);
    return res.json({ ok: true });
  } catch {
    return res.json({ ok: true });
  }
});

app.post('/api/youtube/upload', async (req, res) => {
  try {
    const {
      filename,
      title = 'CutCraft Short #Shorts',
      description = '',
      tags = ['Shorts'],
      privacyStatus = 'private',
      selfDeclaredMadeForKids = false,
    } = req.body ?? {};

    if (typeof filename !== 'string' || !filename.trim()) {
      return res.status(400).json({ ok: false, error: 'Select a rendered .mp4 file from exports/ to upload.' });
    }
    const safeName = sanitizeExportFilename(filename);
    const videoFilePath = path.join(EXPORTS_DIR, safeName);
    await fs.access(videoFilePath);

    const safePrivacy =
      privacyStatus === 'public' || privacyStatus === 'unlisted' ? privacyStatus : 'private';

    const uploaded = await uploadVideoToYouTube({
      tokenPath: YOUTUBE_TOKEN_PATH,
      videoFilePath,
      title: String(title),
      description: String(description),
      tags: Array.isArray(tags) ? tags.map(String) : [],
      privacyStatus: safePrivacy,
      selfDeclaredMadeForKids: Boolean(selfDeclaredMadeForKids),
    });

    return res.json({ ok: true, uploaded });
  } catch (err: unknown) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Direct YouTube upload failed.',
    });
  }
});

/**
 * Local Export Staging (0-card replacement for Cloudflare R2):
 * Saves rendered .mp4/.webm to ./exports/ so a free cloudflared quick tunnel
 * (trycloudflare.com) can serve it over HTTPS to Instagram's Reels API.
 */
app.post(
  '/api/exports/save',
  express.raw({ type: ['video/mp4', 'video/webm', 'application/octet-stream'], limit: '100mb' }),
  async (req, res) => {
    try {
      await ensureExportsDir();
      const rawName = String(req.query.filename || `cutcraft-reel-${Date.now()}.mp4`);
      const filename = sanitizeExportFilename(rawName);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ ok: false, error: 'Empty video payload.' });
      }
      const targetPath = path.join(EXPORTS_DIR, filename);
      await fs.writeFile(targetPath, req.body);
      return res.json({
        ok: true,
        filename,
        localPath: `/exports/${filename}`,
        sizeBytes: req.body.length,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to stage local video.';
      return res.status(500).json({ ok: false, error: msg });
    }
  }
);

app.get('/api/exports/list', async (_req, res) => {
  try {
    await ensureExportsDir();
    const entries = await fs.readdir(EXPORTS_DIR, { withFileTypes: true });
    const files = await Promise.all(
      entries
        .filter((e) => e.isFile() && (e.name.endsWith('.mp4') || e.name.endsWith('.webm')))
        .map(async (e) => {
          const stat = await fs.stat(path.join(EXPORTS_DIR, e.name));
          return {
            filename: e.name,
            localPath: `/exports/${e.name}`,
            sizeBytes: stat.size,
            updatedAt: stat.mtime.toISOString(),
          };
        })
    );
    files.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return res.json({ ok: true, files });
  } catch (err: unknown) {
    return res.status(500).json({ ok: false, error: String(err) });
  }
});

app.delete('/api/exports/:filename', async (req, res) => {
  try {
    const filename = sanitizeExportFilename(req.params.filename);
    await fs.unlink(path.join(EXPORTS_DIR, filename));
    return res.json({ ok: true });
  } catch {
    return res.status(404).json({ ok: false, error: 'File not found.' });
  }
});

/**
 * Local Video Engine: returns tool availability (FFmpeg, HyperFrames, Whisper, Edge TTS)
 * and lists files inside raw-video/, style-reference/, and exports/.
 */
app.get('/api/engine/status', async (_req, res) => {
  try {
    await ensureExportsDir();
    const [capabilities, rawVideos, styleRefs, exportsList] = await Promise.all([
      probeEngineCapabilities(),
      listFolderFiles(RAW_VIDEO_DIR, 'raw'),
      listFolderFiles(STYLE_REF_DIR, 'style'),
      listFolderFiles(EXPORTS_DIR, 'export'),
    ]);
    return res.json({
      ok: true,
      capabilities,
      folders: {
        rawVideo: rawVideos,
        styleReference: styleRefs,
        exports: exportsList,
      },
    });
  } catch (err: unknown) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

/**
 * Generates an Edge TTS voiceover MP3 into exports/.
 */
app.post('/api/engine/tts', async (req, res) => {
  try {
    const { text, voice = 'en-US-AndrewNeural', rate = '+0%', filename } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ ok: false, error: 'Provide narration text for Edge TTS.' });
    }
    await ensureExportsDir();
    const safeName = sanitizeSafeFilename(
      typeof filename === 'string' && filename.trim() ? filename : `voiceover-${Date.now()}.mp3`,
      '.mp3'
    );
    const outPath = path.join(EXPORTS_DIR, safeName.endsWith('.mp3') ? safeName : `${safeName}.mp3`);
    await generateEdgeTts(text.trim().slice(0, 4000), String(voice), String(rate), outPath);
    return res.json({ ok: true, filename: path.basename(outPath), localPath: `/exports/${path.basename(outPath)}` });
  } catch (err: unknown) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Edge TTS failed.' });
  }
});

/**
 * Transcribes a file from raw-video/ or exports/ using faster-whisper.
 */
app.post('/api/engine/transcribe', async (req, res) => {
  try {
    const { folder = 'raw-video', filename, modelSize = 'base' } = req.body ?? {};
    if (typeof filename !== 'string' || !filename.trim()) {
      return res.status(400).json({ ok: false, error: 'Provide filename to transcribe.' });
    }
    const baseDir = folder === 'exports' ? EXPORTS_DIR : RAW_VIDEO_DIR;
    const safeName = sanitizeSafeFilename(filename);
    const inputPath = path.join(baseDir, safeName);
    await fs.access(inputPath);
    const cues = await transcribeWithWhisper(inputPath, String(modelSize));
    return res.json({ ok: true, cues });
  } catch (err: unknown) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Whisper transcription failed.' });
  }
});

/**
 * Processes a raw-video/ clip with FFmpeg into a 9:16 1080x1920 Short in exports/.
 */
app.post('/api/engine/ffmpeg/process', async (req, res) => {
  try {
    const { inputFilename, outputFilename, audioFilename, trimStart, duration } = req.body ?? {};
    if (typeof inputFilename !== 'string' || !inputFilename.trim()) {
      return res.status(400).json({ ok: false, error: 'Provide inputFilename from raw-video/.' });
    }
    await ensureExportsDir();
    const inputVideoPath = path.join(RAW_VIDEO_DIR, sanitizeSafeFilename(inputFilename));
    await fs.access(inputVideoPath);

    const outName = sanitizeExportFilename(
      typeof outputFilename === 'string' && outputFilename.trim()
        ? outputFilename
        : `yt-short-${Date.now()}.mp4`
    );
    const outputVideoPath = path.join(EXPORTS_DIR, outName);
    const audioPath =
      typeof audioFilename === 'string' && audioFilename.trim()
        ? path.join(EXPORTS_DIR, sanitizeSafeFilename(audioFilename, '.mp3'))
        : undefined;

    await processShortWithFfmpeg({
      inputVideoPath,
      outputVideoPath,
      audioPath,
      trimStart: typeof trimStart === 'number' ? trimStart : undefined,
      duration: typeof duration === 'number' ? duration : undefined,
    });

    return res.json({ ok: true, filename: outName, localPath: `/exports/${outName}` });
  } catch (err: unknown) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'FFmpeg processing failed.' });
  }
});

/**
 * Renders a HyperFrames HTML composition directory to MP4 in exports/.
 */
app.post('/api/engine/hyperframes/render', async (req, res) => {
  try {
    const { outputFilename } = req.body ?? {};
    await ensureExportsDir();
    const outName = sanitizeExportFilename(
      typeof outputFilename === 'string' && outputFilename.trim()
        ? outputFilename
        : `hyperframes-short-${Date.now()}.mp4`
    );
    const outputVideoPath = path.join(EXPORTS_DIR, outName);
    await renderHyperframesComposition(__dirname, outputVideoPath);
    return res.json({ ok: true, filename: outName, localPath: `/exports/${outName}` });
  } catch (err: unknown) {
    return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'HyperFrames render failed.' });
  }
});

/**
 * YouTube Content Reviewer Agent: evaluates a generated Short's hook, pacing,
 * safe-zone compliance, and YouTube Title/Description/Tag SEO.
 */
app.post('/api/ai/review-reel', async (req, res) => {
  try {
    const { title, hook, cliffhanger, caption, hashtags = [], scenesCount = 3, durationSec = 12 } =
      req.body ?? {};
    const systemInstruction = `You are a YouTube Shorts Content Reviewer Agent. Score this Short compactly and return ONLY valid JSON:
{
  "overallScore": 84,
  "hookScore": 8,
  "pacingScore": 9,
  "safeZoneScore": 9,
  "seoScore": 8,
  "verdict": "1-sentence verdict",
  "strengths": ["short point 1", "short point 2"],
  "fixes": ["actionable fix 1", "actionable fix 2"]
}`;
    const userInput = `YouTube Title: ${String(title || '').slice(0, 100)}\nHook: ${String(hook || '').slice(0, 140)}\nCliffhanger: ${String(cliffhanger || '').slice(0, 140)}\nDescription: ${String(caption || '').slice(0, 220)}\nTags: ${Array.isArray(hashtags) ? hashtags.join(' ') : ''}\nScenes: ${scenesCount}, Duration: ${durationSec}s`;

    const { rawText, provider } = await generateCompactJson(systemInstruction, userInput);
    const review = JSON.parse(rawText);
    const promptTokens = provider === 'ollama' ? 0 : estimateTokens(systemInstruction + userInput);
    const outputTokens = provider === 'ollama' ? 0 : estimateTokens(rawText);
    return res.json({
      review,
      provider,
      usage: { promptTokens, outputTokens, totalTokens: promptTokens + outputTokens },
    });
  } catch (err: unknown) {
    const customErr = err as { code?: string; status?: number; message?: string };
    return res.status(customErr?.status || 503).json({
      code: customErr?.code || 'AI_ERROR',
      error: customErr?.message || 'Reviewer Agent unavailable.',
    });
  }
});

/**
 * Viral Trend Watcher Agent: analyzes YouTube MCP video analytics or user-pasted
 * reference Shorts and returns a Management Report + ready-to-shoot Story Briefs.
 */
app.post('/api/ai/analyze-trends', async (req, res) => {
  try {
    const { niche = 'AI animated YouTube Shorts', referenceNotes = '', ytVideos = [], igReels = [] } = req.body ?? {};
    const videosInput = Array.isArray(ytVideos) && ytVideos.length > 0 ? ytVideos : igReels;
    const systemInstruction = `You are a Viral YouTube Shorts Trend Watcher Agent reporting to Studio Management. Return ONLY valid JSON:
{
  "winningHooks": ["hook pattern 1", "hook pattern 2", "hook pattern 3"],
  "topTopics": ["topic 1", "topic 2", "topic 3"],
  "optimalDurationSec": 12,
  "recommendedStyle": "lofi-anime|paper-cutout|retro-comic|flat-vector|pastel-storybook",
  "recommendedFont": "Bangers|Bebas Neue|Montserrat|Space Grotesk|Playfair Display",
  "recommendedMusic": "midnight-lofi|indie-upbeat|mystery-pulse|warm-acoustic|retro-synth|cartoon-plucks",
  "managementSummary": "2-sentence executive summary for the YouTube creator",
  "suggestedBriefs": [
    {
      "title": "short series title",
      "prompt": "1-sentence story prompt for the Writer Agent",
      "style": "lofi-anime",
      "reason": "why this will perform well on YouTube Shorts"
    }
  ]
}`;
    const userInput = `Niche: ${String(niche).slice(0, 120)}\nYouTube Videos Data: ${JSON.stringify(videosInput).slice(0, 900)}\nReference Notes: ${String(referenceNotes).slice(0, 600)}`;
    const { rawText, provider } = await generateCompactJson(systemInstruction, userInput);
    const report = JSON.parse(rawText);
    const promptTokens = provider === 'ollama' ? 0 : estimateTokens(systemInstruction + userInput);
    const outputTokens = provider === 'ollama' ? 0 : estimateTokens(rawText);
    return res.json({
      report,
      provider,
      usage: { promptTokens, outputTokens, totalTokens: promptTokens + outputTokens },
    });
  } catch (err: unknown) {
    const customErr = err as { code?: string; status?: number; message?: string };
    return res.status(customErr?.status || 503).json({
      code: customErr?.code || 'AI_ERROR',
      error: customErr?.message || 'Trend Watcher Agent unavailable.',
    });
  }
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`CutCraft Studio server listening on http://${HOST}:${PORT}`);
  });
}

startServer();
