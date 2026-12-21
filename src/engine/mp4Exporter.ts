import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { AudioMix } from '../types/studio';
import { renderOfflineAudioMix } from './audioEngine';

export interface Mp4ExportOptions {
  width: number;
  height: number;
  fps: number;
  startBound: number;
  endBound: number;
  playbackRate: number;
  audioMix: AudioMix;
  rawVideoUrl?: string | null;
  paintAt: (ctx: CanvasRenderingContext2D, w: number, h: number, timeSec: number) => Promise<void> | void;
  onProgress: (progress: number, message: string) => void;
  signal?: AbortSignal;
}

export function supportsWebCodecsMp4(): boolean {
  return (
    typeof window !== 'undefined' &&
    'VideoEncoder' in window &&
    'VideoFrame' in window
  );
}

/**
 * Deterministic, frame-accurate, faster-than-realtime H.264/AAC MP4 exporter
 * using WebCodecs + mp4-muxer. Produces Instagram Reels & iOS compatible .mp4 files
 * with zero server uploads and zero API tokens.
 */
export async function exportFrameAccurateMp4(opts: Mp4ExportOptions): Promise<Blob> {
  const {
    width,
    height,
    fps,
    startBound,
    endBound,
    playbackRate,
    audioMix,
    rawVideoUrl,
    paintAt,
    onProgress,
    signal,
  } = opts;

  const outputDuration = Math.max(0.5, (endBound - startBound) / Math.max(0.25, playbackRate));
  const totalFrames = Math.max(1, Math.ceil(outputDuration * fps));

  onProgress(3, 'Mixing studio audio track...');
  const mixedAudio = await renderOfflineAudioMix(
    outputDuration,
    audioMix,
    rawVideoUrl,
    startBound,
    playbackRate
  );

  if (signal?.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  const canEncodeAudio = Boolean(mixedAudio && 'AudioEncoder' in window && 'AudioData' in window);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    ...(canEncodeAudio && mixedAudio
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: mixedAudio.numberOfChannels,
            sampleRate: mixedAudio.sampleRate,
          },
        }
      : {}),
    fastStart: 'in-memory',
  });

  let encoderError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      encoderError = e instanceof Error ? e : new Error(String(e));
    },
  });

  // Pick a widely supported H.264 profile (Baseline/Main/High)
  const codecsToTry = ['avc1.640028', 'avc1.4d0028', 'avc1.420028', 'avc1.42001f'];
  let selectedCodec = codecsToTry[0];
  for (const codec of codecsToTry) {
    const support = await VideoEncoder.isConfigSupported({
      codec,
      width,
      height,
      bitrate: width >= 1080 ? 6_500_000 : 3_500_000,
      framerate: fps,
    }).catch(() => ({ supported: false }));
    if (support.supported) {
      selectedCodec = codec;
      break;
    }
  }

  videoEncoder.configure({
    codec: selectedCodec,
    width,
    height,
    bitrate: width >= 1080 ? 6_500_000 : 3_500_000,
    framerate: fps,
    avc: { format: 'avc' },
  });

  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const ctx = offscreen.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for MP4 rendering.');
  }

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx += 1) {
    if (signal?.aborted) {
      videoEncoder.close();
      throw new DOMException('Export cancelled', 'AbortError');
    }
    if (encoderError) throw encoderError;

    const outTimeSec = frameIdx / fps;
    const sourceTimeSec = Math.min(endBound, startBound + outTimeSec * playbackRate);

    await paintAt(ctx, width, height, sourceTimeSec);

    const timestampUs = Math.round((frameIdx * 1_000_000) / fps);
    const durationUs = Math.round(1_000_000 / fps);
    const frame = new VideoFrame(offscreen, {
      timestamp: timestampUs,
      duration: durationUs,
    });

    const keyFrame = frameIdx % (fps * 2) === 0;
    videoEncoder.encode(frame, { keyFrame });
    frame.close();

    // Yield periodically & prevent encoder queue overflow
    if (videoEncoder.encodeQueueSize > 12) {
      await videoEncoder.flush();
    } else if (frameIdx % 6 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }

    const pct = 5 + Math.round(((frameIdx + 1) / totalFrames) * 80);
    onProgress(pct, `Encoding ${width}×${height} MP4 · Frame ${frameIdx + 1}/${totalFrames}`);
  }

  await videoEncoder.flush();
  videoEncoder.close();

  // Encode mixed audio into AAC chunks
  if (canEncodeAudio && mixedAudio) {
    onProgress(88, 'Encoding AAC audio track...');
    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => {
        encoderError = e instanceof Error ? e : new Error(String(e));
      },
    });

    audioEncoder.configure({
      codec: 'mp4a.40.2',
      numberOfChannels: mixedAudio.numberOfChannels,
      sampleRate: mixedAudio.sampleRate,
      bitrate: 128_000,
    });

    const channels = mixedAudio.numberOfChannels;
    const totalSamples = mixedAudio.length;
    const chunkFrames = 1024;

    for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
      if (signal?.aborted) {
        audioEncoder.close();
        throw new DOMException('Export cancelled', 'AbortError');
      }
      const frames = Math.min(chunkFrames, totalSamples - offset);
      const planar = new Float32Array(frames * channels);
      for (let ch = 0; ch < channels; ch += 1) {
        const channelData = mixedAudio.getChannelData(ch);
        planar.set(channelData.subarray(offset, offset + frames), ch * frames);
      }
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: mixedAudio.sampleRate,
        numberOfFrames: frames,
        numberOfChannels: channels,
        timestamp: Math.round((offset / mixedAudio.sampleRate) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();
    }

    await audioEncoder.flush();
    audioEncoder.close();
  }

  if (encoderError) throw encoderError;

  onProgress(96, 'Finalizing Instagram-ready MP4...');
  muxer.finalize();

  return new Blob([target.buffer], { type: 'video/mp4' });
}
