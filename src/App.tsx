import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Youtube } from 'lucide-react';
import { ChannelDrawer } from './components/ChannelDrawer';
import { ChatAgentPanel } from './components/ChatAgentPanel';
import { PreviewStage } from './components/PreviewStage';
import {
  VideoLibraryView,
  type LibraryVideoItem,
} from './components/VideoLibraryView';
import type {
  CaptionTheme,
  ChatMessageRecord,
  ClipCandidate,
  FramingLayout,
  PodcastAnalysis,
  PodcastSourceFile,
  RenderedShortRecord,
  StyleProfile,
} from './types/studio';
import type { Timeline } from './types/timeline';

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export default function App() {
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

  const [podcasts, setPodcasts] = useState<PodcastSourceFile[]>([]);
  const [analyses, setAnalyses] = useState<Record<string, PodcastAnalysis>>({});
  const [selectedPodcastName, setSelectedPodcastName] = useState('');
  const [previewCandidate, setPreviewCandidate] = useState<ClipCandidate | null>(null);

  const [renderedClips, setRenderedClips] = useState<RenderedShortRecord[]>([]);
  const [activeRenderedId, setActiveRenderedId] = useState('');
  const [monitorMode, setMonitorMode] = useState<'source' | 'rendered' | 'motion'>('motion');
  const [motionTimeline, setMotionTimeline] = useState<Timeline | null>(null);
  const [preparingMotion, setPreparingMotion] = useState(false);
  const [fastLocalMode, setFastLocalMode] = useState(true);
  const [creatingStory, setCreatingStory] = useState(false);
  const [activeTab, setActiveTab] = useState<'studio' | 'videos'>('studio');
  const [libraryVideos, setLibraryVideos] = useState<LibraryVideoItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [todayDefaultMode, setTodayDefaultMode] = useState<'clip' | 'ai_video'>('clip');
  const [rightsJobId, setRightsJobId] = useState('');
  const [rightsAnswer, setRightsAnswer] = useState<'yes' | 'no' | 'unasked'>('unasked');

  const [activeTheme, setActiveTheme] = useState<CaptionTheme>('editorial-contrast');
  const [activeLayout, setActiveLayout] = useState<FramingLayout>('split-2up');
  const [activeStyleProfile, setActiveStyleProfile] = useState<StyleProfile | null>(null);

  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploadingPodcast, setUploadingPodcast] = useState(false);
  const [analyzingStyle, setAnalyzingStyle] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');

  const selectedPodcast = useMemo(
    () => podcasts.find((p) => p.filename === selectedPodcastName) || null,
    [podcasts, selectedPodcastName]
  );

  const activeRendered = useMemo(
    () => renderedClips.find((c) => c.id === activeRenderedId) || renderedClips[0] || null,
    [renderedClips, activeRenderedId]
  );

  const pushMessage = (msg: ChatMessageRecord) => {
    setMessages((prev) => [...prev, msg]);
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

      const [podRes, clipRes, libRes, ytRes, jobsRes] = await Promise.all([
        fetch('/api/podcasts'),
        fetch('/api/clips'),
        fetch('/api/exports/library'),
        fetch('/api/youtube/oauth/status'),
        fetch('/api/jobs'),
      ]);

      const podData = await podRes.json();
      if (podRes.ok && Array.isArray(podData.podcasts)) {
        setPodcasts(podData.podcasts);
        const loadedAnalyses = (podData.analyses || {}) as Record<string, PodcastAnalysis>;
        setAnalyses(loadedAnalyses);

        if (podData.podcasts.length > 0 && !selectedPodcastName) {
          const first = podData.podcasts[0] as PodcastSourceFile;
          setSelectedPodcastName(first.filename);
          const cached = loadedAnalyses[first.filename];
          if (cached?.candidates?.[0]) {
            setPreviewCandidate(cached.candidates[0]);
            setActiveLayout(cached.candidates[0].recommendedLayout);
            setMessages((prev) =>
              prev.length > 0
                ? prev
                : [
                    {
                      id: uid('init'),
                      role: 'assistant',
                      text: `Loaded "${first.displayTitle || first.filename}" with ${cached.candidates.length} viral clip picks. Click Cut on any card, or tell me what to edit.`,
                      candidates: cached.candidates,
                      createdAt: new Date().toISOString(),
                    },
                  ]
            );
          }
        }
      }

      const clipData = await clipRes.json();
      if (clipRes.ok && Array.isArray(clipData.clips)) {
        setRenderedClips(clipData.clips);
        if (clipData.clips.length > 0 && !activeRenderedId) {
          setActiveRenderedId(clipData.clips[0].id);
          setMonitorMode('rendered');
        }
      }

      const libData = await libRes.json();
      if (libRes.ok && Array.isArray(libData.videos)) {
        setLibraryVideos(libData.videos as LibraryVideoItem[]);
      }

      const ytData = await ytRes.json();
      if (ytRes.ok && ytData.ok) {
        setOauth({
          configured: Boolean(ytData.configured),
          connected: Boolean(ytData.connected),
          channel: ytData.channel || null,
        });
      }

      if (jobsRes.ok) {
        const jobsData = await jobsRes.json();
        if (jobsData.todayDefaultMode === 'ai_video' || jobsData.todayDefaultMode === 'clip') {
          setTodayDefaultMode(jobsData.todayDefaultMode);
        }
        const firstClipJob = Array.isArray(jobsData.jobs)
          ? jobsData.jobs.find((j: { mode?: string }) => j.mode === 'clip')
          : null;
        if (firstClipJob?.id) {
          setRightsJobId(firstClipJob.id);
          setRightsAnswer(firstClipJob.rightsAnswer || 'unasked');
        }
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

  const handleSendChat = async (text: string, overrideCandidateId?: string) => {
    setErrorBanner('');
    pushMessage({
      id: uid('u'),
      role: 'user',
      text,
      createdAt: new Date().toISOString(),
    });
    setBusy(true);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          sourceFilename: selectedPodcastName || undefined,
          selectedCandidateId: overrideCandidateId || previewCandidate?.id || undefined,
          activeRenderedId: activeRendered?.id || undefined,
          activeTheme,
          activeLayout,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorBanner(data.error || 'Chat action failed.');
        pushMessage({
          id: uid('a-err'),
          role: 'assistant',
          text: data.error || 'Could not complete that request.',
          createdAt: new Date().toISOString(),
        });
        return;
      }

      if (data.podcast) {
        const pod = data.podcast as PodcastSourceFile;
        setPodcasts((prev) => [pod, ...prev.filter((p) => p.filename !== pod.filename)]);
        setSelectedPodcastName(pod.filename);
      }
      if (data.analysis) {
        const an = data.analysis as PodcastAnalysis;
        setAnalyses((prev) => ({ ...prev, [an.sourceFilename]: an }));
        if (an.candidates?.[0] && !data.renderedClip) {
          setPreviewCandidate(an.candidates[0]);
          setMonitorMode('source');
        }
      }
      if (data.activeTheme) setActiveTheme(data.activeTheme as CaptionTheme);
      if (data.activeLayout) setActiveLayout(data.activeLayout as FramingLayout);
      if (data.renderedClip) {
        const rec = data.renderedClip as RenderedShortRecord;
        setRenderedClips((prev) => [rec, ...prev.filter((c) => c.id !== rec.id)]);
        setActiveRenderedId(rec.id);
        setMonitorMode('rendered');
      }

      pushMessage({
        id: uid('a'),
        role: 'assistant',
        text: String(data.reply || 'Done.'),
        steps: Array.isArray(data.steps) ? data.steps : undefined,
        candidates: data.analysis?.candidates,
        renderedClip: data.renderedClip,
        uploaded: data.uploaded,
        createdAt: new Date().toISOString(),
      });
    } catch {
      setErrorBanner('Network error contacting /api/chat');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadPodcast = async (file: File) => {
    setUploadingPodcast(true);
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
        setErrorBanner(data.error || 'Podcast upload failed.');
        return;
      }
      const pod = data.podcast as PodcastSourceFile;
      setPodcasts((prev) => [pod, ...prev.filter((p) => p.filename !== pod.filename)]);
      setSelectedPodcastName(pod.filename);
      setPreviewCandidate(null);
      setMonitorMode('source');
      pushMessage({
        id: uid('a-pod'),
        role: 'assistant',
        text: `Attached podcast "${pod.filename}". Tell me to find viral clips or cut it in your preferred style.`,
        createdAt: new Date().toISOString(),
      });
    } catch {
      setErrorBanner('Upload failed.');
    } finally {
      setUploadingPodcast(false);
    }
  };

  const handleUploadStyleRef = async (file: File) => {
    setAnalyzingStyle(true);
    setErrorBanner('');
    try {
      const res = await fetch(
        `/api/styles/analyze?filename=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorBanner(data.error || 'Reference video analysis failed.');
        return;
      }
      const profile = data.profile as StyleProfile;
      setActiveStyleProfile(profile);
      setActiveTheme(profile.captionTheme);
      setActiveLayout(profile.recommendedLayout);
      pushMessage({
        id: uid('a-style'),
        role: 'assistant',
        text: `Learned reference style "${profile.name}": ${profile.summary}\nApplied theme: ${profile.captionTheme} · layout: ${profile.recommendedLayout}.`,
        steps: [
          {
            label: 'Analyzed reference video',
            status: 'done',
            detail: `${profile.captionTheme} · ${profile.recommendedLayout}`,
          },
        ],
        createdAt: new Date().toISOString(),
      });
    } catch {
      setErrorBanner('Could not analyze reference video.');
    } finally {
      setAnalyzingStyle(false);
    }
  };

  const handleGenerateMotion = async (candidateOverride?: ClipCandidate) => {
    const target = candidateOverride || previewCandidate;
    if (!selectedPodcastName || !target) return;
    setPreparingMotion(true);
    setErrorBanner('');
    setMonitorMode('motion');
    try {
      const res = await fetch('/api/motion/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceFilename: selectedPodcastName,
          title: target.title,
          startSec: target.startSec,
          endSec: target.endSec,
          aspect: '16:9',
          styleId: 'editorial-warm',
          fastLocal: fastLocalMode,
        }),
      });
      const rawText = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        setErrorBanner(`Server returned non-JSON (HTTP ${res.status}). Restart the server so /api/motion/prepare is loaded.`);
        return;
      }
      if (!res.ok || !data.ok) {
        setErrorBanner(String(data.error || `Failed to generate motion timeline (HTTP ${res.status}).`));
        return;
      }
      const tl = data.timeline as Timeline;
      setMotionTimeline(tl);
      pushMessage({
        id: uid('a-motion'),
        role: 'assistant',
        text: `Generated a ${tl.scenes.length}-scene motion timeline (${(target.endSec - target.startSec).toFixed(1)}s) from the actual clip footage with ${String(data.wordCount ?? 0)} word timings. Click any scene pill to seek or type edits below the player.`,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      setErrorBanner(
        `Could not reach /api/motion/prepare (${err instanceof Error ? err.message : 'network error'}).`
      );
    } finally {
      setPreparingMotion(false);
    }
  };

  const handleCreateStory = async (prompt: string, language: 'en' | 'hi') => {
    setCreatingStory(true);
    setErrorBanner('');
    setMonitorMode('motion');
    try {
      const res = await fetch('/api/story/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          language,
          aspect: '9:16',
          styleId: 'editorial-warm',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorBanner(String(data.error || 'Animated story generation failed.'));
        return;
      }
      const tl = data.timeline as Timeline;
      setMotionTimeline(tl);
      pushMessage({
        id: uid('a-story'),
        role: 'assistant',
        text: `Created animated story "${data.title}" (${tl.scenes.length} motion scenes, real ${language === 'hi' ? 'Hindi' : 'English'} edge-tts voiceover). Click any template pill to restyle, or hit Render MP4 to save it to Videos.`,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      setErrorBanner(
        `Could not create story (${err instanceof Error ? err.message : 'network error'}).`
      );
    } finally {
      setCreatingStory(false);
    }
  };

  const handleRenderCandidate = (cand: ClipCandidate) => {
    setPreviewCandidate(cand);
    setActiveLayout(cand.recommendedLayout);
    void handleGenerateMotion(cand);
  };

  const handleDeletePodcast = async (filename: string) => {
    if (!filename) return;
    await fetch(`/api/podcasts/${encodeURIComponent(filename)}`, { method: 'DELETE' });
    setPodcasts((prev) => {
      const next = prev.filter((p) => p.filename !== filename);
      if (selectedPodcastName === filename) {
        setSelectedPodcastName(next[0]?.filename || '');
        setPreviewCandidate(null);
      }
      return next;
    });
  };

  const refreshLibrary = async () => {
    setLoadingLibrary(true);
    try {
      const res = await fetch('/api/exports/library');
      const data = await res.json();
      if (res.ok && Array.isArray(data.videos)) {
        setLibraryVideos(data.videos as LibraryVideoItem[]);
      }
    } finally {
      setLoadingLibrary(false);
    }
  };

  const handleDeleteLibraryVideo = async (filename: string) => {
    await fetch(`/api/exports/${encodeURIComponent(filename)}`, { method: 'DELETE' });
    setLibraryVideos((prev) => prev.filter((v) => v.filename !== filename));
    const base = filename.replace(/\.mp4$/i, '');
    setRenderedClips((prev) => prev.filter((c) => c.id !== base));
  };

  const handleDeleteRendered = async (id: string) => {
    await fetch(`/api/clips/${id}`, { method: 'DELETE' });
    setRenderedClips((prev) => prev.filter((c) => c.id !== id));
    setLibraryVideos((prev) => prev.filter((v) => v.filename !== `${id}.mp4`));
    if (activeRenderedId === id) setActiveRenderedId('');
  };

  const handleUploadActive = async () => {
    if (!activeRendered) return;
    setErrorBanner('');
    try {
      const res = await fetch('/api/youtube/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: activeRendered.mp4Filename,
          clipId: activeRendered.id,
          title: activeRendered.review.youtubeTitle,
          description: activeRendered.review.youtubeDescription,
          tags: activeRendered.review.youtubeTags,
          containsSyntheticMedia: activeRendered.brollEngine !== 'none',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorBanner(data.error || 'Private upload failed.');
        return;
      }
      setRenderedClips((prev) =>
        prev.map((c) =>
          c.id === activeRendered.id
            ? {
                ...c,
                uploadedVideoId: data.uploaded.videoId,
                uploadedUrl: data.uploaded.url,
                uploadedPrivacy: 'private',
              }
            : c
        )
      );
      pushMessage({
        id: uid('a-up'),
        role: 'assistant',
        text: `Uploaded "${data.uploaded.title}" as PRIVATE: ${data.uploaded.url}\nClick "Approve & Publish" to make it public.`,
        createdAt: new Date().toISOString(),
      });
    } catch {
      setErrorBanner('Network error uploading private video.');
    }
  };

  const handleApprovePublish = async (videoId: string, clipId: string) => {
    setErrorBanner('');
    try {
      const res = await fetch(`/api/youtube/videos/${encodeURIComponent(videoId)}/privacy`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ privacyStatus: 'public' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorBanner(data.error || 'Failed to publish video publicly.');
        return;
      }
      setRenderedClips((prev) =>
        prev.map((c) => (c.id === clipId ? { ...c, uploadedPrivacy: 'public' } : c))
      );
      pushMessage({
        id: uid('a-pub'),
        role: 'assistant',
        text: `Approved and published publicly: https://youtube.com/shorts/${videoId}`,
        createdAt: new Date().toISOString(),
      });
    } catch {
      setErrorBanner('Network error calling privacy PATCH endpoint.');
    }
  };

  return (
    <div className="min-h-screen lg:h-screen w-screen flex flex-col bg-[#141415] text-[#ededed] lg:overflow-hidden">
      {/* Minimal OpenFilm-style Top Bar */}
      <header className="h-[52px] shrink-0 bg-[#0f0f10] border-b border-white/[0.08] px-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="w-2 h-2 rounded-full bg-amber-500" />
          <span className="text-[14px] font-medium tracking-tight text-[#ededed]">CutCraft</span>
          <div className="inline-flex p-0.5 rounded-lg bg-[#19191b] border border-white/[0.08] ml-1">
            <button
              type="button"
              onClick={() => setActiveTab('studio')}
              className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                activeTab === 'studio'
                  ? 'bg-[#2a2a2e] text-[#ededed]'
                  : 'text-[#85858b] hover:text-[#ededed]'
              }`}
            >
              Studio
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('videos');
                void refreshLibrary();
              }}
              className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                activeTab === 'videos'
                  ? 'bg-[#2a2a2e] text-[#ededed]'
                  : 'text-[#85858b] hover:text-[#ededed]'
              }`}
            >
              Videos ({libraryVideos.length})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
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
            className="h-8 px-3 rounded-lg bg-[#232325] border border-white/[0.08] hover:border-white/[0.16] text-xs font-medium text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Youtube className="w-3.5 h-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
            <span className="truncate max-w-[150px]">
              {oauth.connected ? oauth.channel?.title || 'YouTube' : 'YouTube'}
            </span>
          </button>
        </div>
      </header>

      {isStaticHost && (
        <div className="px-5 py-2 bg-[#19191b] border-b border-white/[0.08] flex items-center justify-between gap-3 text-xs text-[#a1a1a6]">
          <span>
            Open <code className="font-mono-tabular text-[#ededed]">http://127.0.0.1:3000</code> locally to run Gemini chat clipping, FFmpeg, and YouTube uploads.
          </span>
          <a
            href="http://127.0.0.1:3000"
            className="h-7 px-3 rounded-md bg-[#ededed] text-[#141415] font-medium inline-flex items-center gap-1.5 shrink-0"
          >
            Open local studio <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
          </a>
        </div>
      )}

      {!isStaticHost && activeTab === 'studio' && selectedPodcast && (
        <div className="px-5 py-1.5 bg-[#0f0f10] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#a1a1a6]">
          <div className="flex items-center gap-2">
            <span className="px-1.5 py-0.5 rounded bg-[#232325] text-[#ededed] font-medium">
              Today: {todayDefaultMode === 'ai_video' ? 'AI Video' : 'Clip'}
            </span>
            <span>Do you own this podcast or have permission to clip it?</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                setRightsAnswer('yes');
                if (rightsJobId) {
                  await fetch(`/api/jobs/${rightsJobId}/rights`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ answer: 'yes' }),
                  });
                } else {
                  const res = await fetch('/api/jobs', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      mode: 'clip',
                      title: selectedPodcast.displayTitle || selectedPodcast.filename,
                      sourceFilename: selectedPodcast.filename,
                      rightsAnswer: 'yes',
                    }),
                  });
                  const data = await res.json();
                  if (data.job?.id) setRightsJobId(data.job.id);
                }
              }}
              className={`h-6 px-2.5 rounded border text-[11px] cursor-pointer ${
                rightsAnswer === 'yes'
                  ? 'bg-[#4cc38a]/15 border-[#4cc38a]/50 text-[#4cc38a]'
                  : 'bg-[#19191b] border-white/[0.08] text-[#ededed] hover:border-white/[0.18]'
              }`}
            >
              Yes
            </button>
            <button
              type="button"
              onClick={async () => {
                setRightsAnswer('no');
                if (rightsJobId) {
                  await fetch(`/api/jobs/${rightsJobId}/rights`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ answer: 'no' }),
                  });
                } else {
                  const res = await fetch('/api/jobs', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      mode: 'clip',
                      title: selectedPodcast.displayTitle || selectedPodcast.filename,
                      sourceFilename: selectedPodcast.filename,
                      rightsAnswer: 'no',
                    }),
                  });
                  const data = await res.json();
                  if (data.job?.id) setRightsJobId(data.job.id);
                }
              }}
              className={`h-6 px-2.5 rounded border text-[11px] cursor-pointer ${
                rightsAnswer === 'no'
                  ? 'bg-[#e5484d]/15 border-[#e5484d]/50 text-[#e5484d]'
                  : 'bg-[#19191b] border-white/[0.08] text-[#ededed] hover:border-white/[0.18]'
              }`}
            >
              No (block upload)
            </button>
          </div>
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

      {/* Switch between 2-Pane Studio and Persistent Generated Videos Library */}
      {activeTab === 'videos' ? (
        <VideoLibraryView
          videos={libraryVideos}
          loading={loadingLibrary}
          onRefresh={() => void refreshLibrary()}
          onDelete={handleDeleteLibraryVideo}
        />
      ) : (
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[440px_1fr] xl:grid-cols-[480px_1fr]">
        <ChatAgentPanel
          messages={messages}
          busy={busy}
          isStaticHost={isStaticHost}
          selectedPodcast={selectedPodcast}
          podcasts={podcasts}
          activeTheme={activeTheme}
          activeStyleProfile={activeStyleProfile}
          uploadingPodcast={uploadingPodcast}
          analyzingStyle={analyzingStyle}
          onSend={(text) => void handleSendChat(text)}
          onPickClip={(cand) => {
            setPreviewCandidate(cand);
            setActiveLayout(cand.recommendedLayout);
            setMonitorMode('source');
          }}
          onRenderClip={handleRenderCandidate}
          onSelectPodcast={(filename) => {
            setSelectedPodcastName(filename);
            const cached = analyses[filename];
            if (cached?.candidates?.[0]) {
              setPreviewCandidate(cached.candidates[0]);
              setActiveLayout(cached.candidates[0].recommendedLayout);
              pushMessage({
                id: uid('switch'),
                role: 'assistant',
                text: `Switched to ${filename}. Here are its ${cached.candidates.length} viral clip picks:`,
                candidates: cached.candidates,
                createdAt: new Date().toISOString(),
              });
            }
          }}
          onDeletePodcast={(filename) => void handleDeletePodcast(filename)}
          onUploadPodcast={(file) => void handleUploadPodcast(file)}
          onUploadStyleRef={(file) => void handleUploadStyleRef(file)}
          onClearStyleProfile={() => {
            setActiveStyleProfile(null);
            setActiveTheme('editorial-contrast');
          }}
        />

        <PreviewStage
          monitorMode={monitorMode}
          onMonitorModeChange={setMonitorMode}
          selectedPodcast={selectedPodcast}
          previewCandidate={previewCandidate}
          activeLayout={activeLayout}
          renderedClips={renderedClips}
          activeRendered={activeRendered}
          onSelectRendered={setActiveRenderedId}
          onDeleteRendered={(id) => void handleDeleteRendered(id)}
          oauthConnected={oauth.connected}
          channelTitle={oauth.channel?.title}
          isStaticHost={isStaticHost}
          onUploadActive={handleUploadActive}
          onApprovePublish={handleApprovePublish}
          timeline={motionTimeline}
          preparingMotion={preparingMotion}
          onGenerateMotion={() => handleGenerateMotion()}
          onTimelineChange={setMotionTimeline}
          onVideoRendered={() => void refreshLibrary()}
          fastLocalMode={fastLocalMode}
          onToggleFastLocal={setFastLocalMode}
          creatingStory={creatingStory}
          onCreateStory={handleCreateStory}
        />
      </main>
      )}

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
