import { AudioMix, MusicTrackId } from '../types/studio';

interface TrackRecipe {
  bpm: number;
  chords: number[][];
  bass: number[];
  wave: OscillatorType;
  pluck: boolean;
}

const TRACK_RECIPES: Record<Exclude<MusicTrackId, 'none' | 'custom'>, TrackRecipe> = {
  'midnight-lofi': {
    bpm: 78,
    chords: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 392.0],  // G6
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

/**
 * Local Web Audio synthesizer + custom audio file mixer.
 * Provides zero-cost royalty-free background music and routes all audio into
 * a MediaStreamAudioDestinationNode for local WebM video recording.
 */
export class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private loopTimer: number | null = null;
  private step = 0;
  private customAudioEl: HTMLAudioElement | null = null;
  private customAudioSource: MediaElementAudioSourceNode | null = null;
  private currentCustomUrl: string | null = null;
  private isPlaying = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.45;
      this.musicGain.connect(this.masterGain);

      this.masterGain.connect(this.ctx.destination);
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.recordDest);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getRecordingStream(): MediaStream | null {
    this.ensureContext();
    return this.recordDest?.stream ?? null;
  }

  public updateVolume(mix: AudioMix) {
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(mix.musicVolume, this.ctx.currentTime, 0.05);
    }
  }

  public start(mix: AudioMix) {
    this.stop();
    if (mix.trackId === 'none') return;

    const ctx = this.ensureContext();
    if (this.musicGain) {
      this.musicGain.gain.setValueAtTime(mix.fadeIn ? 0.01 : mix.musicVolume, ctx.currentTime);
      if (mix.fadeIn) {
        this.musicGain.gain.linearRampToValueAtTime(mix.musicVolume, ctx.currentTime + 0.8);
      }
    }

    this.isPlaying = true;

    if (mix.trackId === 'custom' && mix.customAudioUrl) {
      this.playCustomAudio(mix.customAudioUrl);
      return;
    }

    const recipe = TRACK_RECIPES[mix.trackId as Exclude<MusicTrackId, 'none' | 'custom'>];
    if (!recipe) return;

    this.step = 0;
    const beatMs = (60 / recipe.bpm) * 1000;
    this.triggerBeat(recipe);
    this.loopTimer = window.setInterval(() => {
      if (this.isPlaying) {
        this.triggerBeat(recipe);
      }
    }, beatMs);
  }

  private playCustomAudio(url: string) {
    const ctx = this.ensureContext();
    if (!this.customAudioEl || this.currentCustomUrl !== url) {
      if (this.customAudioEl) {
        this.customAudioEl.pause();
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

  private triggerBeat(recipe: TrackRecipe) {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const beatSec = 60 / recipe.bpm;
    const barIdx = Math.floor(this.step / 4) % recipe.chords.length;
    const beatInBar = this.step % 4;
    const chord = recipe.chords[barIdx];

    // Warm lowpass filter for lo-fi/studio polish
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = recipe.wave === 'sawtooth' ? 920 : 1850;
    filter.connect(this.musicGain);

    // Chord pad on beat 0, or gentle pluck arpeggio every beat
    if (beatInBar === 0) {
      chord.forEach((freq) => {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = recipe.wave;
        osc.frequency.value = freq;
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(0.085, now + 0.04);
        env.gain.exponentialRampToValueAtTime(0.001, now + beatSec * 3.6);
        osc.connect(env);
        env.connect(filter);
        osc.start(now);
        osc.stop(now + beatSec * 3.7);
      });

      // Bass root
      const bassOsc = this.ctx.createOscillator();
      const bassEnv = this.ctx.createGain();
      bassOsc.type = 'sine';
      bassOsc.frequency.value = recipe.bass[barIdx];
      bassEnv.gain.setValueAtTime(0.001, now);
      bassEnv.gain.linearRampToValueAtTime(0.22, now + 0.03);
      bassEnv.gain.exponentialRampToValueAtTime(0.001, now + beatSec * 2.2);
      bassOsc.connect(bassEnv);
      bassEnv.connect(this.musicGain);
      bassOsc.start(now);
      bassOsc.stop(now + beatSec * 2.3);
    }

    // Melodic pluck note
    if (recipe.pluck || beatInBar === 2) {
      const note = chord[(this.step + barIdx) % chord.length] * 2;
      const pluckOsc = this.ctx.createOscillator();
      const pluckEnv = this.ctx.createGain();
      pluckOsc.type = 'triangle';
      pluckOsc.frequency.value = note;
      pluckEnv.gain.setValueAtTime(0.001, now);
      pluckEnv.gain.linearRampToValueAtTime(0.075, now + 0.015);
      pluckEnv.gain.exponentialRampToValueAtTime(0.001, now + beatSec * 0.75);
      pluckOsc.connect(pluckEnv);
      pluckEnv.connect(filter);
      pluckOsc.start(now);
      pluckOsc.stop(now + beatSec * 0.8);
    }

    // Subtle soft kick on beats 0 & 2
    if (beatInBar === 0 || beatInBar === 2) {
      const kick = this.ctx.createOscillator();
      const kickEnv = this.ctx.createGain();
      kick.frequency.setValueAtTime(118, now);
      kick.frequency.exponentialRampToValueAtTime(42, now + 0.11);
      kickEnv.gain.setValueAtTime(0.24, now);
      kickEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      kick.connect(kickEnv);
      kickEnv.connect(this.musicGain);
      kick.start(now);
      kick.stop(now + 0.16);
    }

    this.step += 1;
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
    }
  }
}
