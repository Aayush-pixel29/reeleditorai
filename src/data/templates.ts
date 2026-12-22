import type { AspectRatio, StyleTokens } from '../types/timeline';

export type TemplateCategory =
  | 'Editorial'
  | 'Behind-Head'
  | 'Podcast'
  | 'Trending'
  | 'Clean';

export interface EditingTemplate extends StyleTokens {
  category: TemplateCategory;
  description: string;
  defaultAspect: AspectRatio;
  origin: 'Capish-inspired' | 'AutoClip-inspired' | 'CutCraft-original';
  badge?: string;
}

/**
 * 16 concrete, production-ready templates modeled on Capish's 72-preset taxonomy
 * and AutoClip's 107 local HTML templates (`template.yaml` + `style.css` contracts).
 * The AI Director selects and fills these templates deterministically instead of
 * inventing random CSS/layouts from scratch.
 */
export const CUT_CRAFT_TEMPLATES: EditingTemplate[] = [
  {
    id: 'editorial-warm',
    name: 'Editorial Warm',
    category: 'Editorial',
    description: 'Warm off-white cards (#F5F2EB), charcoal ink, single crimson accent.',
    defaultAspect: '16:9',
    origin: 'CutCraft-original',
    badge: 'Default',
    backgroundDark: '#070708',
    backgroundLight: '#F5F2EB',
    inkDark: '#161618',
    inkLight: '#F5F2EB',
    accent: '#D9483B',
    handle: '@cutcraft',
  },
  {
    id: 'podcast-dark',
    name: 'Podcast Dark',
    category: 'Podcast',
    description: 'Obsidian studio backdrop with warm cream & amber-gold typography.',
    defaultAspect: '9:16',
    origin: 'AutoClip-inspired',
    badge: 'Popular',
    backgroundDark: '#160E0E',
    backgroundLight: '#FFF0CD',
    inkDark: '#1A110B',
    inkLight: '#FFF0CD',
    accent: '#FFB951',
    handle: '@cutcraft',
  },
  {
    id: 'behind-head-bold',
    name: 'Behind-Head Bold',
    category: 'Behind-Head',
    description: 'Condensed yellow & white hero headlines layered behind speaker cutout.',
    defaultAspect: '9:16',
    origin: 'Capish-inspired',
    badge: 'Viral',
    backgroundDark: '#08080A',
    backgroundLight: '#F8F7F2',
    inkDark: '#111113',
    inkLight: '#FFFFFF',
    accent: '#FACC15',
    handle: '@cutcraft',
  },
  {
    id: 'crimson-editorial',
    name: 'Crimson Editorial',
    category: 'Behind-Head',
    description: 'High-contrast crimson accents paired with stark off-white editorial cuts.',
    defaultAspect: '9:16',
    origin: 'Capish-inspired',
    badge: 'Viral',
    backgroundDark: '#09090B',
    backgroundLight: '#F6F4F0',
    inkDark: '#141416',
    inkLight: '#F6F4F0',
    accent: '#E5484D',
    handle: '@cutcraft',
  },
  {
    id: 'roman-chisel',
    name: 'Roman Chisel',
    category: 'Editorial',
    description: 'Bold italic yellow kinetic word-pops on dark architectural studio frames.',
    defaultAspect: '9:16',
    origin: 'Capish-inspired',
    backgroundDark: '#0A0A0D',
    backgroundLight: '#F5F2EB',
    inkDark: '#121215',
    inkLight: '#FEF08A',
    accent: '#EAB308',
    handle: '@cutcraft',
  },
  {
    id: 'dialogue-turns',
    name: 'Dialogue Split',
    category: 'Podcast',
    description: 'Two-speaker split frame with clean center-seam conversational captions.',
    defaultAspect: '9:16',
    origin: 'AutoClip-inspired',
    badge: 'Podcast',
    backgroundDark: '#0C0C0E',
    backgroundLight: '#EFECE6',
    inkDark: '#18181B',
    inkLight: '#F4F4F5',
    accent: '#F59E0B',
    handle: '@cutcraft',
  },
  {
    id: 'clean-apple',
    name: 'Clean Apple',
    category: 'Clean',
    description: 'Minimal tight-tracked white sans typography with zero visual clutter.',
    defaultAspect: '9:16',
    origin: 'Capish-inspired',
    backgroundDark: '#0D0D0E',
    backgroundLight: '#FFFFFF',
    inkDark: '#111111',
    inkLight: '#FFFFFF',
    accent: '#111111',
    handle: '@cutcraft',
  },
  {
    id: 'amber-velocity',
    name: 'Amber Velocity',
    category: 'Trending',
    description: 'Fast word-by-word amber highlight pops built for high-retention Shorts.',
    defaultAspect: '9:16',
    origin: 'Capish-inspired',
    badge: 'Viral',
    backgroundDark: '#0B0B0D',
    backgroundLight: '#FAF7EF',
    inkDark: '#141415',
    inkLight: '#EDEDED',
    accent: '#F59E0B',
    handle: '@cutcraft',
  },
  {
    id: 'violet-depth',
    name: 'Violet Funnel Depth',
    category: 'Behind-Head',
    description: 'Deep obsidian canvas with electric violet depth typography.',
    defaultAspect: '9:16',
    origin: 'Capish-inspired',
    backgroundDark: '#07070F',
    backgroundLight: '#F4F2FA',
    inkDark: '#141024',
    inkLight: '#F5F3FF',
    accent: '#8B5CF6',
    handle: '@cutcraft',
  },
  {
    id: 'street-interview',
    name: 'Street Interview',
    category: 'Trending',
    description: 'Punchy high-contrast street-mic interview style with bold emphasis.',
    defaultAspect: '9:16',
    origin: 'AutoClip-inspired',
    backgroundDark: '#0A0A0A',
    backgroundLight: '#F2F0EB',
    inkDark: '#121212',
    inkLight: '#FFFFFF',
    accent: '#FB923C',
    handle: '@cutcraft',
  },
  {
    id: 'ice-cyan',
    name: 'Ice Cyan Editorial',
    category: 'Editorial',
    description: 'Crisp slate-dark footage paired with cool ice-cyan editorial accents.',
    defaultAspect: '9:16',
    origin: 'Capish-inspired',
    backgroundDark: '#070B0E',
    backgroundLight: '#F0F6F8',
    inkDark: '#0D1B22',
    inkLight: '#ECFEFF',
    accent: '#22D3EE',
    handle: '@cutcraft',
  },
  {
    id: 'neon-lime',
    name: 'Neon Lime Kinetic',
    category: 'Trending',
    description: 'Sharp black frames contrasted with electric lime punchline callouts.',
    defaultAspect: '9:16',
    origin: 'Capish-inspired',
    backgroundDark: '#060806',
    backgroundLight: '#F2F7EC',
    inkDark: '#0E170B',
    inkLight: '#F7FEE7',
    accent: '#84CC16',
    handle: '@cutcraft',
  },
  {
    id: 'gold-luxe',
    name: 'Cinematic Gold',
    category: 'Trending',
    description: 'Moody luxury dark frame with metallic gold accent highlights.',
    defaultAspect: '16:9',
    origin: 'Capish-inspired',
    backgroundDark: '#090807',
    backgroundLight: '#F7F3E8',
    inkDark: '#1A160D',
    inkLight: '#FEF9C3',
    accent: '#CA8A04',
    handle: '@cutcraft',
  },
  {
    id: 'vinyl-room',
    name: 'Vinyl Room',
    category: 'Podcast',
    description: 'Warm espresso studio mood with soft cream analog typography.',
    defaultAspect: '16:9',
    origin: 'AutoClip-inspired',
    backgroundDark: '#1B1410',
    backgroundLight: '#F7E8D0',
    inkDark: '#231710',
    inkLight: '#F7E8D0',
    accent: '#C97B4B',
    handle: '@cutcraft',
  },
  {
    id: 'news-desk',
    name: 'News Desk',
    category: 'Podcast',
    description: 'Broadcast navy-black aesthetic with crisp white titles and red bar.',
    defaultAspect: '16:9',
    origin: 'AutoClip-inspired',
    backgroundDark: '#0A101B',
    backgroundLight: '#F3F5F8',
    inkDark: '#0E1726',
    inkLight: '#F8FAFC',
    accent: '#DC2626',
    handle: '@cutcraft',
  },
  {
    id: 'classic-bw',
    name: 'Editorial Classic B&W',
    category: 'Clean',
    description: 'Stark monochrome black and off-white with zero distraction.',
    defaultAspect: '16:9',
    origin: 'CutCraft-original',
    backgroundDark: '#070708',
    backgroundLight: '#F6F6F6',
    inkDark: '#111113',
    inkLight: '#F6F6F6',
    accent: '#111113',
    handle: '@cutcraft',
  },
];

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  'Editorial',
  'Behind-Head',
  'Podcast',
  'Trending',
  'Clean',
];

export function findTemplateByIdOrName(input: string): EditingTemplate | undefined {
  const q = input.toLowerCase().trim();
  return CUT_CRAFT_TEMPLATES.find(
    (t) =>
      t.id === q ||
      t.name.toLowerCase() === q ||
      q.includes(t.name.toLowerCase()) ||
      q.includes(t.id.replace(/-/g, ' '))
  );
}
