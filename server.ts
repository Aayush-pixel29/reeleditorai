import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const app = express();
app.use(express.json({ limit: '4mb' }));

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function isSafeExternalUrl(raw: string): boolean {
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
    return true;
  } catch {
    return false;
  }
}

app.get('/api/health', (_req, res) => {
  const hasGeminiKey = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  res.json({
    ok: true,
    aiConfigured: hasGeminiKey,
    model: 'gemini-4-hydrogen',
  });
});

/**
 * Ultra-low-token multi-part cartoon story planner.
 * Generates ONLY compact scene instructions (JSON) so visual animation
 * renders locally at 0 image/video API tokens.
 */
app.post('/api/ai/plan-story', async (req, res) => {
  try {
    const { prompt, partsCount = 3, style = 'lofi-anime' } = req.body ?? {};
    if (typeof prompt !== 'string' || prompt.trim().length < 3) {
      return res.status(400).json({ error: 'Provide a story idea of at least 3 characters.' });
    }

    const safeParts = Math.min(5, Math.max(2, Number(partsCount) || 3));
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        code: 'NO_API_KEY',
        error:
          'GEMINI_API_KEY is not configured in Settings > Secrets. Switch to 0-Token Local Mode to continue offline without an API key.',
      });
    }

    const systemInstruction = `You are a concise short-form vertical reel director. Return ultra-compact JSON for a cohesive ${safeParts}-part cartoon story series in "${style}" style. Keep narration lines punchy (6-12 words each) so subtitles read cleanly on 9:16 mobile reels. Each part must have exactly 3 scenes (4 seconds each) and connect directly to the next part.`;

    const userInput = `Story idea: ${prompt.trim().slice(0, 280)}. Parts: ${safeParts}. Keep total text tight to minimize tokens.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: userInput,
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            characterName: { type: 'string' },
            characterArchetype: {
              type: 'string',
              enum: ['robot', 'fox', 'detective', 'cat', 'traveler', 'astronaut'],
            },
            musicMood: {
              type: 'string',
              enum: [
                'midnight-lofi',
                'indie-upbeat',
                'mystery-pulse',
                'warm-acoustic',
                'retro-synth',
                'cartoon-plucks',
              ],
            },
            parts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  partNumber: { type: 'integer' },
                  title: { type: 'string' },
                  hook: { type: 'string' },
                  cliffhanger: { type: 'string' },
                  caption: { type: 'string' },
                  hashtags: { type: 'array', items: { type: 'string' } },
                  scenes: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        backdrop: {
                          type: 'string',
                          enum: [
                            'tokyo-rain',
                            'midnight-cafe',
                            'metro-station',
                            'rooftop-sunset',
                            'forest-lanterns',
                            'neon-alley',
                            'cozy-bedroom',
                            'desert-highway',
                          ],
                        },
                        mood: {
                          type: 'string',
                          enum: ['curious', 'happy', 'determined', 'surprised', 'calm', 'mysterious'],
                        },
                        camera: {
                          type: 'string',
                          enum: [
                            'zoom-in',
                            'zoom-out',
                            'pan-left',
                            'pan-right',
                            'gentle-float',
                            'dramatic-push',
                          ],
                        },
                        weather: {
                          type: 'string',
                          enum: ['none', 'rain', 'fireflies', 'snow', 'sparkles', 'speedlines'],
                        },
                        prop: {
                          type: 'string',
                          enum: [
                            'vinyl',
                            'lantern',
                            'ramen',
                            'key',
                            'umbrella',
                            'letter',
                            'compass',
                            'none',
                          ],
                        },
                        narration: { type: 'string' },
                        headline: { type: 'string' },
                      },
                      required: ['backdrop', 'mood', 'camera', 'weather', 'prop', 'narration'],
                    },
                  },
                },
                required: ['partNumber', 'title', 'hook', 'cliffhanger', 'caption', 'scenes'],
              },
            },
          },
          required: ['title', 'characterName', 'characterArchetype', 'musicMood', 'parts'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const plan = JSON.parse(rawText);
    const promptTokens = estimateTokens(systemInstruction + userInput);
    const outputTokens = estimateTokens(rawText);

    return res.json({
      plan,
      usage: {
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate AI story plan.';
    const status = message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
      ? 429
      : message.includes('403') || message.includes('API_KEY_INVALID')
        ? 403
        : 500;
    return res.status(status).json({
      code: status === 429 ? 'QUOTA_EXCEEDED' : 'AI_ERROR',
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

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        code: 'NO_API_KEY',
        error:
          'GEMINI_API_KEY is not configured in Settings > Secrets. Use the 0-Token Local Edit Parser instead.',
      });
    }

    const safeDur = Math.max(2, Math.min(300, Number(duration) || 12));
    const systemInstruction = `You are a terse video editing command compiler. Given a user prompt and clip duration (${safeDur}s), emit ONLY compact JSON instructions to adjust trim, speed, color grade, font, music, and up to 4 subtitle lines. Never invent unnecessary text.`;
    const userInput = `Clip duration: ${safeDur}s. Edit request: ${instruction.trim().slice(0, 260)}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: userInput,
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            trimStart: { type: 'number' },
            trimEnd: { type: 'number' },
            playbackRate: { type: 'number' },
            gradePreset: {
              type: 'string',
              enum: [
                'none',
                'cinematic-warm',
                'noir-contrast',
                'vintage-film',
                'vibrant-reel',
                'cool-midnight',
              ],
            },
            zoom: { type: 'number' },
            fontFamily: { type: 'string' },
            subtitleColor: { type: 'string' },
            subtitleBoxStyle: {
              type: 'string',
              enum: ['none', 'shadow', 'solid-box', 'highlight-word', 'outline-bold'],
            },
            musicTrackId: {
              type: 'string',
              enum: [
                'none',
                'midnight-lofi',
                'indie-upbeat',
                'mystery-pulse',
                'warm-acoustic',
                'retro-synth',
                'cartoon-plucks',
              ],
            },
            overlayHeadline: { type: 'string' },
            subtitles: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  start: { type: 'number' },
                  end: { type: 'number' },
                  text: { type: 'string' },
                },
                required: ['start', 'end', 'text'],
              },
            },
          },
          required: ['summary'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const patch = JSON.parse(rawText);
    const promptTokens = estimateTokens(systemInstruction + userInput);
    const outputTokens = estimateTokens(rawText);

    return res.json({
      patch,
      usage: {
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to parse edit directive.';
    const status = message.includes('429') || message.includes('RESOURCE_EXHAUSTED') ? 429 : 500;
    return res.status(status).json({
      code: status === 429 ? 'QUOTA_EXCEEDED' : 'AI_ERROR',
      error: message,
    });
  }
});

/**
 * Instagram MCP JSON-RPC Bridge: tests connectivity to a user-provided
 * Model Context Protocol server endpoint (`tools/list`).
 */
app.post('/api/instagram-mcp/test', async (req, res) => {
  try {
    const { serverUrl, authToken } = req.body ?? {};
    if (typeof serverUrl !== 'string' || !isSafeExternalUrl(serverUrl)) {
      return res.status(400).json({
        connected: false,
        error: 'Provide a valid http:// or https:// MCP server endpoint URL.',
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (typeof authToken === 'string' && authToken.trim()) {
      headers.Authorization = `Bearer ${authToken.trim()}`;
    }

    const rpcResponse = await fetch(serverUrl, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {},
      }),
    });
    clearTimeout(timeout);

    if (!rpcResponse.ok) {
      return res.status(502).json({
        connected: false,
        error: `MCP server responded with HTTP ${rpcResponse.status}.`,
      });
    }

    const payload = await rpcResponse.json();
    const tools = Array.isArray(payload?.result?.tools) ? payload.result.tools : [];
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
 * Instagram MCP Publish Action: invokes `publish_reel` or `create_reel_draft`
 * on the connected Instagram MCP server.
 */
app.post('/api/instagram-mcp/publish', async (req, res) => {
  try {
    const { serverUrl, authToken, toolName = 'publish_reel', payload } = req.body ?? {};
    if (typeof serverUrl !== 'string' || !isSafeExternalUrl(serverUrl)) {
      return res.status(400).json({
        ok: false,
        error: 'Configure a reachable Instagram MCP server URL before publishing.',
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (typeof authToken === 'string' && authToken.trim()) {
      headers.Authorization = `Bearer ${authToken.trim()}`;
    }

    const rpcResponse = await fetch(serverUrl, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: payload ?? {},
        },
      }),
    });
    clearTimeout(timeout);

    const data = await rpcResponse.json().catch(() => ({}));
    if (!rpcResponse.ok || data?.error) {
      return res.status(502).json({
        ok: false,
        error: data?.error?.message || `MCP call failed with HTTP ${rpcResponse.status}.`,
      });
    }

    return res.json({ ok: true, result: data.result ?? data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'MCP publish call failed.';
    return res.status(502).json({ ok: false, error: message });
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CutCraft Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
