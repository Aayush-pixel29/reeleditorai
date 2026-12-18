import React, { useEffect, useState } from 'react';
import {
  Plug,
  Send,
  Copy,
  Check,
  Download,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { McpConfig, McpToolInfo } from '../types/studio';

interface InstagramMcpViewProps {
  config: McpConfig;
  onUpdateConfig: (patch: Partial<McpConfig>) => void;
  activeReelTitle: string;
  activeReelCaption: string;
  activeReelHashtags: string[];
  onExportLocalReel: () => void;
}

export const InstagramMcpView: React.FC<InstagramMcpViewProps> = ({
  config,
  onUpdateConfig,
  activeReelTitle,
  activeReelCaption,
  activeReelHashtags,
  onExportLocalReel,
}) => {
  const [captionDraft, setCaptionDraft] = useState(
    `${activeReelCaption}\n\n${activeReelHashtags.join(' ')}`
  );

  useEffect(() => {
    setCaptionDraft(`${activeReelCaption}\n\n${activeReelHashtags.join(' ')}`);
  }, [activeReelCaption, activeReelHashtags]);

  const [hostedVideoUrl, setHostedVideoUrl] = useState('');
  const [testing, setTesting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [connectionState, setConnectionState] = useState<{
    status: 'idle' | 'connected' | 'error';
    message: string;
    tools: McpToolInfo[];
  }>({ status: 'idle', message: '', tools: [] });
  const [publishResult, setPublishResult] = useState<{ ok: boolean; message: string } | null>(null);

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        instagram: {
          transport: 'http',
          url: config.serverUrl || 'http://localhost:3100/mcp',
          env: {
            INSTAGRAM_ACCESS_TOKEN: '<META_GRAPH_API_LONG_LIVED_TOKEN>',
            INSTAGRAM_BUSINESS_ACCOUNT_ID: '<IG_USER_ID>',
          },
          tools: [
            'publish_reel',
            'list_recent_reels',
            'get_reel_insights',
            'schedule_story_series',
          ],
        },
      },
    },
    null,
    2
  );

  const handleTestMcp = async () => {
    setTesting(true);
    setConnectionState({ status: 'idle', message: '', tools: [] });
    try {
      const res = await fetch('/api/instagram-mcp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: config.serverUrl,
          authToken: config.authToken,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.connected) {
        setConnectionState({
          status: 'error',
          message: data.error || 'Could not reach MCP endpoint.',
          tools: [],
        });
      } else {
        setConnectionState({
          status: 'connected',
          message: `Connected to ${data.endpoint}`,
          tools: data.tools || [],
        });
      }
    } catch {
      setConnectionState({
        status: 'error',
        message: 'Network error contacting the server MCP proxy.',
        tools: [],
      });
    } finally {
      setTesting(false);
    }
  };

  const handlePublishViaMcp = async () => {
    setPublishing(true);
    setPublishResult(null);
    try {
      const res = await fetch('/api/instagram-mcp/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: config.serverUrl,
          authToken: config.authToken,
          toolName: 'publish_reel',
          payload: {
            accountHandle: config.igAccountHandle,
            title: activeReelTitle,
            caption: captionDraft,
            videoUrl: hostedVideoUrl || undefined,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPublishResult({
          ok: false,
          message: data.error || 'Instagram MCP server rejected the publish call.',
        });
      } else {
        setPublishResult({
          ok: true,
          message: 'Reel payload dispatched to your Instagram MCP server.',
        });
      }
    } catch {
      setPublishResult({ ok: false, message: 'Failed to reach Instagram MCP publish route.' });
    } finally {
      setPublishing(false);
    }
  };

  const handleCopySnippet = () => {
    void navigator.clipboard.writeText(mcpSnippet);
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const handleDownloadPackage = () => {
    const manifest = {
      title: activeReelTitle,
      accountHandle: config.igAccountHandle,
      caption: captionDraft,
      hashtags: activeReelHashtags,
      recommendedSpecs: {
        aspectRatio: '9:16',
        resolution: '1080x1920 or 540x960',
        format: 'WebM / MP4 (H.264 + AAC)',
      },
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `instagram-reel-handoff-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header */}
        <div className="pb-6 border-b border-slate-800/80 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs text-amber-400 font-medium mb-1">
              Model Context Protocol · Instagram Graph API Bridge
            </p>
            <h1 className="text-2xl md:text-3xl font-bold text-white tracking-tight">
              Instagram MCP & Automated Reel Publishing
            </h1>
            <p className="text-sm text-slate-400 mt-1.5 max-w-2xl">
              Connect any HTTP JSON-RPC Instagram MCP server to publish reels, pull caption insights, and automate multi-part story schedules—or export your reel + metadata package locally for zero-cost posting.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPackage}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 text-xs font-medium text-slate-200 hover:border-amber-500 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export Caption JSON
            </button>
            <button
              type="button"
              onClick={onExportLocalReel}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              Render Local Reel (.WebM)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left: Live MCP Bridge Config & Publish Composer */}
          <div className="lg:col-span-7 space-y-6">
            <section className="bg-[#111622] border border-slate-800/90 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">01. Connect Instagram MCP Server</h2>
                <span className="text-xs text-slate-400 font-mono-tabular">JSON-RPC 2.0</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">MCP Endpoint URL</label>
                  <input
                    type="url"
                    value={config.serverUrl}
                    onChange={(e) => onUpdateConfig({ serverUrl: e.target.value })}
                    placeholder="https://your-ig-mcp.example.com/mcp"
                    className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Instagram Handle</label>
                  <input
                    type="text"
                    value={config.igAccountHandle}
                    onChange={(e) => onUpdateConfig({ igAccountHandle: e.target.value })}
                    placeholder="@yourcreatorhandle"
                    className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Optional MCP Bearer Token (stored only in your browser)
                </label>
                <input
                  type="password"
                  value={config.authToken}
                  onChange={(e) => onUpdateConfig({ authToken: e.target.value })}
                  placeholder="Optional Bearer token if your MCP server requires auth"
                  className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleTestMcp()}
                  disabled={testing || !config.serverUrl.trim()}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 text-white hover:bg-slate-700 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Plug className="w-3.5 h-3.5" />
                  {testing ? 'Probing tools/list...' : 'Test MCP Connection'}
                </button>
                <span className="text-xs text-slate-400">
                  Calls <code className="font-mono-tabular text-slate-300">tools/list</code> on your server
                </span>
              </div>

              {connectionState.status === 'connected' && (
                <div className="p-3 rounded-lg bg-emerald-950/40 border border-emerald-800/70 text-xs text-emerald-200 space-y-1.5">
                  <div className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>{connectionState.message}</span>
                  </div>
                  {connectionState.tools.length > 0 && (
                    <p className="text-[11px] text-emerald-300/80">
                      Available MCP tools: {connectionState.tools.map((t) => t.name).join(' · ')}
                    </p>
                  )}
                </div>
              )}

              {connectionState.status === 'error' && (
                <div className="p-3 rounded-lg bg-red-950/40 border border-red-900/70 text-xs text-red-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{connectionState.message}</span>
                </div>
              )}
            </section>

            {/* Reel Publish Composer */}
            <section className="bg-[#111622] border border-slate-800/90 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">02. Active Reel Dispatch</h2>
                <span className="text-xs text-slate-400 truncate max-w-[240px]">
                  Active: {activeReelTitle}
                </span>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Public Hosted Reel URL (required by Meta Reels API)
                </label>
                <input
                  type="url"
                  value={hostedVideoUrl}
                  onChange={(e) => setHostedVideoUrl(e.target.value)}
                  placeholder="https://your-r2-or-supabase-bucket.example.com/reel.mp4"
                  className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Caption & Hashtags</label>
                <textarea
                  rows={4}
                  value={captionDraft}
                  onChange={(e) => setCaptionDraft(e.target.value)}
                  className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500 resize-none"
                />
              </div>

              <button
                type="button"
                onClick={() => void handlePublishViaMcp()}
                disabled={publishing || !config.serverUrl.trim()}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {publishing ? 'Sending to Instagram MCP...' : 'Dispatch Reel to MCP Server'}
              </button>

              {publishResult && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    publishResult.ok
                      ? 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200'
                      : 'bg-red-950/40 border-red-900/70 text-red-200'
                  }`}
                >
                  {publishResult.message}
                </div>
              )}
            </section>
          </div>

          {/* Right: Access Requirements & Free Stack Guide */}
          <div className="lg:col-span-5 space-y-6">
            <section className="bg-[#111622] border border-slate-800/90 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-white">Access Required for Live Instagram Posting</h2>
              </div>
              <ol className="space-y-3 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  <span className="text-white font-medium">Instagram Professional Account (Free):</span>{' '}
                  Switch your IG profile to Creator or Business and link it to a Facebook Page.
                </li>
                <li>
                  <span className="text-white font-medium">Meta Developer App & Permissions (Free):</span>{' '}
                  Create an app at developers.facebook.com and generate a token with{' '}
                  <code className="font-mono-tabular text-amber-300">instagram_basic</code>,{' '}
                  <code className="font-mono-tabular text-amber-300">instagram_content_publish</code>, and{' '}
                  <code className="font-mono-tabular text-amber-300">pages_show_list</code>.
                </li>
                <li>
                  <span className="text-white font-medium">Free Public Video Host:</span>{' '}
                  Meta Reels API pulls videos from a public HTTPS URL. Use Cloudflare R2 (10 GB free) or Supabase Storage (free tier) to host exported clips.
                </li>
                <li>
                  <span className="text-white font-medium">Instagram MCP Server (Open-Source):</span>{' '}
                  Run a lightweight local or Cloud Run MCP wrapper exposing{' '}
                  <code className="font-mono-tabular text-slate-200">publish_reel</code> and{' '}
                  <code className="font-mono-tabular text-slate-200">get_reel_insights</code>, then paste its URL on the left.
                </li>
              </ol>
            </section>

            <section className="bg-[#111622] border border-slate-800/90 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Starter MCP Config JSON</h2>
                <button
                  type="button"
                  onClick={handleCopySnippet}
                  className="flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 text-[11px] text-slate-200 hover:border-amber-500 cursor-pointer"
                >
                  {copiedJson ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copiedJson ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3 rounded-lg bg-[#0B0E14] border border-slate-800 text-[11px] font-mono-tabular text-slate-300 overflow-x-auto leading-relaxed">
                {mcpSnippet}
              </pre>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
