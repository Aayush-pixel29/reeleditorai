/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Undo2, Redo2, Sparkles, X } from 'lucide-react';
import {
  AgentProfile,
  AgentRunStep,
  AudioMix,
  CartoonScene,
  CartoonStyle,
  ColorGrade,
  McpConfig,
  RawVideoProject,
  ReelReviewReport,
  StorageConfig,
  StoryPart,
  StorySeries,
  StudioTab,
  SubtitleCue,
  SubtitleStyle,
  TextOverlay,
  TokenUsageStats,
  ViralTrendReport,
} from './types/studio';
import { DEFAULT_RAW_PROJECT, PRESET_STORY_SERIES } from './data/presets';
import {
  applyAiRawEditPatch,
  applyReferenceStyleToRaw,
  DEFAULT_AGENT_PROFILES,
  generateLocalStorySeries,
  hydrateAiStorySeries,
  parseLocalRawEditCommand,
  reviewReelLocally,
} from './engine/localBrain';
import { getPartTotalDuration } from './engine/cartoonRenderer';
import { VideoMonitor } from './components/VideoMonitor';
import { StoryDirectorPanel } from './components/StoryDirectorPanel';
import { RawEditorPanel } from './components/RawEditorPanel';
import { StudioInspector } from './components/StudioInspector';
import { ReelFeedView } from './components/ReelFeedView';
import { YouTubeMcpView } from './components/YouTubeMcpView';
import { ExportModal, ExportRequestConfig, ExportStatusState } from './components/ExportModal';
import { AgentPipelineBar } from './components/AgentPipelineBar';
import { ViralTrendsView } from './components/ViralTrendsView';
import { SettingsAgentsView } from './components/SettingsAgentsView';

const STORAGE_SERIES_KEY = 'cutcraft_story_series_v1';
const STORAGE_MCP_KEY = 'cutcraft_mcp_config_v1';
const STORAGE_TOKENS_KEY = 'cutcraft_token_stats_v1';
const STORAGE_AGENTS_KEY = 'cutcraft_agents_v1';
const STORAGE_HOSTING_KEY = 'cutcraft_storage_config_v1';
const MAX_HISTORY = 25;

const DEFAULT_MCP_CONFIG: McpConfig = {
  serverUrl: '',
  authToken: '',
  channelHandle: '@cutcraft_shorts',
  defaultVisibility: 'private',
  defaultCaptionStyle: 'story-hook',
  autoIncludePartNumber: true,
};

const DEFAULT_STORAGE_CONFIG: StorageConfig = {
  mode: 'local-tunnel',
  tunnelBaseUrl: '',
  supabaseUrl: '',
  supabaseBucket: 'reels',
  supabaseAnonKey: '',
};

function loadInitialSeries(): StorySeries[] {
  try {
    const raw = localStorage.getItem(STORAGE_SERIES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore corrupted local storage
  }
  return PRESET_STORY_SERIES;
}

function loadInitialMcp(): McpConfig {
  try {
    const raw = localStorage.getItem(STORAGE_MCP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_MCP_CONFIG,
        ...parsed,
        channelHandle: parsed.channelHandle || parsed.igAccountHandle || DEFAULT_MCP_CONFIG.channelHandle,
      };
    }
  } catch {
    // ignore
  }
  return DEFAULT_MCP_CONFIG;
}

function loadInitialTokenStats(): TokenUsageStats {
  try {
    const raw = localStorage.getItem(STORAGE_TOKENS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {
    sessionPromptTokens: 0,
    sessionOutputTokens: 0,
    callsCount: 0,
    localZeroTokenRuns: 0,
    estimatedSavedTokens: 0,
  };
}

function loadInitialAgents(): AgentProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_AGENTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return DEFAULT_AGENT_PROFILES;
}

function loadInitialStorage(): StorageConfig {
  try {
    const raw = localStorage.getItem(STORAGE_HOSTING_KEY);
    if (raw) return { ...DEFAULT_STORAGE_CONFIG, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return DEFAULT_STORAGE_CONFIG;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>('story');
  const [lastEditorMode, setLastEditorMode] = useState<'story' | 'raw'>('story');

  const [seriesList, setSeriesList] = useState<StorySeries[]>(loadInitialSeries);
  const [activeSeriesId, setActiveSeriesId] = useState<string>(() => loadInitialSeries()[0].id);
  const [activePartIndex, setActivePartIndex] = useState<number>(0);

  const [rawProject, setRawProject] = useState<RawVideoProject>(DEFAULT_RAW_PROJECT);
  const [mcpConfig, setMcpConfig] = useState<McpConfig>(loadInitialMcp);
  const [tokenStats, setTokenStats] = useState<TokenUsageStats>(loadInitialTokenStats);
  const [agents, setAgents] = useState<AgentProfile[]>(loadInitialAgents);
  const [storageConfig, setStorageConfig] = useState<StorageConfig>(loadInitialStorage);
  const [lastTrendReport, setLastTrendReport] = useState<ViralTrendReport | null>(null);

  // Undo / Redo history stacks
  const [storyPast, setStoryPast] = useState<StorySeries[][]>([]);
  const [storyFuture, setStoryFuture] = useState<StorySeries[][]>([]);
  const [rawPast, setRawPast] = useState<RawVideoProject[]>([]);
  const [rawFuture, setRawFuture] = useState<RawVideoProject[]>([]);

  const [engineMode, setEngineMode] = useState<'ai' | 'local'>('ai');
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [selectedSceneIdx, setSelectedSceneIdx] = useState<number>(0);
  const [selectedSubtitleId, setSelectedSubtitleId] = useState<string | null>(null);

  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [storyError, setStoryError] = useState<{ message: string; canFallbackLocal: boolean } | null>(
    null
  );

  const [isProcessingRaw, setIsProcessingRaw] = useState(false);
  const [rawError, setRawError] = useState<{ message: string; canFallbackLocal: boolean } | null>(
    null
  );

  // Multi-Agent Pipeline State (Writer -> Editor -> Reviewer)
  const [pipelineSteps, setPipelineSteps] = useState<AgentRunStep[]>([
    { agentId: 'writer', agentName: 'Writer', status: 'done', summary: 'Preset script ready', tokensUsed: 0 },
    { agentId: 'editor', agentName: 'Code Editor', status: 'done', summary: '9:16 Canvas ready', tokensUsed: 0 },
    { agentId: 'reviewer', agentName: 'YT Reviewer', status: 'idle', summary: 'Pending audit', tokensUsed: 0 },
  ]);
  const [reelReview, setReelReview] = useState<ReelReviewReport | null>(null);
  const [isReviewingReel, setIsReviewingReel] = useState(false);

  const [editBanner, setEditBanner] = useState<{ message: string; canUndo: boolean } | null>(null);
  const editBannerTimerRef = useRef<number | null>(null);

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportRequest, setExportRequest] = useState<ExportRequestConfig | null>(null);
  const [cancelExportSignal, setCancelExportSignal] = useState(0);
  const [exportState, setExportState] = useState<ExportStatusState>({
    exporting: false,
    progress: 0,
    message: '',
  });

  const showEditBanner = useCallback((message: string, canUndo = true) => {
    setEditBanner({ message, canUndo });
    if (editBannerTimerRef.current) {
      window.clearTimeout(editBannerTimerRef.current);
    }
    editBannerTimerRef.current = window.setTimeout(() => {
      setEditBanner(null);
    }, 6500);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SERIES_KEY, JSON.stringify(seriesList));
    } catch {
      // ignore
    }
  }, [seriesList]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MCP_KEY, JSON.stringify(mcpConfig));
    } catch {
      // ignore
    }
  }, [mcpConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TOKENS_KEY, JSON.stringify(tokenStats));
    } catch {
      // ignore
    }
  }, [tokenStats]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_AGENTS_KEY, JSON.stringify(agents));
    } catch {
      // ignore
    }
  }, [agents]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HOSTING_KEY, JSON.stringify(storageConfig));
    } catch {
      // ignore
    }
  }, [storageConfig]);

  const activeSeries = useMemo(
    () => seriesList.find((s) => s.id === activeSeriesId) || seriesList[0],
    [seriesList, activeSeriesId]
  );

  const activePart: StoryPart =
    activeSeries.parts[activePartIndex] || activeSeries.parts[0];

  const isStoryMode = activeTab === 'story';
  const isRawMode = activeTab === 'raw';

  const commitStoryChange = useCallback(
    (updater: (prev: StorySeries[]) => StorySeries[]) => {
      setSeriesList((prev) => {
        setStoryPast((past) => [...past.slice(-(MAX_HISTORY - 1)), prev]);
        setStoryFuture([]);
        return updater(prev);
      });
    },
    []
  );

  const commitRawChange = useCallback(
    (nextOrUpdater: RawVideoProject | ((prev: RawVideoProject) => RawVideoProject)) => {
      setRawProject((prev) => {
        const next =
          typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
        setRawPast((past) => [...past.slice(-(MAX_HISTORY - 1)), prev]);
        setRawFuture([]);
        return next;
      });
    },
    []
  );

  const canUndo = isStoryMode ? storyPast.length > 0 : isRawMode ? rawPast.length > 0 : false;
  const canRedo = isStoryMode ? storyFuture.length > 0 : isRawMode ? rawFuture.length > 0 : false;

  const handleUndo = useCallback(() => {
    if (activeTab === 'story' && storyPast.length > 0) {
      const prev = storyPast[storyPast.length - 1];
      setStoryPast((p) => p.slice(0, -1));
      setStoryFuture((f) => [seriesList, ...f].slice(0, MAX_HISTORY));
      setSeriesList(prev);
      showEditBanner('Undid last story edit', false);
    } else if (activeTab === 'raw' && rawPast.length > 0) {
      const prev = rawPast[rawPast.length - 1];
      setRawPast((p) => p.slice(0, -1));
      setRawFuture((f) => [rawProject, ...f].slice(0, MAX_HISTORY));
      setRawProject(prev);
      showEditBanner('Undid last raw edit', false);
    }
  }, [activeTab, storyPast, seriesList, rawPast, rawProject, showEditBanner]);

  const handleRedo = useCallback(() => {
    if (activeTab === 'story' && storyFuture.length > 0) {
      const next = storyFuture[0];
      setStoryFuture((f) => f.slice(1));
      setStoryPast((p) => [...p, seriesList].slice(-MAX_HISTORY));
      setSeriesList(next);
      showEditBanner('Redid story edit', false);
    } else if (activeTab === 'raw' && rawFuture.length > 0) {
      const next = rawFuture[0];
      setRawFuture((f) => f.slice(1));
      setRawPast((p) => [...p, rawProject].slice(-MAX_HISTORY));
      setRawProject(next);
      showEditBanner('Redid raw edit', false);
    }
  }, [activeTab, storyFuture, seriesList, rawFuture, rawProject, showEditBanner]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleTabChange = (nextTab: StudioTab) => {
    setActiveTab(nextTab);
    if (nextTab === 'story' || nextTab === 'raw') {
      setLastEditorMode(nextTab);
      setCurrentTime(nextTab === 'raw' ? rawProject.trimStart : 0);
      setSelectedSceneIdx(0);
    }
  };

  const updateActiveSeries = (updater: (series: StorySeries) => StorySeries) => {
    commitStoryChange((prev) =>
      prev.map((s) => (s.id === activeSeries.id ? updater(s) : s))
    );
  };

  const updateActivePart = (updater: (part: StoryPart) => StoryPart) => {
    updateActiveSeries((series) => ({
      ...series,
      parts: series.parts.map((p, idx) => (idx === activePartIndex ? updater(p) : p)),
    }));
  };

  // Run IG Content Reviewer Agent on a specific part
  const runReviewerForPart = useCallback(
    async (part: StoryPart, series: StorySeries, forceLocal = false) => {
      setIsReviewingReel(true);
      setPipelineSteps((prev) =>
        prev.map((s) =>
          s.agentId === 'reviewer' ? { ...s, status: 'running', summary: 'Auditing YT fit...' } : s
        )
      );

      const reviewerAgent = agents.find((a) => a.id === 'reviewer');
      const useLocal = forceLocal || engineMode === 'local' || reviewerAgent?.provider === 'local';

      if (useLocal) {
        const report = reviewReelLocally(part, series);
        setReelReview(report);
        setPipelineSteps((prev) =>
          prev.map((s) =>
            s.agentId === 'reviewer'
              ? { ...s, status: 'done', summary: `Score ${report.overallScore}/100`, tokensUsed: 0 }
              : s
          )
        );
        setIsReviewingReel(false);
        return;
      }

      try {
        const res = await fetch('/api/ai/review-reel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: part.title,
            hook: part.hook,
            cliffhanger: part.cliffhanger,
            caption: part.caption,
            hashtags: part.hashtags,
            scenesCount: part.scenes.length,
            durationSec: getPartTotalDuration(part),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.review) {
          const fallback = reviewReelLocally(part, series);
          setReelReview(fallback);
          setPipelineSteps((prev) =>
            prev.map((s) =>
              s.agentId === 'reviewer'
                ? { ...s, status: 'done', summary: `Score ${fallback.overallScore}/100 (0t)`, tokensUsed: 0 }
                : s
            )
          );
        } else {
          const used = Number(data?.usage?.totalTokens) || 0;
          setReelReview(data.review);
          setPipelineSteps((prev) =>
            prev.map((s) =>
              s.agentId === 'reviewer'
                ? { ...s, status: 'done', summary: `Score ${data.review.overallScore}/100`, tokensUsed: used }
                : s
            )
          );
        }
      } catch {
        const fallback = reviewReelLocally(part, series);
        setReelReview(fallback);
        setPipelineSteps((prev) =>
          prev.map((s) =>
            s.agentId === 'reviewer'
              ? { ...s, status: 'done', summary: `Score ${fallback.overallScore}/100 (0t)`, tokensUsed: 0 }
              : s
          )
        );
      } finally {
        setIsReviewingReel(false);
      }
    },
    [agents, engineMode]
  );

  // Multi-Agent Story Short Generator: Writer -> Code Editor -> YT Reviewer
  const handleGenerateSeries = async (
    prompt: string,
    partsCount: number,
    style: CartoonStyle,
    forceLocal = false
  ) => {
    setStoryError(null);
    const writerAgent = agents.find((a) => a.id === 'writer');
    const useLocal = forceLocal || writerAgent?.provider === 'local';

    setPipelineSteps([
      { agentId: 'writer', agentName: 'Writer', status: 'running', summary: 'Writing multi-part script...', tokensUsed: 0 },
      { agentId: 'editor', agentName: 'Code Editor', status: 'idle', summary: 'Waiting for script', tokensUsed: 0 },
      { agentId: 'reviewer', agentName: 'YT Reviewer', status: 'idle', summary: 'Waiting for render', tokensUsed: 0 },
    ]);

    if (useLocal) {
      const localSeries = generateLocalStorySeries(prompt, partsCount, style);
      commitStoryChange((prev) => [localSeries, ...prev]);
      setActiveSeriesId(localSeries.id);
      setActivePartIndex(0);
      setCurrentTime(0);
      setSelectedSceneIdx(0);
      setTokenStats((prev) => ({
        ...prev,
        localZeroTokenRuns: prev.localZeroTokenRuns + 1,
        estimatedSavedTokens: prev.estimatedSavedTokens + partsCount * 1800,
      }));
      setPipelineSteps([
        { agentId: 'writer', agentName: 'Writer', status: 'done', summary: `${partsCount}-part script ready`, tokensUsed: 0 },
        { agentId: 'editor', agentName: 'Code Editor', status: 'done', summary: '9:16 scenes built in code', tokensUsed: 0 },
        { agentId: 'reviewer', agentName: 'YT Reviewer', status: 'running', summary: 'Auditing...', tokensUsed: 0 },
      ]);
      void runReviewerForPart(localSeries.parts[0], localSeries, true);
      showEditBanner(
        `Agent team built "${localSeries.title}" (${partsCount} cartoon parts) at 0 tokens`
      );
      return;
    }

    setIsGeneratingStory(true);
    try {
      const res = await fetch('/api/ai/plan-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, partsCount, style }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPipelineSteps((prev) =>
          prev.map((s) =>
            s.agentId === 'writer' ? { ...s, status: 'error', summary: 'Quota/API error' } : s
          )
        );
        setStoryError({
          message:
            data.error ||
            'AI token limit or API error reached. Switch to the 0-Token Local Generator so your workflow never stops.',
          canFallbackLocal: true,
        });
        return;
      }

      const used = Number(data?.usage?.totalTokens) || 0;
      const aiSeries = hydrateAiStorySeries(data.plan, prompt, style, used);
      commitStoryChange((prev) => [aiSeries, ...prev]);
      setActiveSeriesId(aiSeries.id);
      setActivePartIndex(0);
      setCurrentTime(0);
      setSelectedSceneIdx(0);
      setTokenStats((prev) => ({
        ...prev,
        sessionPromptTokens: prev.sessionPromptTokens + (Number(data?.usage?.promptTokens) || 0),
        sessionOutputTokens: prev.sessionOutputTokens + (Number(data?.usage?.outputTokens) || 0),
        callsCount: prev.callsCount + 1,
        estimatedSavedTokens: prev.estimatedSavedTokens + partsCount * 1400,
      }));
      setPipelineSteps([
        { agentId: 'writer', agentName: 'Writer', status: 'done', summary: `${partsCount}-part script ready`, tokensUsed: used },
        { agentId: 'editor', agentName: 'Code Editor', status: 'done', summary: '9:16 scenes built in code', tokensUsed: 0 },
        { agentId: 'reviewer', agentName: 'YT Reviewer', status: 'running', summary: 'Auditing...', tokensUsed: 0 },
      ]);
      void runReviewerForPart(aiSeries.parts[0], aiSeries, false);
      showEditBanner(`Agent team built "${aiSeries.title}" (${partsCount} parts · ${used} tokens)`);
    } catch {
      setStoryError({
        message:
          'Could not reach the AI server. Run the 0-Token Local Generator below to keep building offline.',
        canFallbackLocal: true,
      });
    } finally {
      setIsGeneratingStory(false);
    }
  };

  const handleApplyReviewerFixes = () => {
    updateActiveSeries((series) => ({
      ...series,
      subtitleStyle: {
        ...series.subtitleStyle,
        position: 'center',
        boxStyle: 'highlight-word',
      },
      parts: series.parts.map((p, idx) =>
        idx === activePartIndex
          ? {
              ...p,
              overlays: p.overlays.map((ov) => ({
                ...ov,
                y: Math.min(72, Math.max(14, ov.y)),
              })),
              hashtags:
                p.hashtags.length >= 3
                  ? p.hashtags
                  : [...p.hashtags, '#CartoonReels', '#AnimatedStory', '#ReelsDaily'].slice(0, 5),
            }
          : p
      ),
    }));
    const updatedPart = {
      ...activePart,
      overlays: activePart.overlays.map((ov) => ({
        ...ov,
        y: Math.min(72, Math.max(14, ov.y)),
      })),
    };
    const newReport = reviewReelLocally(updatedPart, {
      ...activeSeries,
      subtitleStyle: { ...activeSeries.subtitleStyle, position: 'center', boxStyle: 'highlight-word' },
    });
    setReelReview(newReport);
    showEditBanner(`Applied YT Reviewer fixes — score updated to ${newReport.overallScore}/100`);
  };

  const handleAddNextPart = (twist?: string) => {
    const nextNum = activeSeries.parts.length + 1;
    const prevPart = activeSeries.parts[activeSeries.parts.length - 1];
    const baseScene = prevPart.scenes[prevPart.scenes.length - 1];
    const cleanTwist = twist?.trim();

    const newScenes: CartoonScene[] = [
      {
        ...baseScene,
        id: `ext-p${nextNum}-s1-${Date.now()}`,
        camera: 'zoom-in',
        mood: 'determined',
        action: 'walk',
        narration: cleanTwist
          ? `Part ${nextNum}: ${cleanTwist}.`
          : `Continuing directly after Part ${nextNum - 1}.`,
        headline: `PART ${nextNum} · ${cleanTwist ? 'TWIST' : 'CONTINUATION'}`,
      },
      {
        ...baseScene,
        id: `ext-p${nextNum}-s2-${Date.now()}`,
        backdrop: baseScene.backdrop === 'rooftop-sunset' ? 'tokyo-rain' : 'rooftop-sunset',
        camera: 'pan-right',
        mood: 'surprised',
        action: 'think',
        weather: 'sparkles',
        narration: cleanTwist
          ? `${activeSeries.characterName} reacts fast: ${cleanTwist}.`
          : `${activeSeries.characterName} uncovered a new twist in the silence.`,
        headline: undefined,
      },
      {
        ...baseScene,
        id: `ext-p${nextNum}-s3-${Date.now()}`,
        camera: 'dramatic-push',
        mood: 'happy',
        action: 'celebrate',
        weather: 'fireflies',
        narration: `The next chapter begins right here. Save for Part ${nextNum + 1}.`,
        headline: undefined,
      },
    ];

    const newPart: StoryPart = {
      id: `part-ext-${nextNum}-${Date.now()}`,
      partNumber: nextNum,
      title: cleanTwist ? `Chapter ${nextNum}: ${cleanTwist.slice(0, 28)}` : `Chapter ${nextNum}`,
      hook: newScenes[0].narration,
      cliffhanger: newScenes[2].narration,
      caption: `Part ${nextNum} of "${activeSeries.title}". Built locally at 0 tokens.`,
      hashtags: ['#CartoonReels', '#AnimatedSeries', `#Part${nextNum}`],
      scenes: newScenes,
      subtitles: newScenes.map((sc, i) => ({
        id: `ext-sub-${nextNum}-${i}-${Date.now()}`,
        start: i * 4 + 0.2,
        end: (i + 1) * 4 - 0.2,
        text: sc.narration,
      })),
      overlays: [
        {
          id: `ext-ov-${nextNum}-${Date.now()}`,
          text: `PART ${nextNum}`,
          x: 50,
          y: 14,
          fontSize: 22,
          fontFamily: '"Bebas Neue", sans-serif',
          color: baseScene.palette[2],
          start: 0,
          end: 3.2,
          uppercase: true,
        },
      ],
    };

    updateActiveSeries((series) => ({
      ...series,
      parts: [...series.parts, newPart],
    }));
    setActivePartIndex(activeSeries.parts.length);
    setCurrentTime(0);
    setSelectedSceneIdx(0);
    setTokenStats((prev) => ({
      ...prev,
      localZeroTokenRuns: prev.localZeroTokenRuns + 1,
    }));
    showEditBanner(`Added Part ${nextNum} to "${activeSeries.title}" (0 tokens)`);
  };

  const handleDuplicateSeries = (seriesId: string, partIdx: number) => {
    const source = seriesList.find((s) => s.id === seriesId);
    if (!source) return;
    const cloned: StorySeries = JSON.parse(JSON.stringify(source));
    cloned.id = `remix-${Date.now()}`;
    cloned.title = `${source.title} (Remix)`;
    cloned.createdAt = new Date().toISOString();
    commitStoryChange((prev) => [cloned, ...prev]);
    setActiveSeriesId(cloned.id);
    setActivePartIndex(partIdx);
    setCurrentTime(0);
    setSelectedSceneIdx(0);
    handleTabChange('story');
    showEditBanner(`Created remix copy of "${source.title}"`);
  };

  const handleUploadRawVideo = (file: File) => {
    const objectUrl = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.src = objectUrl;
    probe.onloadedmetadata = () => {
      const dur = Number.isFinite(probe.duration) && probe.duration > 0.5 ? probe.duration : 12;
      const rounded = Number(dur.toFixed(1));
      commitRawChange((prev) => ({
        ...prev,
        title: file.name.replace(/\.[^/.]+$/, ''),
        videoUrl: objectUrl,
        videoName: file.name,
        isSampleClip: false,
        duration: rounded,
        trimStart: 0,
        trimEnd: rounded,
        appliedCommands: [`Imported raw clip "${file.name}" (${rounded}s)`, ...prev.appliedCommands],
      }));
      setCurrentTime(0);
      showEditBanner(`Loaded raw video "${file.name}" (${rounded}s)`);
    };
  };

  const handleRunRawEditPrompt = async (instruction: string, forceLocal = false) => {
    setRawError(null);
    const rawAgent = agents.find((a) => a.id === 'raw-stylist');
    const useLocal = forceLocal || rawAgent?.provider === 'local';

    if (useLocal) {
      const { updated, summary } = parseLocalRawEditCommand(instruction, rawProject);
      commitRawChange(updated);
      setCurrentTime(updated.trimStart);
      setTokenStats((prev) => ({
        ...prev,
        localZeroTokenRuns: prev.localZeroTokenRuns + 1,
        estimatedSavedTokens: prev.estimatedSavedTokens + 450,
      }));
      showEditBanner(`Raw Agent (0 tokens): ${summary}`);
      return;
    }

    setIsProcessingRaw(true);
    try {
      const res = await fetch('/api/ai/edit-raw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, duration: rawProject.duration }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRawError({
          message:
            data.error ||
            'AI edit limit reached. Use the 0-Token Local Parser below to apply edits offline.',
          canFallbackLocal: true,
        });
        return;
      }

      const { updated, summary } = applyAiRawEditPatch(data.patch, rawProject);
      commitRawChange(updated);
      setCurrentTime(updated.trimStart);
      setTokenStats((prev) => ({
        ...prev,
        sessionPromptTokens: prev.sessionPromptTokens + (Number(data?.usage?.promptTokens) || 0),
        sessionOutputTokens: prev.sessionOutputTokens + (Number(data?.usage?.outputTokens) || 0),
        callsCount: prev.callsCount + 1,
      }));
      showEditBanner(`Raw Agent applied: ${summary}`);
    } catch {
      setRawError({
        message: 'Could not connect to AI edit route. Switch to 0-Token Local Parser.',
        canFallbackLocal: true,
      });
    } finally {
      setIsProcessingRaw(false);
    }
  };

  const handleMatchReferenceStyle = (presetId: string, referenceNotes: string) => {
    const { updated, summary } = applyReferenceStyleToRaw(presetId, referenceNotes, rawProject);
    commitRawChange(updated);
    setCurrentTime(updated.trimStart);
    setTokenStats((prev) => ({
      ...prev,
      localZeroTokenRuns: prev.localZeroTokenRuns + 1,
    }));
    showEditBanner(`Matched YouTube reference style (0t): ${summary}`);
  };

  const handleExportClick = () => {
    if (activeTab !== 'story' && activeTab !== 'raw') {
      setActiveTab(lastEditorMode);
    }
    setExportState((prev) => (prev.exporting ? prev : { exporting: false, progress: 0, message: '' }));
    setExportModalOpen(true);
  };

  const inspectorSubtitles: SubtitleCue[] = isStoryMode ? activePart.subtitles : rawProject.subtitles;
  const inspectorOverlays: TextOverlay[] = isStoryMode ? activePart.overlays : rawProject.overlays;
  const inspectorSubtitleStyle: SubtitleStyle = isStoryMode
    ? activeSeries.subtitleStyle
    : rawProject.subtitleStyle;
  const inspectorColorGrade: ColorGrade = isStoryMode
    ? activeSeries.colorGrade
    : rawProject.colorGrade;
  const inspectorAudioMix: AudioMix = isStoryMode ? activeSeries.audioMix : rawProject.audioMix;
  const inspectorDuration = isStoryMode ? getPartTotalDuration(activePart) : rawProject.duration;

  const totalSessionTokens = tokenStats.sessionPromptTokens + tokenStats.sessionOutputTokens;
  const activeReelTitle =
    lastEditorMode === 'raw'
      ? rawProject.title
      : `${activeSeries.title} — Part ${activePart.partNumber}: ${activePart.title}`;
  const activeReelCaption = lastEditorMode === 'raw' ? rawProject.caption : activePart.caption;
  const activeReelHashtags = lastEditorMode === 'raw' ? rawProject.hashtags : activePart.hashtags;

  const stagedPublicUrl = useMemo(() => {
    if (!exportState.stagedLocalPath) return '';
    const base = storageConfig.tunnelBaseUrl.trim().replace(/\/$/, '');
    return base ? `${base}${exportState.stagedLocalPath}` : '';
  }, [exportState.stagedLocalPath, storageConfig.tunnelBaseUrl]);

  return (
    <div className="min-h-screen lg:h-screen w-screen flex flex-col bg-[#0c0d10] text-zinc-100 lg:overflow-hidden">
      {/* Quiet 3-Zone Top Bar */}
      <header className="h-14 shrink-0 border-b border-white/[0.07] bg-[#111318] px-4 lg:px-6 flex items-center justify-between gap-4 lg:gap-8">
        <button
          type="button"
          onClick={() => handleTabChange('story')}
          className="text-sm font-medium tracking-tight text-zinc-100 whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
          CutCraft Studio
        </button>

        <nav className="flex items-center gap-5 lg:gap-6 text-xs md:text-[13px] font-medium overflow-x-auto">
          {(
            [
              { id: 'story', label: 'Story Shorts' },
              { id: 'raw', label: 'Raw Editor' },
              { id: 'feed', label: 'Shorts Feed' },
              { id: 'trends', label: 'Content Queue' },
              { id: 'mcp', label: 'YouTube' },
              { id: 'settings', label: 'Agents & Settings' },
            ] as { id: StudioTab; label: string }[]
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabChange(item.id)}
                className={`h-14 border-b transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-zinc-100 text-zinc-100'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            disabled={exportState.exporting}
            onClick={handleExportClick}
            className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-zinc-100 text-zinc-950 hover:bg-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {exportState.exporting ? `Exporting ${exportState.progress}%` : 'Export Short'}
          </button>
        </div>
      </header>

      {/* Quiet Context Strip */}
      <div className="shrink-0 border-b border-white/[0.06] bg-[#0c0d10] px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-zinc-200 font-medium truncate max-w-[260px] sm:max-w-md">
            {activeTab === 'raw'
              ? rawProject.title
              : `${activeSeries.title} — Part ${activePart.partNumber}: ${activePart.title}`}
          </span>

          {(isStoryMode || isRawMode) && (
            <div className="flex items-center gap-1 border-l border-white/[0.08] pl-2.5">
              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                title="Undo (Ctrl+Z)"
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.03] border border-white/[0.07] text-[11px] text-zinc-300 hover:text-white disabled:opacity-35 cursor-pointer disabled:cursor-default"
              >
                <Undo2 className="w-3 h-3" /> Undo
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                title="Redo (Ctrl+Y)"
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.03] border border-white/[0.07] text-[11px] text-zinc-300 hover:text-white disabled:opacity-35 cursor-pointer disabled:cursor-default"
              >
                <Redo2 className="w-3 h-3" /> Redo
              </button>
            </div>
          )}

          <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-zinc-500">
            <span>{tokenStats.localZeroTokenRuns} local</span>
            <span>·</span>
            <span>{totalSessionTokens.toLocaleString()} AI tokens</span>
          </span>
        </div>

        {editBanner && (
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-amber-500/12 border border-amber-500/35 text-amber-200 text-[11px]">
            <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="truncate max-w-[320px]">{editBanner.message}</span>
            {editBanner.canUndo && canUndo && (
              <button
                type="button"
                onClick={handleUndo}
                className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-100 font-semibold cursor-pointer"
              >
                Undo
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditBanner(null)}
              className="text-amber-300/70 hover:text-amber-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Multi-Agent Pipeline & Caption Approval Bar (Story Reels Tab) */}
      {activeTab === 'story' && (
        <AgentPipelineBar
          steps={pipelineSteps}
          review={reelReview}
          isReviewing={isReviewingReel}
          activePart={activePart}
          onRunReview={() => void runReviewerForPart(activePart, activeSeries)}
          onApplyFixes={handleApplyReviewerFixes}
          onUpdatePartMeta={(patch) => updateActivePart((p) => ({ ...p, ...patch }))}
        />
      )}

      {/* Main Workspace Area */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row lg:overflow-hidden">
        {(activeTab === 'story' || activeTab === 'raw') && (
          <>
            {activeTab === 'story' ? (
              <StoryDirectorPanel
                seriesList={seriesList}
                activeSeries={activeSeries}
                activePartIndex={activePartIndex}
                engineMode={engineMode}
                onEngineModeChange={setEngineMode}
                onSelectSeries={(id) => {
                  setActiveSeriesId(id);
                  setActivePartIndex(0);
                  setCurrentTime(0);
                  setSelectedSceneIdx(0);
                }}
                onSelectPart={(idx) => {
                  setActivePartIndex(idx);
                  setCurrentTime(0);
                  setSelectedSceneIdx(0);
                }}
                onGenerateSeries={handleGenerateSeries}
                onAddNextPart={handleAddNextPart}
                isGenerating={isGeneratingStory}
                errorState={storyError}
                onClearError={() => setStoryError(null)}
              />
            ) : (
              <RawEditorPanel
                project={rawProject}
                engineMode={engineMode}
                onEngineModeChange={setEngineMode}
                onUploadVideo={handleUploadRawVideo}
                onResetSample={() => {
                  commitRawChange(DEFAULT_RAW_PROJECT);
                  setCurrentTime(0);
                  showEditBanner('Reset raw clip to Golden Hour sample');
                }}
                onUpdateProject={commitRawChange}
                onRunEditPrompt={handleRunRawEditPrompt}
                onMatchReferenceStyle={handleMatchReferenceStyle}
                isProcessing={isProcessingRaw}
                errorState={rawError}
                onClearError={() => setRawError(null)}
              />
            )}

            <section className="flex-1 min-w-0 min-h-[560px] lg:min-h-0">
              <VideoMonitor
                mode={activeTab}
                storyPart={activePart}
                cartoonStyle={activeSeries.style}
                rawProject={rawProject}
                subtitleStyle={inspectorSubtitleStyle}
                colorGrade={inspectorColorGrade}
                audioMix={inspectorAudioMix}
                currentTime={currentTime}
                onTimeChange={setCurrentTime}
                selectedSceneIdx={selectedSceneIdx}
                onSelectScene={setSelectedSceneIdx}
                selectedSubtitleId={selectedSubtitleId}
                onSelectSubtitle={setSelectedSubtitleId}
                onMoveOverlay={(id, x, y) => {
                  if (isStoryMode) {
                    updateActivePart((p) => ({
                      ...p,
                      overlays: p.overlays.map((ov) => (ov.id === id ? { ...ov, x, y } : ov)),
                    }));
                  } else {
                    setRawProject((prev) => ({
                      ...prev,
                      overlays: prev.overlays.map((ov) => (ov.id === id ? { ...ov, x, y } : ov)),
                    }));
                  }
                }}
                onTrimChange={(trimStart, trimEnd) => {
                  setRawProject((prev) => ({ ...prev, trimStart, trimEnd }));
                }}
                exportRequest={exportRequest}
                cancelExportSignal={cancelExportSignal}
                onExportStateChange={setExportState}
              />
            </section>

            <StudioInspector
              mode={activeTab}
              subtitles={inspectorSubtitles}
              overlays={inspectorOverlays}
              subtitleStyle={inspectorSubtitleStyle}
              colorGrade={inspectorColorGrade}
              audioMix={inspectorAudioMix}
              selectedSubtitleId={selectedSubtitleId}
              onSelectSubtitle={setSelectedSubtitleId}
              onUpdateSubtitles={(next) => {
                if (isStoryMode) {
                  updateActivePart((p) => ({ ...p, subtitles: next }));
                } else {
                  commitRawChange((prev) => ({ ...prev, subtitles: next }));
                }
              }}
              onUpdateOverlays={(next) => {
                if (isStoryMode) {
                  updateActivePart((p) => ({ ...p, overlays: next }));
                } else {
                  commitRawChange((prev) => ({ ...prev, overlays: next }));
                }
              }}
              onUpdateSubtitleStyle={(patch) => {
                if (isStoryMode) {
                  updateActiveSeries((s) => ({
                    ...s,
                    subtitleStyle: { ...s.subtitleStyle, ...patch },
                  }));
                } else {
                  commitRawChange((prev) => ({
                    ...prev,
                    subtitleStyle: { ...prev.subtitleStyle, ...patch },
                  }));
                }
              }}
              onUpdateColorGrade={(patch) => {
                if (isStoryMode) {
                  updateActiveSeries((s) => ({
                    ...s,
                    colorGrade: { ...s.colorGrade, ...patch },
                  }));
                } else {
                  commitRawChange((prev) => ({
                    ...prev,
                    colorGrade: { ...prev.colorGrade, ...patch },
                  }));
                }
              }}
              onUpdateAudioMix={(patch) => {
                if (isStoryMode) {
                  updateActiveSeries((s) => ({
                    ...s,
                    audioMix: { ...s.audioMix, ...patch },
                  }));
                } else {
                  commitRawChange((prev) => ({
                    ...prev,
                    audioMix: { ...prev.audioMix, ...patch },
                  }));
                }
              }}
              cartoonStyle={activeSeries.style}
              onChangeCartoonStyle={(style) => updateActiveSeries((s) => ({ ...s, style }))}
              activeScene={activePart.scenes[selectedSceneIdx] || activePart.scenes[0]}
              activeSceneIndex={selectedSceneIdx}
              onUpdateActiveScene={(patch) => {
                updateActivePart((p) => ({
                  ...p,
                  scenes: p.scenes.map((sc, idx) =>
                    idx === selectedSceneIdx ? { ...sc, ...patch } : sc
                  ),
                }));
              }}
              totalDuration={inspectorDuration}
            />
          </>
        )}

        {activeTab === 'feed' && (
          <ReelFeedView
            seriesList={seriesList}
            onRemixInStudio={(seriesId, partIdx) => {
              setActiveSeriesId(seriesId);
              setActivePartIndex(partIdx);
              setCurrentTime(0);
              setSelectedSceneIdx(0);
              handleTabChange('story');
            }}
            onDuplicateSeries={handleDuplicateSeries}
            onCreateNew={() => handleTabChange('story')}
          />
        )}

        {activeTab === 'trends' && (
          <ViralTrendsView
            mcpConfig={mcpConfig}
            lastReport={lastTrendReport}
            onSaveReport={setLastTrendReport}
            onSendBriefToWriter={(prompt, style) => {
              handleTabChange('story');
              void handleGenerateSeries(prompt, 3, style, engineMode === 'local');
            }}
          />
        )}

        {activeTab === 'mcp' && (
          <YouTubeMcpView
            config={mcpConfig}
            onUpdateConfig={(patch) => setMcpConfig((prev) => ({ ...prev, ...patch }))}
            activeVideoTitle={activeReelTitle}
            activeVideoDescription={activeReelCaption}
            activeVideoTags={activeReelHashtags}
            stagedVideoUrl={stagedPublicUrl}
            onExportLocalVideo={handleExportClick}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsAgentsView
            agents={agents}
            onUpdateAgent={(id, patch) =>
              setAgents((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)))
            }
            onResetAgents={() => setAgents(DEFAULT_AGENT_PROFILES)}
            storageConfig={storageConfig}
            onUpdateStorage={(patch) => setStorageConfig((prev) => ({ ...prev, ...patch }))}
            mcpConfig={mcpConfig}
            onUpdateMcpConfig={(patch) => setMcpConfig((prev) => ({ ...prev, ...patch }))}
          />
        )}
      </main>

      <ExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title={activeReelTitle}
        caption={activeReelCaption}
        hashtags={activeReelHashtags}
        exportState={exportState}
        onStartExport={(format, resolution) =>
          setExportRequest({ id: Date.now(), format, resolution })
        }
        onCancelExport={() => setCancelExportSignal((n) => n + 1)}
        onOpenYouTubeMcp={() => handleTabChange('mcp')}
      />
    </div>
  );
}
