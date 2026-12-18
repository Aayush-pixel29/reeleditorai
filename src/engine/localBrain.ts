import {
  CameraMotion,
  CartoonScene,
  CartoonStyle,
  CharacterArchetype,
  CharacterMood,
  ColorGrade,
  MusicTrackId,
  RawVideoProject,
  SceneBackdrop,
  StoryPart,
  StorySeries,
  SubtitleBoxStyle,
  SubtitleCue,
  WeatherEffect,
} from '../types/studio';
import {
  CARTOON_STYLE_META,
  COLOR_GRADE_PRESETS,
  DEFAULT_AUDIO_MIX,
  DEFAULT_COLOR_GRADE,
  DEFAULT_SUBTITLE_STYLE,
  FONT_OPTIONS,
} from '../data/presets';

function pickCharacter(prompt: string): { archetype: CharacterArchetype; name: string } {
  const lower = prompt.toLowerCase();
  if (lower.includes('robot') || lower.includes('bot') || lower.includes('android') || lower.includes('ai')) {
    return { archetype: 'robot', name: 'Unit-09' };
  }
  if (lower.includes('fox') || lower.includes('wolf') || lower.includes('forest')) {
    return { archetype: 'fox', name: 'Kitsune' };
  }
  if (lower.includes('detective') || lower.includes('mystery') || lower.includes('crime') || lower.includes('case')) {
    return { archetype: 'detective', name: 'Inspector Cole' };
  }
  if (lower.includes('cat') || lower.includes('kitten') || lower.includes('stray')) {
    return { archetype: 'cat', name: 'Mochi' };
  }
  if (lower.includes('space') || lower.includes('astro') || lower.includes('mars') || lower.includes('moon')) {
    return { archetype: 'astronaut', name: 'Nova' };
  }
  return { archetype: 'traveler', name: 'Sora' };
}

function pickBackdrops(prompt: string): SceneBackdrop[] {
  const lower = prompt.toLowerCase();
  if (lower.includes('cafe') || lower.includes('coffee') || lower.includes('ramen')) {
    return ['midnight-cafe', 'tokyo-rain', 'rooftop-sunset', 'neon-alley'];
  }
  if (lower.includes('train') || lower.includes('metro') || lower.includes('subway')) {
    return ['metro-station', 'neon-alley', 'rooftop-sunset', 'tokyo-rain'];
  }
  if (lower.includes('forest') || lower.includes('magic') || lower.includes('nature') || lower.includes('fox')) {
    return ['forest-lanterns', 'rooftop-sunset', 'cozy-bedroom', 'desert-highway'];
  }
  if (lower.includes('desert') || lower.includes('road') || lower.includes('car') || lower.includes('highway')) {
    return ['desert-highway', 'rooftop-sunset', 'neon-alley', 'metro-station'];
  }
  if (lower.includes('room') || lower.includes('study') || lower.includes('cozy')) {
    return ['cozy-bedroom', 'midnight-cafe', 'rooftop-sunset', 'forest-lanterns'];
  }
  return ['tokyo-rain', 'metro-station', 'forest-lanterns', 'rooftop-sunset'];
}

function pickProp(prompt: string): CartoonScene['prop'] {
  const lower = prompt.toLowerCase();
  if (lower.includes('vinyl') || lower.includes('music') || lower.includes('song')) return 'vinyl';
  if (lower.includes('ramen') || lower.includes('noodle') || lower.includes('food') || lower.includes('tea')) return 'ramen';
  if (lower.includes('key') || lower.includes('lock') || lower.includes('door')) return 'key';
  if (lower.includes('letter') || lower.includes('note') || lower.includes('diary')) return 'letter';
  if (lower.includes('umbrella') || lower.includes('rain')) return 'umbrella';
  if (lower.includes('compass') || lower.includes('map') || lower.includes('journey')) return 'compass';
  return 'lantern';
}

function pickWeather(prompt: string): WeatherEffect {
  const lower = prompt.toLowerCase();
  if (lower.includes('rain') || lower.includes('storm') || lower.includes('tokyo')) return 'rain';
  if (lower.includes('snow') || lower.includes('winter')) return 'snow';
  if (lower.includes('action') || lower.includes('chase') || lower.includes('fast')) return 'speedlines';
  if (lower.includes('magic') || lower.includes('dream') || lower.includes('star')) return 'sparkles';
  return 'fireflies';
}

function pickMusic(prompt: string): MusicTrackId {
  const lower = prompt.toLowerCase();
  if (lower.includes('mystery') || lower.includes('detective') || lower.includes('secret')) return 'mystery-pulse';
  if (lower.includes('fun') || lower.includes('comedy') || lower.includes('funny') || lower.includes('cartoon')) return 'cartoon-plucks';
  if (lower.includes('cyber') || lower.includes('neon') || lower.includes('space') || lower.includes('robot')) return 'retro-synth';
  if (lower.includes('cozy') || lower.includes('calm') || lower.includes('forest')) return 'warm-acoustic';
  if (lower.includes('upbeat') || lower.includes('happy') || lower.includes('travel')) return 'indie-upbeat';
  return 'midnight-lofi';
}

function cleanTitleFromPrompt(prompt: string): string {
  const cleaned = prompt.replace(/[^\w\s'-]/g, '').trim();
  const words = cleaned.split(/\s+/).slice(0, 5);
  if (words.length === 0) return 'Midnight Chronicle';
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/**
 * 0-Token Offline Procedural Story Series Generator.
 * Ensures the app never goes dead even with zero API tokens or offline mode.
 */
export function generateLocalStorySeries(
  prompt: string,
  partsCount: number,
  style: CartoonStyle
): StorySeries {
  const safeParts = Math.min(5, Math.max(2, partsCount));
  const { archetype, name } = pickCharacter(prompt);
  const backdrops = pickBackdrops(prompt);
  const mainProp = pickProp(prompt);
  const weather = pickWeather(prompt);
  const music = pickMusic(prompt);
  const styleMeta = CARTOON_STYLE_META[style];
  const title = cleanTitleFromPrompt(prompt);
  const coreIdea = prompt.trim().slice(0, 140);

  const cameras: CameraMotion[] = [
    'zoom-in',
    'pan-right',
    'dramatic-push',
    'gentle-float',
    'pan-left',
    'zoom-out',
  ];

  const moodsByStage: CharacterMood[] = [
    'curious',
    'surprised',
    'determined',
    'mysterious',
    'happy',
    'calm',
  ];

  const parts: StoryPart[] = Array.from({ length: safeParts }, (_, idx) => {
    const partNum = idx + 1;
    const isFirst = partNum === 1;
    const isLast = partNum === safeParts;

    const partTitle = isFirst
      ? 'The Unexpected Signal'
      : isLast
        ? 'The Final Turn'
        : `Chapter ${partNum}: Deeper Clue`;

    const beats: [string, string, string] = isFirst
      ? [
          `${name} never expected tonight to change everything.`,
          `Right in the middle of ${coreIdea.toLowerCase()}, a quiet clue appeared.`,
          `Nobody else noticed—except ${name}. Wait for Part 2.`,
        ]
      : isLast
        ? [
            `Every clue from Part 1 finally clicked into place.`,
            `${name} stepped forward and unlocked the hidden meaning.`,
            `Some stories end with noise—this one ended with light.`,
          ]
        : [
            `Picking up right where Part ${partNum - 1} stopped.`,
            `${name} followed the trail deeper past the midnight skyline.`,
            `Then a familiar shadow stepped out of the mist.`,
          ];

    const scenes: CartoonScene[] = beats.map((line, sIdx) => ({
      id: `local-p${partNum}-s${sIdx + 1}-${Date.now()}`,
      duration: 4,
      backdrop: backdrops[(idx + sIdx) % backdrops.length],
      character: archetype,
      secondaryCharacter: sIdx === 2 && !isFirst ? (archetype === 'cat' ? 'traveler' : 'cat') : 'none',
      mood: moodsByStage[(idx * 2 + sIdx) % moodsByStage.length],
      camera: cameras[(idx + sIdx) % cameras.length],
      weather: sIdx === 1 ? 'sparkles' : weather,
      palette: styleMeta.palettes[(idx + sIdx) % styleMeta.palettes.length],
      prop: sIdx === 0 ? mainProp : sIdx === 1 ? 'lantern' : mainProp,
      narration: line,
      headline: sIdx === 0 ? `PART ${partNum} · ${partTitle.toUpperCase()}` : undefined,
    }));

    const subtitles: SubtitleCue[] = scenes.map((sc, sIdx) => ({
      id: `local-sub-${partNum}-${sIdx}`,
      start: sIdx * 4 + 0.2,
      end: (sIdx + 1) * 4 - 0.2,
      text: sc.narration,
    }));

    return {
      id: `local-part-${partNum}-${Date.now()}`,
      partNumber: partNum,
      title: partTitle,
      hook: beats[0],
      cliffhanger: beats[2],
      caption: `Part ${partNum}/${safeParts} of "${title}" — ${beats[0]} Generated locally with 0 AI tokens.`,
      hashtags: [
        '#CartoonReels',
        '#AnimatedStory',
        `#Part${partNum}`,
        `#${style.replace('-', '')}`,
      ],
      scenes,
      subtitles,
      overlays: [
        {
          id: `local-ov-${partNum}`,
          text: `PART ${partNum} / ${safeParts}`,
          x: 50,
          y: 12,
          fontSize: 22,
          fontFamily: '"Bebas Neue", sans-serif',
          color: styleMeta.palettes[0][2],
          start: 0,
          end: 3.4,
          uppercase: true,
        },
      ],
    };
  });

  return {
    id: `series-local-${Date.now()}`,
    title,
    premise: coreIdea,
    style,
    characterName: name,
    characterArchetype: archetype,
    createdAt: new Date().toISOString().slice(0, 10),
    source: 'local-zero-token',
    tokensUsed: 0,
    parts,
    subtitleStyle: {
      ...DEFAULT_SUBTITLE_STYLE,
      accentColor: styleMeta.palettes[0][2],
    },
    colorGrade: { ...DEFAULT_COLOR_GRADE },
    audioMix: { ...DEFAULT_AUDIO_MIX, trackId: music },
  };
}

/**
 * Hydrates compact Gemini JSON output into a full editable StorySeries.
 */
export function hydrateAiStorySeries(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  plan: any,
  prompt: string,
  style: CartoonStyle,
  tokensUsed: number
): StorySeries {
  const styleMeta = CARTOON_STYLE_META[style];
  const rawParts = Array.isArray(plan?.parts) && plan.parts.length > 0 ? plan.parts : [];

  if (rawParts.length === 0) {
    return generateLocalStorySeries(prompt, 3, style);
  }

  const archetype: CharacterArchetype = plan.characterArchetype || 'robot';
  const parts: StoryPart[] = rawParts.map(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (p: any, pIdx: number) => {
      const partNum = Number(p.partNumber) || pIdx + 1;
      const rawScenes = Array.isArray(p.scenes) && p.scenes.length > 0 ? p.scenes : [];
      const scenes: CartoonScene[] = rawScenes.map(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (sc: any, sIdx: number) => ({
          id: `ai-p${partNum}-s${sIdx}-${Date.now()}`,
          duration: 4,
          backdrop: sc.backdrop || 'tokyo-rain',
          character: archetype,
          secondaryCharacter: 'none',
          mood: sc.mood || 'curious',
          camera: sc.camera || 'zoom-in',
          weather: sc.weather || 'fireflies',
          palette: styleMeta.palettes[(pIdx + sIdx) % styleMeta.palettes.length],
          prop: sc.prop || 'lantern',
          narration: sc.narration || p.hook || 'The journey begins.',
          headline: sIdx === 0 ? sc.headline || `PART ${partNum}` : sc.headline,
        })
      );

      const subtitles: SubtitleCue[] = scenes.map((sc, sIdx) => ({
        id: `ai-sub-${partNum}-${sIdx}-${Date.now()}`,
        start: sIdx * 4 + 0.2,
        end: (sIdx + 1) * 4 - 0.2,
        text: sc.narration,
      }));

      return {
        id: `ai-part-${partNum}-${Date.now()}`,
        partNumber: partNum,
        title: p.title || `Part ${partNum}`,
        hook: p.hook || scenes[0]?.narration || '',
        cliffhanger: p.cliffhanger || scenes[scenes.length - 1]?.narration || '',
        caption: p.caption || `Part ${partNum}: ${p.title || prompt}`,
        hashtags: Array.isArray(p.hashtags) && p.hashtags.length > 0
          ? p.hashtags
          : ['#CartoonReels', '#AIStory', `#Part${partNum}`],
        scenes,
        subtitles,
        overlays: [
          {
            id: `ai-ov-${partNum}-${Date.now()}`,
            text: `PART ${partNum} / ${rawParts.length}`,
            x: 50,
            y: 12,
            fontSize: 22,
            fontFamily: '"Bebas Neue", sans-serif',
            color: styleMeta.palettes[0][2],
            start: 0,
            end: 3.4,
            uppercase: true,
          },
        ],
      };
    }
  );

  return {
    id: `series-ai-${Date.now()}`,
    title: plan.title || cleanTitleFromPrompt(prompt),
    premise: prompt.trim(),
    style,
    characterName: plan.characterName || 'Hero',
    characterArchetype: archetype,
    createdAt: new Date().toISOString().slice(0, 10),
    source: 'ai-low-token',
    tokensUsed,
    parts,
    subtitleStyle: {
      ...DEFAULT_SUBTITLE_STYLE,
      accentColor: styleMeta.palettes[0][2],
    },
    colorGrade: { ...DEFAULT_COLOR_GRADE },
    audioMix: {
      ...DEFAULT_AUDIO_MIX,
      trackId: (plan.musicMood as MusicTrackId) || 'midnight-lofi',
    },
  };
}

/**
 * 0-Token Local Raw Video Edit Command Parser.
 * Parses prompts like: "trim first 2s, speed 1.25x, warm cinematic, yellow bold Bebas font, zoom 1.2, lofi beat"
 */
export function parseLocalRawEditCommand(
  instruction: string,
  project: RawVideoProject
): { updated: RawVideoProject; summary: string } {
  const lower = instruction.toLowerCase();
  const next: RawVideoProject = {
    ...project,
    colorGrade: { ...project.colorGrade },
    subtitleStyle: { ...project.subtitleStyle },
    audioMix: { ...project.audioMix },
    subtitles: [...project.subtitles],
    overlays: [...project.overlays],
    appliedCommands: [...project.appliedCommands],
  };

  const changes: string[] = [];

  // Trim start: "trim first 2s" / "cut first 3 seconds" / "start at 1.5s"
  const trimStartMatch = lower.match(/(?:trim|cut|skip)\s+(?:first\s+)?(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)/);
  if (trimStartMatch) {
    const val = Math.min(Math.max(0, Number(trimStartMatch[1])), Math.max(0, next.trimEnd - 1));
    next.trimStart = Number(val.toFixed(1));
    changes.push(`Trimmed start to ${next.trimStart}s`);
  }

  // Trim end: "trim last 2s" / "end at 8s"
  const trimLastMatch = lower.match(/(?:trim|cut)\s+last\s+(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)/);
  if (trimLastMatch) {
    const cutAmt = Number(trimLastMatch[1]);
    next.trimEnd = Number(Math.max(next.trimStart + 1, next.duration - cutAmt).toFixed(1));
    changes.push(`Trimmed end to ${next.trimEnd}s`);
  }
  const endAtMatch = lower.match(/end\s+at\s+(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)/);
  if (endAtMatch) {
    next.trimEnd = Number(
      Math.min(next.duration, Math.max(next.trimStart + 1, Number(endAtMatch[1]))).toFixed(1)
    );
    changes.push(`Set out-point to ${next.trimEnd}s`);
  }

  // Playback speed
  const speedMatch = lower.match(/(\d+(?:\.\d+)?)\s*x/) || lower.match(/speed\s+(\d+(?:\.\d+)?)/);
  if (speedMatch) {
    const rate = Math.min(2.0, Math.max(0.5, Number(speedMatch[1])));
    next.playbackRate = Number(rate.toFixed(2));
    changes.push(`Speed set to ${next.playbackRate}x`);
  } else if (lower.includes('slow mo') || lower.includes('slow motion') || lower.includes('slower')) {
    next.playbackRate = 0.75;
    changes.push('Enabled slow motion (0.75x)');
  } else if (lower.includes('fast') || lower.includes('speed up')) {
    next.playbackRate = 1.35;
    changes.push('Sped up clip (1.35x)');
  }

  // Zoom
  const zoomMatch = lower.match(/zoom\s+(\d+(?:\.\d+)?)/);
  if (zoomMatch) {
    next.colorGrade.zoom = Math.min(1.5, Math.max(1.0, Number(zoomMatch[1])));
    changes.push(`Zoomed canvas to ${next.colorGrade.zoom}x`);
  } else if (lower.includes('zoom')) {
    next.colorGrade.zoom = 1.18;
    changes.push('Applied subtle 1.18x punch-in zoom');
  }

  // Color grade presets
  let presetKey: ColorGrade['preset'] | null = null;
  if (lower.includes('noir') || lower.includes('black and white') || lower.includes('b&w')) {
    presetKey = 'noir-contrast';
  } else if (lower.includes('vintage') || lower.includes('retro') || lower.includes('35mm') || lower.includes('film')) {
    presetKey = 'vintage-film';
  } else if (lower.includes('vibrant') || lower.includes('pop') || lower.includes('bright')) {
    presetKey = 'vibrant-reel';
  } else if (lower.includes('cool') || lower.includes('blue') || lower.includes('midnight') || lower.includes('moody')) {
    presetKey = 'cool-midnight';
  } else if (lower.includes('warm') || lower.includes('cinematic') || lower.includes('golden')) {
    presetKey = 'cinematic-warm';
  }

  if (presetKey) {
    next.colorGrade = {
      ...next.colorGrade,
      preset: presetKey,
      ...COLOR_GRADE_PRESETS[presetKey].values,
    };
    changes.push(`Applied ${COLOR_GRADE_PRESETS[presetKey].label} grade`);
  }

  // Fonts
  for (const font of FONT_OPTIONS) {
    if (lower.includes(font.label.toLowerCase()) || lower.includes(font.id)) {
      next.subtitleStyle.fontFamily = font.family;
      changes.push(`Switched font to ${font.label}`);
      break;
    }
  }
  if (lower.includes('comic')) {
    next.subtitleStyle.fontFamily = '"Bangers", cursive';
    changes.push('Switched font to Bangers');
  } else if (lower.includes('handwritten') || lower.includes('marker')) {
    next.subtitleStyle.fontFamily = '"Permanent Marker", cursive';
    changes.push('Switched font to Permanent Marker');
  } else if (lower.includes('serif') || lower.includes('luxury')) {
    next.subtitleStyle.fontFamily = '"Playfair Display", serif';
    changes.push('Switched font to Playfair Display');
  }

  // Subtitle color & box style
  if (lower.includes('yellow') || lower.includes('gold') || lower.includes('amber')) {
    next.subtitleStyle.accentColor = '#FACC15';
    next.subtitleStyle.color = '#FEF08A';
    changes.push('Updated subtitle palette to yellow/gold');
  } else if (lower.includes('white')) {
    next.subtitleStyle.color = '#FFFFFF';
    changes.push('Updated subtitle text to crisp white');
  }

  if (lower.includes('karaoke') || lower.includes('highlight')) {
    next.subtitleStyle.boxStyle = 'highlight-word';
    next.subtitleStyle.animation = 'karaoke';
    changes.push('Enabled word-by-word karaoke highlight');
  } else if (lower.includes('box') || lower.includes('caption bar')) {
    next.subtitleStyle.boxStyle = 'solid-box';
    changes.push('Enabled boxed caption background');
  } else if (lower.includes('bold') || lower.includes('outline')) {
    next.subtitleStyle.boxStyle = 'outline-bold';
    next.subtitleStyle.uppercase = true;
    changes.push('Applied bold uppercase outline captions');
  }

  // Background Music
  if (lower.includes('lofi') || lower.includes('chill')) {
    next.audioMix.trackId = 'midnight-lofi';
    changes.push('Set music to Midnight Lofi Keys');
  } else if (lower.includes('upbeat') || lower.includes('pop') || lower.includes('energetic')) {
    next.audioMix.trackId = 'indie-upbeat';
    changes.push('Set music to Upbeat Indie Groove');
  } else if (lower.includes('mystery') || lower.includes('suspense') || lower.includes('dark beat')) {
    next.audioMix.trackId = 'mystery-pulse';
    changes.push('Set music to Mystery Bass Pulse');
  } else if (lower.includes('acoustic') || lower.includes('warm music')) {
    next.audioMix.trackId = 'warm-acoustic';
    changes.push('Set music to Warm Acoustic Arpeggio');
  } else if (lower.includes('synth') || lower.includes('cyber')) {
    next.audioMix.trackId = 'retro-synth';
    changes.push('Set music to Sunset Synth Drive');
  } else if (lower.includes('mute music') || lower.includes('no music')) {
    next.audioMix.trackId = 'none';
    changes.push('Muted background music');
  }

  // Quoted headline overlay: e.g. add text "Day 1 in Tokyo"
  const quoteMatch = instruction.match(/["']([^"']{2,45})["']/);
  if (quoteMatch) {
    const txt = quoteMatch[1];
    next.overlays = [
      ...next.overlays,
      {
        id: `ov-cmd-${Date.now()}`,
        text: txt,
        x: 50,
        y: 20,
        fontSize: 28,
        fontFamily: next.subtitleStyle.fontFamily,
        color: '#FFFFFF',
        start: next.trimStart,
        end: Math.min(next.trimEnd, next.trimStart + 4),
        uppercase: true,
      },
    ];
    changes.push(`Added title overlay "${txt}"`);
  }

  const summary =
    changes.length > 0
      ? changes.join(' · ')
      : 'Applied clean cinematic polish & centered bold captions (0 tokens)';

  if (changes.length === 0) {
    next.colorGrade = { ...next.colorGrade, preset: 'vibrant-reel', ...COLOR_GRADE_PRESETS['vibrant-reel'].values };
    next.subtitleStyle.boxStyle = 'highlight-word';
  }

  next.appliedCommands = [summary, ...next.appliedCommands].slice(0, 6);
  return { updated: next, summary };
}

/**
 * Applies a structured AI edit patch from `/api/ai/edit-raw` to the RawVideoProject.
 */
export function applyAiRawEditPatch(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  patch: any,
  project: RawVideoProject
): { updated: RawVideoProject; summary: string } {
  const next: RawVideoProject = {
    ...project,
    colorGrade: { ...project.colorGrade },
    subtitleStyle: { ...project.subtitleStyle },
    audioMix: { ...project.audioMix },
    subtitles: [...project.subtitles],
    overlays: [...project.overlays],
    appliedCommands: [...project.appliedCommands],
  };

  if (typeof patch.trimStart === 'number' && patch.trimStart >= 0 && patch.trimStart < next.duration - 1) {
    next.trimStart = Number(patch.trimStart.toFixed(1));
  }
  if (typeof patch.trimEnd === 'number' && patch.trimEnd > next.trimStart + 1 && patch.trimEnd <= next.duration) {
    next.trimEnd = Number(patch.trimEnd.toFixed(1));
  }
  if (typeof patch.playbackRate === 'number' && patch.playbackRate >= 0.5 && patch.playbackRate <= 2.0) {
    next.playbackRate = Number(patch.playbackRate.toFixed(2));
  }
  if (patch.gradePreset && patch.gradePreset in COLOR_GRADE_PRESETS) {
    const preset = patch.gradePreset as ColorGrade['preset'];
    next.colorGrade = {
      ...next.colorGrade,
      preset,
      ...COLOR_GRADE_PRESETS[preset].values,
    };
  }
  if (typeof patch.zoom === 'number' && patch.zoom >= 1.0 && patch.zoom <= 1.6) {
    next.colorGrade.zoom = Number(patch.zoom.toFixed(2));
  }
  if (typeof patch.fontFamily === 'string' && patch.fontFamily.trim()) {
    const matched = FONT_OPTIONS.find((f) =>
      f.label.toLowerCase().includes(patch.fontFamily.toLowerCase())
    );
    if (matched) next.subtitleStyle.fontFamily = matched.family;
  }
  if (typeof patch.subtitleColor === 'string' && patch.subtitleColor.startsWith('#')) {
    next.subtitleStyle.color = patch.subtitleColor;
  }
  if (patch.subtitleBoxStyle) {
    next.subtitleStyle.boxStyle = patch.subtitleBoxStyle as SubtitleBoxStyle;
  }
  if (patch.musicTrackId) {
    next.audioMix.trackId = patch.musicTrackId as MusicTrackId;
  }
  if (typeof patch.overlayHeadline === 'string' && patch.overlayHeadline.trim()) {
    next.overlays = [
      ...next.overlays,
      {
        id: `ai-ov-${Date.now()}`,
        text: patch.overlayHeadline.trim(),
        x: 50,
        y: 18,
        fontSize: 28,
        fontFamily: next.subtitleStyle.fontFamily,
        color: '#FBBF24',
        start: next.trimStart,
        end: Math.min(next.trimEnd, next.trimStart + 4),
        uppercase: true,
      },
    ];
  }
  if (Array.isArray(patch.subtitles) && patch.subtitles.length > 0) {
    next.subtitles = patch.subtitles.map(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (c: any, i: number) => ({
        id: `ai-raw-sub-${i}-${Date.now()}`,
        start: Math.max(0, Number(c.start) || i * 3),
        end: Math.min(next.duration, Number(c.end) || (i + 1) * 3),
        text: String(c.text || '').trim(),
      })
    );
  }

  const summary = String(patch.summary || 'Applied AI edit directive');
  next.appliedCommands = [summary, ...next.appliedCommands].slice(0, 6);
  return { updated: next, summary };
}

function formatSrtTime(sec: number): string {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSrtContent(subtitles: SubtitleCue[]): string {
  return subtitles
    .map((cue, idx) => `${idx + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.text}\n`)
    .join('\n');
}
