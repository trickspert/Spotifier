// Look & feel settings, presets and album-art color extraction.
import { setLensScale } from './lens.js';

export const PRESETS = {
  midnight: { label: 'Midnight', mode: 'dark', c1: '#9fb6ff', c2: '#c7a0ff', c3: '#7ee3cf', bgA: '#1d1d22', bgB: '#09090b' },
  forest: { label: 'Forest', mode: 'dark', c1: '#9be3b5', c2: '#7fd1c7', c3: '#e6d28a', bgA: '#22392f', bgB: '#0b1512' },
  lavender: { label: 'Lavender', mode: 'dark', c1: '#b69cff', c2: '#7cc7ff', c3: '#ff8fd8', bgA: '#3a2d5e', bgB: '#120d1f' },
  ocean: { label: 'Ocean', mode: 'dark', c1: '#5ccbff', c2: '#00ffd0', c3: '#5b6bff', bgA: '#0e2f45', bgB: '#03101d' },
  sunset: { label: 'Sunset', mode: 'dark', c1: '#ffab73', c2: '#ff5c8a', c3: '#ffd36e', bgA: '#4a1e33', bgB: '#160810' },
  daylight: { label: 'Daylight', mode: 'light', c1: '#5b5bff', c2: '#ff5c9e', c3: '#19b38c', bgA: '#f4f4f7', bgB: '#d9d9e2' },
};

export const DEFAULTS = {
  v: 4,
  preset: 'midnight',
  ...PRESETS.midnight,
  reactive: 'all', // 'off' | 'background' | 'all': colors follow the album art
  backdrop: 'art', // 'art' = the cover melts into the whole background, 'aurora' = soft color glow
  cover: 'melt', // 'melt' = cover dissolves into the background, 'frame' = rounded card
  blur: 1, // px of frosting behind the glass (low = clear glass, so the refraction shows)
  refraction: 39, // how strongly glass edges bend what's behind them (0 = off)
  glass: 0.2, // how solid the glass looks (0..1)
  radius: 31, // corner roundness of cards
  tilt: true, // covers and cards tilt toward the mouse
  bubbles: false, // floating soap bubbles in the background
  bubbleCount: 14,
  motion: 1, // 0 = still, 1 = normal, 1.6 = extra
  light: true, // light that follows the cursor across glass
  lightStrength: 0.55,
  titleStyle: 'clean', // 'clean' | 'chrome' | 'bubbly' | 'serif'
  lyricsStyle: 'karaoke', // 'bubbles' | 'karaoke' | 'glow'
  lyricAlign: 'left', // 'left' (like Apple Music) | 'center'
  immersiveStyle: 'classic', // full-screen lyrics: 'classic' | 'vivid' (color glow + depth blur)
  inAppPlayback: true, // Android: play inside Spotifier instead of through the Spotify app
  // ---- app settings (You tab) ----
  playOn: 'here', // 'here' = start music on this device, 'active' = on whatever device is already playing
  skipExplicit: false,
  songRadio: true,
  mixMode: false, // Mix mode: songs glide into each other
  mixPreset: 'auto',
  mixLength: 6,
  mixTrim: true,
  highlight: 'apple', // lyric highlight: 'apple' | 'sweep' | 'fade' // a single song plays on into similar songs
  wordSync: true, // light lyrics up word by word (off = whole line at once)
  keepAwake: true, // keep the screen on in full-screen lyrics
  showArtist: true, // "About the artist" in Now Playing
  doubleTapLike: true,
  swipeSkip: true, // swipe the mini player to skip
  haptics: true,
  dataSaver: false, // smaller covers, still backdrop
  localAi: false, // Mix maker: on-device AI (Qwen 3) understands requests
  lyricColors: 'album', // lyric highlight colors: 'album' (from the cover) or 'theme'
  lyricSize: 1.4,
  // ---- layout (Customize → Layout) ----
  songCols: 'auto', // song lists: 'auto' | '1' | '2' | '3' | '4' columns
  density: 'normal', // 'compact' | 'normal' | 'roomy'
  cardSize: 'm', // 's' | 'm' | 'l'
  font: 'default', // 'default' | 'rounded' | 'serif' | 'mono'
  rowArt: true, // album art in song lists
  customCss: '', // your own CSS, applied on top of everything
  // ---- more (Customize → More) ----
  bgPhoto: false, // your own background photo (stored on the device)
  photoBlur: 0,
  photoDim: 0.25,
  startPage: 'home',
  homeWrapped: true,
  homeMix: true,
  homeJump: true,
  homePlaylists: true,
  liquidDrag: true, // drag the glass pill across the tabs
  tabLabels: true,
  showDurations: true,
  libSort: 'recent',
  libView: 'list',
};

/** Settings that make up "the look": what a template saves and applies. */
export const LOOK_KEYS = [
  'preset', 'mode', 'c1', 'c2', 'c3', 'bgA', 'bgB', 'reactive', 'backdrop', 'cover', 'blur', 'refraction', 'glass', 'radius',
  'tilt', 'bubbles', 'bubbleCount', 'motion', 'light', 'lightStrength', 'titleStyle', 'lyricsStyle', 'lyricAlign', 'immersiveStyle',
  'highlight', 'lyricColors', 'lyricSize', 'songCols', 'density', 'cardSize', 'font', 'rowArt', 'customCss',
  'photoBlur', 'photoDim', 'startPage', 'homeWrapped', 'homeMix', 'homeJump', 'homePlaylists', 'liquidDrag', 'tabLabels', 'showDurations',
];
export const pickLook = (s) => Object.fromEntries(LOOK_KEYS.filter((k) => k in s).map((k) => [k, s[k]]));

/** Built-in templates: each one changes the whole look, not just the colors. */
export const TEMPLATES = {
  liquid: { label: 'Liquid Glass', desc: 'The default: clear refracting glass', look: {} },
  minimal: {
    label: 'Minimal', desc: 'Quiet greys, frosted, no motion',
    look: { preset: 'custom', mode: 'dark', c1: '#e4e4e7', c2: '#a1a1aa', c3: '#d4d4d8', bgA: '#18181b', bgB: '#09090b', reactive: 'background', backdrop: 'aurora', cover: 'frame', refraction: 0, blur: 22, glass: 0.55, radius: 14, motion: 0.35, light: false, tilt: false, titleStyle: 'clean', density: 'compact', songCols: '1', cardSize: 's' },
  },
  apple: {
    label: 'Music', desc: 'Black, red accents, framed covers',
    look: { preset: 'custom', mode: 'dark', c1: '#fa2d48', c2: '#ff6b81', c3: '#ffffff', bgA: '#1c1c1e', bgB: '#000000', reactive: 'background', backdrop: 'art', cover: 'frame', refraction: 18, blur: 28, glass: 0.45, radius: 12, motion: 0.8, titleStyle: 'clean', lyricsStyle: 'karaoke', highlight: 'apple', lyricAlign: 'left', songCols: '1', density: 'normal' },
  },
  ember: {
    label: 'Ember', desc: 'Graphite and red, like the icon',
    look: { preset: 'custom', mode: 'dark', c1: '#ff4d5e', c2: '#ff8a5c', c3: '#e5e5e5', bgA: '#24181a', bgB: '#0a0708', reactive: 'background', backdrop: 'art', refraction: 45, blur: 4, glass: 0.28, radius: 24 },
  },
  neon: {
    label: 'Neon', desc: 'Loud colors, bubbles, chrome titles',
    look: { preset: 'custom', mode: 'dark', c1: '#00f0ff', c2: '#ff00e5', c3: '#7cff00', bgA: '#140028', bgB: '#05000d', reactive: 'off', backdrop: 'aurora', refraction: 75, blur: 0, glass: 0.1, radius: 36, bubbles: true, motion: 1.4, titleStyle: 'chrome', lyricsStyle: 'glow', highlight: 'sweep', immersiveStyle: 'vivid', cardSize: 'l' },
  },
  paper: {
    label: 'Paper', desc: 'Light, serif, calm',
    look: { preset: 'custom', mode: 'light', c1: '#2b59ff', c2: '#ff5c5c', c3: '#16a34a', bgA: '#fbfaf7', bgB: '#e9e7e1', reactive: 'off', backdrop: 'aurora', cover: 'frame', refraction: 8, blur: 18, glass: 0.7, radius: 18, motion: 0.6, titleStyle: 'serif', font: 'serif', bubbles: false },
  },
  green: {
    label: 'Green Room', desc: 'Black and green, flat and fast',
    look: { preset: 'custom', mode: 'dark', c1: '#1ed760', c2: '#1db954', c3: '#ffffff', bgA: '#181818', bgB: '#000000', reactive: 'off', backdrop: 'aurora', cover: 'frame', refraction: 0, blur: 0, glass: 0.85, radius: 8, motion: 0.5, light: false, tilt: false, songCols: '1', density: 'compact' },
  },
};

/** The full look a template produces (starting from the defaults). */
export const templateLook = (t) => ({ ...pickLook(DEFAULTS), ...t.look });

// ---- your own templates (saved on this device) ----
const TKEY = 'spotifier.templates';
export function loadTemplates() {
  try {
    return JSON.parse(localStorage.getItem(TKEY) || '[]');
  } catch {
    return [];
  }
}
export function saveTemplates(list) {
  try {
    localStorage.setItem(TKEY, JSON.stringify(list));
  } catch {
    /* private mode */
  }
}

/** A template as a short code you can copy and share (like a Spicetify theme). */
export function exportTemplate(name, look) {
  const json = JSON.stringify({ n: name, l: pickLook(look) });
  return 'SPTF1:' + btoa(String.fromCharCode(...new TextEncoder().encode(json)));
}
export function importTemplate(code) {
  const raw = String(code).trim().replace(/^SPTF1:/, '');
  const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))));
  const look = {};
  for (const k of LOOK_KEYS) {
    const v = data.l?.[k];
    if (v === undefined) continue;
    const want = typeof DEFAULTS[k];
    if (typeof v !== want) continue; // only values of the right kind
    if (want === 'string' && k !== 'customCss' && v.length > 40) continue;
    look[k] = k === 'customCss' ? v.slice(0, 20000) : v;
  }
  if (!Object.keys(look).length) throw new Error('That code has no look settings in it.');
  return { name: String(data.n || 'Imported').slice(0, 40), look };
}

const KEY = 'spotifier.settings';

export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    // Settings from the first version: keep the colors, take the new cleaner defaults for the rest
    if (saved.v === 3) {
      const { v, refraction, blur, glass, ...keep } = saved;
      return { ...DEFAULTS, ...keep, v: DEFAULTS.v };
    }
    if (saved.v !== DEFAULTS.v) {
      const { lyricsStyle, lyricSize } = saved;
      return { ...DEFAULTS, ...(lyricsStyle ? { lyricsStyle } : {}), ...(lyricSize ? { lyricSize } : {}) };
    }
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode */
  }
}

export const supportsRefraction = () =>
  !!navigator.userAgentData?.brands?.some((b) => /Chrom/i.test(b.brand)) ||
  (/Chrome\//.test(navigator.userAgent) && !/Firefox|FxiOS/.test(navigator.userAgent));

/** Returns the colors actually in use: UI accents and background aurora. */
export function effectiveColors(s, palette) {
  const own = [s.c1, s.c2, s.c3];
  const pal = palette?.length === 3 ? palette : null;
  return {
    ui: s.reactive === 'all' && pal ? pal : own,
    aurora: s.reactive !== 'off' && pal ? pal : own,
  };
}

export function applyTheme(s, palette) {
  const root = document.documentElement;
  const { ui, aurora } = effectiveColors(s, palette);
  const set = (k, v) => root.style.setProperty(k, v);
  ui.forEach((c, i) => set(`--c${i + 1}`, c));
  aurora.forEach((c, i) => set(`--a${i + 1}`, c));
  // lyrics take the song's cover colors (its main color first), unless you pick your theme colors
  const pal = palette?.length === 3 ? palette : null;
  (s.lyricColors !== 'theme' && pal ? pal : ui).forEach((c, i) => set(`--l${i + 1}`, c));
  set('--bgA', s.bgA);
  set('--bgB', s.bgB);
  set('--blur', `${s.blur}px`);
  set('--glass', s.glass);
  set('--radius', `${s.radius}px`);
  set('--motion', s.motion);
  set('--light', s.light ? s.lightStrength : 0);
  set('--lyric-size', s.lyricSize);
  root.dataset.mode = s.mode;
  root.dataset.title = s.titleStyle;
  root.dataset.lyrics = s.lyricsStyle;
  root.dataset.cols = s.songCols || 'auto';
  root.dataset.density = s.density || 'normal';
  root.dataset.cards = s.cardSize || 'm';
  root.dataset.font = s.font || 'default';
  root.toggleAttribute('data-no-row-art', s.rowArt === false);
  root.toggleAttribute('data-no-tab-labels', s.tabLabels === false);
  root.toggleAttribute('data-no-durations', s.showDurations === false);
  set('--photo-blur', `${s.photoBlur || 0}px`);
  set('--photo-dim', s.photoDim ?? 0.25);
  let css = document.getElementById('user-css');
  if (!css) {
    css = document.createElement('style');
    css.id = 'user-css';
    document.head.append(css);
  }
  if (css.textContent !== (s.customCss || '')) css.textContent = s.customCss || '';
  root.dataset.hl = s.highlight || 'apple';
  root.dataset.align = s.lyricAlign;
  root.dataset.imm = s.immersiveStyle || 'classic';
  root.dataset.backdrop = s.backdrop;
  root.dataset.cover = s.cover;
  root.dataset.tilt = s.tilt && s.motion > 0 ? 'on' : 'off';
  root.dataset.bubbles = s.bubbles ? 'on' : 'off';
  root.toggleAttribute('data-still', Number(s.motion) === 0);
  root.classList.toggle('refract', s.refraction > 0 && supportsRefraction());
  setLensScale(s.refraction);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', s.mode === 'light' ? s.bgA : s.bgB);
  return { ui, aurora };
}

// ---------- palette extraction ----------

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

export function hslToHex(h, s, l) {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

const paletteCache = new Map();

// One decoded copy of each cover, shared by the color and brightness checks.
const corsImages = new Map();
function corsImage(url) {
  if (!corsImages.has(url)) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    corsImages.set(url, img.decode().then(() => img, () => null));
    if (corsImages.size > 30) corsImages.delete(corsImages.keys().next().value);
  }
  return corsImages.get(url);
}

/** Pulls three vivid, distinct colors out of an album cover. */
export async function extractPalette(url) {
  if (!url) return null;
  if (paletteCache.has(url)) return paletteCache.get(url);
  const img = await corsImage(url);
  if (!img) return null;
  const N = 48;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, N, N);
  let data;
  try {
    data = g.getImageData(0, 0, N, N).data;
  } catch {
    return null; // image server didn't allow reading pixels
  }
  const bins = Array.from({ length: 18 }, () => ({ w: 0, h: 0, s: 0, l: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    const w = s * s * (1 - Math.abs(l - 0.5) * 1.6) + 0.002;
    if (w <= 0) continue;
    const b = bins[Math.floor(h * 18) % 18];
    b.w += w; b.h += h * w; b.s += s * w; b.l += l * w;
  }
  const ranked = bins
    .map((b, i) => ({ i, w: b.w, h: b.w ? b.h / b.w : 0, s: b.w ? b.s / b.w : 0, l: b.w ? b.l / b.w : 0 }))
    .sort((a, b) => b.w - a.w);
  const picks = [];
  for (const b of ranked) {
    if (b.w < 0.02) break;
    if (picks.every((p) => Math.min(Math.abs(p.i - b.i), 18 - Math.abs(p.i - b.i)) >= 2)) picks.push(b);
    if (picks.length === 3) break;
  }
  if (!picks.length) picks.push({ h: 0.72, s: 0.5, l: 0.6 }); // grey cover → lavender
  while (picks.length < 3) {
    const base = picks[0];
    picks.push({ h: (base.h + (picks.length === 1 ? 0.12 : -0.12) + 1) % 1, s: base.s, l: base.l });
  }
  const out = picks.map((p) => hslToHex(p.h, Math.max(0.6, Math.min(0.95, p.s * 1.3)), Math.max(0.58, Math.min(0.72, p.l + 0.12))));
  paletteCache.set(url, out);
  return out;
}

const brightCache = new Map();
/**
 * How bright a cover is where text sits over it (its lower half), 0..1.
 * Used to make the glass a bit darker over bright covers so titles stay readable,
 * the way iOS glass adapts to what's behind it.
 */
export async function artBrightness(url) {
  if (!url) return 0;
  if (brightCache.has(url)) return brightCache.get(url);
  let v = 0;
  try {
    const img = await corsImage(url);
    if (!img) throw new Error('no image');
    const cv = document.createElement('canvas');
    cv.width = cv.height = 24;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 24, 24);
    const d = g.getImageData(0, 8, 24, 16).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    v = sum / (d.length / 4);
  } catch {
    v = 0;
  }
  brightCache.set(url, v);
  return v;
}
