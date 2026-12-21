import { AudioMix, MusicTrackId } from '../types/studio';

interface TrackRecipe {
  bpm: number;
  chords: number[][];
  bass: number[];
  wave: OscillatorType;
  pluck: boolean;
}

export const TRACK_RECIPES: Record<Exclude<MusicTrackId, 'none' | 'custom'>, TrackRecipe> = {
  'midnight-lofi': {
    bpm: 78,
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 392.0], // G6
    ],
    bass: [130.81, 110.0, 87.31, 98.0],
    wave: 'triangle',
    pluck: false,
  },
  'indie-upbeat': {
    bpm: 112,
    chords: [
      [293.66, 369.99, 440.0], // D
      [246.94, 293.66, 369.99], // Bm
      [196.0, 246.94, 293.66], // G
      [220.0, 277.18, 329.63], // A
    ],
    bass: [146.83, 123.47, 98.0, 110.0],
    wave: 'triangle',
    pluck: true,
  },
  'mystery-pulse': {
    bpm: 94,
    chords: [
      [220.0, 261.63, 329.63], // Am
      [196.0, 246.94, 293.66], // G
      [174.61, 220.0, 261.63], // F
      [164.81, 207.65, 246.94], // E
    ],
    bass: [110.0, 98.0, 87.31, 82.41],
    wave: 'sawtooth',
    pluck: true,
  },
  'warm-acoustic': {
    bpm: 88,
    chords: [
      [196.0, 246.94, 293.66, 392.0], // G
      [164.81, 196.0, 246.94, 329.63], // Em7
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [293.66, 369.99, 440.0, 587.33], // D
    ],
    bass: [98.0, 82.41, 130.81, 146.83],
    wave: 'sine',
    pluck: true,
  },
  'retro-synth': {
    bpm: 106,
    chords: [
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [261.63, 329.63, 392.0],
      [196.0, 246.94, 293.66],
    ],
    bass: [110.0, 87.31, 130.81, 98.0],
    wave: 'sawtooth',
    pluck: false,
  },
  'cartoon-plucks': {
    bpm: 118,
    chords: [
      [261.63, 329.63, 392.0],
      [293.66, 349.23, 440.0],
      [196.0, 246.94, 293.66],
      [261.63, 329.63, 392.0],
    ],
    bass: [130.81, 146.83, 98.0, 130.81],
    wave: 'sine',
    pluck: true,
  },
};

function scheduleSynthBeat(
  ctx: BaseAudioContext,
  musicGain: GainNode,
  filter: BiquadFilterNode,
  recipe: TrackRecipe,
  step: number,
  when: number
) {
  const beatSec = 60 / recipe.bpm;
  const barIdx = Math.floor(step / 4) % recipe.chords.length;
  const beatInBar = step % 4;
  const chord = recipe.chords[barIdx];

  filter.frequency.setValueAtTime(recipe.wave === 'sawtooth' ? 920 : 1850, when);

  if (beatInBar === 0) {
    chord.forEach((freq) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = recipe.wave;
      osc.frequency.value = freq;
      env.gain.setValueAtTime(0.001, when);
      env.gain.linearRampToValueAtTime(0.085, when + 0.04);
      env.gain.exponentialRampToValueAtTime(0.001, when + beatSec * 3.6);
      osc.connect(env);
      env.connect(filter);
      osc.start(when);
      osc.stop(when + beatSec * 3.7);
    });

    const bassOsc = ctx.createOscillator();
    const bassEnv = ctx.createGain();
    bassOsc.type = 'sine';
    bassOsc.frequency.value = recipe.bass[barIdx];
    bassEnv.gain.setValueAtTime(0.001, when);
    bassEnv.gain.linearRampToValueAtTime(0.22, when + 0.03);
    bassEnv.gain.exponentialRampToValueAtTime(0.001, when + beatSec * 2.2);
    bassOsc.connect(bassEnv);
    bassEnv.connect(musicGain);
    bassOsc.start(when);
    bassOsc.stop(when + beatSec * 2.3);
  }

  if (recipe.pluck || beatInBar === 2) {
    const note = chord[(step + barIdx) % chord.length] * 2;
    const pluckOsc = ctx.createOscillator();
    const pluckEnv = ctx.createGain();
    pluckOsc.type = 'triangle';
    pluckOsc.frequency.value = note;
    pluckEnv.gain.setValueAtTime(0.001, when);
    pluckEnv.gain.linearRampToValueAtTime(0.075, when + 0.015);
    pluckEnv.gain.exponentialRampToValueAtTime(0.001, when + beatSec * 0.75);
    pluckOsc.connect(pluckEnv);
    pluckEnv.connect(filter);
    pluckOsc.start(when);
    pluckOsc.stop(when + beatSec * 0.8);
  }

  if (beatInBar === 0 || beatInBar === 2) {
    const kick = ctx.createOscillator();
    const kickEnv = ctx.createGain();
    kick.frequency.setValueAtTime(118, when);
    kick.frequency.exponentialRampToValueAtTime(42, when + 0.11);
    kickEnv.gain.setValueAtTime(0.24, when);
    kickEnv.gain.exponentialRampToValueAtTime(0.001, when + 0.14);
    kick.connect(kickEnv);
    kickEnv.connect(musicGain);
    kick.start(when);
    kick.stop(when + 0.16);
  }
}

/**
 * Renders the full mixed audio track offline (BGM synth or custom audio + optional raw video audio)
 * for deterministic, faster-than-realtime MP4 export.
 */
export async function renderOfflineAudioMix(
  durationSec: number,
  mix: AudioMix,
  rawVideoUrl?: string | null,
  rawStartOffset = 0,
  playbackRate = 1
): Promise<AudioBuffer | null> {
  const sampleRate = 44100;
  const length = Math.max(sampleRate, Math.ceil(durationSec * sampleRate));
  const offline = new OfflineAudioContext(2, length, sampleRate);

  const master = offline.createGain();
  master.gain.value = 1.0;
  master.connect(offline.destination);

  let hasAnySource = false;

  // 1. Background music track
  if (mix.trackId !== 'none' && mix.musicVolume > 0.001) {
    const musicGain = offline.createGain();
    musicGain.gain.setValueAtTime(mix.fadeIn ? 0.01 : mix.musicVolume, 0);
    if (mix.fadeIn) {
      musicGain.gain.linearRampToValueAtTime(mix.musicVolume, Math.min(0.8, durationSec * 0.25));
    }
    if (mix.fadeOut && durationSec > 1.2) {
      musicGain.gain.setValueAtTime(mix.musicVolume, Math.max(0.2, durationSec - 0.8));
      musicGain.gain.linearRampToValueAtTime(0.001, durationSec);
    }
    musicGain.connect(master);

    if (mix.trackId === 'custom' && mix.customAudioUrl) {
      try {
        const res = await fetch(mix.customAudioUrl);
        const arrayBuf = await res.arrayBuffer();
        const decoded = await offline.decodeAudioData(arrayBuf);
        const src = offline.createBufferSource();
        src.buffer = decoded;
        src.loop = true;
        src.connect(musicGain);
        src.start(0);
        hasAnySource = true;
      } catch {
        // ignore if custom audio cannot be decoded
      }
    } else {
      const recipe = TRACK_RECIPES[mix.trackId as Exclude<MusicTrackId, 'none' | 'custom'>];
      if (recipe) {
        const filter = offline.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = recipe.wave === 'sawtooth' ? 920 : 1850;
        filter.connect(musicGain);

        const beatSec = 60 / recipe.bpm;
        let step = 0;
        for (let t = 0; t < durationSec; t += beatSec) {
          scheduleSynthBeat(offline, musicGain, filter, recipe, step, t);
          step += 1;
        }
        hasAnySource = true;
      }
    }
  }

  // 2. Original uploaded raw video audio track
  if (rawVideoUrl && mix.videoVolume > 0.001) {
    try {
      const res = await fetch(rawVideoUrl);
      const arrayBuf = await res.arrayBuffer();
      const decoded = await offline.decodeAudioData(arrayBuf);
      const vidGain = offline.createGain();
      vidGain.gain.value = mix.videoVolume;
      vidGain.connect(master);

      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.playbackRate.value = playbackRate;
      src.connect(vidGain);
      src.start(0, Math.max(0, rawStartOffset), durationSec * playbackRate);
      hasAnySource = true;
    } catch {
      // Video may have no audio track; continue cleanly
    }
  }

  if (!hasAnySource) return null;
  return offline.startRendering();
}

/**
 * Local Web Audio synthesizer + custom audio + raw video audio mixer.
 * Routes all audio into both speakers and a MediaStreamAudioDestinationNode
 * so real-time recording preserves original raw video speech + BGM.
 */
export class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private videoGain: GainNode | null = null;
  private synthFilter: BiquadFilterNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private loopTimer: number | null = null;
  private step = 0;
  private customAudioEl: HTMLAudioElement | null = null;
  private customAudioSource: MediaElementAudioSourceNode | null = null;
  private currentCustomUrl: string | null = null;
  private attachedVideoEl: HTMLVideoElement | null = null;
  private videoSource: MediaElementAudioSourceNode | null = null;
  private isPlaying = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.45;
      this.musicGain.connect(this.masterGain);

      this.videoGain = this.ctx.createGain();
      this.videoGain.gain.value = 0.9;
      this.videoGain.connect(this.masterGain);

      this.synthFilter = this.ctx.createBiquadFilter();
      this.synthFilter.type = 'lowpass';
      this.synthFilter.frequency.value = 1850;
      this.synthFilter.connect(this.musicGain);

      this.masterGain.connect(this.ctx.destination);
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.recordDest);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * Connects an HTMLVideoElement into the WebAudio graph so its original audio
   * plays through the studio mixer AND is captured in exports.
   */
  public attachVideoElement(videoEl: HTMLVideoElement | null, volume: number) {
    if (!videoEl) return;
    const ctx = this.ensureContext();
    if (this.attachedVideoEl !== videoEl) {
      try {
        if (this.videoSource) {
          this.videoSource.disconnect();
        }
        this.videoSource = ctx.createMediaElementSource(videoEl);
        if (this.videoGain) {
          this.videoSource.connect(this.videoGain);
        }
        this.attachedVideoEl = videoEl;
      } catch {
        // Already attached to a MediaElementAudioSourceNode; ignore
      }
    }
    if (this.videoGain) {
      this.videoGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.04);
    }
  }

  public getRecordingStream(): MediaStream | null {
    this.ensureContext();
    return this.recordDest?.stream ?? null;
  }

  public updateVolume(mix: AudioMix, isMuted = false) {
    if (!this.ctx) return;
    if (this.musicGain) {
      this.musicGain.gain.setTargetAtTime(isMuted ? 0 : mix.musicVolume, this.ctx.currentTime, 0.05);
    }
    if (this.videoGain) {
      this.videoGain.gain.setTargetAtTime(isMuted ? 0 : mix.videoVolume, this.ctx.currentTime, 0.05);
    }
  }

  public start(mix: AudioMix, isMuted = false) {
    this.stop();
    const ctx = this.ensureContext();
    if (this.videoGain) {
      this.videoGain.gain.setValueAtTime(isMuted ? 0 : mix.videoVolume, ctx.currentTime);
    }
    if (mix.trackId === 'none') return;

    const targetVol = isMuted ? 0 : mix.musicVolume;
    if (this.musicGain) {
      this.musicGain.gain.setValueAtTime(mix.fadeIn ? 0.01 : targetVol, ctx.currentTime);
      if (mix.fadeIn) {
        this.musicGain.gain.linearRampToValueAtTime(targetVol, ctx.currentTime + 0.8);
      }
    }

    this.isPlaying = true;

    if (mix.trackId === 'custom' && mix.customAudioUrl) {
      this.playCustomAudio(mix.customAudioUrl);
      return;
    }

    const recipe = TRACK_RECIPES[mix.trackId as Exclude<MusicTrackId, 'none' | 'custom'>];
    if (!recipe || !this.musicGain || !this.synthFilter) return;

    this.step = 0;
    const beatMs = (60 / recipe.bpm) * 1000;
    scheduleSynthBeat(ctx, this.musicGain, this.synthFilter, recipe, this.step, ctx.currentTime);
    this.step += 1;

    this.loopTimer = window.setInterval(() => {
      if (this.isPlaying && this.ctx && this.musicGain && this.synthFilter) {
        scheduleSynthBeat(
          this.ctx,
          this.musicGain,
          this.synthFilter,
          recipe,
          this.step,
          this.ctx.currentTime
        );
        this.step += 1;
      }
    }, beatMs);
  }

  private playCustomAudio(url: string) {
    const ctx = this.ensureContext();
    if (!this.customAudioEl || this.currentCustomUrl !== url) {
      if (this.customAudioEl) {
        this.customAudioEl.pause();
      }
      if (this.customAudioSource) {
        try {
          this.customAudioSource.disconnect();
        } catch {
          // ignore
        }
      }
      this.customAudioEl = new Audio(url);
      this.customAudioEl.crossOrigin = 'anonymous';
      this.customAudioEl.loop = true;
      this.currentCustomUrl = url;
      this.customAudioSource = ctx.createMediaElementSource(this.customAudioEl);
      if (this.musicGain) {
        this.customAudioSource.connect(this.musicGain);
      }
    }
    this.customAudioEl.currentTime = 0;
    void this.customAudioEl.play().catch(() => {});
  }

  public stop() {
    this.isPlaying = false;
    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    if (this.customAudioEl) {
      this.customAudioEl.pause();
    }
  }

  public dispose() {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.attachedVideoEl = null;
      this.videoSource = null;
      this.customAudioSource = null;
    }
  }
}
