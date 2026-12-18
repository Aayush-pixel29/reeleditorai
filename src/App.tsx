/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import {
  AudioMix,
  CartoonScene,
  CartoonStyle,
  ColorGrade,
  McpConfig,
  RawVideoProject,
  StoryPart,
  StorySeries,
  StudioTab,
  SubtitleCue,
  SubtitleStyle,
  TextOverlay,
  TokenUsageStats,
} from './types/studio';
import {
  DEFAULT_RAW_PROJECT,
  PRESET_STORY_SERIES,
} from './data/presets';
import {
  applyAiRawEditPatch,
  generateLocalStorySeries,
  hydrateAiStorySeries,
  parseLocalRawEditCommand,
} from './engine/localBrain';
import { getPartTotalDuration } from './engine/cartoonRenderer';
import { VideoMonitor } from './components/VideoMonitor';
import { StoryDirectorPanel } from './components/StoryDirectorPanel';
import { RawEditorPanel } from './components/RawEditorPanel';
import { StudioInspector } from './components/StudioInspector';
import { ReelFeedView } from './components/ReelFeedView';
import { InstagramMcpView } from './components/InstagramMcpView';

const STORAGE_SERIES_KEY = 'cutcraft_story_series_v1';
const STORAGE_MCP_KEY = 'cutcraft_mcp_config_v1';
const STORAGE_TOKENS_KEY = 'cutcraft_token_stats_v1';

const DEFAULT_MCP_CONFIG: McpConfig = {
  serverUrl: '',
  authToken: '',
  igAccountHandle: '@cutcraft_reels',
  defaultCaptionStyle: 'story-hook',
  autoIncludePartNumber: true,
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
    if (raw) return { ...DEFAULT_MCP_CONFIG, ...JSON.parse(raw) };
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

export default function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>('story');
  const [lastEditorMode, setLastEditorMode] = useState<'story' | 'raw'>('story');

  const [seriesList, setSeriesList] = useState<StorySeries[]>(loadInitialSeries);
  const [activeSeriesId, setActiveSeriesId] = useState<string>(() => loadInitialSeries()[0].id);
  const [activePartIndex, setActivePartIndex] = useState<number>(0);

  const [rawProject, setRawProject] = useState<RawVideoProject>(DEFAULT_RAW_PROJECT);
  const [mcpConfig, setMcpConfig] = useState<McpConfig>(loadInitialMcp);
  const [tokenStats, setTokenStats] = useState<TokenUsageStats>(loadInitialTokenStats);

  const [engineMode, setEngineMode] = useState<'ai' | 'local'>('ai');
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [selectedSceneIdx, setSelectedSceneIdx] = useState<number>(0);
  const [selectedSubtitleId, setSelectedSubtitleId] = useState<string | null>(null);

  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [storyError, setStoryError] = useState<{ message: string; canFallbackLocal: boolean } | null>(null);

  const [isProcessingRaw, setIsProcessingRaw] = useState(false);
  const [rawError, setRawError] = useState<{ message: string; canFallbackLocal: boolean } | null>(null);

  const [exportTrigger, setExportTrigger] = useState<number>(0);
  const [exportState, setExportState] = useState<{
    exporting: boolean;
    progress: number;
    message: string;
  }>({ exporting: false, progress: 0, message: '' });

  // Persist user series, MCP config, and token telemetry to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SERIES_KEY, JSON.stringify(seriesList));
    } catch {
      // ignore quota errors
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

  const activeSeries = useMemo(
    () => seriesList.find((s) => s.id === activeSeriesId) || seriesList[0],
    [seriesList, activeSeriesId]
  );

  const activePart: StoryPart =
    activeSeries.parts[activePartIndex] || activeSeries.parts[0];

  const handleTabChange = (nextTab: StudioTab) => {
    setActiveTab(nextTab);
    if (nextTab === 'story' || nextTab === 'raw') {
      setLastEditorMode(nextTab);
      setCurrentTime(nextTab === 'raw' ? rawProject.trimStart : 0);
      setSelectedSceneIdx(0);
    }
  };

  const updateActiveSeries = (updater: (series: StorySeries) => StorySeries) => {
    setSeriesList((prev) =>
      prev.map((s) => (s.id === activeSeries.id ? updater(s) : s))
    );
  };

  const updateActivePart = (updater: (part: StoryPart) => StoryPart) => {
    updateActiveSeries((series) => ({
      ...series,
      parts: series.parts.map((p, idx) => (idx === activePartIndex ? updater(p) : p)),
    }));
  };

  // Multi-Part Cartoon Story Generator (Low-Token AI or 0-Token Local)
  const handleGenerateSeries = async (
    prompt: string,
    partsCount: number,
    style: CartoonStyle,
    forceLocal = false
  ) => {
    setStoryError(null);

    if (forceLocal) {
      const localSeries = generateLocalStorySeries(prompt, partsCount, style);
      setSeriesList((prev) => [localSeries, ...prev]);
      setActiveSeriesId(localSeries.id);
      setActivePartIndex(0);
      setCurrentTime(0);
      setSelectedSceneIdx(0);
      setTokenStats((prev) => ({
        ...prev,
        localZeroTokenRuns: prev.localZeroTokenRuns + 1,
        estimatedSavedTokens: prev.estimatedSavedTokens + partsCount * 1800,
      }));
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
      setSeriesList((prev) => [aiSeries, ...prev]);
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

  // Append a cohesive continuation part at 0 tokens
  const handleAddNextPart = () => {
    const nextNum = activeSeries.parts.length + 1;
    const prevPart = activeSeries.parts[activeSeries.parts.length - 1];
    const baseScene = prevPart.scenes[prevPart.scenes.length - 1];
    const newScenes: CartoonScene[] = [
      {
        ...baseScene,
        id: `ext-p${nextNum}-s1-${Date.now()}`,
        camera: 'zoom-in',
        mood: 'determined',
        narration: `Continuing directly after Part ${nextNum - 1}.`,
        headline: `PART ${nextNum} · CONTINUATION`,
      },
      {
        ...baseScene,
        id: `ext-p${nextNum}-s2-${Date.now()}`,
        backdrop: baseScene.backdrop === 'rooftop-sunset' ? 'tokyo-rain' : 'rooftop-sunset',
        camera: 'pan-right',
        mood: 'surprised',
        weather: 'sparkles',
        narration: `${activeSeries.characterName} uncovered a new twist in the silence.`,
        headline: undefined,
      },
      {
        ...baseScene,
        id: `ext-p${nextNum}-s3-${Date.now()}`,
        camera: 'dramatic-push',
        mood: 'happy',
        weather: 'fireflies',
        narration: `The next chapter begins right here. Save for Part ${nextNum + 1}.`,
        headline: undefined,
      },
    ];

    const newPart: StoryPart = {
      id: `part-ext-${nextNum}-${Date.now()}`,
      partNumber: nextNum,
      title: `Chapter ${nextNum}`,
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
          y: 12,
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
  };

  // Raw Video File Upload with real duration probing
  const handleUploadRawVideo = (file: File) => {
    const objectUrl = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.src = objectUrl;
    probe.onloadedmetadata = () => {
      const dur = Number.isFinite(probe.duration) && probe.duration > 0.5 ? probe.duration : 12;
      const rounded = Number(dur.toFixed(1));
      setRawProject((prev) => ({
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
    };
  };

  // Raw Video Prompt Edit Compiler (Low-Token AI or 0-Token Local Parser)
  const handleRunRawEditPrompt = async (instruction: string, forceLocal = false) => {
    setRawError(null);

    if (forceLocal) {
      const { updated } = parseLocalRawEditCommand(instruction, rawProject);
      setRawProject(updated);
      setCurrentTime(updated.trimStart);
      setTokenStats((prev) => ({
        ...prev,
        localZeroTokenRuns: prev.localZeroTokenRuns + 1,
        estimatedSavedTokens: prev.estimatedSavedTokens + 450,
      }));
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

      const { updated } = applyAiRawEditPatch(data.patch, rawProject);
      setRawProject(updated);
      setCurrentTime(updated.trimStart);
      setTokenStats((prev) => ({
        ...prev,
        sessionPromptTokens: prev.sessionPromptTokens + (Number(data?.usage?.promptTokens) || 0),
        sessionOutputTokens: prev.sessionOutputTokens + (Number(data?.usage?.outputTokens) || 0),
        callsCount: prev.callsCount + 1,
      }));
    } catch {
      setRawError({
        message: 'Could not connect to AI edit route. Switch to 0-Token Local Parser.',
        canFallbackLocal: true,
      });
    } finally {
      setIsProcessingRaw(false);
    }
  };

  // Header Primary Export Trigger
  const handleExportClick = () => {
    if (activeTab !== 'story' && activeTab !== 'raw') {
      setActiveTab(lastEditorMode);
      setTimeout(() => setExportTrigger((n) => n + 1), 150);
    } else {
      setExportTrigger((n) => n + 1);
    }
  };

  // Shared inspector bindings for active editor mode
  const isStoryMode = activeTab === 'story';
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

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0B0E14] text-slate-100 overflow-hidden">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-14 shrink-0 border-b border-slate-800/90 bg-[#0D1119] px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => handleTabChange('story')}
          className="text-base font-bold tracking-tight text-white font-display whitespace-nowrap shrink-0 cursor-pointer"
        >
          CutCraft Studio
        </button>

        {/* Zone 2: 4 clean single-line text nav links */}
        <nav className="flex items-center gap-6 text-xs md:text-sm font-medium overflow-x-auto">
          {(
            [
              { id: 'story', label: 'Story Reels' },
              { id: 'raw', label: 'Raw Editor' },
              { id: 'feed', label: 'Reel Feed' },
              { id: 'mcp', label: 'Instagram MCP' },
            ] as { id: StudioTab; label: string }[]
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabChange(item.id)}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-amber-500 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary CTA */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={exportState.exporting}
            onClick={handleExportClick}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {exportState.exporting ? `Exporting ${exportState.progress}%` : 'Export Reel'}
          </button>
        </div>
      </header>

      {/* Quiet Workspace Context Strip (unboxed typographic metadata, zero pills) */}
      <div className="shrink-0 border-b border-slate-800/70 bg-[#0B0E14] px-6 py-2 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
        <div className="flex items-center gap-2 min-w-0 truncate">
          <span className="text-slate-200 font-medium truncate">
            {activeTab === 'raw'
              ? rawProject.title
              : `${activeSeries.title} — Part ${activePart.partNumber}: ${activePart.title}`}
          </span>
          <span aria-hidden="true">·</span>
          <span>Code-Rendered 9:16 Canvas</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">
            Session AI Tokens: {totalSessionTokens.toLocaleString()}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular text-emerald-400">
            Local 0-Token Runs: {tokenStats.localZeroTokenRuns}
          </span>
        </div>

        {exportState.message && (
          <div className="flex items-center gap-3 text-xs font-mono-tabular text-amber-300 shrink-0">
            <span>{exportState.message}</span>
            {exportState.exporting && (
              <div className="w-24 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-150"
                  style={{ width: `${exportState.progress}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Workspace Area */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {(activeTab === 'story' || activeTab === 'raw') && (
          <>
            {/* Left Director / Raw Footage Panel */}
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
                  setRawProject(DEFAULT_RAW_PROJECT);
                  setCurrentTime(0);
                }}
                onUpdateProject={setRawProject}
                onRunEditPrompt={handleRunRawEditPrompt}
                isProcessing={isProcessingRaw}
                errorState={rawError}
                onClearError={() => setRawError(null)}
              />
            )}

            {/* Center 9:16 Monitor & Multi-Track Timeline */}
            <section className="flex-1 min-w-0 min-h-0">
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
                exportTrigger={exportTrigger}
                onExportStateChange={setExportState}
              />
            </section>

            {/* Right Text, Fonts, Visuals & Music Inspector */}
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
                  setRawProject((prev) => ({ ...prev, subtitles: next }));
                }
              }}
              onUpdateOverlays={(next) => {
                if (isStoryMode) {
                  updateActivePart((p) => ({ ...p, overlays: next }));
                } else {
                  setRawProject((prev) => ({ ...prev, overlays: next }));
                }
              }}
              onUpdateSubtitleStyle={(patch) => {
                if (isStoryMode) {
                  updateActiveSeries((s) => ({
                    ...s,
                    subtitleStyle: { ...s.subtitleStyle, ...patch },
                  }));
                } else {
                  setRawProject((prev) => ({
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
                  setRawProject((prev) => ({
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
                  setRawProject((prev) => ({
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
            onCreateNew={() => handleTabChange('story')}
          />
        )}

        {activeTab === 'mcp' && (
          <InstagramMcpView
            config={mcpConfig}
            onUpdateConfig={(patch) => setMcpConfig((prev) => ({ ...prev, ...patch }))}
            activeReelTitle={
              lastEditorMode === 'raw'
                ? rawProject.title
                : `${activeSeries.title} — Part ${activePart.partNumber}: ${activePart.title}`
            }
            activeReelCaption={lastEditorMode === 'raw' ? rawProject.caption : activePart.caption}
            activeReelHashtags={lastEditorMode === 'raw' ? rawProject.hashtags : activePart.hashtags}
            onExportLocalReel={handleExportClick}
          />
        )}
      </main>
    </div>
  );
}
