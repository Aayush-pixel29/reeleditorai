import React, { useEffect, useState } from 'react';
import {
  Plug,
  Send,
  Copy,
  Check,
  Download,
  AlertTriangle,
  CheckCircle2,
  Youtube,
  ExternalLink,
} from 'lucide-react';
import { McpConfig, McpToolInfo } from '../types/studio';

interface YouTubeMcpViewProps {
  config: McpConfig;
  onUpdateConfig: (patch: Partial<McpConfig>) => void;
  activeVideoTitle: string;
  activeVideoDescription: string;
  activeVideoTags: string[];
  stagedVideoUrl?: string;
  onExportLocalVideo: () => void;
}

export const YouTubeMcpView: React.FC<YouTubeMcpViewProps> = ({
  config,
  onUpdateConfig,
  activeVideoTitle,
  activeVideoDescription,
  activeVideoTags,
  stagedVideoUrl,
  onExportLocalVideo,
}) => {
  const [titleDraft, setTitleDraft] = useState(
    activeVideoTitle.includes('#Shorts') ? activeVideoTitle : `${activeVideoTitle} #Shorts`
  );
  const [descriptionDraft, setDescriptionDraft] = useState(
    `${activeVideoDescription}\n\n${activeVideoTags.join(' ')}`
  );
  const [tagsDraft, setTagsDraft] = useState(
    activeVideoTags.map((t) => t.replace(/^#/, '')).join(', ')
  );
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'private'>(
    config.defaultVisibility || 'private'
  );
  const [madeForKids, setMadeForKids] = useState(false);

  useEffect(() => {
    setTitleDraft(
      activeVideoTitle.includes('#Shorts') ? activeVideoTitle : `${activeVideoTitle} #Shorts`
    );
  }, [activeVideoTitle]);

  useEffect(() => {
    setDescriptionDraft(`${activeVideoDescription}\n\n${activeVideoTags.join(' ')}`);
    setTagsDraft(activeVideoTags.map((t) => t.replace(/^#/, '')).join(', '));
  }, [activeVideoDescription, activeVideoTags]);

  const [hostedVideoUrl, setHostedVideoUrl] = useState(stagedVideoUrl || '');
  useEffect(() => {
    if (stagedVideoUrl) setHostedVideoUrl(stagedVideoUrl);
  }, [stagedVideoUrl]);

  const [isStaticHost, setIsStaticHost] = useState(false);
  const [testing, setTesting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [showAdvancedMcp, setShowAdvancedMcp] = useState(false);
  const [connectionState, setConnectionState] = useState<{
    status: 'idle' | 'connected' | 'error';
    message: string;
    tools: McpToolInfo[];
  }>({ status: 'idle', message: '', tools: [] });
  const [publishResult, setPublishResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [oauthStatus, setOauthStatus] = useState<{
    configured: boolean;
    connected: boolean;
    channel: { id: string; title: string; customUrl?: string } | null;
  }>({ configured: false, connected: false, channel: null });
  const [exportFiles, setExportFiles] = useState<{ filename: string; sizeBytes: number }[]>([]);
  const [selectedExportFile, setSelectedExportFile] = useState('');
  const [directUploading, setDirectUploading] = useState(false);
  const [channelVideos, setChannelVideos] = useState<
    { videoId: string; title: string; privacyStatus: string; thumbnail: string; url: string }[]
  >([]);
  const [loadingVideos, setLoadingVideos] = useState(false);

  const refreshDirectYouTube = async () => {
    try {
      const oauthRes = await fetch('/api/youtube/oauth/status');
      const contentType = oauthRes.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setIsStaticHost(true);
        return;
      }
      setIsStaticHost(false);
      const oauthData = await oauthRes.json();
      if (oauthRes.ok && oauthData.ok) {
        setOauthStatus({
          configured: Boolean(oauthData.configured),
          connected: Boolean(oauthData.connected),
          channel: oauthData.channel || null,
        });
      }
      const exportsRes = await fetch('/api/exports/list');
      if ((exportsRes.headers.get('content-type') || '').includes('application/json')) {
        const exportsData = await exportsRes.json();
        if (exportsRes.ok && exportsData.ok && Array.isArray(exportsData.files)) {
          setExportFiles(exportsData.files);
          if (exportsData.files.length > 0 && !selectedExportFile) {
            setSelectedExportFile(exportsData.files[0].filename);
          }
        }
      }
    } catch {
      setIsStaticHost(true);
    }
  };

  useEffect(() => {
    void refreshDirectYouTube();
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'youtube-oauth-connected') {
        void refreshDirectYouTube();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const handleLoadChannelVideos = async () => {
    setLoadingVideos(true);
    try {
      const res = await fetch('/api/youtube/videos');
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.videos)) {
        setChannelVideos(data.videos);
      } else {
        setPublishResult({ ok: false, message: data.error || 'Could not load channel videos.' });
      }
    } catch {
      setPublishResult({ ok: false, message: 'Local backend unreachable.' });
    } finally {
      setLoadingVideos(false);
    }
  };

  const handleMakePrivate = async (videoId: string) => {
    await fetch(`/api/youtube/videos/${videoId}/privacy`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ privacyStatus: 'private' }),
    });
    void handleLoadChannelVideos();
  };

  const handleMakeAllPrivate = async () => {
    setLoadingVideos(true);
    try {
      await fetch('/api/youtube/videos/make-all-private', { method: 'POST' });
      await handleLoadChannelVideos();
    } finally {
      setLoadingVideos(false);
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    await fetch(`/api/youtube/videos/${videoId}`, { method: 'DELETE' });
    setChannelVideos((prev) => prev.filter((v) => v.videoId !== videoId));
  };

  const handleDisconnect = async () => {
    await fetch('/api/youtube/oauth/disconnect', { method: 'POST' });
    setChannelVideos([]);
    void refreshDirectYouTube();
  };

  const handleDirectUpload = async () => {
    if (!selectedExportFile) {
      setPublishResult({ ok: false, message: 'Render or select a .mp4 file from exports/ first.' });
      return;
    }
    if (!titleDraft.trim()) {
      setPublishResult({ ok: false, message: 'Enter a YouTube video title first.' });
      return;
    }
    setDirectUploading(true);
    setPublishResult(null);
    try {
      const parsedTags = tagsDraft
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await fetch('/api/youtube/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: selectedExportFile,
          title: titleDraft.trim().slice(0, 100),
          description: descriptionDraft.trim(),
          tags: parsedTags,
          privacyStatus: visibility,
          selfDeclaredMadeForKids: madeForKids,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPublishResult({ ok: false, message: data.error || 'Direct YouTube upload failed.' });
      } else {
        setPublishResult({
          ok: true,
          message: `Uploaded directly to YouTube. Video ID: ${data.uploaded.videoId} (${data.uploaded.privacyStatus}) — ${data.uploaded.url}`,
        });
      }
    } catch {
      setPublishResult({ ok: false, message: 'Network error calling /api/youtube/upload.' });
    } finally {
      setDirectUploading(false);
    }
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        youtube: {
          transport: 'http',
          url: config.serverUrl || 'http://localhost:3100/mcp',
          env: {
            YOUTUBE_CLIENT_ID: '<GOOGLE_OAUTH_CLIENT_ID>',
            YOUTUBE_CLIENT_SECRET: '<GOOGLE_OAUTH_CLIENT_SECRET>',
            YOUTUBE_REFRESH_TOKEN: '<YOUTUBE_OAUTH_REFRESH_TOKEN>',
            YOUTUBE_CHANNEL_ID: '<UC_CHANNEL_ID>',
          },
          tools: [
            'publish_youtube_short',
            'publish_youtube_video',
            'list_channel_videos',
            'get_video_analytics',
            'update_video_metadata',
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
      const res = await fetch('/api/youtube-mcp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverUrl: config.serverUrl, authToken: config.authToken }),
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
    if (!titleDraft.trim()) {
      setPublishResult({ ok: false, message: 'Enter a YouTube video title before publishing.' });
      return;
    }
    if (!hostedVideoUrl.trim() || !/^https?:\/\//i.test(hostedVideoUrl.trim())) {
      setPublishResult({
        ok: false,
        message: 'Enter a public HTTPS .mp4 URL before dispatching to an external MCP server.',
      });
      return;
    }
    setPublishing(true);
    setPublishResult(null);
    try {
      const parsedTags = tagsDraft.split(',').map((t) => t.trim()).filter(Boolean);
      const res = await fetch('/api/youtube-mcp/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverUrl: config.serverUrl,
          authToken: config.authToken,
          toolName: 'publish_youtube_short',
          payload: {
            channelHandle: config.channelHandle,
            title: titleDraft.trim().slice(0, 100),
            description: descriptionDraft.trim(),
            tags: parsedTags,
            privacyStatus: visibility,
            selfDeclaredMadeForKids: madeForKids,
            videoUrl: hostedVideoUrl.trim(),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPublishResult({ ok: false, message: data.error || 'YouTube MCP server rejected the call.' });
      } else {
        setPublishResult({
          ok: true,
          message: `Short "${titleDraft.trim().slice(0, 60)}" dispatched to MCP (${visibility}).`,
        });
      }
    } catch {
      setPublishResult({ ok: false, message: 'Failed to reach MCP publish route.' });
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
      platform: 'youtube-shorts',
      channelHandle: config.channelHandle,
      title: titleDraft.trim().slice(0, 100),
      description: descriptionDraft,
      tags: tagsDraft.split(',').map((t) => t.trim()).filter(Boolean),
      privacyStatus: visibility,
      selfDeclaredMadeForKids: madeForKids,
      recommendedSpecs: { aspectRatio: '9:16', resolution: '1080x1920 Full HD', format: 'MP4 (H.264 + AAC)' },
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `youtube-short-metadata-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8 bg-[#0c0d10]">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Clean Header */}
        <div className="pb-6 border-b border-white/[0.07] flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs text-zinc-400">YouTube Data API v3</p>
            <h1 className="text-2xl font-medium text-zinc-100 tracking-tight">
              YouTube Publishing &amp; Channel Manager
            </h1>
            <p className="text-sm text-zinc-400 max-w-xl">
              Connect your Google account to upload local Shorts directly, manage visibility, or export metadata.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPackage}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/[0.1] text-xs font-medium text-zinc-200 hover:bg-white/[0.05] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-zinc-400" /> Export metadata
            </button>
            <button
              type="button"
              onClick={onExportLocalVideo}
              className="px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-100 text-zinc-950 hover:bg-white transition-colors whitespace-nowrap cursor-pointer"
            >
              Render Short
            </button>
          </div>
        </div>

        {/* Clear notice when viewed on static Cloudflare Workers preview */}
        {isStaticHost && (
          <div className="p-4 rounded-xl bg-amber-500/[0.07] border border-amber-400/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-zinc-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-medium text-zinc-100">
                  Static preview detected
                </div>
                <p className="text-zinc-400 leading-relaxed">
                  Cloudflare Workers hosts the frontend UI only. Open your local studio at{' '}
                  <code className="font-mono text-zinc-200">http://127.0.0.1:3000</code> to sign in with Gmail, manage videos, render with FFmpeg/Edge TTS, and upload directly to YouTube.
                </p>
              </div>
            </div>
            <a
              href="http://127.0.0.1:3000"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-medium hover:bg-white whitespace-nowrap shrink-0"
            >
              Open local studio <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Primary Column: Account + Upload Composer */}
          <div className="lg:col-span-7 space-y-6">
            {/* Account Card */}
            <section className="bg-[#12141a] border border-white/[0.07] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Youtube className="w-4 h-4 text-zinc-300 shrink-0" />
                  <h2 className="text-sm font-medium text-zinc-100 truncate">Google account connection</h2>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400 shrink-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      oauthStatus.connected
                        ? 'bg-emerald-400'
                        : isStaticHost
                          ? 'bg-amber-400'
                          : oauthStatus.configured
                            ? 'bg-zinc-400'
                            : 'bg-zinc-600'
                    }`}
                  />
                  {oauthStatus.connected
                    ? oauthStatus.channel?.title || 'Connected'
                    : isStaticHost
                      ? 'Open localhost'
                      : oauthStatus.configured
                        ? 'Ready to sign in'
                        : 'Not configured'}
                </span>
              </div>

              <p className="text-xs text-zinc-400 leading-relaxed">
                {oauthStatus.connected
                  ? `Signed in to ${oauthStatus.channel?.title || 'YouTube'} (${oauthStatus.channel?.customUrl || oauthStatus.channel?.id || ''}). Upload local MP4 files from exports/ directly without any hosted link.`
                  : 'Sign in with your YouTube channel Gmail account to upload local MP4 files directly and manage video privacy.'}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.open('/api/youtube/oauth/start', '_blank', 'width=540,height=680')}
                  disabled={isStaticHost || !oauthStatus.configured}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-40 transition-colors cursor-pointer"
                >
                  {oauthStatus.connected ? 'Switch account' : 'Connect YouTube account'}
                </button>
                <button
                  type="button"
                  onClick={() => void refreshDirectYouTube()}
                  className="px-3 py-2 rounded-lg text-xs font-medium border border-white/[0.09] text-zinc-300 hover:text-white hover:bg-white/[0.04] cursor-pointer"
                >
                  Refresh
                </button>
                {oauthStatus.connected && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleLoadChannelVideos()}
                      disabled={loadingVideos}
                      className="px-3 py-2 rounded-lg text-xs font-medium border border-white/[0.09] text-zinc-300 hover:text-white hover:bg-white/[0.04] cursor-pointer"
                    >
                      {loadingVideos ? 'Loading...' : 'Manage videos'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnect()}
                      className="px-3 py-2 rounded-lg text-xs font-medium text-zinc-400 hover:text-red-300 cursor-pointer"
                    >
                      Disconnect
                    </button>
                  </>
                )}
              </div>

              {oauthStatus.connected && channelVideos.length > 0 && (
                <div className="pt-4 border-t border-white/[0.06] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-300">
                      Channel videos ({channelVideos.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleMakeAllPrivate()}
                      disabled={loadingVideos}
                      className="px-2.5 py-1 rounded-md border border-white/[0.1] text-[11px] text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
                    >
                      Make all private
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-white/[0.05]">
                    {channelVideos.map((v) => (
                      <div key={v.videoId} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="text-zinc-100 font-medium truncate">{v.title}</div>
                          <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                            {v.videoId} · {v.privacyStatus}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {v.privacyStatus !== 'private' && (
                            <button
                              type="button"
                              onClick={() => void handleMakePrivate(v.videoId)}
                              className="px-2 py-1 rounded-md border border-white/[0.09] text-[11px] text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
                            >
                              Private
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteVideo(v.videoId)}
                            className="px-2 py-1 rounded-md text-[11px] text-zinc-400 hover:text-red-300 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Upload Composer */}
            <section className="bg-[#12141a] border border-white/[0.07] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-zinc-100">Upload Short</h2>
                <span className="text-xs text-zinc-500 font-mono tabular-nums">
                  {titleDraft.length}/100
                </span>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Title</label>
                <input
                  type="text"
                  maxLength={100}
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  placeholder="आखिरी रोटी का सच #Shorts"
                  className="w-full rounded-lg bg-[#0c0d10] border border-white/[0.08] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-400/60"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Description</label>
                <textarea
                  rows={4}
                  value={descriptionDraft}
                  onChange={(e) => setDescriptionDraft(e.target.value)}
                  className="w-full rounded-lg bg-[#0c0d10] border border-white/[0.08] px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/60 resize-none"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Tags</label>
                  <input
                    type="text"
                    value={tagsDraft}
                    onChange={(e) => setTagsDraft(e.target.value)}
                    placeholder="Shorts, HindiStory, MoralLesson"
                    className="w-full rounded-lg bg-[#0c0d10] border border-white/[0.08] px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/60"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Visibility</label>
                  <select
                    value={visibility}
                    onChange={(e) => {
                      const val = e.target.value as 'public' | 'unlisted' | 'private';
                      setVisibility(val);
                      onUpdateConfig({ defaultVisibility: val });
                    }}
                    className="w-full rounded-lg bg-[#0c0d10] border border-white/[0.08] px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/60"
                  >
                    <option value="private">Private (review first)</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="public">Public</option>
                  </select>
                </div>
              </div>

              {exportFiles.length > 0 && (
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Local video file</label>
                  <select
                    value={selectedExportFile}
                    onChange={(e) => setSelectedExportFile(e.target.value)}
                    className="w-full rounded-lg bg-[#0c0d10] border border-white/[0.08] px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/60"
                  >
                    {exportFiles.map((f) => (
                      <option key={f.filename} value={f.filename}>
                        exports/{f.filename} ({(f.sizeBytes / (1024 * 1024)).toFixed(1)} MB)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={madeForKids}
                  onChange={(e) => setMadeForKids(e.target.checked)}
                  className="accent-amber-400"
                />
                Made for kids
              </label>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => void handleDirectUpload()}
                  disabled={directUploading || !oauthStatus.connected || !selectedExportFile}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Youtube className="w-3.5 h-3.5" />
                  {directUploading ? 'Uploading...' : 'Upload to YouTube'}
                </button>
              </div>

              {publishResult && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    publishResult.ok
                      ? 'bg-emerald-500/[0.08] border-emerald-500/25 text-emerald-200'
                      : 'bg-red-500/[0.08] border-red-500/25 text-red-200'
                  }`}
                >
                  {publishResult.message}
                </div>
              )}
            </section>
          </div>

          {/* Secondary Column: Setup Guide + Collapsible External MCP */}
          <div className="lg:col-span-5 space-y-6">
            <section className="bg-[#12141a] border border-white/[0.07] rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-medium text-zinc-100">Quick setup</h2>
              <ol className="space-y-2.5 text-xs text-zinc-400 leading-relaxed list-decimal list-inside">
                <li>Add your new YouTube Gmail under Google Cloud → Audience → Test users.</li>
                <li>Add <code className="font-mono text-zinc-200">.../auth/youtube</code> under Data Access and click Save.</li>
                <li>Open <code className="font-mono text-zinc-200">http://127.0.0.1:3000</code> and click Connect YouTube account.</li>
                <li>Select a rendered MP4 from <code className="font-mono text-zinc-200">exports/</code> and upload as Private to review.</li>
              </ol>
            </section>

            <section className="bg-[#12141a] border border-white/[0.07] rounded-xl p-5 space-y-3">
              <button
                type="button"
                onClick={() => setShowAdvancedMcp((s) => !s)}
                className="w-full flex items-center justify-between text-xs font-medium text-zinc-300 hover:text-zinc-100 cursor-pointer"
              >
                <span>External MCP bridge (optional)</span>
                <span className="text-zinc-500">{showAdvancedMcp ? 'Hide' : 'Show'}</span>
              </button>

              {showAdvancedMcp && (
                <div className="space-y-3 pt-2 border-t border-white/[0.06]">
                  <input
                    type="url"
                    value={config.serverUrl}
                    onChange={(e) => onUpdateConfig({ serverUrl: e.target.value })}
                    placeholder="http://localhost:3100/mcp"
                    className="w-full rounded-lg bg-[#0c0d10] border border-white/[0.08] px-3 py-2 text-xs text-zinc-100"
                  />
                  <input
                    type="password"
                    value={config.authToken}
                    onChange={(e) => onUpdateConfig({ authToken: e.target.value })}
                    placeholder="Optional bearer token (prefer .env)"
                    className="w-full rounded-lg bg-[#0c0d10] border border-white/[0.08] px-3 py-2 text-xs text-zinc-100"
                  />
                  <input
                    type="url"
                    value={hostedVideoUrl}
                    onChange={(e) => setHostedVideoUrl(e.target.value)}
                    placeholder="https://public-video-url.example.com/short.mp4"
                    className="w-full rounded-lg bg-[#0c0d10] border border-white/[0.08] px-3 py-2 text-xs text-zinc-100"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleTestMcp()}
                      disabled={testing || !config.serverUrl.trim()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-white/[0.1] text-zinc-200 hover:bg-white/[0.05] disabled:opacity-40 cursor-pointer"
                    >
                      <Plug className="w-3 h-3" /> {testing ? 'Testing...' : 'Test'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePublishViaMcp()}
                      disabled={publishing || !config.serverUrl.trim()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-white/[0.1] text-zinc-200 hover:bg-white/[0.05] disabled:opacity-40 cursor-pointer"
                    >
                      <Send className="w-3 h-3" /> {publishing ? 'Sending...' : 'Dispatch'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopySnippet}
                      className="ml-auto flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.08] text-[11px] text-zinc-300 cursor-pointer"
                    >
                      {copiedJson ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      {copiedJson ? 'Copied' : 'JSON'}
                    </button>
                  </div>

                  {connectionState.status === 'connected' && (
                    <div className="p-2.5 rounded-lg bg-emerald-500/[0.08] border border-emerald-500/25 text-[11px] text-emerald-200 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{connectionState.message}</span>
                    </div>
                  )}
                  {connectionState.status === 'error' && (
                    <div className="p-2.5 rounded-lg bg-red-500/[0.08] border border-red-500/25 text-[11px] text-red-200">
                      {connectionState.message}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
