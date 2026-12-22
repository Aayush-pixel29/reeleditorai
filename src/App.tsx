import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Download,
  ExternalLink,
  Film,
  FolderUp,
  Link2,
  Loader2,
  Play,
  Scissors,
  Trash2,
  Upload,
  Youtube,
} from 'lucide-react';
import { ChannelDrawer } from './components/ChannelDrawer';
import type {
  AgentStepState,
  CaptionLanguageMode,
  CaptionTheme,
  ClipCandidate,
  FramingLayout,
  PodcastAnalysis,
  PodcastSourceFile,
  RenderedShortRecord,
} from './types/studio';

function formatTimecode(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatSizeMb(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Linked · 0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const INITIAL_STEPS: AgentStepState[] = [
  { id: 'scout', name: '1. Scout', role: 'Gemini audio analysis', status: 'idle', detail: 'Idle' },
  { id: 'captions', name: '2. Captions', role: 'Kinetic word timing', status: 'idle', detail: 'Idle' },
  { id: 'broll', name: '3. B-Roll', role: 'Gemini Veo / visual', status: 'idle', detail: 'Optional' },
  { id: 'render-qa', name: '4. Render & QA', role: 'FFmpeg 9:16 + Vision', status: 'idle', detail: 'Idle' },
];

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);

  const [isStaticHost, setIsStaticHost] = useState(false);
  const [geminiStatus, setGeminiStatus] = useState<{ configured: boolean; model: string }>({
    configured: false,
    model: 'gemini-3.5-flash',
  });
  const [oauth, setOauth] = useState<{
    configured: boolean;
    connected: boolean;
    channel: { id: string; title: string; customUrl?: string } | null;
  }>({ configured: false, connected: false, channel: null });
  const [channelDrawerOpen, setChannelDrawerOpen] = useState(false);

  // Source Podcasts & Scout Analysis
  const [podcasts, setPodcasts] = useState<PodcastSourceFile[]>([]);
  const [analyses, setAnalyses] = useState<Record<string, PodcastAnalysis>>({});
  const [selectedPodcastName, setSelectedPodcastName] = useState('');
  const [ytImportUrl, setYtImportUrl] = useState('');
  const [focusPrompt, setFocusPrompt] = useState('');
  const [uploadingSource, setUploadingSource] = useState(false);
  const [importingYt, setImportingYt] = useState(false);
  const [scouting, setScouting] = useState(false);

  // Active Clip Editor State
  const [selectedCandidateId, setSelectedCandidateId] = useState('');
  const [clipTitle, setClipTitle] = useState('Podcast highlight #Shorts');
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(38);
  const [layout, setLayout] = useState<FramingLayout>('center');
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [captionLanguage, setCaptionLanguage] = useState<CaptionLanguageMode>('auto');
  const [captionTheme, setCaptionTheme] = useState<CaptionTheme>('amber-bold');
  const [includeBroll, setIncludeBroll] = useState(false);
  const [brollPrompt, setBrollPrompt] = useState('');

  // Monitor & Rendered Shorts
  const [monitorMode, setMonitorMode] = useState<'source' | 'rendered'>('source');
  const [ytEmbedNonce, setYtEmbedNonce] = useState(0);
  const [renderedClips, setRenderedClips] = useState<RenderedShortRecord[]>([]);
  const [activeRenderedId, setActiveRenderedId] = useState('');
  const [rendering, setRendering] = useState(false);
  const [steps, setSteps] = useState<AgentStepState[]>(INITIAL_STEPS);
  const [errorBanner, setErrorBanner] = useState('');

  // YouTube Publish State
  const [ytTitle, setYtTitle] = useState('');
  const [ytDesc, setYtDesc] = useState('');
  const [ytTags, setYtTags] = useState('Shorts, Podcast');
  const [ytPrivacy, setYtPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');
  const [syntheticMedia, setSyntheticMedia] = useState(false);
  const [publishingYt, setPublishingYt] = useState(false);
  const [publishResult, setPublishResult] = useState('');

  const selectedPodcast = useMemo(
    () => podcasts.find((p) => p.filename === selectedPodcastName) || null,
    [podcasts, selectedPodcastName]
  );

  const activeAnalysis = selectedPodcastName ? analyses[selectedPodcastName] || null : null;

  const activeRendered = useMemo(
    () => renderedClips.find((c) => c.id === activeRenderedId) || renderedClips[0] || null,
    [renderedClips, activeRenderedId]
  );

  const selectCandidate = (cand: ClipCandidate) => {
    setSelectedCandidateId(cand.id);
    setClipTitle(cand.title);
    setStartSec(cand.startSec);
    setEndSec(cand.endSec);
    setLayout(cand.recommendedLayout);
    setBrollPrompt(cand.brollPrompt);
    setMonitorMode('source');
    if (sourceVideoRef.current) {
      sourceVideoRef.current.currentTime = cand.startSec;
    }
  };

  const refreshWorkspace = async () => {
    try {
      const healthRes = await fetch('/api/health');
      if (!(healthRes.headers.get('content-type') || '').includes('application/json')) {
        setIsStaticHost(true);
        return;
      }
      setIsStaticHost(false);
      const health = await healthRes.json();
      setGeminiStatus({
        configured: Boolean(health.aiConfigured),
        model: String(health.model || 'gemini-3.5-flash'),
      });

      const [podRes, clipRes, ytRes] = await Promise.all([
        fetch('/api/podcasts'),
        fetch('/api/clips'),
        fetch('/api/youtube/oauth/status'),
      ]);

      const podData = await podRes.json();
      if (podRes.ok && Array.isArray(podData.podcasts)) {
        setPodcasts(podData.podcasts);
        setAnalyses(podData.analyses || {});
        if (podData.podcasts.length > 0 && !selectedPodcastName) {
          const firstName = podData.podcasts[0].filename;
          setSelectedPodcastName(firstName);
          const cached = podData.analyses?.[firstName] as PodcastAnalysis | undefined;
          if (cached?.candidates?.[0]) {
            selectCandidate(cached.candidates[0]);
          } else {
            setEndSec(Math.min(45, Math.max(10, Math.floor(podData.podcasts[0].durationSec))));
          }
        }
      }

      const clipData = await clipRes.json();
      if (clipRes.ok && Array.isArray(clipData.clips)) {
        setRenderedClips(clipData.clips);
        if (clipData.clips.length > 0 && !activeRenderedId) {
          const topClip = clipData.clips[0] as RenderedShortRecord;
          setActiveRenderedId(topClip.id);
          setYtTitle(topClip.review.youtubeTitle);
          setYtDesc(topClip.review.youtubeDescription);
          setYtTags(topClip.review.youtubeTags.join(', '));
          setSyntheticMedia(topClip.brollEngine !== 'none');
        }
      }

      const ytData = await ytRes.json();
      if (ytRes.ok && ytData.ok) {
        setOauth({
          configured: Boolean(ytData.configured),
          connected: Boolean(ytData.connected),
          channel: ytData.channel || null,
        });
      }
    } catch {
      setIsStaticHost(true);
    }
  };

  useEffect(() => {
    void refreshWorkspace();
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'youtube-oauth-connected') {
        void refreshWorkspace();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  // Constrain source video preview playback to [startSec, endSec]
  const handleSourceTimeUpdate = () => {
    const vid = sourceVideoRef.current;
    if (!vid) return;
    if (vid.currentTime >= endSec) {
      vid.pause();
      vid.currentTime = startSec;
    }
  };

  const handlePlaySourceSpan = () => {
    setMonitorMode('source');
    if (selectedPodcast?.sourceType === 'youtube-link') {
      setYtEmbedNonce((n) => n + 1);
      return;
    }
    const vid = sourceVideoRef.current;
    if (!vid) return;
    vid.currentTime = startSec;
    void vid.play();
  };

  const updateStep = (id: AgentStepState['id'], patch: Partial<AgentStepState>) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSource(true);
    setErrorBanner('');
    try {
      const res = await fetch(
        `/api/podcasts/upload?filename=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorBanner(data.error || 'Podcast upload failed');
      } else {
        await refreshWorkspace();
        setSelectedPodcastName(data.podcast.filename);
        setStartSec(0);
        setEndSec(Math.min(45, Math.max(10, Math.floor(data.podcast.durationSec))));
      }
    } catch {
      setErrorBanner('Network error uploading podcast file');
    } finally {
      setUploadingSource(false);
      e.target.value = '';
    }
  };

  const handleImportYouTube = async () => {
    if (!ytImportUrl.trim()) return;
    setImportingYt(true);
    setErrorBanner('');
    try {
      const res = await fetch('/api/podcasts/import-youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: ytImportUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorBanner(data.error || 'YouTube import failed');
      } else {
        setYtImportUrl('');
        await refreshWorkspace();
        setSelectedPodcastName(data.podcast.filename);
        setStartSec(0);
        setEndSec(Math.min(45, Math.max(10, Math.floor(data.podcast.durationSec))));
      }
    } catch {
      setErrorBanner('Network error importing YouTube podcast');
    } finally {
      setImportingYt(false);
    }
  };

  const handleScoutPodcast = async (forceRefresh = false) => {
    if (!selectedPodcastName) return;
    setScouting(true);
    setErrorBanner('');
    updateStep('scout', { status: 'running', detail: 'Listening to audio' });
    try {
      const res = await fetch('/api/podcasts/scout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: selectedPodcastName,
          focusPrompt,
          forceRefresh,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        updateStep('scout', { status: 'error', detail: 'Failed' });
        setErrorBanner(data.error || 'Gemini Scout failed');
      } else {
        const analysis = data.analysis as PodcastAnalysis;
        setAnalyses((prev) => ({ ...prev, [selectedPodcastName]: analysis }));
        updateStep('scout', {
          status: 'done',
          detail: `${analysis.candidates.length} clips`,
        });
        if (analysis.candidates[0]) {
          selectCandidate(analysis.candidates[0]);
        }
      }
    } catch {
      updateStep('scout', { status: 'error', detail: 'Unreachable' });
      setErrorBanner('Could not reach Gemini Scout endpoint');
    } finally {
      setScouting(false);
    }
  };

  const handleRenderShort = async () => {
    if (!selectedPodcastName) return;
    setRendering(true);
    setErrorBanner('');
    setPublishResult('');
    updateStep('captions', {
      status: burnCaptions ? 'running' : 'done',
      detail: burnCaptions ? 'Timing words' : 'Off',
    });
    updateStep('broll', {
      status: includeBroll ? 'running' : 'idle',
      detail: includeBroll ? 'Generating visual' : 'Skipped',
    });
    updateStep('render-qa', { status: 'running', detail: 'Cutting 9:16 + QA' });

    try {
      const res = await fetch('/api/clips/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceFilename: selectedPodcastName,
          title: clipTitle,
          startSec,
          endSec,
          layout,
          captionLanguage,
          captionTheme,
          burnCaptions,
          includeBroll,
          brollPrompt,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        updateStep('captions', { status: 'error', detail: 'Stopped' });
        updateStep('broll', { status: 'error', detail: 'Stopped' });
        updateStep('render-qa', { status: 'error', detail: 'Failed' });
        setErrorBanner(data.error || 'Clip rendering failed');
      } else {
        const rec = data.record as RenderedShortRecord;
        updateStep('captions', { status: 'done', detail: `${rec.cues.length} cues` });
        updateStep('broll', {
          status: includeBroll ? 'done' : 'idle',
          detail: rec.brollEngine === 'gemini-veo'
            ? 'Veo video'
            : rec.brollEngine === 'gemini-image-motion'
              ? 'Gemini visual'
              : 'Off',
        });
        updateStep('render-qa', {
          status: 'done',
          detail: `QA ${rec.review.overallScore}/100`,
        });

        setRenderedClips((prev) => [rec, ...prev]);
        setActiveRenderedId(rec.id);
        setMonitorMode('rendered');
        setYtTitle(rec.review.youtubeTitle);
        setYtDesc(rec.review.youtubeDescription);
        setYtTags(rec.review.youtubeTags.join(', '));
        setSyntheticMedia(rec.brollEngine !== 'none');
      }
    } catch {
      updateStep('render-qa', { status: 'error', detail: 'Network error' });
      setErrorBanner('Network error calling /api/clips/render');
    } finally {
      setRendering(false);
    }
  };

  const handleDeleteClip = async (id: string) => {
    await fetch(`/api/clips/${id}`, { method: 'DELETE' });
    setRenderedClips((prev) => prev.filter((c) => c.id !== id));
    if (activeRenderedId === id) {
      setActiveRenderedId('');
    }
  };

  const handlePublishToYouTube = async () => {
    if (!activeRendered) return;
    setPublishingYt(true);
    setPublishResult('');
    setErrorBanner('');
    try {
      const res = await fetch('/api/youtube/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: activeRendered.mp4Filename,
          title: ytTitle.trim().slice(0, 100) || activeRendered.review.youtubeTitle,
          description: ytDesc.trim(),
          tags: ytTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          privacyStatus: ytPrivacy,
          selfDeclaredMadeForKids: false,
          containsSyntheticMedia: syntheticMedia,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorBanner(data.error || 'YouTube upload failed');
      } else {
        setPublishResult(`${data.uploaded.url} (${data.uploaded.privacyStatus})`);
      }
    } catch {
      setErrorBanner('Network error uploading to YouTube');
    } finally {
      setPublishingYt(false);
    }
  };

  const clipDuration = Math.max(1, Number((endSec - startSec).toFixed(1)));
  const totalPodDur = Math.max(1, selectedPodcast?.durationSec || 60);

  return (
    <div className="min-h-screen xl:h-screen w-screen flex flex-col bg-[#141415] text-[#ededed] xl:overflow-hidden">
      {/* Single-Page Broadcast Header (56px, #0f0f10) */}
      <header className="h-14 shrink-0 bg-[#0f0f10] border-b border-white/[0.08] px-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 shrink-0">
          <span className="w-2 h-2 rounded-full bg-amber-500" />
          <span className="text-[15px] font-medium tracking-tight text-[#ededed]">CutCraft</span>
          <span className="hidden sm:inline text-xs text-[#85858b]">
            Podcast to Shorts · Gemini multi-agent
          </span>
        </div>

        {/* 4-Agent Live Telemetry Strip */}
        <div className="hidden lg:flex items-center gap-2">
          {steps.map((step) => (
            <div
              key={step.id}
              title={step.role}
              className={`h-8 px-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                step.status === 'running'
                  ? 'bg-[#232325] border-amber-500/50 text-[#ededed]'
                  : step.status === 'done'
                    ? 'bg-[#19191b] border-white/[0.08] text-[#ededed]'
                    : step.status === 'error'
                      ? 'bg-[#19191b] border-[#e5484d]/50 text-[#e5484d]'
                      : 'bg-transparent border-white/[0.06] text-[#85858b]'
              }`}
            >
              {step.status === 'running' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" strokeWidth={1.5} />
              ) : step.status === 'done' ? (
                <Check className="w-3.5 h-3.5 text-[#4cc38a]" strokeWidth={1.5} />
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-[#85858b]" />
              )}
              <span className="font-medium">{step.name}</span>
              <span className="text-[#85858b] font-mono-tabular">{step.detail}</span>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-mono-tabular text-[#85858b]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                geminiStatus.configured ? 'bg-[#4cc38a]' : 'bg-[#e5484d]'
              }`}
            />
            {geminiStatus.model}
          </span>

          <button
            type="button"
            onClick={() => setChannelDrawerOpen(true)}
            className="h-9 px-3.5 rounded-lg bg-[#232325] border border-white/[0.08] hover:border-white/[0.16] text-xs font-medium text-[#ededed] transition-colors cursor-pointer inline-flex items-center gap-2"
          >
            <Youtube className="w-4 h-4 text-[#a1a1a6]" strokeWidth={1.5} />
            <span className="truncate max-w-[160px]">
              {oauth.connected ? oauth.channel?.title || 'YouTube' : 'YouTube channel'}
            </span>
          </button>
        </div>
      </header>

      {/* Static host or error notice */}
      {isStaticHost && (
        <div className="px-5 py-2.5 bg-[#19191b] border-b border-white/[0.08] flex items-center justify-between gap-3 text-xs text-[#a1a1a6]">
          <span>
            Cloudflare hosts the static UI preview. Open{' '}
            <code className="font-mono-tabular text-[#ededed]">http://127.0.0.1:3000</code> locally to run Gemini audio scouting, FFmpeg 9:16 clipping, and YouTube uploads.
          </span>
          <a
            href="http://127.0.0.1:3000"
            className="h-7 px-3 rounded-md bg-[#ededed] text-[#141415] font-medium inline-flex items-center gap-1.5 shrink-0"
          >
            Open local studio <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
          </a>
        </div>
      )}

      {errorBanner && (
        <div className="px-5 py-2 bg-[#e5484d]/10 border-b border-[#e5484d]/30 text-xs text-[#ededed] flex items-center justify-between">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner('')}
            className="text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Unified 3-Zone Workspace — Everything on One Page */}
      <main className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12">
        {/* LEFT RAIL: Source Podcast & Gemini Scout Candidates */}
        <section className="xl:col-span-3 bg-[#0f0f10] border-b xl:border-b-0 xl:border-r border-white/[0.08] flex flex-col min-h-0">
          <div className="p-4 border-b border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-[#ededed]">1. Source podcast</h2>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*,audio/*"
                onChange={(e) => void handleUploadFile(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingSource || isStaticHost}
                onClick={() => fileInputRef.current?.click()}
                className="h-8 px-2.5 rounded-lg bg-[#232325] border border-white/[0.08] hover:border-white/[0.16] text-xs text-[#ededed] disabled:opacity-40 transition-colors cursor-pointer inline-flex items-center gap-1.5"
              >
                {uploadingSource ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                ) : (
                  <FolderUp className="w-3.5 h-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
                )}
                {uploadingSource ? 'Uploading...' : 'Upload file'}
              </button>
            </div>

            {/* YouTube URL Import */}
            <div className="flex gap-2">
              <input
                type="url"
                value={ytImportUrl}
                onChange={(e) => setYtImportUrl(e.target.value)}
                placeholder="Paste YouTube podcast URL"
                className="flex-1 h-9 rounded-lg bg-[#19191b] border border-white/[0.08] px-3 text-xs text-[#ededed] placeholder:text-[#85858b] focus:outline-none focus:border-white/[0.22]"
              />
              <button
                type="button"
                disabled={importingYt || !ytImportUrl.trim() || isStaticHost}
                onClick={() => void handleImportYouTube()}
                className="h-9 px-3 rounded-lg bg-[#232325] border border-white/[0.08] hover:border-white/[0.16] text-xs font-medium text-[#ededed] disabled:opacity-40 transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0"
              >
                {importingYt ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Link2 className="w-3.5 h-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
                )}
                {importingYt ? 'Importing...' : 'Import'}
              </button>
            </div>

            {/* Episode Selector */}
            {podcasts.length > 0 ? (
              <div className="space-y-1.5">
                <select
                  value={selectedPodcastName}
                  onChange={(e) => {
                    const name = e.target.value;
                    setSelectedPodcastName(name);
                    const cached = analyses[name];
                    if (cached?.candidates?.[0]) {
                      selectCandidate(cached.candidates[0]);
                    } else {
                      const pod = podcasts.find((p) => p.filename === name);
                      setStartSec(0);
                      setEndSec(Math.min(45, Math.max(10, Math.floor(pod?.durationSec || 35))));
                    }
                  }}
                  className="w-full h-9 rounded-lg bg-[#19191b] border border-white/[0.08] px-2.5 text-xs text-[#ededed] focus:outline-none focus:border-white/[0.22]"
                >
                  {podcasts.map((p) => (
                    <option key={p.filename} value={p.filename}>
                      {(p.displayTitle || p.filename).slice(0, 52)} ({formatTimecode(p.durationSec)} · {formatSizeMb(p.sizeBytes)})
                    </option>
                  ))}
                </select>
                {selectedPodcast && (
                  <div className="text-xs font-mono-tabular text-[#85858b] flex items-center justify-between gap-2">
                    <span className="truncate">
                      {selectedPodcast.sourceType === 'youtube-link'
                        ? `YT link · ${formatTimecode(selectedPodcast.durationSec)}${selectedPodcast.hasTranscript ? ' · captions ready' : ''}`
                        : `${selectedPodcast.width}×${selectedPodcast.height} · ${formatTimecode(selectedPodcast.durationSec)}`}
                    </span>
                    <span className="shrink-0">
                      {activeAnalysis
                        ? `${activeAnalysis.detectedLanguage} · ${activeAnalysis.speakersCount} spk`
                        : 'Not scouted'}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#85858b]">
                Upload a long-form podcast video or import a YouTube link to begin.
              </p>
            )}

            {/* Scout Trigger */}
            <input
              type="text"
              value={focusPrompt}
              onChange={(e) => setFocusPrompt(e.target.value)}
              placeholder="Optional topic focus (e.g. startup lessons, Hindi hooks)"
              className="w-full h-9 rounded-lg bg-[#19191b] border border-white/[0.08] px-3 text-xs text-[#ededed] placeholder:text-[#85858b] focus:outline-none focus:border-white/[0.22]"
            />

            <button
              type="button"
              disabled={!selectedPodcastName || scouting || isStaticHost}
              onClick={() => void handleScoutPodcast(Boolean(activeAnalysis))}
              className="w-full h-9 rounded-lg bg-[#ededed] text-[#141415] hover:bg-white disabled:opacity-40 text-xs font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {scouting && <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />}
              {scouting
                ? 'Gemini listening to episode...'
                : activeAnalysis
                  ? 'Re-scan episode with Gemini'
                  : 'Find best viral clips'}
            </button>
          </div>

          {/* Ranked Clip Candidates List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#a1a1a6]">
                Viral moments ({activeAnalysis?.candidates.length || 0})
              </span>
              {activeAnalysis && (
                <span className="text-xs font-mono-tabular text-[#85858b]">
                  {activeAnalysis.modelUsed}
                </span>
              )}
            </div>

            {activeAnalysis?.episodeSummary && (
              <p className="text-xs text-[#a1a1a6] leading-relaxed p-3 rounded-lg bg-[#19191b] border border-white/[0.06]">
                {activeAnalysis.episodeSummary}
              </p>
            )}

            {activeAnalysis?.candidates.map((cand) => {
              const selected = cand.id === selectedCandidateId;
              const dur = Math.round(cand.endSec - cand.startSec);
              return (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => selectCandidate(cand)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                    selected
                      ? 'bg-[#232325] border-amber-500/60'
                      : 'bg-[#19191b] border-white/[0.07] hover:border-white/[0.16]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono-tabular text-amber-400">
                      {formatTimecode(cand.startSec)} – {formatTimecode(cand.endSec)} · {dur}s
                    </span>
                    <span className="text-xs font-mono-tabular text-[#a1a1a6]">
                      Score {cand.viralScore}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-[#ededed] leading-snug">
                    {cand.title}
                  </div>
                  <p className="text-xs text-[#85858b] line-clamp-2">{cand.whyItWorks}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* CENTER STAGE: Episode Timeline, 9:16 Monitor & Rendered Shorts Shelf */}
        <section className="xl:col-span-5 bg-[#141415] flex flex-col min-h-0 p-5 gap-4 overflow-y-auto">
          {/* Interactive Full-Episode Highlight Timeline */}
          <div className="p-3.5 rounded-xl bg-[#19191b] border border-white/[0.08] space-y-2 shrink-0">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#a1a1a6]">Episode timeline</span>
              <span className="font-mono-tabular text-[#ededed]">
                {formatTimecode(startSec)} – {formatTimecode(endSec)} ({clipDuration}s)
              </span>
            </div>
            <div className="relative h-7 rounded-lg bg-[#0f0f10] border border-white/[0.07] overflow-hidden">
              {/* Candidate markers */}
              {activeAnalysis?.candidates.map((c) => {
                const leftPct = (c.startSec / totalPodDur) * 100;
                const widthPct = Math.max(1.5, ((c.endSec - c.startSec) / totalPodDur) * 100);
                return (
                  <button
                    key={c.id}
                    type="button"
                    title={`${c.title} (${formatTimecode(c.startSec)}–${formatTimecode(c.endSec)})`}
                    onClick={() => selectCandidate(c)}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className="absolute top-1 bottom-1 rounded bg-white/[0.12] hover:bg-white/[0.22] cursor-pointer"
                  />
                );
              })}
              {/* Active Trim Window */}
              <div
                style={{
                  left: `${(startSec / totalPodDur) * 100}%`,
                  width: `${Math.max(1.5, ((endSec - startSec) / totalPodDur) * 100)}%`,
                }}
                className="absolute top-0 bottom-0 bg-amber-500/35 border-x-2 border-amber-400 pointer-events-none"
              />
            </div>
          </div>

          {/* Monitor Mode Switch + 9:16 Vertical Preview */}
          <div className="flex-1 flex flex-col items-center justify-center gap-3 min-h-[380px]">
            <div className="inline-flex p-0.5 rounded-lg bg-[#0f0f10] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setMonitorMode('source')}
                className={`h-7 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  monitorMode === 'source'
                    ? 'bg-[#232325] text-[#ededed]'
                    : 'text-[#85858b] hover:text-[#ededed]'
                }`}
              >
                Source cut preview
              </button>
              <button
                type="button"
                onClick={() => setMonitorMode('rendered')}
                className={`h-7 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  monitorMode === 'rendered'
                    ? 'bg-[#232325] text-[#ededed]'
                    : 'text-[#85858b] hover:text-[#ededed]'
                }`}
              >
                Rendered 9:16 Short ({renderedClips.length})
              </button>
            </div>

            {monitorMode === 'source' ? (
              selectedPodcast ? (
                <div className="w-full max-w-[300px] aspect-[9/16] rounded-2xl bg-[#0f0f10] border border-white/[0.1] overflow-hidden relative flex flex-col justify-center">
                  {selectedPodcast.sourceType === 'youtube-link' && selectedPodcast.youtubeId ? (
                    <iframe
                      key={`${selectedPodcast.youtubeId}-${Math.floor(startSec)}-${Math.ceil(endSec)}-${ytEmbedNonce}`}
                      title={selectedPodcast.displayTitle || 'YouTube podcast preview'}
                      src={`https://www.youtube.com/embed/${selectedPodcast.youtubeId}?start=${Math.max(0, Math.floor(startSec))}&end=${Math.max(Math.floor(startSec) + 5, Math.ceil(endSec))}&rel=0&modestbranding=1${ytEmbedNonce > 0 ? '&autoplay=1' : ''}`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      className="w-full aspect-video border-0 bg-black"
                    />
                  ) : (
                    <video
                      ref={sourceVideoRef}
                      key={selectedPodcast.localUrl}
                      src={selectedPodcast.localUrl}
                      controls
                      onTimeUpdate={handleSourceTimeUpdate}
                      onLoadedMetadata={() => {
                        if (sourceVideoRef.current) {
                          sourceVideoRef.current.currentTime = startSec;
                        }
                      }}
                      className={`w-full ${
                        layout === 'center' ? 'h-full object-cover' : 'h-auto object-contain'
                      }`}
                    />
                  )}
                  <div className="absolute top-3 left-3 px-2 py-1 rounded bg-black/75 border border-white/[0.1] text-[11px] font-mono-tabular text-[#ededed]">
                    {layout === 'split-2up'
                      ? '2-Speaker split'
                      : layout === 'blur-pad'
                        ? 'Blur backdrop'
                        : '9:16 center crop'}
                  </div>
                  {selectedPodcast.sourceType === 'youtube-link' && (
                    <div className="absolute bottom-3 left-3 right-3 px-2.5 py-1.5 rounded-lg bg-[#141415]/90 border border-white/[0.08] text-[11px] text-[#a1a1a6] font-mono-tabular text-center">
                      #t={formatTimecode(startSec)},{formatTimecode(endSec)} · Slice fetched on render
                    </div>
                  )}
                </div>
              ) : (
                <div className="w-full max-w-[300px] aspect-[9/16] rounded-2xl bg-[#19191b] border border-white/[0.08] flex items-center justify-center p-6 text-center text-xs text-[#85858b]">
                  Import or upload a podcast on the left to preview clip cuts in 9:16
                </div>
              )
            ) : activeRendered ? (
              <div className="w-full max-w-[300px] aspect-[9/16] rounded-2xl bg-black border border-white/[0.1] overflow-hidden relative">
                <video
                  key={activeRendered.mp4Url}
                  src={activeRendered.mp4Url}
                  controls
                  autoPlay
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div className="w-full max-w-[300px] aspect-[9/16] rounded-2xl bg-[#19191b] border border-white/[0.08] flex items-center justify-center p-6 text-center text-xs text-[#85858b]">
                Click Render 9:16 Short on the right to produce your first finished Short
              </div>
            )}
          </div>

          {/* Rendered Shorts Shelf */}
          {renderedClips.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#19191b] border border-white/[0.08] space-y-2.5 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#ededed]">
                  Rendered Shorts ({renderedClips.length})
                </span>
                <span className="text-[#85858b] font-mono-tabular">exports/</span>
              </div>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {renderedClips.map((clip) => {
                  const active = activeRendered?.id === clip.id;
                  return (
                    <div
                      key={clip.id}
                      onClick={() => {
                        setActiveRenderedId(clip.id);
                        setMonitorMode('rendered');
                        setYtTitle(clip.review.youtubeTitle);
                        setYtDesc(clip.review.youtubeDescription);
                        setYtTags(clip.review.youtubeTags.join(', '));
                        setSyntheticMedia(clip.brollEngine !== 'none');
                      }}
                      className={`p-2.5 rounded-lg border flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#232325] border-amber-500/60'
                          : 'bg-[#141415] border-white/[0.07] hover:border-white/[0.15]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#ededed] truncate">
                          {clip.review.youtubeTitle}
                        </div>
                        <div className="text-xs font-mono-tabular text-[#85858b]">
                          {clip.review.specs.durationSec.toFixed(1)}s · QA {clip.review.overallScore}/100 · {clip.layout}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {clip.openfilmUrl && (
                          <a
                            href={clip.openfilmUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            title="Open OpenFilm Protocol 0.1 film.html composition"
                            className="h-7 px-2 rounded bg-[#232325] border border-white/[0.08] flex items-center gap-1 text-[11px] font-mono-tabular text-[#a1a1a6] hover:text-[#ededed]"
                          >
                            <Code2 className="w-3 h-3" strokeWidth={1.5} />
                            film.html
                          </a>
                        )}
                        <a
                          href={clip.mp4Url}
                          download={clip.mp4Filename}
                          onClick={(e) => e.stopPropagation()}
                          title="Download MP4"
                          className="h-7 w-7 rounded bg-[#232325] border border-white/[0.08] flex items-center justify-center text-[#a1a1a6] hover:text-[#ededed]"
                        >
                          <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </a>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteClip(clip.id);
                          }}
                          title="Delete Short"
                          className="h-7 w-7 rounded flex items-center justify-center text-[#85858b] hover:text-[#e5484d] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT RAIL: Clip Editor, Gemini B-Roll & Direct YouTube Publish */}
        <section className="xl:col-span-4 bg-[#0f0f10] border-t xl:border-t-0 xl:border-l border-white/[0.08] overflow-y-auto p-4 space-y-4">
          {/* Clip Cut & Reframe Card */}
          <div className="p-4 rounded-xl bg-[#19191b] border border-white/[0.08] space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-[#ededed] flex items-center gap-2">
                <Scissors className="w-4 h-4 text-[#85858b]" strokeWidth={1.5} />
                2. Clip cut &amp; 9:16 edit
              </h2>
              <button
                type="button"
                disabled={!selectedPodcast}
                onClick={handlePlaySourceSpan}
                className="h-7 px-2.5 rounded-md bg-[#232325] border border-white/[0.08] text-xs text-[#ededed] hover:border-white/[0.16] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Play className="w-3 h-3" strokeWidth={1.5} /> Audition span
              </button>
            </div>

            <div>
              <label className="block text-xs text-[#a1a1a6] mb-1">Working title</label>
              <input
                type="text"
                value={clipTitle}
                onChange={(e) => setClipTitle(e.target.value)}
                className="w-full h-9 rounded-lg bg-[#141415] border border-white/[0.08] px-3 text-xs text-[#ededed] focus:outline-none focus:border-white/[0.22]"
              />
            </div>

            {/* Start / End Timecodes */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-[#a1a1a6] mb-1">
                  In point ({formatTimecode(startSec)})
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  value={startSec}
                  onChange={(e) => setStartSec(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-9 rounded-lg bg-[#141415] border border-white/[0.08] px-3 text-xs font-mono-tabular text-[#ededed]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#a1a1a6] mb-1">
                  Out point ({formatTimecode(endSec)})
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={startSec + 4}
                  value={endSec}
                  onChange={(e) =>
                    setEndSec(Math.max(startSec + 4, Number(e.target.value) || startSec + 30))
                  }
                  className="w-full h-9 rounded-lg bg-[#141415] border border-white/[0.08] px-3 text-xs font-mono-tabular text-[#ededed]"
                />
              </div>
            </div>

            {/* 9:16 Framing Layout */}
            <div>
              <label className="block text-xs text-[#a1a1a6] mb-1.5">9:16 vertical framing</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'center', label: 'Center crop' },
                    { id: 'split-2up', label: '2-Speaker split' },
                    { id: 'blur-pad', label: 'Blur backdrop' },
                  ] as { id: FramingLayout; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLayout(opt.id)}
                    className={`h-9 px-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                      layout === opt.id
                        ? 'bg-[#232325] border-amber-500/60 text-[#ededed]'
                        : 'bg-[#141415] border-white/[0.08] text-[#a1a1a6] hover:text-[#ededed]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Kinetic Captions */}
            <div className="pt-2 border-t border-white/[0.06] space-y-2.5">
              <label className="flex items-center justify-between text-xs text-[#ededed] cursor-pointer">
                <span>Burn Gemini kinetic captions</span>
                <input
                  type="checkbox"
                  checked={burnCaptions}
                  onChange={(e) => setBurnCaptions(e.target.checked)}
                  className="accent-amber-500"
                />
              </label>

              {burnCaptions && (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={captionLanguage}
                    onChange={(e) => setCaptionLanguage(e.target.value as CaptionLanguageMode)}
                    className="h-9 rounded-lg bg-[#141415] border border-white/[0.08] px-2.5 text-xs text-[#ededed]"
                  >
                    <option value="auto">Spoken language</option>
                    <option value="hi">Hindi (Devanagari)</option>
                    <option value="en">English</option>
                  </select>
                  <select
                    value={captionTheme}
                    onChange={(e) => setCaptionTheme(e.target.value as CaptionTheme)}
                    className="h-9 rounded-lg bg-[#141415] border border-white/[0.08] px-2.5 text-xs text-[#ededed]"
                  >
                    <option value="amber-bold">Amber highlight</option>
                    <option value="editorial-contrast">Editorial contrast (ref style)</option>
                    <option value="clean-white">Clean white</option>
                    <option value="studio-box">Studio dark box</option>
                  </select>
                </div>
              )}
            </div>

            {/* Gemini Video B-Roll Cutaway */}
            <div className="pt-2 border-t border-white/[0.06] space-y-2">
              <label className="flex items-center justify-between text-xs text-[#ededed] cursor-pointer">
                <span className="flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-[#85858b]" strokeWidth={1.5} />
                  Add 4s Gemini AI B-roll cutaway
                </span>
                <input
                  type="checkbox"
                  checked={includeBroll}
                  onChange={(e) => setIncludeBroll(e.target.checked)}
                  className="accent-amber-500"
                />
              </label>
              {includeBroll && (
                <textarea
                  rows={2}
                  value={brollPrompt}
                  onChange={(e) => setBrollPrompt(e.target.value)}
                  placeholder="Describe the 9:16 B-roll visual cutaway (uses Veo 2 or Gemini Image + camera motion)"
                  className="w-full rounded-lg bg-[#141415] border border-white/[0.08] p-2.5 text-xs text-[#ededed] placeholder:text-[#85858b] resize-none focus:outline-none focus:border-white/[0.22]"
                />
              )}
            </div>

            <button
              type="button"
              disabled={!selectedPodcastName || rendering || isStaticHost}
              onClick={() => void handleRenderShort()}
              className="w-full h-10 rounded-lg bg-[#ededed] text-[#141415] hover:bg-white disabled:opacity-40 text-xs font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {rendering && <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />}
              {rendering
                ? 'Agents cutting, captioning & auditing...'
                : `Render 9:16 Short (${clipDuration}s)`}
            </button>
          </div>

          {/* QA Scorecard & Direct YouTube Shorts Publisher */}
          <div className="p-4 rounded-xl bg-[#19191b] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-[#ededed]">3. QA &amp; YouTube publish</h2>
              {activeRendered && (
                <span className="text-xs font-mono-tabular text-[#4cc38a]">
                  QA {activeRendered.review.overallScore}/100
                </span>
              )}
            </div>

            {activeRendered ? (
              <>
                <p className="text-xs text-[#a1a1a6] leading-relaxed">
                  {activeRendered.review.verdict}
                </p>

                <div>
                  <div className="flex items-center justify-between text-xs text-[#a1a1a6] mb-1">
                    <span>YouTube title</span>
                    <span className="font-mono-tabular text-[#85858b]">{ytTitle.length}/100</span>
                  </div>
                  <input
                    type="text"
                    maxLength={100}
                    value={ytTitle}
                    onChange={(e) => setYtTitle(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#141415] border border-white/[0.08] px-3 text-xs text-[#ededed]"
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#a1a1a6] mb-1">Description</label>
                  <textarea
                    rows={3}
                    value={ytDesc}
                    onChange={(e) => setYtDesc(e.target.value)}
                    className="w-full rounded-lg bg-[#141415] border border-white/[0.08] p-2.5 text-xs text-[#ededed] resize-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs text-[#a1a1a6] mb-1">Tags</label>
                    <input
                      type="text"
                      value={ytTags}
                      onChange={(e) => setYtTags(e.target.value)}
                      className="w-full h-9 rounded-lg bg-[#141415] border border-white/[0.08] px-2.5 text-xs text-[#ededed]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#a1a1a6] mb-1">Visibility</label>
                    <select
                      value={ytPrivacy}
                      onChange={(e) =>
                        setYtPrivacy(e.target.value as 'private' | 'unlisted' | 'public')
                      }
                      className="w-full h-9 rounded-lg bg-[#141415] border border-white/[0.08] px-2.5 text-xs text-[#ededed]"
                    >
                      <option value="private">Private (review)</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="public">Public</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#a1a1a6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syntheticMedia}
                    onChange={(e) => setSyntheticMedia(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Disclose altered / synthetic media (recommended when AI B-roll is used)
                </label>

                <button
                  type="button"
                  disabled={!oauth.connected || publishingYt || isStaticHost}
                  onClick={() => void handlePublishToYouTube()}
                  className="w-full h-9 rounded-lg bg-[#232325] border border-white/[0.1] hover:border-white/[0.22] disabled:opacity-40 text-xs font-medium text-[#ededed] transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  {publishingYt ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
                  )}
                  {publishingYt
                    ? 'Uploading to YouTube...'
                    : oauth.connected
                      ? `Upload to ${oauth.channel?.title || 'YouTube'}`
                      : 'Connect YouTube channel first'}
                </button>

                {publishResult && (
                  <div className="p-2.5 rounded-lg bg-[#4cc38a]/10 border border-[#4cc38a]/30 text-xs text-[#ededed] break-all">
                    Uploaded: {publishResult}
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-[#85858b]">
                Render a clip above to run Gemini Vision QA, generate YouTube Shorts metadata, and upload to your channel.
              </p>
            )}
          </div>
        </section>
      </main>

      <ChannelDrawer
        open={channelDrawerOpen}
        onClose={() => setChannelDrawerOpen(false)}
        oauth={oauth}
        isStaticHost={isStaticHost}
        onRefreshOAuth={() => void refreshWorkspace()}
      />
    </div>
  );
}
