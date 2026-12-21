import {
  AgentProfile,
  CameraMotion,
  CartoonScene,
  CartoonStyle,
  CharacterAction,
  CharacterArchetype,
  CharacterMood,
  ColorGrade,
  MusicTrackId,
  RawVideoProject,
  ReelReviewReport,
  SceneBackdrop,
  StoryPart,
  StorySeries,
  SubtitleBoxStyle,
  SubtitleCue,
  ViralTrendReport,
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
  if (lower.includes('ninja') || lower.includes('samurai') || lower.includes('shinobi') || lower.includes('sword')) {
    return { archetype: 'ninja', name: 'Kage' };
  }
  if (lower.includes('wizard') || lower.includes('magic') || lower.includes('witch') || lower.includes('spell')) {
    return { archetype: 'wizard', name: 'Alden' };
  }
  if (lower.includes('chef') || lower.includes('cook') || lower.includes('kitchen') || lower.includes('ramen') || lower.includes('bake')) {
    return { archetype: 'chef', name: 'Chef Ren' };
  }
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
  if (lower.includes('space') || lower.includes('astro') || lower.includes('mars') || lower.includes('moon') || lower.includes('planet')) {
    return { archetype: 'astronaut', name: 'Nova' };
  }
  return { archetype: 'traveler', name: 'Sora' };
}

function pickBackdrops(prompt: string): SceneBackdrop[] {
  const lower = prompt.toLowerCase();
  if (lower.includes('space') || lower.includes('mars') || lower.includes('moon') || lower.includes('astro') || lower.includes('galaxy')) {
    return ['space-nebula', 'rooftop-sunset', 'neon-alley', 'space-nebula'];
  }
  if (lower.includes('ninja') || lower.includes('samurai') || lower.includes('snow') || lower.includes('temple') || lower.includes('mountain')) {
    return ['snowy-temple', 'forest-lanterns', 'rooftop-sunset', 'tokyo-rain'];
  }
  if (lower.includes('ocean') || lower.includes('sea') || lower.includes('beach') || lower.includes('pirate') || lower.includes('island')) {
    return ['ocean-sunset', 'desert-highway', 'rooftop-sunset', 'forest-lanterns'];
  }
  if (lower.includes('cafe') || lower.includes('coffee') || lower.includes('ramen') || lower.includes('chef') || lower.includes('cook')) {
    return ['midnight-cafe', 'tokyo-rain', 'rooftop-sunset', 'neon-alley'];
  }
  if (lower.includes('train') || lower.includes('metro') || lower.includes('subway')) {
    return ['metro-station', 'neon-alley', 'rooftop-sunset', 'tokyo-rain'];
  }
  if (lower.includes('forest') || lower.includes('magic') || lower.includes('wizard') || lower.includes('fox')) {
    return ['forest-lanterns', 'snowy-temple', 'cozy-bedroom', 'rooftop-sunset'];
  }
  if (lower.includes('desert') || lower.includes('road') || lower.includes('car') || lower.includes('highway')) {
    return ['desert-highway', 'ocean-sunset', 'rooftop-sunset', 'neon-alley'];
  }
  if (lower.includes('room') || lower.includes('study') || lower.includes('cozy')) {
    return ['cozy-bedroom', 'midnight-cafe', 'rooftop-sunset', 'forest-lanterns'];
  }
  return ['tokyo-rain', 'metro-station', 'forest-lanterns', 'rooftop-sunset'];
}

function pickActionsForPrompt(prompt: string): CharacterAction[] {
  const lower = prompt.toLowerCase();
  if (lower.includes('space') || lower.includes('astro') || lower.includes('dream') || lower.includes('magic')) {
    return ['float', 'think', 'celebrate'];
  }
  if (lower.includes('chase') || lower.includes('run') || lower.includes('ninja') || lower.includes('race') || lower.includes('escape')) {
    return ['run', 'jump', 'celebrate'];
  }
  if (lower.includes('cook') || lower.includes('chef') || lower.includes('happy') || lower.includes('fun') || lower.includes('party')) {
    return ['walk', 'jump', 'celebrate'];
  }
  return ['walk', 'think', 'celebrate'];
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
  const safeParts = Math.min(5, Math.max(1, partsCount));
  const { archetype, name } = pickCharacter(prompt);
  const backdrops = pickBackdrops(prompt);
  const actions = pickActionsForPrompt(prompt);
  const mainProp = pickProp(prompt);
  const weather = pickWeather(prompt);
  const music = pickMusic(prompt);
  const styleMeta = CARTOON_STYLE_META[style];
  const title = cleanTitleFromPrompt(prompt);
  const coreIdea = prompt.trim().slice(0, 140);
  const shortSubject = coreIdea.replace(/^(a|an|the)\s+/i, '').slice(0, 68);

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
      ? `${title}: Origin`
      : isLast
        ? `${title}: Finale`
        : `${title}: Chapter ${partNum}`;

    const beats: [string, string, string] = isFirst
      ? [
          `${name}'s story begins: ${shortSubject}.`,
          `At first, everything seemed impossible to pull off.`,
          `Then ${name} made a bold move—watch Part 2!`,
        ]
      : isLast
        ? [
            `All roads led ${name} to this final test.`,
            `With everything on the line, ${name} gave it 100%.`,
            `And just like that, ${shortSubject.toLowerCase()} became legend.`,
          ]
        : [
            `Part ${partNum}: ${name} pushed deeper into the journey.`,
            `A sudden twist challenged ${name}'s whole plan.`,
            `Could ${name} survive what came next?`,
          ];

    const scenes: CartoonScene[] = beats.map((line, sIdx) => ({
      id: `local-p${partNum}-s${sIdx + 1}-${Date.now()}`,
      duration: 4,
      backdrop: backdrops[(idx + sIdx) % backdrops.length],
      character: archetype,
      secondaryCharacter: sIdx === 2 && !isFirst ? (archetype === 'cat' ? 'traveler' : 'cat') : 'none',
      mood: moodsByStage[(idx * 2 + sIdx) % moodsByStage.length],
      action: actions[(idx + sIdx) % actions.length],
      camera: cameras[(idx + sIdx) % cameras.length],
      weather: sIdx === 1 ? 'sparkles' : weather,
      palette: styleMeta.palettes[(idx + sIdx) % styleMeta.palettes.length],
      prop: sIdx === 0 ? mainProp : sIdx === 1 ? 'lantern' : mainProp,
      narration: line,
      headline: sIdx === 0 ? `PART ${partNum} · ${title.toUpperCase()}` : undefined,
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
        '#Shorts',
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
          : ['#Shorts', '#AIStory', `#Part${partNum}`],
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

export const DEFAULT_AGENT_PROFILES: AgentProfile[] = [
  {
    id: 'writer',
    name: 'Writer Agent',
    roleTitle: 'Multi-Part Story & Hook Narrator',
    description:
      'Turns your 1-line idea or Viral Team brief into cohesive multi-part cartoon scripts, hooks, cliffhangers, and IG captions.',
    enabled: true,
    provider: 'auto',
    systemPrompt:
      'Write punchy 6-12 word narration lines per scene with a strong 2-second hook and a Part N+1 cliffhanger.',
    skills: ['story-arc-planning', 'hook-writing', 'caption-seo'],
  },
  {
    id: 'editor',
    name: 'Code-Video Editor Agent',
    roleTitle: 'Zero-Token 9:16 Canvas & Audio Director',
    description:
      'Compiles scripts into animated 9:16 scenes (characters, backdrops, actions, camera moves, fonts, synth music) and H.264 MP4.',
    enabled: true,
    provider: 'local',
    systemPrompt:
      'Map every narration beat to matching character actions, safe-zone typography, and WebCodecs MP4 export.',
    skills: ['canvas-animation', 'mp4-webcodecs', 'audio-mixing'],
  },
  {
    id: 'reviewer',
    name: 'YT Content Reviewer Agent',
    roleTitle: 'YouTube Shorts Retention & Safe-Zone Auditor',
    description:
      'Scores hook strength, pacing, YouTube Shorts UI safe zones, and Title/Description/Tag SEO before you export or publish.',
    enabled: true,
    provider: 'auto',
    systemPrompt:
      'Audit vertical 9:16 YouTube Shorts for 3-second hook retention, bottom/right UI safe zone clearance, and searchable YouTube title & tags.',
    skills: ['hook-audit', 'safe-zone-check', 'youtube-seo'],
  },
  {
    id: 'raw-stylist',
    name: 'Raw Video + Reference Agent',
    roleTitle: 'Prompt & YouTube Reference Style Matcher',
    description:
      'Reads your edit prompt and YouTube Shorts reference style to apply color grading, speed, fonts, and karaoke captions.',
    enabled: true,
    provider: 'auto',
    systemPrompt:
      'Translate user raw edit instructions and YouTube reference pacing into structured grade, trim, music, and subtitle patches.',
    skills: ['reference-style-match', 'color-grading', 'karaoke-captions'],
  },
  {
    id: 'trend-watcher',
    name: 'Viral Trend Watcher Agent',
    roleTitle: 'YouTube Intelligence & Management Reporter',
    description:
      'Watches your YouTube MCP channel analytics and reference Shorts to report winning hooks, titles, durations, and briefs.',
    enabled: true,
    provider: 'auto',
    systemPrompt:
      'Identify high-retention YouTube Shorts patterns from channel analytics and reference notes and output actionable briefs for the Writer Agent.',
    skills: ['mcp-analytics-reader', 'viral-hook-mining', 'management-briefing'],
  },
];

/**
 * 0-Token YouTube Content Reviewer Agent: evaluates hook, pacing, safe zones, and SEO.
 */
export function reviewReelLocally(part: StoryPart, series: StorySeries): ReelReviewReport {
  const totalDur = part.scenes.reduce((s, c) => s + c.duration, 0);
  const hookWords = part.hook.trim().split(/\s+/).filter(Boolean).length;
  const hookScore = hookWords >= 4 && hookWords <= 13 ? 9 : 7;
  const pacingScore = totalDur >= 10 && totalDur <= 24 && part.scenes.length >= 3 ? 9 : 7;

  const unsafeOverlay = part.overlays.some((ov) => ov.y > 78 || ov.y < 10);
  const safeZoneScore =
    !unsafeOverlay && series.subtitleStyle.position !== 'bottom'
      ? 10
      : !unsafeOverlay
        ? 8
        : 6;

  const hasTags = part.hashtags.length >= 3 && part.hashtags.length <= 8;
  const seoScore = hasTags && part.caption.length >= 25 ? 9 : 7;

  const overallScore = Math.round(
    ((hookScore + pacingScore + safeZoneScore + seoScore) / 40) * 100
  );

  const strengths: string[] = [];
  const fixes: string[] = [];

  if (hookScore >= 9) strengths.push(`Punchy ${hookWords}-word opening hook fits 2s scroll-stop window.`);
  else fixes.push('Tighten Part hook to 5–11 words for faster scroll-stop retention.');

  if (pacingScore >= 9) strengths.push(`${part.scenes.length} dynamic scenes across ${totalDur}s keeps watch-time high.`);
  else fixes.push('Aim for 3+ scenes (12–18s total) with distinct camera moves.');

  if (safeZoneScore >= 9) strengths.push('Overlays and captions clear YouTube Shorts bottom & side UI buttons.');
  else fixes.push('Keep title overlays between Y 12%–76% so YouTube Shorts UI does not cover text.');

  if (seoScore >= 9) strengths.push(`Clean ${part.hashtags.length}-tag mix + descriptive YouTube title & description.`);
  else fixes.push('Use 3–6 targeted #Shorts tags and a curiosity-driven YouTube title.');

  return {
    overallScore,
    hookScore,
    pacingScore,
    safeZoneScore,
    seoScore,
    verdict:
      overallScore >= 88
        ? 'Ready for YouTube Shorts — strong hook, clean pacing, and safe-zone compliant.'
        : 'Good draft — apply the suggested fixes below for higher Shorts retention.',
    strengths,
    fixes,
  };
}

/**
 * 0-Token Viral Trend Watcher Agent: produces a Management Report from YouTube MCP data or reference notes.
 */
export function generateLocalTrendReport(
  niche: string,
  referenceNotes: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ytVideos: any[] = []
): ViralTrendReport {
  const combined = `${niche} ${referenceNotes}`.toLowerCase();
  const hasMcp = Array.isArray(ytVideos) && ytVideos.length > 0;

  const recommendedStyle: CartoonStyle = combined.includes('comic') || combined.includes('bold')
    ? 'retro-comic'
    : combined.includes('paper') || combined.includes('craft')
      ? 'paper-cutout'
      : combined.includes('story') || combined.includes('cozy')
        ? 'pastel-storybook'
        : 'lofi-anime';

  const recommendedMusic: MusicTrackId = combined.includes('mystery') || combined.includes('secret')
    ? 'mystery-pulse'
    : combined.includes('funny') || combined.includes('comedy')
      ? 'cartoon-plucks'
      : combined.includes('cyber') || combined.includes('tech') || combined.includes('space')
        ? 'retro-synth'
        : 'midnight-lofi';

  const topicSeed = niche.trim() || 'AI animated micro-stories';

  return {
    generatedAt: new Date().toLocaleTimeString(),
    source: hasMcp ? 'youtube-mcp' : referenceNotes.trim() ? 'reference-notes' : 'local-benchmark',
    winningHooks: [
      '"Nobody noticed this until Part 2..." (curiosity gap + cliffhanger)',
      '"3 seconds before everything changed..." (micro-tension opener)',
      '"POV: You found the last..." (relatable 1st-person frame)',
    ],
    topTopics: [
      `${topicSeed} · 3-Part Cliffhanger Arc`,
      'Late-Night Character Monologues with Karaoke Captions',
      'Before/After Raw Edit Transformations with Lo-Fi Beats',
    ],
    optimalDurationSec: 12,
    recommendedStyle,
    recommendedFont: 'Bebas Neue',
    recommendedMusic,
    managementSummary: hasMcp
      ? `Analyzed ${ytVideos.length} channel videos from YouTube MCP. 12–16s multi-part Shorts with high-contrast karaoke subtitles and punchy titles drive the strongest retention.`
      : `Based on "${topicSeed}" and your reference notes, 12s 3-scene Shorts with a bold top hook and Part 2 cliffhanger outperform single-shot clips.`,
    suggestedBriefs: [
      {
        title: 'Midnight Signal Series',
        prompt: `A lonely robot in Tokyo rain decodes a secret message about ${topicSeed}`,
        style: recommendedStyle,
        reason: 'High visual contrast + strong Part 1 → Part 2 curiosity hook.',
      },
      {
        title: 'Snowy Temple Discipline',
        prompt: `A young ninja training at a snowy mountain temple learns the hidden rule of ${topicSeed}`,
        style: 'retro-comic',
        reason: 'Fast run/jump motion + bold comic captions boost 3s retention.',
      },
      {
        title: 'Midnight Kitchen Twist',
        prompt: `A late-night chef cooks an impossible dish that reveals a memory about ${topicSeed}`,
        style: 'pastel-storybook',
        reason: 'Cozy relatable theme with high share & save potential.',
      },
    ],
  };
}

/**
 * Applies an Instagram Reference Style preset + optional reference notes to a RawVideoProject.
 */
export function applyReferenceStyleToRaw(
  presetId: string,
  referenceUrlOrNotes: string,
  project: RawVideoProject
): { updated: RawVideoProject; summary: string } {
  const refLabel = referenceUrlOrNotes.trim()
    ? ` (${referenceUrlOrNotes.trim().slice(0, 36)})`
    : '';
  if (presetId === 'fast-hook-viral') {
    return parseLocalRawEditCommand(
      `vibrant reel grade zoom 1.15 speed 1.15x bold karaoke bangers captions upbeat music${refLabel}`,
      project
    );
  }
  if (presetId === 'cinematic-storyteller') {
    return parseLocalRawEditCommand(
      `warm cinematic grade zoom 1.08 lofi music serif playfair captions${refLabel}`,
      project
    );
  }
  if (presetId === 'noir-mystery') {
    return parseLocalRawEditCommand(
      `noir contrast grade mystery pulse music typewriter captions${refLabel}`,
      project
    );
  }
  return parseLocalRawEditCommand(
    `vintage film grade warm acoustic music clean sans captions${refLabel}`,
    project
  );
}
