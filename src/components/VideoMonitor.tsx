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
  Smartphone,
  Mic,
  MicOff,
  Layers,
  Move,
} from 'lucide-react';
import {
  AudioMix,
  CartoonStyle,
  ColorGrade,
  RawVideoProject,
  StoryPart,
  SubtitleStyle,
  TextOverlay,
} from '../types/studio';
import {
  drawReelsSafeZoneOverlay,
  getPartTotalDuration,
  renderCartoonFrame,
  renderSampleRawVideoFrame,
  renderUploadedRawVideoFrame,
} from '../engine/cartoonRenderer';
import { StudioAudioEngine } from '../engine/audioEngine';
import { exportFrameAccurateMp4 } from '../engine/mp4Exporter';
import { ExportRequestConfig, ExportStatusState } from './ExportModal';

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
  onMoveOverlay?: (id: string, x: number, y: number) => void;
  onTrimChange?: (trimStart: number, trimEnd: number) => void;
  exportRequest: ExportRequestConfig | null;
  cancelExportSignal: number;
  onExportStateChange: (state: ExportStatusState) => void;
}

const PREVIEW_W = 540;
const PREVIEW_H = 960;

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
  onMoveOverlay,
  onTrimChange,
  exportRequest,
  cancelExportSignal,
  onExportStateChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioEngineRef = useRef<StudioAudioEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);
  const timeRef = useRef<number>(currentTime);
  const isExportingRef = useRef<boolean>(false);
  const exportAbortRef = useRef<AbortController | null>(null);
  const lastSpokenCueIdRef = useRef<string | null>(null);
  const timelineBarRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [voiceoverEnabled, setVoiceoverEnabled] = useState(true);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsCacheRef = useRef<Map<string, string>>(new Map());
  const [draggingOverlayId, setDraggingOverlayId] = useState<string | null>(null);
  const [snappedCenter, setSnappedCenter] = useState(false);
  const [draggingTrimEdge, setDraggingTrimEdge] = useState<'start' | 'end' | null>(null);

  const startBound = mode === 'raw' && rawProject ? rawProject.trimStart : 0;
  const endBound =
    mode === 'raw' && rawProject
      ? rawProject.trimEnd
      : storyPart
        ? getPartTotalDuration(storyPart)
        : 12;
  const totalDuration = Math.max(0.5, endBound - startBound);
  const fullMediaDuration =
    mode === 'raw' && rawProject ? Math.max(1, rawProject.duration) : totalDuration;
  const playbackRate = mode === 'raw' && rawProject ? rawProject.playbackRate : 1;

  const activeSubtitles = mode === 'story' ? storyPart?.subtitles ?? [] : rawProject?.subtitles ?? [];
  const activeOverlays: TextOverlay[] =
    mode === 'story' ? storyPart?.overlays ?? [] : rawProject?.overlays ?? [];

  useEffect(() => {
    timeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    audioEngineRef.current = new StudioAudioEngine();
    return () => {
      audioEngineRef.current?.dispose();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (!audioEngineRef.current) return;
    audioEngineRef.current.updateVolume(audioMix, isMuted);
    if (videoRef.current) {
      audioEngineRef.current.attachVideoElement(
        videoRef.current,
        isMuted ? 0 : audioMix.videoVolume
      );
    }
  }, [audioMix, isMuted, rawProject?.videoUrl]);

  // Cancel active export if user clicks Cancel in ExportModal
  useEffect(() => {
    if (cancelExportSignal > 0 && exportAbortRef.current) {
      exportAbortRef.current.abort();
    }
  }, [cancelExportSignal]);

  // Keyboard shortcuts: Space (play/pause), Left/Right (scrub 0.5s), Home (restart)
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
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        onTimeChange(Math.min(endBound, timeRef.current + 0.5));
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        onTimeChange(Math.max(startBound, timeRef.current - 0.5));
      } else if (e.code === 'Home') {
        e.preventDefault();
        setIsPlaying(false);
        onTimeChange(startBound);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startBound, endBound, onTimeChange]);

  const paintToContext = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number,
    includeSafeZone: boolean
  ) => {
    if (mode === 'story' && storyPart) {
      renderCartoonFrame(ctx, w, h, storyPart, cartoonStyle, t, subtitleStyle, colorGrade);
    } else if (mode === 'raw' && rawProject) {
      if (!rawProject.isSampleClip && rawProject.videoUrl && videoRef.current) {
        renderUploadedRawVideoFrame(
          ctx,
          w,
          h,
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
          w,
          h,
          t,
          rawProject.subtitles,
          rawProject.overlays,
          subtitleStyle,
          colorGrade
        );
      }
    }

    if (includeSafeZone) {
      drawReelsSafeZoneOverlay(ctx, w, h);
    }

    if (includeSafeZone || snappedCenter) {
      if (snappedCenter) {
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(w / 2, 0);
        ctx.lineTo(w / 2, h);
        ctx.stroke();
        ctx.restore();
      }
    }
  };

  const paintFrame = (t: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    paintToContext(ctx, PREVIEW_W, PREVIEW_H, t, showSafeZone);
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

  // Pre-synthesize Edge TTS MP3s for all active cues so playback starts with zero delay
  useEffect(() => {
    if (!voiceoverEnabled || mode !== 'story') return;
    let cancelled = false;
    activeSubtitles.forEach((cue) => {
      const text = cue.text.trim();
      if (!text) return;
      const isHindi = /[\u0900-\u097F]/.test(text);
      const voice = isHindi ? 'hi-IN-MadhurNeural' : 'en-US-AndrewNeural';
      const cacheKey = `${voice}:${text}`;
      if (ttsCacheRef.current.has(cacheKey)) return;

      void fetch('/api/engine/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voice,
          rate: '+5%',
          filename: `cue-${cue.id.replace(/[^a-zA-Z0-9_-]/g, '')}.mp3`,
        }),
      })
        .then(async (res) => {
          if (!res.ok || cancelled) return;
          const data = (await res.json()) as { ok?: boolean; localPath?: string };
          if (data.ok && data.localPath) {
            ttsCacheRef.current.set(cacheKey, data.localPath);
          }
        })
        .catch(() => undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSubtitles, voiceoverEnabled, mode]);

  // Voiceover preview synced to active caption cue (plays pre-fetched Edge TTS MP3 instantly)
  useEffect(() => {
    const stopVoice = () => {
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.currentTime = 0;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };

    if (!isPlaying || !voiceoverEnabled || isMuted || mode !== 'story') {
      stopVoice();
      lastSpokenCueIdRef.current = null;
      return;
    }

    const cue = activeSubtitles.find((c) => currentTime >= c.start && currentTime <= c.end);
    if (!cue || cue.id === lastSpokenCueIdRef.current) return;

    lastSpokenCueIdRef.current = cue.id;
    stopVoice();

    const text = cue.text.trim();
    if (!text) return;
    const isHindi = /[\u0900-\u097F]/.test(text);
    const voice = isHindi ? 'hi-IN-MadhurNeural' : 'en-US-AndrewNeural';

    const playFallbackSpeech = () => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = isHindi ? 'hi-IN' : 'en-US';
      utter.rate = 1.05;
      const voices = window.speechSynthesis.getVoices();
      const matched = voices.find((v) =>
        isHindi ? v.lang.toLowerCase().startsWith('hi') : v.lang.toLowerCase().startsWith('en')
      );
      if (matched) utter.voice = matched;
      window.speechSynthesis.speak(utter);
    };

    const cachedUrl = ttsCacheRef.current.get(`${voice}:${text}`);
    if (cachedUrl) {
      const audio = new Audio(cachedUrl);
      audio.volume = 1.0;
      ttsAudioRef.current = audio;
      void audio.play().catch(playFallbackSpeech);
      return;
    }

    void fetch('/api/engine/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        voice,
        rate: '+5%',
        filename: `cue-${cue.id.replace(/[^a-zA-Z0-9_-]/g, '')}.mp3`,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('TTS unavailable');
        const data = (await res.json()) as { ok?: boolean; localPath?: string };
        if (!data.ok || !data.localPath) throw new Error('TTS failed');
        ttsCacheRef.current.set(`${voice}:${text}`, data.localPath);
        if (lastSpokenCueIdRef.current !== cue.id) return;
        const audio = new Audio(data.localPath);
        audio.volume = 1.0;
        ttsAudioRef.current = audio;
        void audio.play().catch(playFallbackSpeech);
      })
      .catch(playFallbackSpeech);
  }, [isPlaying, voiceoverEnabled, isMuted, mode, currentTime, activeSubtitles]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audioEngineRef.current?.stop();
      if (videoRef.current) videoRef.current.pause();
      return;
    }

    audioEngineRef.current?.start(audioMix, isMuted);

    if (mode === 'raw' && rawProject && !rawProject.isSampleClip && videoRef.current) {
      audioEngineRef.current?.attachVideoElement(
        videoRef.current,
        isMuted ? 0 : audioMix.videoVolume
      );
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.currentTime = Math.max(startBound, Math.min(endBound, timeRef.current));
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
        lastSpokenCueIdRef.current = null;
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

  // Helper to seek uploaded HTMLVideoElement accurately for frame-by-frame MP4 export
  const seekVideoTo = (videoEl: HTMLVideoElement, targetTime: number): Promise<void> => {
    return new Promise((resolve) => {
      if (Math.abs(videoEl.currentTime - targetTime) < 0.015) {
        resolve();
        return;
      }
      const onSeeked = () => {
        videoEl.removeEventListener('seeked', onSeeked);
        resolve();
      };
      videoEl.addEventListener('seeked', onSeeked);
      videoEl.currentTime = targetTime;
      setTimeout(() => {
        videoEl.removeEventListener('seeked', onSeeked);
        resolve();
      }, 250);
    });
  };

  // Dual-engine local export: Frame-accurate H.264/AAC MP4 (default) or WebM fallback
  useEffect(() => {
    if (!exportRequest || isExportingRef.current) return;

    const runExport = async () => {
      isExportingRef.current = true;
      setIsPlaying(false);
      const abortCtrl = new AbortController();
      exportAbortRef.current = abortCtrl;

      const exportW = exportRequest.resolution === '1080p' ? 1080 : 720;
      const exportH = exportRequest.resolution === '1080p' ? 1920 : 1280;

      onExportStateChange({
        exporting: true,
        progress: 2,
        message: `Initializing ${exportW}×${exportH} ${exportRequest.format.toUpperCase()} renderer...`,
      });

      try {
        let blob: Blob;
        let ext: 'mp4' | 'webm' = exportRequest.format;

        if (exportRequest.format === 'mp4') {
          const uploadedUrl =
            mode === 'raw' && rawProject && !rawProject.isSampleClip ? rawProject.videoUrl : null;

          blob = await exportFrameAccurateMp4({
            width: exportW,
            height: exportH,
            fps: 30,
            startBound,
            endBound,
            playbackRate,
            audioMix,
            rawVideoUrl: uploadedUrl,
            signal: abortCtrl.signal,
            paintAt: async (ctx, w, h, t) => {
              if (uploadedUrl && videoRef.current) {
                await seekVideoTo(videoRef.current, t);
              }
              paintToContext(ctx, w, h, t, false);
            },
            onProgress: (progress, message) => {
              onExportStateChange({ exporting: true, progress, message });
            },
          });
        } else {
          // Live WebM fallback with BOTH BGM + original raw video audio mixed!
          const canvas = canvasRef.current;
          if (!canvas) throw new Error('Canvas not mounted');

          const videoStream = canvas.captureStream(30);
          if (mode === 'raw' && rawProject && !rawProject.isSampleClip && videoRef.current) {
            audioEngineRef.current?.attachVideoElement(videoRef.current, audioMix.videoVolume);
          }
          const audioStream = audioEngineRef.current?.getRecordingStream();
          const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
          if (audioStream) {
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
            videoBitsPerSecond: exportRequest.resolution === '1080p' ? 5_500_000 : 3_500_000,
          });

          const chunks: BlobPart[] = [];
          recorder.ondataavailable = (ev) => {
            if (ev.data.size > 0) chunks.push(ev.data);
          };

          const finishedPromise = new Promise<Blob>((resolve) => {
            recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
          });

          audioEngineRef.current?.start(audioMix, false);
          if (mode === 'raw' && rawProject && !rawProject.isSampleClip && videoRef.current) {
            videoRef.current.currentTime = startBound;
            videoRef.current.playbackRate = playbackRate;
            await videoRef.current.play().catch(() => {});
          }

          recorder.start(200);
          const realDurationMs = (totalDuration / playbackRate) * 1000;
          const startWall = performance.now();

          await new Promise<void>((resolve, reject) => {
            const step = (now: number) => {
              if (abortCtrl.signal.aborted) {
                reject(new DOMException('Export cancelled', 'AbortError'));
                return;
              }
              const elapsedMs = now - startWall;
              const ratio = Math.min(1, elapsedMs / realDurationMs);
              const t = startBound + ratio * totalDuration;
              const ctx = canvas.getContext('2d');
              if (ctx) paintToContext(ctx, PREVIEW_W, PREVIEW_H, t, false);
              onTimeChange(t);
              onExportStateChange({
                exporting: true,
                progress: Math.max(5, Math.round(ratio * 96)),
                message: `Recording WebM (${formatTimecode(t - startBound)} / ${formatTimecode(totalDuration)})`,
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
          blob = await finishedPromise;
          ext = 'webm';
        }

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const safeName =
          mode === 'story' && storyPart
            ? `cutcraft-part-${storyPart.partNumber}-${storyPart.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${ext}`
            : `cutcraft-raw-edit-${Date.now()}.${ext}`;
        link.href = url;
        link.download = safeName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 5000);

        const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);
        let stagedLocalPath: string | undefined;
        try {
          const stageRes = await fetch(`/api/exports/save?filename=${encodeURIComponent(safeName)}`, {
            method: 'POST',
            headers: { 'Content-Type': blob.type || 'video/mp4' },
            body: blob,
          });
          const stageData = await stageRes.json();
          if (stageRes.ok && stageData?.localPath) {
            stagedLocalPath = stageData.localPath;
          }
        } catch {
          // Local download already succeeded; ignore staging errors
        }

        onExportStateChange({
          exporting: false,
          progress: 100,
          lastFileName: safeName,
          lastFileSizeMb: sizeMb,
          stagedLocalPath,
          message: stagedLocalPath
            ? `Saved ${safeName} (${sizeMb} MB) locally & staged at ${stagedLocalPath}`
            : `Saved ${safeName} (${sizeMb} MB) to local storage.`,
        });
      } catch (err) {
        audioEngineRef.current?.stop();
        if (videoRef.current) videoRef.current.pause();
        const isAbort = err instanceof DOMException && err.name === 'AbortError';
        const msg = isAbort
          ? 'Export cancelled.'
          : err instanceof Error
            ? err.message
            : 'Local export failed in this browser.';
        onExportStateChange({
          exporting: false,
          progress: 0,
          message: msg,
          error: isAbort ? undefined : msg,
        });
      } finally {
        isExportingRef.current = false;
        exportAbortRef.current = null;
      }
    };

    void runExport();
  }, [exportRequest]);

  // Direct manipulation: drag active text overlays right on the 9:16 canvas
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onMoveOverlay || activeOverlays.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;

    const visible = activeOverlays.filter(
      (ov) => currentTime >= ov.start && currentTime <= ov.end
    );
    let closest: TextOverlay | null = null;
    let minDist = 18; // percentage hit radius
    for (const ov of visible) {
      const dist = Math.hypot(ov.x - px, ov.y - py);
      if (dist < minDist) {
        minDist = dist;
        closest = ov;
      }
    }
    if (closest) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraggingOverlayId(closest.id);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingOverlayId || !onMoveOverlay) return;
    const rect = e.currentTarget.getBoundingClientRect();
    let px = Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
    const py = Math.max(8, Math.min(92, ((e.clientY - rect.top) / rect.height) * 100));
    // Snap to horizontal center within 2.5%
    if (Math.abs(px - 50) < 2.5) {
      px = 50;
      setSnappedCenter(true);
    } else {
      setSnappedCenter(false);
    }
    onMoveOverlay(draggingOverlayId, Math.round(px), Math.round(py));
  };

  const handleCanvasPointerUp = () => {
    setDraggingOverlayId(null);
    setSnappedCenter(false);
  };

  // Interactive trim handle dragging on Raw Video timeline
  useEffect(() => {
    if (!draggingTrimEdge || !onTrimChange || !rawProject) return;
    const onMove = (e: PointerEvent) => {
      const bar = timelineBarRef.current;
      if (!bar) return;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const sec = Number((ratio * rawProject.duration).toFixed(1));
      if (draggingTrimEdge === 'start') {
        const nextStart = Math.min(rawProject.trimEnd - 0.5, Math.max(0, sec));
        onTrimChange(nextStart, rawProject.trimEnd);
        onTimeChange(nextStart);
      } else {
        const nextEnd = Math.max(rawProject.trimStart + 0.5, Math.min(rawProject.duration, sec));
        onTrimChange(rawProject.trimStart, nextEnd);
      }
    };
    const onUp = () => setDraggingTrimEdge(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingTrimEdge, onTrimChange, rawProject, onTimeChange]);

  const playheadPct =
    mode === 'raw'
      ? Math.max(0, Math.min(100, (currentTime / fullMediaDuration) * 100))
      : Math.max(0, Math.min(100, ((currentTime - startBound) / totalDuration) * 100));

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
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-3 lg:p-4 overflow-hidden">
        <div className="relative h-full max-h-[520px] aspect-[9/16] bg-[#07090E] border border-slate-800 rounded-xl overflow-hidden shadow-2xl group">
          <canvas
            ref={canvasRef}
            width={PREVIEW_W}
            height={PREVIEW_H}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            className={`w-full h-full object-contain block touch-none ${
              draggingOverlayId ? 'cursor-grabbing' : activeOverlays.length > 0 ? 'cursor-grab' : ''
            }`}
          />
          {activeOverlays.length > 0 && !isPlaying && (
            <div className="pointer-events-none absolute top-2 right-2 px-2 py-0.5 rounded bg-black/60 border border-slate-700/80 text-[10px] text-slate-300 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <Move className="w-2.5 h-2.5 text-amber-400" /> Drag title on canvas
            </div>
          )}
        </div>

        {/* Transport & Stage Controls */}
        <div className="w-full max-w-[540px] mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              title="Play / Pause (Space)"
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
              title="Restart clip (Home)"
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
            <button
              type="button"
              onClick={() => setShowSafeZone((s) => !s)}
              title="Toggle YouTube Shorts Safe Zone guide"
              className={`flex items-center gap-1 px-2.5 py-2 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                showSafeZone
                  ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
                  : 'border-slate-800 bg-[#131822] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Safe Zone</span>
            </button>
            {mode === 'story' && (
              <button
                type="button"
                onClick={() => setVoiceoverEnabled((v) => !v)}
                title="0-Token Local Browser Voiceover Preview"
                className={`flex items-center gap-1 px-2.5 py-2 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                  voiceoverEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : 'border-slate-800 bg-[#131822] text-slate-400 hover:text-slate-200'
                }`}
              >
                {voiceoverEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">Voice</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400 font-mono-tabular">
            <span className="text-slate-100">{formatTimecode(Math.max(0, currentTime - startBound))}</span>
            <span>/</span>
            <span>{formatTimecode(totalDuration)}</span>
            <span aria-hidden="true">·</span>
            <span>9:16</span>
            {mode === 'raw' && playbackRate !== 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-400">{playbackRate}x</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Multi-Track Interactive NLE Timeline */}
      <div className="border-t border-slate-800/90 bg-[#10141D] px-4 py-3 shrink-0">
        {/* Scrubber */}
        <div className="flex items-center gap-3 mb-2">
          <span className="text-[11px] font-medium text-slate-400 w-16 shrink-0">Timeline</span>
          <input
            type="range"
            min={mode === 'raw' ? 0 : startBound}
            max={mode === 'raw' ? fullMediaDuration : endBound}
            step={0.05}
            value={Math.min(
              mode === 'raw' ? fullMediaDuration : endBound,
              Math.max(mode === 'raw' ? 0 : startBound, currentTime)
            )}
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

        {/* Tracks Container with Unified Vertical Playhead */}
        <div className="relative space-y-1.5">
          {/* Playhead line spanning tracks */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 z-20"
            style={{
              left: `calc(76px + (100% - 76px) * ${playheadPct / 100})`,
            }}
          >
            <div className="w-0.5 h-full bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.8)]" />
          </div>

          {/* Track 1: Video / Cartoon Scenes */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 w-16 shrink-0 text-[11px] text-slate-400">
              {mode === 'story' ? (
                <Film className="w-3 h-3 text-amber-400" />
              ) : (
                <Scissors className="w-3 h-3 text-amber-400" />
              )}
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
                <div
                  ref={timelineBarRef}
                  className="relative w-full h-7 bg-[#171D2B] border border-slate-800 rounded overflow-hidden flex items-center px-2.5 text-[11px] text-slate-300 select-none"
                >
                  <div
                    className="absolute inset-y-0 bg-amber-500/20 border-y border-amber-500/40"
                    style={{
                      left: `${((rawProject?.trimStart ?? 0) / fullMediaDuration) * 100}%`,
                      right: `${(1 - (rawProject?.trimEnd ?? fullMediaDuration) / fullMediaDuration) * 100}%`,
                    }}
                  >
                    {/* Left draggable trim handle */}
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDraggingTrimEdge('start');
                      }}
                      title="Drag to adjust trim start"
                      className="absolute left-0 inset-y-0 w-2 bg-amber-500 hover:bg-amber-300 cursor-ew-resize"
                    />
                    {/* Right draggable trim handle */}
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDraggingTrimEdge('end');
                      }}
                      title="Drag to adjust trim end"
                      className="absolute right-0 inset-y-0 w-2 bg-amber-500 hover:bg-amber-300 cursor-ew-resize"
                    />
                  </div>
                  <span className="relative z-10 truncate pointer-events-none">
                    {rawProject?.videoName} ({rawProject?.trimStart.toFixed(1)}s –{' '}
                    {rawProject?.trimEnd.toFixed(1)}s)
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Track 2: Subtitles */}
          <div className="flex items-center gap-3">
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

          {/* Track 3: Text Overlays (when present) */}
          {activeOverlays.length > 0 && (
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 w-16 shrink-0 text-[11px] text-slate-400">
                <Layers className="w-3 h-3 text-violet-400" />
                <span>Titles</span>
              </div>
              <div className="flex-1 flex gap-1 h-5 overflow-x-auto">
                {activeOverlays.map((ov) => (
                  <button
                    key={ov.id}
                    type="button"
                    onClick={() => onTimeChange(ov.start + 0.1)}
                    className="px-2 text-[10px] rounded bg-violet-500/15 border border-violet-500/40 text-violet-200 truncate cursor-pointer hover:bg-violet-500/25"
                  >
                    {ov.text} ({ov.start.toFixed(1)}–{ov.end.toFixed(1)}s)
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Track 4: Audio / Music */}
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
                    : `Studio Synth: ${audioMix.trackId.replace('-', ' ')}`}
              </span>
              <span className="font-mono-tabular text-[10px] text-emerald-300/80 shrink-0 ml-2 flex items-center gap-1">
                <Download className="w-3 h-3" /> 1080p MP4 Mix Ready
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
