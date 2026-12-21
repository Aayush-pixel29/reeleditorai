import React, { useRef, useState } from 'react';
import {
  Type,
  Sliders,
  Music,
  Plus,
  Trash2,
  Upload,
  FileText,
} from 'lucide-react';
import {
  AudioMix,
  CameraMotion,
  CartoonScene,
  CartoonStyle,
  CharacterAction,
  CharacterArchetype,
  CharacterMood,
  ColorGrade,
  SceneBackdrop,
  SubtitleAnimation,
  SubtitleBoxStyle,
  SubtitleCue,
  SubtitlePosition,
  SubtitleStyle,
  TextOverlay,
  WeatherEffect,
} from '../types/studio';
import {
  CARTOON_STYLE_META,
  COLOR_GRADE_PRESETS,
  FONT_OPTIONS,
  MUSIC_TRACKS,
} from '../data/presets';
import { generateSrtContent } from '../engine/localBrain';

interface StudioInspectorProps {
  mode: 'story' | 'raw';
  subtitles: SubtitleCue[];
  overlays: TextOverlay[];
  subtitleStyle: SubtitleStyle;
  colorGrade: ColorGrade;
  audioMix: AudioMix;
  selectedSubtitleId: string | null;
  onSelectSubtitle: (id: string) => void;
  onUpdateSubtitles: (next: SubtitleCue[]) => void;
  onUpdateOverlays: (next: TextOverlay[]) => void;
  onUpdateSubtitleStyle: (patch: Partial<SubtitleStyle>) => void;
  onUpdateColorGrade: (patch: Partial<ColorGrade>) => void;
  onUpdateAudioMix: (patch: Partial<AudioMix>) => void;
  // Story scene editing
  cartoonStyle?: CartoonStyle;
  onChangeCartoonStyle?: (style: CartoonStyle) => void;
  activeScene?: CartoonScene;
  activeSceneIndex?: number;
  onUpdateActiveScene?: (patch: Partial<CartoonScene>) => void;
  totalDuration: number;
}

const COLOR_SWATCHES = ['#FFFFFF', '#FEF08A', '#F59E0B', '#38BDF8', '#FB7185', '#4ADE80'];

export const StudioInspector: React.FC<StudioInspectorProps> = ({
  mode,
  subtitles,
  overlays,
  subtitleStyle,
  colorGrade,
  audioMix,
  selectedSubtitleId,
  onSelectSubtitle,
  onUpdateSubtitles,
  onUpdateOverlays,
  onUpdateSubtitleStyle,
  onUpdateColorGrade,
  onUpdateAudioMix,
  cartoonStyle,
  onChangeCartoonStyle,
  activeScene,
  activeSceneIndex = 0,
  onUpdateActiveScene,
  totalDuration,
}) => {
  const [tab, setTab] = useState<'text' | 'visual' | 'music'>('text');
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const handleAddSubtitle = () => {
    const lastEnd = subtitles.length > 0 ? subtitles[subtitles.length - 1].end : 0;
    const start = Number(Math.min(Math.max(0, totalDuration - 2), lastEnd + 0.1).toFixed(1));
    const end = Number(Math.min(totalDuration, start + 2.5).toFixed(1));
    const newCue: SubtitleCue = {
      id: `cue-${Date.now()}`,
      start,
      end,
      text: 'New subtitle line here',
    };
    onUpdateSubtitles([...subtitles, newCue]);
    onSelectSubtitle(newCue.id);
  };

  const handleAddOverlay = () => {
    const newOv: TextOverlay = {
      id: `ov-${Date.now()}`,
      text: 'NEW TITLE',
      x: 50,
      y: 16,
      fontSize: 26,
      fontFamily: subtitleStyle.fontFamily,
      color: '#FBBF24',
      start: 0,
      end: Math.min(totalDuration, 4),
      uppercase: true,
    };
    onUpdateOverlays([...overlays, newOv]);
  };

  const handleDownloadSrt = () => {
    const srt = generateSrtContent(subtitles);
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cutcraft-subtitles-${Date.now()}.srt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const handleUploadAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    onUpdateAudioMix({
      trackId: 'custom',
      customAudioName: file.name,
      customAudioUrl: url,
    });
  };

  return (
    <aside className="w-full lg:w-[330px] xl:w-[356px] shrink-0 border-l border-slate-800/90 bg-[#10141D] flex flex-col h-full overflow-hidden">
      {/* Inspector Tab Switcher */}
      <div className="p-2.5 border-b border-slate-800/80 bg-[#0D1119] shrink-0">
        <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B0E14] border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('text')}
            className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'text' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Type className="w-3.5 h-3.5" /> Text & Fonts
          </button>
          <button
            type="button"
            onClick={() => setTab('visual')}
            className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'visual' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" /> Visuals
          </button>
          <button
            type="button"
            onClick={() => setTab('music')}
            className={`flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'music' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Music className="w-3.5 h-3.5" /> Music
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {tab === 'text' && (
          <>
            {/* Creator Font Picker */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-200">Video Font Library ({FONT_OPTIONS.length})</h3>
                <button
                  type="button"
                  onClick={() => onUpdateSubtitleStyle({ uppercase: !subtitleStyle.uppercase })}
                  className={`px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer ${
                    subtitleStyle.uppercase
                      ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                      : 'bg-[#0B0E14] border-slate-800 text-slate-400'
                  }`}
                >
                  AA Caps
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 max-h-[210px] overflow-y-auto pr-1">
                {FONT_OPTIONS.map((font) => {
                  const active = subtitleStyle.fontFamily === font.family;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => onUpdateSubtitleStyle({ fontFamily: font.family })}
                      className={`text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-500/15 border-amber-500 text-white'
                          : 'bg-[#0B0E14] border-slate-800/90 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div
                        className="text-sm leading-tight truncate"
                        style={{ fontFamily: font.family, fontWeight: font.weight }}
                      >
                        {font.label}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{font.vibe}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Caption Style & Animation */}
            <div className="pt-4 border-t border-slate-800/80 space-y-3">
              <h3 className="text-xs font-semibold text-slate-200">Caption Styling</h3>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Box Treatment</label>
                  <select
                    value={subtitleStyle.boxStyle}
                    onChange={(e) =>
                      onUpdateSubtitleStyle({ boxStyle: e.target.value as SubtitleBoxStyle })
                    }
                    className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2 py-1.5 text-xs text-slate-100"
                  >
                    <option value="highlight-word">Karaoke Highlight</option>
                    <option value="solid-box">Solid Caption Box</option>
                    <option value="outline-bold">Bold Stroke Outline</option>
                    <option value="shadow">Drop Shadow</option>
                    <option value="none">Clean Text</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Animation</label>
                  <select
                    value={subtitleStyle.animation}
                    onChange={(e) =>
                      onUpdateSubtitleStyle({ animation: e.target.value as SubtitleAnimation })
                    }
                    className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2 py-1.5 text-xs text-slate-100"
                  >
                    <option value="karaoke">Word Karaoke</option>
                    <option value="pop">Bounce Pop</option>
                    <option value="slide-up">Slide Up</option>
                    <option value="fade">Soft Fade</option>
                    <option value="typewriter">Typewriter</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Font Size</span>
                    <span className="font-mono-tabular text-slate-200">{subtitleStyle.fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={18}
                    max={52}
                    value={subtitleStyle.fontSize}
                    onChange={(e) => onUpdateSubtitleStyle({ fontSize: Number(e.target.value) })}
                    className="w-full accent-amber-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400 mb-1">Position</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(['top', 'center', 'bottom'] as SubtitlePosition[]).map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => onUpdateSubtitleStyle({ position: pos })}
                        className={`py-1 text-[11px] capitalize rounded border transition-colors cursor-pointer ${
                          subtitleStyle.position === pos
                            ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                            : 'bg-[#0B0E14] border-slate-800 text-slate-400'
                        }`}
                      >
                        {pos}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-[11px] text-slate-400 mb-1.5">Text Color</span>
                  <div className="flex items-center gap-1.5">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onUpdateSubtitleStyle({ color: hex })}
                        aria-label={`Set text color ${hex}`}
                        style={{ backgroundColor: hex }}
                        className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                          subtitleStyle.color === hex ? 'border-amber-400 scale-110' : 'border-slate-700'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400 mb-1.5">Highlight Accent</span>
                  <div className="flex items-center gap-1.5">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onUpdateSubtitleStyle({ accentColor: hex })}
                        aria-label={`Set highlight color ${hex}`}
                        style={{ backgroundColor: hex }}
                        className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                          subtitleStyle.accentColor === hex ? 'border-white scale-110' : 'border-slate-700'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Subtitles List Editor */}
            <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">Subtitles ({subtitles.length})</h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDownloadSrt}
                    className="flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-800 text-slate-300 hover:border-slate-600 cursor-pointer"
                  >
                    <FileText className="w-3 h-3" /> .SRT
                  </button>
                  <button
                    type="button"
                    onClick={handleAddSubtitle}
                    className="flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-slate-800 text-slate-100 hover:bg-slate-700 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Cue
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {subtitles.map((cue) => {
                  const selected = selectedSubtitleId === cue.id;
                  return (
                    <div
                      key={cue.id}
                      onClick={() => onSelectSubtitle(cue.id)}
                      className={`p-2.5 rounded-lg border transition-colors ${
                        selected
                          ? 'bg-[#151C2B] border-sky-500/80'
                          : 'bg-[#0B0E14] border-slate-800/90'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular text-slate-400">
                          <input
                            type="number"
                            step={0.1}
                            min={0}
                            max={totalDuration}
                            value={cue.start}
                            onChange={(e) =>
                              onUpdateSubtitles(
                                subtitles.map((c) =>
                                  c.id === cue.id ? { ...c, start: Number(e.target.value) } : c
                                )
                              )
                            }
                            className="w-12 bg-[#10141D] border border-slate-800 rounded px-1 py-0.5 text-slate-200"
                          />
                          <span>–</span>
                          <input
                            type="number"
                            step={0.1}
                            min={0}
                            max={totalDuration}
                            value={cue.end}
                            onChange={(e) =>
                              onUpdateSubtitles(
                                subtitles.map((c) =>
                                  c.id === cue.id ? { ...c, end: Number(e.target.value) } : c
                                )
                              )
                            }
                            className="w-12 bg-[#10141D] border border-slate-800 rounded px-1 py-0.5 text-slate-200"
                          />
                          <span>s</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateSubtitles(subtitles.filter((c) => c.id !== cue.id));
                          }}
                          className="text-slate-500 hover:text-red-400 cursor-pointer"
                          aria-label="Remove subtitle cue"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={cue.text}
                        onChange={(e) =>
                          onUpdateSubtitles(
                            subtitles.map((c) =>
                              c.id === cue.id ? { ...c, text: e.target.value } : c
                            )
                          )
                        }
                        className="w-full bg-[#10141D] border border-slate-800 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Floating Title Overlays */}
            <div className="pt-4 border-t border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">Text Overlays ({overlays.length})</h3>
                <button
                  type="button"
                  onClick={handleAddOverlay}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-slate-800 text-slate-100 hover:bg-slate-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> Add Title
                </button>
              </div>
              {overlays.map((ov) => (
                <div key={ov.id} className="p-2.5 rounded-lg bg-[#0B0E14] border border-slate-800 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={ov.text}
                      onChange={(e) =>
                        onUpdateOverlays(
                          overlays.map((item) =>
                            item.id === ov.id ? { ...item, text: e.target.value } : item
                          )
                        )
                      }
                      className="flex-1 bg-[#10141D] border border-slate-800 rounded px-2 py-1 text-xs text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => onUpdateOverlays(overlays.filter((item) => item.id !== ov.id))}
                      className="text-slate-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                    <label className="flex items-center justify-between gap-1">
                      <span>X ({ov.x}%)</span>
                      <input
                        type="range"
                        min={8}
                        max={92}
                        value={ov.x}
                        onChange={(e) =>
                          onUpdateOverlays(
                            overlays.map((item) =>
                              item.id === ov.id ? { ...item, x: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-20 accent-amber-500"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-1">
                      <span>Y ({ov.y}%)</span>
                      <input
                        type="range"
                        min={8}
                        max={92}
                        value={ov.y}
                        onChange={(e) =>
                          onUpdateOverlays(
                            overlays.map((item) =>
                              item.id === ov.id ? { ...item, y: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-20 accent-amber-500"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-1">
                      <span>Size ({ov.fontSize})</span>
                      <input
                        type="range"
                        min={16}
                        max={48}
                        value={ov.fontSize}
                        onChange={(e) =>
                          onUpdateOverlays(
                            overlays.map((item) =>
                              item.id === ov.id ? { ...item, fontSize: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-20 accent-amber-500"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-1">
                      <span>Color</span>
                      <input
                        type="color"
                        value={ov.color}
                        onChange={(e) =>
                          onUpdateOverlays(
                            overlays.map((item) =>
                              item.id === ov.id ? { ...item, color: e.target.value } : item
                            )
                          )
                        }
                        className="w-7 h-5 rounded bg-transparent border border-slate-700 cursor-pointer"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px] text-slate-400 pt-1">
                    <select
                      value={ov.fontFamily}
                      onChange={(e) =>
                        onUpdateOverlays(
                          overlays.map((item) =>
                            item.id === ov.id ? { ...item, fontFamily: e.target.value } : item
                          )
                        )
                      }
                      className="col-span-1 bg-[#10141D] border border-slate-800 rounded px-1.5 py-1 text-[10px] text-slate-200"
                    >
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.id} value={f.family}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step={0.2}
                      min={0}
                      value={ov.start}
                      onChange={(e) =>
                        onUpdateOverlays(
                          overlays.map((item) =>
                            item.id === ov.id ? { ...item, start: Math.max(0, Number(e.target.value)) } : item
                          )
                        )
                      }
                      title="Start time (s)"
                      className="bg-[#10141D] border border-slate-800 rounded px-1.5 py-1 text-[10px] text-slate-200 font-mono-tabular"
                    />
                    <input
                      type="number"
                      step={0.2}
                      min={0.2}
                      value={ov.end}
                      onChange={(e) =>
                        onUpdateOverlays(
                          overlays.map((item) =>
                            item.id === ov.id
                              ? { ...item, end: Math.max(item.start + 0.2, Number(e.target.value)) }
                              : item
                          )
                        )
                      }
                      title="End time (s)"
                      className="bg-[#10141D] border border-slate-800 rounded px-1.5 py-1 text-[10px] text-slate-200 font-mono-tabular"
                    />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'visual' && (
          <>
            {/* Procedural Cartoon Scene Controls (Story Mode) */}
            {mode === 'story' && activeScene && onUpdateActiveScene && (
              <div className="space-y-3 pb-4 border-b border-slate-800/80">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-200">
                    Scene {activeSceneIndex + 1} Visuals
                  </h3>
                  <span className="text-[11px] text-emerald-400">0 Tokens</span>
                </div>

                {cartoonStyle && onChangeCartoonStyle && (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Art Direction</label>
                    <select
                      value={cartoonStyle}
                      onChange={(e) => onChangeCartoonStyle(e.target.value as CartoonStyle)}
                      className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      {(Object.keys(CARTOON_STYLE_META) as CartoonStyle[]).map((k) => (
                        <option key={k} value={k}>
                          {CARTOON_STYLE_META[k].label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Backdrop</label>
                    <select
                      value={activeScene.backdrop}
                      onChange={(e) =>
                        onUpdateActiveScene({ backdrop: e.target.value as SceneBackdrop })
                      }
                      className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="tokyo-rain">Tokyo Rain</option>
                      <option value="midnight-cafe">Midnight Cafe</option>
                      <option value="metro-station">Metro Station</option>
                      <option value="rooftop-sunset">Rooftop Sunset</option>
                      <option value="forest-lanterns">Forest Lanterns</option>
                      <option value="neon-alley">Neon Alley</option>
                      <option value="cozy-bedroom">Cozy Bedroom</option>
                      <option value="desert-highway">Desert Highway</option>
                      <option value="space-nebula">Space Nebula</option>
                      <option value="snowy-temple">Snowy Temple</option>
                      <option value="ocean-sunset">Ocean Sunset</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Character</label>
                    <select
                      value={activeScene.character}
                      onChange={(e) =>
                        onUpdateActiveScene({ character: e.target.value as CharacterArchetype })
                      }
                      className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="robot">Robot</option>
                      <option value="fox">Fox</option>
                      <option value="detective">Detective</option>
                      <option value="cat">Cat</option>
                      <option value="traveler">Traveler</option>
                      <option value="astronaut">Astronaut</option>
                      <option value="ninja">Ninja</option>
                      <option value="wizard">Wizard</option>
                      <option value="chef">Chef</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Character Action / Motion</label>
                  <select
                    value={activeScene.action || 'idle'}
                    onChange={(e) =>
                      onUpdateActiveScene({ action: e.target.value as CharacterAction })
                    }
                    className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2 py-1.5 text-xs text-slate-100"
                  >
                    <option value="idle">Idle Breathing</option>
                    <option value="walk">Walk Across</option>
                    <option value="run">Run / Dash</option>
                    <option value="jump">Jump / Leap</option>
                    <option value="float">Float (Zero-G)</option>
                    <option value="think">Think (? Bubble)</option>
                    <option value="celebrate">Celebrate (Sparkles)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Mood</label>
                    <select
                      value={activeScene.mood}
                      onChange={(e) =>
                        onUpdateActiveScene({ mood: e.target.value as CharacterMood })
                      }
                      className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="curious">Curious</option>
                      <option value="happy">Happy</option>
                      <option value="determined">Determined</option>
                      <option value="surprised">Surprised</option>
                      <option value="calm">Calm</option>
                      <option value="mysterious">Mysterious</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Camera Move</label>
                    <select
                      value={activeScene.camera}
                      onChange={(e) =>
                        onUpdateActiveScene({ camera: e.target.value as CameraMotion })
                      }
                      className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="zoom-in">Slow Zoom In</option>
                      <option value="zoom-out">Zoom Out</option>
                      <option value="dramatic-push">Dramatic Push</option>
                      <option value="pan-left">Pan Left</option>
                      <option value="pan-right">Pan Right</option>
                      <option value="gentle-float">Gentle Float</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Weather / FX</label>
                    <select
                      value={activeScene.weather}
                      onChange={(e) =>
                        onUpdateActiveScene({ weather: e.target.value as WeatherEffect })
                      }
                      className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="rain">Rain</option>
                      <option value="fireflies">Fireflies</option>
                      <option value="snow">Snowfall</option>
                      <option value="sparkles">Sparkles</option>
                      <option value="speedlines">Comic Speedlines</option>
                      <option value="none">Clear</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Story Prop</label>
                    <select
                      value={activeScene.prop}
                      onChange={(e) =>
                        onUpdateActiveScene({ prop: e.target.value as CartoonScene['prop'] })
                      }
                      className="w-full rounded-lg bg-[#0B0E14] border border-slate-800 px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="lantern">Lantern</option>
                      <option value="vinyl">Vinyl Record</option>
                      <option value="ramen">Ramen Bowl</option>
                      <option value="key">Brass Key</option>
                      <option value="letter">Sealed Letter</option>
                      <option value="compass">Compass</option>
                      <option value="umbrella">Umbrella</option>
                      <option value="none">None</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Color Grading Presets & Sliders */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-200">Color Grading & Framing</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(COLOR_GRADE_PRESETS) as ColorGrade['preset'][]).map((key) => {
                  const active = colorGrade.preset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        onUpdateColorGrade({
                          preset: key,
                          ...COLOR_GRADE_PRESETS[key].values,
                        })
                      }
                      className={`px-2.5 py-2 text-left text-xs rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-500/15 border-amber-500 text-amber-200 font-medium'
                          : 'bg-[#0B0E14] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {COLOR_GRADE_PRESETS[key].label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5 pt-2">
                {[
                  { label: 'Brightness', key: 'brightness' as const, min: 60, max: 140, unit: '%' },
                  { label: 'Contrast', key: 'contrast' as const, min: 60, max: 155, unit: '%' },
                  { label: 'Saturation', key: 'saturation' as const, min: 0, max: 175, unit: '%' },
                  { label: 'Warmth', key: 'warmth' as const, min: -40, max: 40, unit: '' },
                  { label: 'Vignette', key: 'vignette' as const, min: 0, max: 85, unit: '%' },
                ].map((ctrl) => (
                  <div key={ctrl.key}>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>{ctrl.label}</span>
                      <span className="font-mono-tabular text-slate-200">
                        {colorGrade[ctrl.key]}
                        {ctrl.unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={ctrl.min}
                      max={ctrl.max}
                      value={colorGrade[ctrl.key]}
                      onChange={(e) => onUpdateColorGrade({ [ctrl.key]: Number(e.target.value) })}
                      className="w-full accent-amber-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                    />
                  </div>
                ))}

                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Crop Zoom</span>
                    <span className="font-mono-tabular text-slate-200">{colorGrade.zoom.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={1.5}
                    step={0.02}
                    value={colorGrade.zoom}
                    onChange={(e) => onUpdateColorGrade({ zoom: Number(e.target.value) })}
                    className="w-full accent-amber-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'music' && (
          <div className="space-y-4">
            {/* Custom Audio Upload */}
            <div>
              <h3 className="text-xs font-semibold text-slate-200 mb-2">Custom Background Music</h3>
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/*"
                onChange={handleUploadAudio}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-700 bg-[#0B0E14] text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload MP3 / WAV / OGG Track
              </button>
              {audioMix.customAudioName && (
                <p className="mt-1.5 text-[11px] text-emerald-400 truncate">
                  Loaded: {audioMix.customAudioName}
                </p>
              )}
            </div>

            {/* Built-in Procedural Tracks */}
            <div className="pt-3 border-t border-slate-800/80">
              <h3 className="text-xs font-semibold text-slate-200 mb-2">
                Built-In Free Synth Tracks (0 Tokens)
              </h3>
              <div className="space-y-1.5">
                {MUSIC_TRACKS.map((tr) => {
                  const selected = audioMix.trackId === tr.id;
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => onUpdateAudioMix({ trackId: tr.id })}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-emerald-500/15 border-emerald-500 text-emerald-100'
                          : 'bg-[#0B0E14] border-slate-800/90 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-medium">{tr.label}</div>
                        <div className="text-[10px] text-slate-400">{tr.mood}</div>
                      </div>
                      {tr.bpm > 0 && (
                        <span className="text-[11px] font-mono-tabular text-slate-400">
                          {tr.bpm} BPM
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Volume Mixer */}
            <div className="pt-3 border-t border-slate-800/80 space-y-3">
              <h3 className="text-xs font-semibold text-slate-200">Audio Mixer</h3>
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Background Music Volume</span>
                  <span className="font-mono-tabular text-slate-200">
                    {Math.round(audioMix.musicVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioMix.musicVolume}
                  onChange={(e) => onUpdateAudioMix({ musicVolume: Number(e.target.value) })}
                  className="w-full accent-emerald-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                />
              </div>

              {mode === 'raw' && (
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Raw Clip Original Audio</span>
                    <span className="font-mono-tabular text-slate-200">
                      {Math.round(audioMix.videoVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioMix.videoVolume}
                    onChange={(e) => onUpdateAudioMix({ videoVolume: Number(e.target.value) })}
                    className="w-full accent-amber-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>
              )}

              <div className="flex items-center gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={audioMix.fadeIn}
                    onChange={(e) => onUpdateAudioMix({ fadeIn: e.target.checked })}
                    className="accent-amber-500 rounded"
                  />
                  Fade In
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={audioMix.fadeOut}
                    onChange={(e) => onUpdateAudioMix({ fadeOut: e.target.checked })}
                    className="accent-amber-500 rounded"
                  />
                  Fade Out
                </label>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
