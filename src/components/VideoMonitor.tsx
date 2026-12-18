import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Scissors,
  Film,
  Type,
  Music,
  Download,
} from 'lucide-react';
import {
  AudioMix,
  CartoonStyle,
  ColorGrade,
  RawVideoProject,
  StoryPart,
  SubtitleStyle,
} from '../types/studio';
import {
  getPartTotalDuration,
  renderCartoonFrame,
  renderSampleRawVideoFrame,
  renderUploadedRawVideoFrame,
} from '../engine/cartoonRenderer';
import { StudioAudioEngine } from '../engine/audioEngine';

interface VideoMonitorProps {
  mode: 'story' | 'raw';
  storyPart?: StoryPart;
  cartoonStyle?: CartoonStyle;
  rawProject?: RawVideoProject;
  subtitleStyle: SubtitleStyle;
  colorGrade: ColorGrade;
  audioMix: AudioMix;
  currentTime: number;
  onTimeChange: (t: number) => void;
  selectedSceneIdx: number;
  onSelectScene: (idx: number) => void;
  selectedSubtitleId: string | null;
  onSelectSubtitle: (id: string) => void;
  exportTrigger: number;
  onExportStateChange: (state: { exporting: boolean; progress: number; message: string }) => void;
}

const CANVAS_W = 540;
const CANVAS_H = 960;

function formatTimecode(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export const VideoMonitor: React.FC<VideoMonitorProps> = ({
  mode,
  storyPart,
  cartoonStyle = 'lofi-anime',
  rawProject,
  subtitleStyle,
  colorGrade,
  audioMix,
  currentTime,
  onTimeChange,
  selectedSceneIdx,
  onSelectScene,
  selectedSubtitleId,
  onSelectSubtitle,
  exportTrigger,
  onExportStateChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioEngineRef = useRef<StudioAudioEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);
  const timeRef = useRef<number>(currentTime);
  const isExportingRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  const startBound = mode === 'raw' && rawProject ? rawProject.trimStart : 0;
  const endBound =
    mode === 'raw' && rawProject
      ? rawProject.trimEnd
      : storyPart
        ? getPartTotalDuration(storyPart)
        : 12;
  const totalDuration = Math.max(0.5, endBound - startBound);
  const playbackRate = mode === 'raw' && rawProject ? rawProject.playbackRate : 1;

  // Keep timeRef synced with controlled currentTime
  useEffect(() => {
    timeRef.current = currentTime;
  }, [currentTime]);

  // Initialize audio engine once
  useEffect(() => {
    audioEngineRef.current = new StudioAudioEngine();
    return () => {
      audioEngineRef.current?.dispose();
    };
  }, []);

  // Sync audio volume when mix or mute changes
  useEffect(() => {
    if (!audioEngineRef.current) return;
    audioEngineRef.current.updateVolume({
      ...audioMix,
      musicVolume: isMuted ? 0 : audioMix.musicVolume,
    });
    if (videoRef.current) {
      videoRef.current.volume = isMuted ? 0 : audioMix.videoVolume;
    }
  }, [audioMix, isMuted]);

  // Helper to paint one frame at time `t`
  const paintFrame = (t: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (mode === 'story' && storyPart) {
      renderCartoonFrame(ctx, CANVAS_W, CANVAS_H, storyPart, cartoonStyle, t, subtitleStyle, colorGrade);
    } else if (mode === 'raw' && rawProject) {
      if (!rawProject.isSampleClip && rawProject.videoUrl && videoRef.current) {
        renderUploadedRawVideoFrame(
          ctx,
          CANVAS_W,
          CANVAS_H,
          videoRef.current,
          t,
          rawProject.subtitles,
          rawProject.overlays,
          subtitleStyle,
          colorGrade
        );
      } else {
        renderSampleRawVideoFrame(
          ctx,
          CANVAS_W,
          CANVAS_H,
          t,
          rawProject.subtitles,
          rawProject.overlays,
          subtitleStyle,
          colorGrade
        );
      }
    }
  };

  // Repaint on any visual/style/scrub change when paused
  useEffect(() => {
    if (!isPlaying && !isExportingRef.current) {
      if (mode === 'raw' && rawProject && !rawProject.isSampleClip && videoRef.current) {
        if (Math.abs(videoRef.current.currentTime - currentTime) > 0.08) {
          videoRef.current.currentTime = currentTime;
        }
      }
      paintFrame(currentTime);
    }
  });

  // Playback loop
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audioEngineRef.current?.stop();
      if (videoRef.current) videoRef.current.pause();
      return;
    }

    audioEngineRef.current?.start({
      ...audioMix,
      musicVolume: isMuted ? 0 : audioMix.musicVolume,
    });

    if (mode === 'raw' && rawProject && !rawProject.isSampleClip && videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.currentTime = Math.max(startBound, Math.min(endBound, timeRef.current));
      videoRef.current.volume = isMuted ? 0 : audioMix.videoVolume;
      void videoRef.current.play().catch(() => {});
    }

    lastFrameTsRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameTsRef.current) / 1000) * playbackRate;
      lastFrameTsRef.current = now;

      let nextT = timeRef.current + dt;
      if (mode === 'raw' && rawProject && !rawProject.isSampleClip && videoRef.current) {
        nextT = videoRef.current.currentTime;
      }

      if (nextT >= endBound) {
        nextT = startBound;
        if (mode === 'raw' && rawProject && !rawProject.isSampleClip && videoRef.current) {
          videoRef.current.currentTime = startBound;
        }
      }

      timeRef.current = nextT;
      onTimeChange(nextT);
      paintFrame(nextT);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audioEngineRef.current?.stop();
      if (videoRef.current) videoRef.current.pause();
    };
  }, [isPlaying, mode, playbackRate, startBound, endBound, audioMix.trackId, audioMix.customAudioUrl]);

  // Real local WebM export triggered from parent header CTA
  useEffect(() => {
    if (exportTrigger === 0) return;
    const canvas = canvasRef.current;
    if (!canvas || isExportingRef.current) return;

    const runExport = async () => {
      isExportingRef.current = true;
      setIsPlaying(false);
      onExportStateChange({ exporting: true, progress: 2, message: 'Preparing 9:16 local renderer...' });

      try {
        const videoStream = canvas.captureStream(30);
        const audioStream = audioEngineRef.current?.getRecordingStream();
        const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
        if (audioStream && audioMix.trackId !== 'none') {
          combinedTracks.push(...audioStream.getAudioTracks());
        }
        const combinedStream = new MediaStream(combinedTracks);

        const mimeCandidates = [
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm',
        ];
        const mimeType =
          mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

        const recorder = new MediaRecorder(combinedStream, {
          mimeType,
          videoBitsPerSecond: 3_500_000,
        });

        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };

        const finishedPromise = new Promise<Blob>((resolve) => {
          recorder.onstop = () => {
            resolve(new Blob(chunks, { type: mimeType }));
          };
        });

        // Start audio & optional raw video from startBound
        if (audioMix.trackId !== 'none') {
          audioEngineRef.current?.start(audioMix);
        }
        if (mode === 'raw' && rawProject && !rawProject.isSampleClip && videoRef.current) {
          videoRef.current.currentTime = startBound;
          videoRef.current.playbackRate = playbackRate;
          videoRef.current.volume = audioMix.videoVolume;
          await videoRef.current.play().catch(() => {});
        }

        recorder.start(200);

        const realDurationMs = (totalDuration / playbackRate) * 1000;
        const startWall = performance.now();

        await new Promise<void>((resolve) => {
          const step = (now: number) => {
            const elapsedMs = now - startWall;
            const ratio = Math.min(1, elapsedMs / realDurationMs);
            const t = startBound + ratio * totalDuration;
            paintFrame(t);
            onTimeChange(t);
            onExportStateChange({
              exporting: true,
              progress: Math.max(5, Math.round(ratio * 96)),
              message: `Rendering local WebM (${formatTimecode(t - startBound)} / ${formatTimecode(totalDuration)})`,
            });

            if (ratio < 1) {
              requestAnimationFrame(step);
            } else {
              resolve();
            }
          };
          requestAnimationFrame(step);
        });

        recorder.stop();
        audioEngineRef.current?.stop();
        if (videoRef.current) videoRef.current.pause();

        const blob = await finishedPromise;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const safeName =
          mode === 'story' && storyPart
            ? `cutcraft-part-${storyPart.partNumber}-${storyPart.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.webm`
            : `cutcraft-raw-edit-${Date.now()}.webm`;
        link.href = url;
        link.download = safeName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 4000);

        onExportStateChange({
          exporting: false,
          progress: 100,
          message: `Saved ${safeName} (${(blob.size / (1024 * 1024)).toFixed(2)} MB) to local storage.`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Local WebM export failed in this browser.';
        onExportStateChange({ exporting: false, progress: 0, message: msg });
      } finally {
        isExportingRef.current = false;
      }
    };

    void runExport();
  }, [exportTrigger]);

  const activeSubtitles = mode === 'story' ? storyPart?.subtitles ?? [] : rawProject?.subtitles ?? [];

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0B0E14]">
      {/* Hidden video element for uploaded raw clips */}
      {mode === 'raw' && rawProject?.videoUrl && !rawProject.isSampleClip && (
        <video
          ref={videoRef}
          src={rawProject.videoUrl}
          playsInline
          crossOrigin="anonymous"
          className="hidden"
          onLoadedData={() => paintFrame(currentTime)}
        />
      )}

      {/* Main 9:16 Stage */}
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-4 overflow-hidden">
        <div className="relative h-full max-h-[540px] aspect-[9/16] bg-[#07090E] border border-slate-800 rounded-xl overflow-hidden shadow-2xl">
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className="w-full h-full object-contain block"
          />
        </div>

        {/* Transport Controls */}
        <div className="w-full max-w-[540px] mt-3 flex items-center justify-between gap-4 px-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                onTimeChange(startBound);
              }}
              title="Restart clip"
              className="p-2 rounded-lg border border-slate-800 bg-[#131822] text-slate-300 hover:text-white hover:border-slate-700 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              title={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="p-2 rounded-lg border border-slate-800 bg-[#131822] text-slate-300 hover:text-white hover:border-slate-700 transition-colors cursor-pointer"
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400 font-mono-tabular">
            <span className="text-slate-100">{formatTimecode(Math.max(0, currentTime - startBound))}</span>
            <span>/</span>
            <span>{formatTimecode(totalDuration)}</span>
            <span aria-hidden="true">·</span>
            <span>9:16 · 30fps</span>
            {mode === 'raw' && playbackRate !== 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-400">{playbackRate}x</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Multi-Track NLE Timeline */}
      <div className="border-t border-slate-800/90 bg-[#10141D] px-4 py-3 shrink-0">
        {/* Scrubber */}
        <div className="flex items-center gap-3 mb-2.5">
          <span className="text-[11px] font-medium text-slate-400 w-16 shrink-0">Timeline</span>
          <input
            type="range"
            min={startBound}
            max={endBound}
            step={0.05}
            value={Math.min(endBound, Math.max(startBound, currentTime))}
            onChange={(e) => {
              setIsPlaying(false);
              onTimeChange(Number(e.target.value));
            }}
            className="flex-1 accent-amber-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
          />
          <span className="text-[11px] font-mono-tabular text-slate-400 w-14 text-right shrink-0">
            {currentTime.toFixed(1)}s
          </span>
        </div>

        {/* Track 1: Video / Cartoon Scenes */}
        <div className="flex items-center gap-3 mb-1.5">
          <div className="flex items-center gap-1.5 w-16 shrink-0 text-[11px] text-slate-400">
            {mode === 'story' ? <Film className="w-3 h-3 text-amber-400" /> : <Scissors className="w-3 h-3 text-amber-400" />}
            <span>{mode === 'story' ? 'Scenes' : 'Video'}</span>
          </div>
          <div className="flex-1 flex gap-1 h-7">
            {mode === 'story' && storyPart ? (
              storyPart.scenes.map((sc, idx) => {
                const startT = storyPart.scenes
                  .slice(0, idx)
                  .reduce((sum, item) => sum + item.duration, 0);
                const active = selectedSceneIdx === idx;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => {
                      onSelectScene(idx);
                      onTimeChange(startT + 0.1);
                    }}
                    style={{ flex: sc.duration }}
                    className={`px-2 text-left text-[11px] rounded border truncate transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                        : 'bg-[#171D2B] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    S{idx + 1} · {sc.backdrop.replace('-', ' ')}
                  </button>
                );
              })
            ) : (
              <div className="relative w-full h-7 bg-[#171D2B] border border-slate-800 rounded overflow-hidden flex items-center px-2.5 text-[11px] text-slate-300">
                <div
                  className="absolute inset-y-0 bg-amber-500/18 border-x-2 border-amber-500"
                  style={{
                    left: `${((rawProject?.trimStart ?? 0) / Math.max(1, rawProject?.duration ?? 12)) * 100}%`,
                    right: `${(1 - (rawProject?.trimEnd ?? 12) / Math.max(1, rawProject?.duration ?? 12)) * 100}%`,
                  }}
                />
                <span className="relative z-10 truncate">
                  {rawProject?.videoName} ({rawProject?.trimStart.toFixed(1)}s – {rawProject?.trimEnd.toFixed(1)}s)
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Track 2: Subtitles */}
        <div className="flex items-center gap-3 mb-1.5">
          <div className="flex items-center gap-1.5 w-16 shrink-0 text-[11px] text-slate-400">
            <Type className="w-3 h-3 text-sky-400" />
            <span>Captions</span>
          </div>
          <div className="flex-1 flex gap-1 h-6 overflow-x-auto">
            {activeSubtitles.length === 0 ? (
              <div className="w-full h-6 bg-[#131822] border border-dashed border-slate-800 rounded flex items-center px-2 text-[11px] text-slate-500">
                No subtitles yet — add captions in the Inspector
              </div>
            ) : (
              activeSubtitles.map((cue) => {
                const isSelected = selectedSubtitleId === cue.id;
                return (
                  <button
                    key={cue.id}
                    type="button"
                    onClick={() => {
                      onSelectSubtitle(cue.id);
                      onTimeChange(cue.start + 0.1);
                    }}
                    style={{ flex: Math.max(1, cue.end - cue.start) }}
                    className={`px-2 text-left text-[11px] rounded border truncate transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-sky-500/20 border-sky-400 text-sky-100'
                        : 'bg-[#151C2A] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {cue.text}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Track 3: Audio / Music */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 w-16 shrink-0 text-[11px] text-slate-400">
            <Music className="w-3 h-3 text-emerald-400" />
            <span>Audio</span>
          </div>
          <div className="flex-1 h-6 bg-[#131C1E] border border-emerald-900/50 rounded flex items-center justify-between px-2.5 text-[11px] text-emerald-200/90">
            <span className="truncate">
              {audioMix.trackId === 'custom'
                ? `Custom Track: ${audioMix.customAudioName || 'Uploaded Audio'}`
                : audioMix.trackId === 'none'
                  ? 'Music Muted'
                  : `Built-In Synth: ${audioMix.trackId.replace('-', ' ')}`}
            </span>
            <span className="font-mono-tabular text-[10px] text-emerald-300/80 shrink-0 ml-2 flex items-center gap-1">
              <Download className="w-3 h-3" /> Local WebM Mix Ready
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
