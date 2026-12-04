import '@fontsource-variable/inter/opsz.css'; // includes Inter Display: more compact at large sizes
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
import '@fontsource/dm-serif-display/400.css';
import '@fontsource/dm-serif-display/400-italic.css';
import { icons, $, $$, esc, fmt, toast, greeting, clamp, eqBars } from './util.js';
import { loadSettings, saveSettings, applyTheme, extractPalette, artBrightness, PRESETS, DEFAULTS, supportsRefraction, TEMPLATES, templateLook, pickLook, loadTemplates, saveTemplates, exportTemplate, importTemplate } from './theme.js';
import { initFX, paintMelt } from './fx.js';
import { initLens } from './lens.js';
import { DemoPlayer, SpotifyPlayer } from './player.js';
import { LyricsView, getLyrics, clearLyricsCache } from './lyrics.js';
import { Spotify, api, normTrack, bestImage, playlistEntryTrack, setImageSize } from './api.js';
import { getArtistInfo, clearArtistCache, compactNumber } from './artist.js';
const mixer = () => import('./mixer.js'); // loaded the first time you make a mix
const localai = () => import('./localai.js');
import { initTabDrag } from './tabdrag.js';
import { LocalPlayer, addFiles, listLocal, removeLocal, kv } from './local.js';
const wrappedMod = () => import('./wrapped.js');
import { Mixer as DjMixer, MIX_PRESETS, mixCurves, mixTiming } from './mix.js'; // on-device AI, loaded only if you turn it on
import { handleCallback, isLoggedIn, login, logout, getClientId, setClientId, redirectUri, redirectLooksValid } from './auth.js';
import { demoTracks, demoPlaylists } from './demo.js';
import { isNative, NATIVE_REDIRECT, onAppUrl, closeBrowser, onBackButton, onResume, minimize, setStatusBar, openSpotifyApp, haptic, setHaptics, openExternal, showNowPlaying, hideNowPlaying, onNowPlayingAction, eqInfo, eqSet, eqOpenSystem } from './native.js';

if (isNative) document.documentElement.classList.add('native');

const PLACEHOLDER =
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#3a3a44'/><stop offset='1' stop-color='#16161a'/></linearGradient></defs><rect width='100' height='100' fill='url(#g)'/><path d='M42 66V38l22-5v26' fill='none' stroke='#fff' stroke-opacity='.45' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/><circle cx='37' cy='66' r='6' fill='#fff' fill-opacity='.45'/><circle cx='59' cy='60' r='6' fill='#fff' fill-opacity='.45'/></svg>`,
  );

const S = {
  settings: loadSettings(),
  palette: null,
  player: null,
  me: null,
  trackId: undefined,
  saved: false,
  demoSaved: new Set(),
  queue: [],
  playlists: [],
  recent: [],
  collection: null,
  searchTracks: [],
  query: '',
  chip: 'all',
  context: 'Spotifier',
  muteFrom: 0.7,
};
const isDemo = () => S.player?.mode !== 'spotify';
const view = $('#view');

// ---------- icons ----------
function hydrateIcons(root = document) {
  for (const el of $$('[data-icon]', root)) {
    if (el.dataset.iconDone) continue;
    el.insertAdjacentHTML('afterbegin', icons[el.dataset.icon] || '');
    el.dataset.iconDone = '1';
  }
}

// ---------- theme & effects ----------
const fx = initFX(S.settings);
let photoUrl = null;
async function applyPhoto() {
  const el = $('#photo-bg');
  let blob = null;
  if (S.settings.bgPhoto) blob = await kv.get('bgPhoto').catch(() => null);
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = blob ? URL.createObjectURL(blob) : null;
  el.style.backgroundImage = photoUrl ? `url(${photoUrl})` : '';
  document.documentElement.toggleAttribute('data-photo', !!photoUrl);
}

function theme() {
  const st = S.settings;
  const { aurora } = applyTheme(st, S.palette);
  fx.setColors(aurora);
  fx.configure(st);
  setStatusBar(st.mode);
  // app settings (You tab)
  setHaptics(st.haptics !== false);
  setImageSize(st.dataSaver ? 300 : 640);
  document.documentElement.toggleAttribute('data-saver', !!st.dataSaver);
  document.documentElement.dataset.artistInfo = st.showArtist === false ? 'off' : 'on';
  if (typeof lyMain !== 'undefined') [lyMain, lyImm].forEach((v) => v.setWordSync(st.wordSync !== false));
  if (S.player) S.player.preferHere = st.playOn !== 'active';
}

// ---------- lyrics ----------
const immersiveOpen = () => document.body.classList.contains('imm-open');
const playerOpen = () => document.body.classList.contains('player-open');
function onLyricLine(v, i) {
  fx.pulse(0.3);
  const visible = v === lyImm ? immersiveOpen() : playerOpen() && !immersiveOpen();
  const node = v.nodes[i];
  if (visible && node) {
    const r = node.getBoundingClientRect();
    fx.burst(r.left + r.width / 2, r.top + r.height / 2, 3);
  }
}
const lyMain = new LyricsView($('#lyrics-main'), { onSeek: (ms) => S.player.seek(ms), onLine: (i) => onLyricLine(lyMain, i) });
const lyImm = new LyricsView($('#lyrics-imm'), { onSeek: (ms) => S.player.seek(ms), onLine: (i) => onLyricLine(lyImm, i) });

let lyricsReq = 0;
async function loadLyrics(t) {
  const my = ++lyricsReq;
  const views = [lyMain, lyImm];
  const status = (html) => views.forEach((v) => v.status(html));
  if (!t) return status('<p class="big-note">Lyrics appear here</p><p>Play a song and the words float in as glass bubbles.</p>');
  status('<div class="loader"><i></i><i></i><i></i></div>');
  try {
    const r = await getLyrics(t);
    if (my !== lyricsReq) return;
    if (r.instrumental) status('<p class="big-note">Instrumental</p><p>No words on this one.</p>');
    else if (!r.lines.length) status('<p class="big-note">No lyrics found</p><p>The free lyrics library (LRCLIB) doesn’t have this song yet.</p>');
    else views.forEach((v) => v.set(r));
  } catch {
    if (my === lyricsReq) status('<p class="big-note">Lyrics are offline</p><p>Couldn’t reach the lyrics service.</p>');
  }
}

// ---------- sliders ----------
const ranges = [];
function makeRange(el, { onInput, onCommit, kind }) {
  const r = { el, kind, dragging: false };
  let rect;
  const val = (e) => clamp((e.clientX - rect.left) / rect.width, 0, 1);
  el.addEventListener('pointerdown', (e) => {
    rect = el.getBoundingClientRect();
    r.dragging = true;
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
    const v = val(e);
    el.style.setProperty('--p', v);
    onInput?.(v);
  });
  el.addEventListener('pointermove', (e) => {
    if (!r.dragging) return;
    const v = val(e);
    el.style.setProperty('--p', v);
    onInput?.(v);
  });
  const end = (e) => {
    if (!r.dragging) return;
    r.dragging = false;
    el.classList.remove('drag');
    onCommit?.(val(e));
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', () => {
    r.dragging = false;
    el.classList.remove('drag');
  });
  el.addEventListener('keydown', (e) => {
    const cur = Number(getComputedStyle(el).getPropertyValue('--p')) || 0;
    const d = ['ArrowRight', 'ArrowUp'].includes(e.key) ? 0.05 : ['ArrowLeft', 'ArrowDown'].includes(e.key) ? -0.05 : 0;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const v = clamp(cur + d, 0, 1);
    el.style.setProperty('--p', v);
    onCommit?.(v);
  });
  ranges.push(r);
  return r;
}
for (const el of $$('.progress'))
  makeRange(el, {
    kind: 'seek',
    onInput: (v) => $$('.t-pos').forEach((el) => (el.textContent = fmt(v * S.player.state.duration))),
    onCommit: (v) => S.player.seek(v * S.player.state.duration),
  });
for (const el of $$('.volume')) makeRange(el, { kind: 'volume', onInput: (v) => S.player.setVolume(v), onCommit: (v) => S.player.setVolume(v) });
// scroll the mouse wheel over a volume slider to change the volume
for (const el of $$('.volume'))
  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      S.player?.setVolume(clamp((S.player.state.volume ?? 0.7) - Math.sign(e.deltaY) * 0.05, 0, 1));
    },
    { passive: false },
  );

// ---------- player wiring ----------
let mainPlayer = null; // Spotify (or the demo)
let localPlayer = null; // your own files
function wirePlayer(p) {
  S.player = p;
  mainPlayer = p;
  p.addEventListener('change', onPlayerChange);
  p.addEventListener('error', (e) => toast(e.detail, 'error', 6500));
  p.addEventListener('ready', () => toast(isNative ? 'Ready to play right here in Spotifier.' : 'Browser player connected. Pick a song to play here.', 'ok'));
  onPlayerChange();
}

function getLocalPlayer() {
  if (!localPlayer) {
    localPlayer = new LocalPlayer();
    localPlayer.addEventListener('change', onPlayerChange);
    localPlayer.addEventListener('error', (e) => toast(e.detail, 'error'));
  }
  return localPlayer;
}
/** Switches between Spotify and your own files (the other one pauses). */
function usePlayer(p) {
  if (!p || S.player === p) return;
  if (S.player && !S.player.state.paused) S.player.toggle();
  S.player = p;
  onPlayerChange();
}

const shown = {}; // what the UI currently shows, so we only touch the DOM on real changes
function changed(key, value) {
  if (shown[key] === value) return false;
  shown[key] = value;
  return true;
}

function onPlayerChange() {
  const s = S.player.state;
  const t = s.track;
  if ((t?.id ?? null) !== S.trackId) {
    S.trackId = t?.id ?? null;
    onTrack(t);
  }
  if (changed('paused', s.paused)) {
    for (const b of $$('.play-toggle')) {
      b.innerHTML = s.paused ? icons.play : icons.pause;
      b.setAttribute('aria-label', s.paused ? 'Play' : 'Pause');
    }
  }
  document.documentElement.classList.toggle('is-playing', !s.paused && !!t);
  if (changed('shuffle', s.shuffle)) $$('[data-act="shuffle"]').forEach((b) => b.classList.toggle('on', s.shuffle));
  if (changed('repeat', s.repeat))
    $$('[data-act="repeat"]').forEach((b) => {
      b.classList.toggle('on', s.repeat !== 'off');
      b.innerHTML = s.repeat === 'track' ? icons.repeatOne : icons.repeat;
    });
  if (changed('volume', s.volume)) for (const r of ranges) if (r.kind === 'volume' && !r.dragging) r.el.style.setProperty('--p', s.volume);
  if (changed('muted', s.volume === 0)) $$('[data-act="mute"]').forEach((b) => (b.innerHTML = s.volume === 0 ? icons.mute : icons.volume));
  const remote = S.player.remote;
  // a small glass light at the bottom of Now Playing; tap it to pick a device
  if (changed('device', `${s.device}|${!!remote}`)) {
    const light = $('.device-light');
    light.hidden = !s.device;
    light.classList.toggle('remote', !!remote);
    light.title = s.device ? `Playing on ${s.device}` : '';
    light.setAttribute('aria-label', s.device ? `Playing on ${s.device}. Choose device` : 'Choose device');
  }
  syncNowPlaying();
}

// Android: while music plays inside Spotifier, show the "now playing" notification
// (it also keeps the app alive in the background). Hidden after 5 minutes on pause.
let msReady = false;
function webMediaSession() {
  if (isNative || !('mediaSession' in navigator) || !S.player) return;
  const s = S.player.state;
  const t = s.track;
  if (!msReady) {
    msReady = true;
    const on = (a, f) => {
      try {
        navigator.mediaSession.setActionHandler(a, f);
      } catch {
        /* not supported */
      }
    };
    on('play', () => S.player.state.paused && S.player.toggle());
    on('pause', () => !S.player.state.paused && S.player.toggle());
    on('nexttrack', () => S.player.next());
    on('previoustrack', () => S.player.prev());
    on('seekto', (d) => S.player.seek(d.seekTime * 1000));
  }
  if (t && changed('msTrack', t.id))
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.name, artist: t.artists, album: t.album, artwork: t.image ? [{ src: t.image, sizes: '640x640' }] : [] });
  navigator.mediaSession.playbackState = !t ? 'none' : s.paused ? 'paused' : 'playing';
}

let pausedAt = 0;
function syncNowPlaying() {
  webMediaSession();
  if (!isNative || !S.player) return;
  const s = S.player.state;
  if (!S.player.sdkActive || !s.track) return hideNowPlaying();
  if (s.paused) {
    pausedAt ||= Date.now();
    if (Date.now() - pausedAt > 5 * 60_000) return hideNowPlaying();
  } else pausedAt = 0;
  showNowPlaying({
    title: s.track.name,
    artist: s.track.artists,
    album: s.track.album,
    artUrl: s.track.image,
    playing: !s.paused,
    position: S.player.position(),
    duration: s.duration,
  });
}
setInterval(syncNowPlaying, 15_000);
// controls from the Now Bar, status bar chip, lock screen, quick settings and the notification
onNowPlayingAction((a, position) => {
  const p = S.player;
  if (!p) return;
  if (a === 'play' && p.state.paused) p.toggle();
  else if (a === 'pause' && !p.state.paused) p.toggle();
  else if (a === 'toggle') p.toggle();
  else if (a === 'next') p.next();
  else if (a === 'prev') p.prev();
  else if (a === 'seek' && position != null) p.seek(position);
});

async function onTrack(t) {
  if (t?.explicit && S.settings.skipExplicit && !isDemo()) {
    toast('Skipped an explicit song');
    S.player.next();
  }
  $('.np-album').textContent = t?.album || '—';
  $('.album-row').hidden = !t?.album;
  aboutFor = null;
  if (aboutVisible) loadAbout();
  const art = t?.image || PLACEHOLDER;
  const newArt = changed('art', art);
  if (newArt) {
    $$('.np-art').forEach((img) => (img.src = art));
    $$('.art-melt canvas.melt').forEach((cv) => paintMelt(cv, t?.image));
    fx.setArt(t?.image || '');
  }
  $$('.np-title').forEach((el) => {
    el.textContent = t?.name || 'Nothing playing';
    el.dataset.text = el.textContent;
  });
  $$('.np-artist').forEach((el) => (el.textContent = t ? t.artists : 'Pick something from your library'));
  $$('.np-name').forEach((el) => (el.textContent = t?.name || 'Nothing playing'));
  $$('.np-artist-small').forEach((el) => (el.textContent = t?.artists || 'Pick a song to start'));
  const off = lyricOffset(t);
  lyMain.setOffset(off);
  lyImm.setOffset(off);
  if (t && S.sleep?.endOfSong && S.sleep.track && S.sleep.track !== t.id) {
    S.sleep = null;
    if (!S.player.state.paused) S.player.toggle();
    toast('Sleep timer: paused at the end of the song');
  }
  $('.np-context').textContent = S.context;
  document.title = t ? `${t.name} · ${t.artists}` : 'Spotifier';
  if (newArt)
    $$('.art-frame').forEach((f) => {
      f.classList.remove('swap');
      void f.offsetWidth;
      f.classList.add('swap');
    });
  markPlayingRows();
  fx.pulse(1);
  loadLyrics(t);
  checkSaved();
  if (newArt) artBrightness(t?.image).then((b) => t?.id === S.trackId && document.documentElement.classList.toggle('art-bright', b > 0.6));
  const pal = t?.image ? await extractPalette(t.image) : null;
  if (t?.id === S.trackId) {
    S.palette = pal;
    theme();
  }
}

// PC sidebar: your playlists, Apple Music style
function renderSideList() {
  const box = $('#side-list');
  if (!box) return;
  const sq = ($('#side-filter')?.value || '').trim().toLowerCase();
  const here = location.hash.match(/^#\/playlist\/([^/?]+)/)?.[1];
  box.innerHTML =
    (S.playlists || [])
      .filter((p) => !sq || p.name.toLowerCase().includes(sq))
      .slice(0, sq ? 300 : 80)
      .map(
        (p) => `<a class="side-item ${p.id === here ? 'on' : ''}" href="#/playlist/${esc(p.id)}" title="${esc(p.name)}">
          ${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" />` : '<i class="side-ph"></i>'}<span>${esc(p.name)}</span></a>`,
      )
      .join('') || `<p class="side-empty">${sq ? 'No matches' : 'Your playlists show up here'}</p>`;
}
addEventListener('hashchange', renderSideList);
$('#side-filter')?.addEventListener('input', renderSideList);

function markPlayingRows() {
  $$('[data-tid]').forEach((row) => row.classList.toggle('playing', row.dataset.tid === S.trackId));
}

// ---------- save / share / device ----------
async function checkSaved() {
  const t = S.player.state.track;
  S.saved = false;
  if (t && isDemo()) S.saved = S.demoSaved.has(t.id);
  else if (t?.uri?.startsWith('spotify:')) {
    try {
      S.saved = !!(await Spotify.isSaved(t.uri));
    } catch {
      /* ignore */
    }
  }
  renderSaved();
}
function renderSaved() {
  $$('[data-act="save"]').forEach((b) => {
    b.classList.toggle('on', S.saved);
    b.innerHTML = S.saved ? icons.heart : icons.heartOutline;
    b.setAttribute('aria-label', S.saved ? 'Remove from Liked Songs' : 'Save to Liked Songs');
  });
}

async function toggleSave() {
  const t = S.player.state.track;
  if (t?.local) return toast('Songs from your files can’t be saved to Spotify.');
  if (!t) return toast('Play something first.');
  const next = !S.saved;
  if (isDemo()) next ? S.demoSaved.add(t.id) : S.demoSaved.delete(t.id);
  else {
    try {
      await Spotify.setSaved(t.uri, next);
    } catch (e) {
      return toast(e.status === 403 ? 'Spotify didn’t allow saving. Disconnect and connect again to grant the new permission.' : e.message, 'error');
    }
  }
  S.saved = next;
  renderSaved();
  fx.pulse(0.6);
  toast(next ? 'Saved to Liked Songs' : 'Removed from Liked Songs');
}

async function shareUrl(url, title) {
  try {
    if (navigator.share) await navigator.share({ title, url });
    else {
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    }
  } catch {
    /* cancelled */
  }
}
function shareTrack() {
  const t = S.player.state.track;
  if (!t) return toast('Play something first.');
  shareUrl(t.demo ? location.href : `https://open.spotify.com/track/${t.uri.split(':').pop()}`, `${t.name} · ${t.artists}`);
}

async function devicePicker() {
  if (isDemo()) return toast('Connect your Spotify account to choose a device.');
  showModal('<div class="modal-card lg"><h2 class="title">Devices</h2><div class="loader"><i></i><i></i><i></i></div></div>');
  try {
    const { devices = [] } = (await Spotify.devices()) || {};
    const list = devices
      .map(
        (d) => `<button class="row device ${d.is_active ? 'on' : ''}" data-device="${esc(d.id)}">
          <span class="row-icon">${icons.device}</span>
          <span class="row-meta"><b>${esc(d.name)}${d.id === S.player.deviceId ? ' (this browser)' : ''}</b><span>${esc(d.type)}${d.is_active ? ' · playing' : ''}</span></span></button>`,
      )
      .join('');
    showModal(`<div class="modal-card lg">
      <h2 class="title">Devices</h2>
      <p class="muted">Choose where your music plays.</p>
      <div class="rows">${list || `<p class="muted">${isNative ? 'No devices yet. Open the Spotify app once, then come back.' : 'No devices found. Open Spotify on your phone or computer, or wait for the browser player to connect.'}</p>`}</div>
      <div class="modal-actions">
        ${isNative ? `<button class="pill-white" data-act="open-spotify">${icons.music} Open Spotify</button>` : ''}
        <button class="pill" data-act="close-modal">Close</button>
      </div></div>`);
  } catch (e) {
    closeModal();
    toast(e.message, 'error');
  }
}

function moreMenu() {
  showModal(`<div class="modal-card lg menu">
    <button class="row" data-act="queue"><span class="row-icon">${icons.queue}</span><span class="row-meta"><b>Up next</b></span></button>
    <button class="row" data-act="share"><span class="row-icon">${icons.share}</span><span class="row-meta"><b>Share song</b></span></button>
    <button class="row" data-act="device"><span class="row-icon">${icons.device}</span><span class="row-meta"><b>Choose device</b></span></button>
    <button class="row" data-act="immersive-from-menu"><span class="row-icon">${icons.lyrics}</span><span class="row-meta"><b>Full screen lyrics</b></span></button>
    <button class="row" data-act="lyrics-timing"><span class="row-icon">${icons.clock}</span><span class="row-meta"><b>Lyrics timing</b></span></button>
    <button class="row" data-act="mix-mode"><span class="row-icon">${icons.sliders}</span><span class="row-meta"><b>Mix mode</b>${S.settings.mixMode ? '<span>On</span>' : ''}</span></button>
    <button class="row" data-act="sleep"><span class="row-icon">${icons.moon}</span><span class="row-meta"><b>Sleep timer</b>${S.sleep ? '<span>On</span>' : ''}</span></button>
    <button class="row" data-act="settings"><span class="row-icon">${icons.user}</span><span class="row-meta"><b>Settings</b></span></button>
    <button class="pill wide" data-act="close-modal">Close</button>
  </div>`);
}

// ---------- queue ----------
async function refreshQueue() {
  const p = S.player;
  if (p.mode === 'demo') S.queue = p.queue.slice(p.index + 1).concat(p.queue.slice(0, p.index));
  else {
    try {
      const q = await Spotify.queue();
      S.queue = (q?.queue || []).map((x) => normTrack(x)).filter(Boolean).slice(0, 20);
    } catch {
      S.queue = [];
    }
  }
}

async function queueMenu() {
  await refreshQueue();
  showModal(`<div class="modal-card lg menu queue-menu">
    <h2 class="title">Up next</h2>
    <div class="list rows">${S.queue.length ? S.queue.map((t, i) => trackRow(t, i, { attr: 'data-qi' })).join('') : '<p class="muted pad">Nothing queued after this song.</p>'}</div>
    <button class="pill wide" data-act="close-modal">Close</button>
  </div>`);
  markPlayingRows();
}

// ---------- about the artist (loads only when you scroll to it) ----------
let aboutFor = null;
let aboutVisible = false;
new IntersectionObserver(
  (entries) => {
    aboutVisible = entries.some((e) => e.isIntersecting);
    if (aboutVisible) loadAbout();
  },
  { root: $('#player'), rootMargin: '300px 0px' },
).observe($('#about'));

async function loadAbout() {
  const t = S.player?.state.track;
  const body = $('#about-body');
  if (!t || S.settings.showArtist === false || aboutFor === t.id) return;
  if (t.local) {
    body.innerHTML = '<p class="muted">This song is from your files.</p>';
    aboutFor = t.id;
    return;
  }
  aboutFor = t.id;
  const refs = t.artistRefs?.length ? t.artistRefs : [{ id: null, name: t.artistList?.[0] || t.artists }];
  body.innerHTML = '<div class="about-skeleton"></div>';
  const info = await getArtistInfo(refs[0], { demo: isDemo(), fallbackImage: t.image }).catch(() => null);
  if (aboutFor !== t.id) return;
  if (!info) {
    body.innerHTML = '<p class="muted">Couldn’t load artist info right now.</p>';
    return;
  }
  const stats = [info.followers != null ? `${compactNumber(info.followers)} followers` : '', info.description].filter(Boolean).join(' · ');
  body.innerHTML = `
    <div class="about-card">
      ${info.image ? `<img class="about-img" src="${esc(info.image)}" alt="" loading="lazy" />` : ''}
      <div class="about-meta"><b>${esc(info.name)}</b>${stats ? `<span>${esc(stats)}</span>` : ''}</div>
    </div>
    ${info.bio ? `<p class="about-bio" data-act="toggle-bio" role="button" tabindex="0">${esc(info.bio)}</p>` : '<p class="muted">No bio found for this artist yet.</p>'}
    ${info.genres?.length ? `<div class="chips-row">${info.genres.slice(0, 5).map((g) => `<span class="tag">${esc(g)}</span>`).join('')}</div>` : ''}
    ${refs.length > 1 ? `<p class="kicker also">Also on this song</p><div class="chips-row">${refs.slice(1).map((r) => `<button class="tag" data-artist="${esc(r.name)}">${esc(r.name)}</button>`).join('')}</div>` : ''}
    <div class="about-actions">
      <button class="pill" data-artist="${esc(info.name)}">Songs by ${esc(info.name)}</button>
      ${info.wikiUrl ? `<button class="text-btn" data-ext="${esc(info.wikiUrl)}">Bio from Wikipedia</button>` : ''}
    </div>`;
}

// ---------- rows & cards ----------
const trackCache = new Map(); // id -> track, for the song menu
function trackRow(t, i, { attr = 'data-ci', art = true, num = false } = {}) {
  trackCache.set(t.id, t);
  return `<button class="row" ${attr}="${i}" data-tid="${esc(t.id)}">
    ${num ? `<span class="row-num">${i + 1}</span>` : ''}
    ${art ? `<img src="${esc(t.image || PLACEHOLDER)}" alt="" loading="lazy" />` : ''}
    <span class="row-meta"><b>${esc(t.name)}</b><span>${t.explicit ? '<i class="e-badge" title="Explicit">E</i>' : ''}${esc(t.artists)}</span></span>
    <span class="row-eq">${eqBars}</span>
    <span class="row-dur">${fmt(t.duration)}</span></button>`;
}

// ---------- playing things ----------
function playFrom(tracks, index, contextUri, contextName) {
  if (tracks[index]?.local) {
    const mine = tracks.filter((t) => t.local);
    const lp = getLocalPlayer();
    usePlayer(lp);
    S.context = contextName || 'Your files';
    $('.np-context').textContent = S.context;
    return lp.play({ tracks: mine, index: mine.indexOf(tracks[index]) });
  }
  if (S.player?.mode === 'local') usePlayer(mainPlayer);
  const p = S.player;
  if (contextName) {
    S.context = contextName;
    $('.np-context').textContent = contextName;
  }
  if (p.mode === 'demo') return p.play({ tracks, index });
  const t = tracks[index];
  if (contextUri && t) return p.play({ contextUri, offsetUri: t.uri });
  if (contextUri) return p.play({ contextUri });
  return p.play({ uris: tracks.slice(index, index + 100).map((x) => x.uri) });
}

// A single song (from search or Recently played) is followed by similar songs, like Spotify's radio
async function playWithRadio(list, index, name) {
  const t = list[index];
  if (isDemo() || S.settings.songRadio === false || !t?.uri) return playFrom(list, index, null, name);
  try {
    const { songRadio } = await import('./radio.js');
    const radio = await Promise.race([songRadio(t, { skipExplicit: !!S.settings.skipExplicit }), new Promise((r) => setTimeout(() => r(null), 2500))]);
    if (radio?.length >= 3) return playFrom([t, ...radio], 0, null, `${t.name} Radio`);
  } catch {
    /* fall through */
  }
  return playFrom(list, index, null, name);
}

// ---------- data ----------
async function loadLibrary() {
  if (isDemo()) {
    S.playlists = demoPlaylists().map((p) => ({ id: p.id, name: p.name, image: p.image, owner: p.owner, count: p.tracks.length }));
    S.recent = demoTracks();
  } else {
    const allPlaylists = async () => {
      const items = [];
      for (let off = 0; off < 2000; off += 50) {
        const r = await api(`/me/playlists?limit=50&offset=${off}`);
        items.push(...(r?.items || []));
        if (!r?.next) break;
      }
      return { items };
    };
    const [pl, rec] = await Promise.allSettled([allPlaylists(), Spotify.recent()]);
    if (pl.status === 'fulfilled')
      S.playlists = (pl.value?.items || []).filter(Boolean).map((p) => ({
        id: p.id,
        uri: p.uri,
        name: p.name,
        image: bestImage(p.images, 300),
        owner: p.owner?.display_name,
        ownerId: p.owner?.id,
        count: p.tracks?.total ?? p.items?.total,
      }));
    if (rec.status === 'fulfilled') {
      const seen = new Set();
      S.recent = (rec.value?.items || []).map((i) => normTrack(i.track)).filter((t) => t && !seen.has(t.id) && seen.add(t.id));
    }
  }
  renderSideList();
  const r = route();
  if (['home', 'library'].includes(r.name)) render();
}

async function fetchCollection(kind, id) {
  if (isDemo()) {
    if (kind === 'liked') {
      const tracks = demoTracks().filter((t) => S.demoSaved.has(t.id));
      return { type: 'Playlist', name: 'Liked Songs', sub: `${tracks.length} songs`, image: '', tracks, note: tracks.length ? '' : 'Tap the heart on a song to save it here.' };
    }
    const p = demoPlaylists().find((x) => x.id === id);
    if (!p) throw new Error('Not found');
    return { type: 'Playlist', name: p.name, sub: `${p.description} · ${p.tracks.length} songs`, image: p.image, tracks: p.tracks };
  }
  if (kind === 'liked') {
    const r = await Spotify.saved();
    return { type: 'Playlist', name: 'Liked Songs', sub: `${r.total ?? r.items.length} songs`, image: '', tracks: r.items.map((i) => normTrack(i.track)).filter(Boolean) };
  }
  if (kind === 'album') {
    const a = await Spotify.album(id);
    return {
      type: 'Album',
      name: a.name,
      sub: `${a.artists.map((x) => x.name).join(', ')} · ${a.release_date?.slice(0, 4) || ''}`,
      image: bestImage(a.images),
      contextUri: a.uri,
      share: `https://open.spotify.com/album/${a.id}`,
      tracks: (a.tracks?.items || []).map((t) => normTrack(t, a)),
    };
  }
  const p = await Spotify.playlist(id);
  let tracks = [];
  let note = '';
  try {
    const items = await Spotify.playlistItems(id);
    tracks = (items?.items || []).map(playlistEntryTrack).filter((t) => t?.uri && !t.is_local).map((t) => normTrack(t));
  } catch (e) {
    if (e.status === 403) note = 'Spotify only lets apps list the songs of playlists you own or collaborate on. You can still press Play.';
    else throw e;
  }
  return {
    type: 'Playlist',
    name: p.name,
    sub: `${p.owner?.display_name || ''}${tracks.length ? ` · ${tracks.length} songs` : ''}`,
    image: bestImage(p.images),
    contextUri: p.uri,
    share: `https://open.spotify.com/playlist/${p.id}`,
    tracks,
    note,
  };
}

// ---------- routing & pages ----------
function route() {
  const [name = 'home', id] = location.hash.replace(/^#\/?/, '').split('/');
  return { name: name || 'home', id };
}
addEventListener('hashchange', () => render(true));

let renderReq = 0;
function setView(html) {
  view.innerHTML = `<div class="page">${html}</div>`;
  hydrateIcons(view);
  markPlayingRows();
}

async function render(scrollTop = false) {
  const my = ++renderReq;
  const r = route();
  setActiveTab(['home', 'library', 'liked', 'search', 'settings'].includes(r.name) ? r.name : null);
  if (scrollTop) view.scrollTo({ top: 0 });
  view.dataset.page = r.name;
  if (r.name === 'library') return renderLibrary();
  if (r.name === 'search') return renderSearch();
  if (r.name === 'settings') return renderSettingsPage();
  if (r.name === 'mix') return renderMix();
  if (r.name === 'local') return renderLocal();
  if (r.name === 'wrapped') return renderWrapped();
  if (['liked', 'playlist', 'album'].includes(r.name)) return renderCollection(r.name, r.id, my);
  return renderHome();
}

function setActiveTab(name) {
  $$('[data-tab]').forEach((t) => t.classList.toggle('on', t.dataset.tab === name));
  placeTabPill();
}
function placeTabPill() {
  const pill = $('.tab-pill');
  const on = $('.tabbar [data-tab].on');
  pill.style.opacity = on ? 1 : 0;
  if (on) {
    pill.style.left = `${on.offsetLeft}px`;
    pill.style.width = `${on.offsetWidth}px`;
    // on a PC the tabs run down a sidebar, so the pill moves vertically too
    const side = matchMedia('(min-width: 1000px)').matches;
    pill.style.top = side ? `${on.offsetTop}px` : '';
    pill.style.height = side ? `${on.offsetHeight}px` : '';
  }
}
addEventListener('resize', placeTabPill);
initTabDrag({
  bar: $('.tabbar'),
  pill: $('.tab-pill'),
  vertical: () => matchMedia('(min-width: 1000px)').matches,
  enabled: () => S.settings.liquidDrag !== false,
  onPick: (tab) => {
    const href = tab.getAttribute('href');
    if (location.hash === href) placeTabPill();
    else location.hash = href;
    haptic();
  },
  onCancel: placeTabPill,
});

function renderHome() {
  S.recent.forEach((t) => trackCache.set(t.id, t));
  const first = S.me?.display_name?.split(' ')[0];
  const avatar = S.me?.images?.length ? bestImage(S.me.images, 120) : '';
  const chip = S.chip;
  const quick = [{ liked: true, name: 'Liked Songs' }, ...S.playlists.slice(0, 5)];
  setView(`
    <header class="page-top">
      <button class="circle lg avatar" data-act="settings" aria-label="You and settings">${avatar ? `<img src="${esc(avatar)}" alt="" />` : icons.user}</button>
      <div class="chips lg" role="tablist">${[['all', 'All'], ['playlists', 'Playlists'], ['recent', 'Recent']]
        .map(([k, l]) => `<button role="tab" data-chip="${k}" class="${chip === k ? 'on' : ''}" aria-selected="${chip === k}">${l}</button>`)
        .join('')}</div>
    </header>
    <span class="date-kicker">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
    <h1 class="title page-title" data-text="">${greeting()}${first ? `, ${esc(first)}` : ''}</h1>
    ${
      isDemo()
        ? `<div class="card lg demo-card"><div><b>You’re exploring the demo</b><span class="muted">Connect Spotify Premium to play your own music.</span></div><button class="pill-white" data-act="connect">Connect</button></div>`
        : ''
    }
    ${
      chip !== 'recent'
        ? `<div class="quick-grid">${quick
            .map((q) =>
              q.liked
                ? `<button class="quick lg" data-open-liked><span class="liked-art">${icons.heart}</span><span>Liked Songs</span></button>`
                : `<button class="quick lg" data-open-playlist="${esc(q.id)}"><img src="${esc(q.image || PLACEHOLDER)}" alt="" loading="lazy" /><span>${esc(q.name)}</span></button>`,
            )
            .join('')}</div>`
        : ''
    }
    ${chip === 'all' && S.settings.homeWrapped !== false ? `<a class="mix-card lg wr-entry" href="#/wrapped"><span class="mix-orb">${icons.music}</span><span><b>Your Wrapped</b><small>Your top artists and songs, any time</small></span>${icons.chevronRight}</a>` : ''}
    ${chip === 'all' && S.settings.homeMix !== false ? `<a class="mix-card lg" href="#/mix"><span class="mix-orb">${icons.sparkle}</span><span><b>Make a mix</b><small>Describe a vibe, get a playlist</small></span>${icons.chevronRight}</a>` : ''}
    ${
      chip !== 'playlists' && S.recent.length && (chip === 'recent' || S.settings.homeJump !== false)
        ? `<h2 class="section">Jump back in</h2>
          <div class="hero-row">${S.recent
            .slice(0, 10)
            .map(
              (t, i) => `<button class="hero-card" data-ri="${i}" data-tilt="5" data-tid="${esc(t.id)}">
                <img src="${esc(t.image || PLACEHOLDER)}" alt="" loading="lazy" />
                <span class="hero-meta"><span class="kicker">Recently played</span><b>${esc(t.name)}</b><span>${esc(t.artists)}</span></span>
              </button>`,
            )
            .join('')}</div>`
        : ''
    }
    ${
      chip !== 'recent' && (chip === 'playlists' || S.settings.homePlaylists !== false)
        ? `<h2 class="section">Your playlists</h2>
          <div class="square-row">${
            S.playlists
              .map(
                (p) => `<button class="sq" data-open-playlist="${esc(p.id)}" data-tilt="8">
                  <img src="${esc(p.image || PLACEHOLDER)}" alt="" loading="lazy" />
                  <b>${esc(p.name)}</b><span>${p.count != null ? `${p.count} songs` : esc(p.owner || '')}</span></button>`,
              )
              .join('') || '<p class="muted">No playlists yet.</p>'
          }</div>`
        : ''
    }
    ${chip === 'recent' ? `<div class="list rows">${S.recent.map((t, i) => trackRow(t, i, { attr: 'data-ri' })).join('') || '<p class="muted pad">Nothing played yet.</p>'}</div>` : ''}
  `);
}

function renderLibrary() {
  setView(`
    <h1 class="title page-title">Library</h1>
    <div class="lib-cards">
      <button class="quick lg wide" data-open-liked><span class="liked-art">${icons.heart}</span><span><b>Liked Songs</b><small>${isDemo() ? 'Songs you save in the demo' : 'Your saved songs'}</small></span></button>
      <a class="quick lg wide" href="#/local"><span class="liked-art files-art">${icons.music}</span><span><b>Your files</b><small>Songs from your phone or PC</small></span></a>
      <a class="quick lg wide" href="#/wrapped"><span class="liked-art wr-art">${icons.sparkle}</span><span><b>Wrapped</b><small>Your top artists and songs</small></span></a>
    </div>
    <div class="lib-bar">
      <label class="search-field lg"><span data-icon="search"></span><input id="lib-filter" type="search" placeholder="Search your ${S.playlists.length || ''} playlists" autocomplete="off" value="${esc(S.libQuery || '')}" /></label>
      <div class="seg lg" role="group">${[['recent', 'Recent'], ['az', 'A–Z'], ['owner', 'Creator']]
        .map(([v, l]) => `<button data-seg="libSort" data-val="${v}" class="${(S.settings.libSort || 'recent') === v ? 'on' : ''}">${l}</button>`)
        .join('')}</div>
      <button class="circle lg" data-act="lib-view" aria-label="Switch between list and grid" title="List or grid">${S.settings.libView === 'grid' ? icons.queue : icons.grid}</button>
    </div>
    <div id="lib-list"></div>`);
  $('#lib-filter').addEventListener('input', (e) => {
    S.libQuery = e.target.value;
    drawLibList();
  });
  drawLibList();
}
function drawLibList() {
  const box = $('#lib-list');
  if (!box) return;
  const q = (S.libQuery || '').trim().toLowerCase();
  let list = S.playlists.filter((p) => !q || `${p.name} ${p.owner || ''}`.toLowerCase().includes(q));
  const sort = S.settings.libSort || 'recent';
  if (sort === 'az') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'owner') list = [...list].sort((a, b) => (a.owner || '').localeCompare(b.owner || '') || a.name.localeCompare(b.name));
  const head = `<h2 class="section">Playlists <small class="count">${list.length}${q ? ` of ${S.playlists.length}` : ''}</small></h2>`;
  if (!list.length) return (box.innerHTML = head + `<p class="muted pad">${q ? 'No playlists match that.' : 'No playlists yet.'}</p>`);
  box.innerHTML =
    head +
    (S.settings.libView === 'grid'
      ? `<div class="lib-grid">${list
          .map((p) => `<button class="sq" data-open-playlist="${esc(p.id)}" data-tilt="8"><img src="${esc(p.image || PLACEHOLDER)}" alt="" loading="lazy" /><b>${esc(p.name)}</b><span>${esc(p.owner || '')}</span></button>`)
          .join('')}</div>`
      : `<div class="list rows">${list
          .map(
            (p) => `<button class="row" data-open-playlist="${esc(p.id)}">
            <img src="${esc(p.image || PLACEHOLDER)}" alt="" loading="lazy" />
            <span class="row-meta"><b>${esc(p.name)}</b><span>${esc(p.owner || '')}${p.count != null ? ` · ${p.count} songs` : ''}</span></span></button>`,
          )
          .join('')}</div>`);
}

// ---------- your own songs ----------
async function renderLocal() {
  setView(`
    <button class="circle lg back-fab" data-act="back" aria-label="Back" data-icon="back"></button>
    <h1 class="title page-title">Your files</h1>
    <p class="muted">Songs from your ${isNative ? 'phone' : 'computer'}. They stay on this device, and lyrics still work when the file has the song's name and artist.</p>
    <div class="coll-actions local-actions">
      <label class="pill-white file-btn">${icons.music}<span>Add songs</span><input type="file" accept="audio/*,.mp3,.m4a,.aac,.flac,.wav,.ogg,.opus" multiple data-add-files hidden /></label>
      <button class="circle lg" data-act="local-shuffle" aria-label="Shuffle your files" title="Shuffle">${icons.shuffle}</button>
    </div>
    ${isNative ? '' : '<p class="fine">Tip: you can also drop audio files anywhere on the window.</p>'}
    <div id="local-list"><div class="loader"><i></i><i></i><i></i></div></div>`);
  try {
    S.localTracks = await listLocal();
  } catch {
    S.localTracks = [];
  }
  const box = $('#local-list');
  if (!box) return;
  box.innerHTML = S.localTracks.length
    ? `<div class="list rows">${S.localTracks.map((t, i) => trackRow(t, i, { attr: 'data-li' })).join('')}</div>`
    : '<p class="muted pad">No songs yet. Press “Add songs” and pick audio files (MP3, M4A, FLAC, WAV, OGG).</p>';
  markPlayingRows();
}
async function importFiles(files) {
  const list = [...(files || [])];
  if (!list.length) return;
  toast(`Adding ${list.length} file${list.length > 1 ? 's' : ''}…`);
  const n = await addFiles(list).catch(() => 0);
  toast(n ? `Added ${n} song${n > 1 ? 's' : ''} to Your files` : 'Those files aren’t songs Spotifier can play.', n ? 'ok' : 'warn');
  if (route().name === 'local') renderLocal();
  else if (n) location.hash = '#/local';
}
// drop audio files anywhere on the window (PC)
addEventListener('dragover', (e) => {
  if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) e.preventDefault();
});
addEventListener('drop', (e) => {
  const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|flac|wav|ogg|opus)$/i.test(f.name));
  if (!files.length) return;
  e.preventDefault();
  importFiles(files);
});

// ---------- Wrapped ----------
async function renderWrapped() {
  const { RANGES, loadWrapped, wrappedHTML } = await wrappedMod();
  const range = S.wrRange || 'medium_term';
  setView(`
    <button class="circle lg back-fab" data-act="back" aria-label="Back" data-icon="back"></button>
    <div class="wr-head">
      <h1 class="title page-title">Wrapped</h1>
      <div class="chips lg" role="tablist">${Object.entries(RANGES)
        .map(([k, l]) => `<button role="tab" data-wr-range="${k}" class="${range === k ? 'on' : ''}">${l}</button>`)
        .join('')}</div>
    </div>
    <div class="wr-deck" id="wr-deck"><div class="wr-card"><div class="loader"><i></i><i></i><i></i></div></div></div>
    <div class="wr-nav"><button class="circle lg" data-wr-step="-1" aria-label="Previous card" data-icon="back"></button><span class="wr-dots" id="wr-dots"></span><button class="circle lg" data-wr-step="1" aria-label="Next card" data-icon="chevronRight"></button></div>`);
  const deck = $('#wr-deck');
  try {
    S.wrapped = await loadWrapped(range, isDemo() ? demoTracks() : null);
  } catch (e) {
    if (deck)
      deck.innerHTML = `<div class="wr-card wr-empty"><h2>Couldn’t load your Wrapped</h2><p>${
        e.status === 403 || e.status === 401 ? 'Spotify needs permission to see your top artists. Disconnect in You, then connect again.' : esc(e.message || 'Try again in a moment.')
      }</p></div>`;
    return;
  }
  if (!deck || route().name !== 'wrapped') return;
  S.wrapped.tracks.forEach((t) => trackCache.set(t.id, t));
  deck.innerHTML = wrappedHTML(S.wrapped, PLACEHOLDER);
  const cards = [...deck.children];
  const dots = $('#wr-dots');
  dots.innerHTML = cards.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('');
  deck.addEventListener(
    'scroll',
    () => {
      const i = Math.round(deck.scrollLeft / Math.max(1, deck.clientWidth));
      [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
    },
    { passive: true },
  );
}

function renderSearch() {
  setView(`
    <h1 class="title page-title">Search</h1>
    <label class="search-field lg"><span data-icon="search"></span><input id="search-input" type="search" placeholder="Songs, artists, albums, playlists" autocomplete="off" value="${esc(S.query)}" /></label>
    <div id="search-results"></div>`);
  const input = $('#search-input');
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => runSearch(input.value.trim()), 320);
  });
  if (!isNative) input.focus({ preventScroll: true });
  runSearch(S.query);
}

const RQ = 'spotifier.recentSearches';
function recentSearches() {
  try {
    return JSON.parse(localStorage.getItem(RQ) || '[]');
  } catch {
    return [];
  }
}
function rememberSearch(q) {
  if (q.length < 2) return;
  let list = recentSearches().filter((r) => r.toLowerCase() !== q.toLowerCase());
  // typing "lil pe" then "lil peep" keeps only the finished search
  if (list[0] && (q.toLowerCase().startsWith(list[0].toLowerCase()) || list[0].toLowerCase().startsWith(q.toLowerCase()))) list.shift();
  list = [q, ...list].slice(0, 8);
  try {
    localStorage.setItem(RQ, JSON.stringify(list));
  } catch {
    /* private mode */
  }
}
let searchReq = 0;
async function runSearch(q) {
  S.query = q;
  const my = ++searchReq;
  const out = $('#search-results');
  if (!out) return;
  if (!q) {
    const recent = recentSearches();
    out.innerHTML = recent.length
      ? `<h2 class="section">Recent searches</h2><div class="chips-row recent-q">${recent.map((r) => `<button class="tag" data-q="${esc(r)}">${esc(r)}</button>`).join('')}<button class="text-btn" data-act="clear-recent-q">Clear</button></div>`
      : '<p class="muted pad">Find songs, artists, albums and playlists.</p>';
    return;
  }
  rememberSearch(q);
  out.innerHTML = '<div class="loader"><i></i><i></i><i></i></div>';
  let tracks = [], albums = [], playlists = [], artists = [];
  try {
    if (isDemo()) {
      const k = q.toLowerCase();
      tracks = demoTracks().filter((t) => `${t.name} ${t.artists} ${t.album}`.toLowerCase().includes(k));
      playlists = demoPlaylists()
        .filter((p) => p.name.toLowerCase().includes(k) || p.tracks.some((t) => tracks.includes(t)))
        .map((p) => ({ id: p.id, name: p.name, image: p.image, sub: p.owner }));
    } else {
      const r = await Spotify.search(q);
      tracks = (r.tracks?.items || []).filter(Boolean).map((t) => normTrack(t));
      albums = (r.albums?.items || []).filter(Boolean).map((a) => ({ id: a.id, name: a.name, image: bestImage(a.images, 300), sub: a.artists?.map((x) => x.name).join(', ') }));
      playlists = (r.playlists?.items || []).filter(Boolean).map((p) => ({ id: p.id, name: p.name, image: bestImage(p.images, 300), sub: p.owner?.display_name }));
      artists = (r.artists?.items || []).filter(Boolean).map((a) => ({ name: a.name, image: bestImage(a.images, 300) }));
    }
  } catch (e) {
    if (my === searchReq) out.innerHTML = `<p class="muted pad">${esc(e.message)}</p>`;
    return;
  }
  if (my !== searchReq) return;
  S.searchTracks = tracks;
  const squares = (items, attr, round = false) =>
    `<div class="square-row">${items
      .map(
        (x) => `<button class="sq ${round ? 'round' : ''}" ${attr(x)} data-tilt="8">
          <img src="${esc(x.image || PLACEHOLDER)}" alt="" loading="lazy" /><b>${esc(x.name)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ''}</button>`,
      )
      .join('')}</div>`;
  out.innerHTML =
    (tracks.length ? `<h2 class="section">Songs</h2><div class="list rows">${tracks.map((t, i) => trackRow(t, i, { attr: 'data-si' })).join('')}</div>` : '') +
    (artists.length ? `<h2 class="section">Artists</h2>${squares(artists, (a) => `data-artist="${esc(a.name)}"`, true)}` : '') +
    (albums.length ? `<h2 class="section">Albums</h2>${squares(albums, (a) => `data-open-album="${esc(a.id)}"`)}` : '') +
    (playlists.length ? `<h2 class="section">Playlists</h2>${squares(playlists, (p) => `data-open-playlist="${esc(p.id)}"`)}` : '') ||
    '<p class="muted pad">No results. Try different words.</p>';
  hydrateIcons(out);
  markPlayingRows();
}

async function renderCollection(kind, id, my) {
  setView(`<button class="circle lg back-fab" data-act="back" aria-label="Back" data-icon="back"></button><div class="loader top"><i></i><i></i><i></i></div>`);
  let info;
  try {
    info = await fetchCollection(kind, id);
  } catch (e) {
    if (my === renderReq) setView(`<button class="circle lg back-fab" data-act="back" aria-label="Back" data-icon="back"></button><p class="muted pad top">${esc(e.message)}</p>`);
    return;
  }
  if (my !== renderReq) return;
  S.collection = info;
  const art = info.image
    ? `<div class="art-melt" aria-hidden="true"><canvas class="melt coll-melt"></canvas></div><img class="coll-img" src="${esc(info.image)}" alt="" />`
    : `<div class="coll-img liked-art big">${icons.heart}</div>`;
  setView(`
    <button class="circle lg back-fab" data-act="back" aria-label="Back" data-icon="back"></button>
    <div class="coll">
      <div class="coll-hero">${art}
        <div class="coll-meta">
          <span class="kicker">${esc(info.type)}</span>
          <h1 class="title coll-title" data-text="${esc(info.name)}">${esc(info.name)}</h1>
          <p>${esc(info.sub)}</p>
          <div class="coll-actions">
            <button class="circle lg small" data-coll-shuffle aria-label="Shuffle">${icons.shuffle}</button>
            <button class="pill-white" data-coll-play>${icons.play}<span>Play</span></button>
            ${info.share ? `<button class="circle lg small" data-coll-share aria-label="Share">${icons.share}</button>` : '<span class="circle-spacer"></span>'}
          </div>
        </div>
      </div>
      ${info.note ? `<p class="note">${esc(info.note)}</p>` : ''}
      ${info.tracks.length ? `<div class="list rows tracklist">${info.tracks.map((t, i) => trackRow(t, i, { num: info.type === 'Album', art: info.type !== 'Album' })).join('')}</div>` : ''}
    </div>`);
  const cm = $('.coll-melt');
  if (cm) paintMelt(cm, info.image);
}

// ---------- player sheet & full screen lyrics (with the "melt" morph) ----------
function morph(from, to, apply) {
  if (!document.startViewTransition || !S.settings.motion || !from || !to || !from.getClientRects().length) return apply();
  from.style.viewTransitionName = 'hero-art';
  document.documentElement.classList.add('vt');
  const vt = document.startViewTransition(() => {
    from.style.viewTransitionName = '';
    to.style.viewTransitionName = 'hero-art';
    apply();
  });
  vt.finished.finally(() => {
    to.style.viewTransitionName = '';
    document.documentElement.classList.remove('vt');
  });
}

function openPlayer() {
  if (playerOpen()) return;
  morph($('.mini-art'), $('#player .art-inner'), () => {
    document.body.classList.add('player-open');
    $('#player').setAttribute('aria-hidden', 'false');
    $('#player').scrollTo({ top: 0 });
    lyMain.update(S.player.position());
  });
}
function closePlayer() {
  if (!playerOpen()) return;
  morph($('#player .art-inner'), $('.mini-art'), () => {
    document.body.classList.remove('player-open');
    $('#player').setAttribute('aria-hidden', 'true');
  });
}

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    /* not allowed right now */
  }
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && immersiveOpen() && S.settings.keepAwake !== false && keepAwake(true));

let calmTimer;
function wake() {
  const imm = $('#immersive');
  imm.classList.remove('calm');
  clearTimeout(calmTimer);
  calmTimer = setTimeout(() => immersiveOpen() && !S.player.state.paused && imm.classList.add('calm'), 3500);
}
['pointerdown', 'pointermove', 'wheel', 'keydown'].forEach((ev) => $('#immersive').addEventListener(ev, wake, { passive: true }));

function toggleImmersive() {
  const open = !immersiveOpen();
  const src = playerOpen() ? $('#player .art-inner') : $('.mini-art');
  const dst = innerWidth >= 900 ? $('#immersive .art-inner') : $('.imm-thumb');
  const [from, to] = open ? [src, dst] : [dst, src];
  morph(from, to, () => {
    document.body.classList.toggle('imm-open', open);
    $('#immersive').setAttribute('aria-hidden', String(!open));
    if (open) lyImm.update(S.player.position());
  });
  keepAwake(open && S.settings.keepAwake !== false);
  if (open) wake();
}

// ---------- lyric timing (per song) and sleep timer ----------
function lyricOffset(t) {
  if (!t) return 0;
  try {
    return Number(localStorage.getItem(`spotifier.lyricOffset.${t.id}`)) || 0;
  } catch {
    return 0;
  }
}
function setLyricOffset(delta) {
  const t = S.player.state.track;
  if (!t) return;
  const v = delta === 0 ? 0 : Math.max(-5000, Math.min(5000, lyricOffset(t) + delta));
  try {
    localStorage.setItem(`spotifier.lyricOffset.${t.id}`, String(v));
  } catch {
    /* ignore */
  }
  lyMain.setOffset(v);
  lyImm.setOffset(v);
  lyricTimingMenu();
}
function lyricTimingMenu() {
  const v = lyricOffset(S.player.state.track) / 1000;
  showModal(`<div class="modal-card lg menu">
    <h2 class="title">Lyrics timing</h2>
    <p class="muted">If the words light up too early or too late, nudge them. Saved for this song.</p>
    <div class="stepper"><button class="circle lg" data-offset="-250" aria-label="Earlier">−</button><b>${v > 0 ? '+' : ''}${v.toFixed(2)} s</b><button class="circle lg" data-offset="250" aria-label="Later">+</button></div>
    <div class="modal-actions"><button class="pill" data-offset="0">Reset</button><button class="pill-white" data-act="close-modal">Done</button></div>
  </div>`);
}
function sleepMenu() {
  const left = S.sleep?.until ? Math.max(0, Math.round((S.sleep.until - Date.now()) / 60000)) : null;
  showModal(`<div class="modal-card lg menu">
    <h2 class="title">Sleep timer</h2>
    <p class="muted">${S.sleep ? (S.sleep.endOfSong ? 'Pausing at the end of this song.' : `Pausing in ${left} min.`) : 'Music pauses by itself after:'}</p>
    <div class="rows">${[15, 30, 45, 60].map((m) => `<button class="row" data-sleep="${m}"><span class="row-meta"><b>${m} minutes</b></span></button>`).join('')}
      <button class="row" data-sleep="song"><span class="row-meta"><b>End of this song</b></span></button>
      ${S.sleep ? '<button class="row" data-sleep="off"><span class="row-meta"><b>Turn off</b></span></button>' : ''}</div>
    <button class="pill wide" data-act="close-modal">Close</button>
  </div>`);
}
function setSleep(v) {
  closeModal();
  if (v === 'off') {
    S.sleep = null;
    return toast('Sleep timer off');
  }
  if (v === 'song') {
    S.sleep = { endOfSong: true, track: S.trackId };
    return toast('Pausing at the end of this song');
  }
  S.sleep = { until: Date.now() + Number(v) * 60000 };
  toast(`Pausing in ${v} minutes`);
}

// ---------- sheet & modal ----------
function openSheet() {
  renderSettings();
  $('#settings').classList.add('open');
  $('#settings').setAttribute('aria-hidden', 'false');
  document.body.classList.add('sheet-open');
}
function closeSheet() {
  $('#settings').classList.remove('open');
  $('#settings').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('sheet-open');
}
function showModal(html) {
  const m = $('#modal');
  m.innerHTML = html;
  m.classList.add('open');
  m.setAttribute('aria-hidden', 'false');
  hydrateIcons(m);
}
function closeModal() {
  const m = $('#modal');
  m.classList.remove('open');
  m.setAttribute('aria-hidden', 'true');
}

// ---------- connect screen ----------
function openConnect(error) {
  const uri = redirectUri();
  const valid = redirectLooksValid();
  const fixUrl = location.href.replace('//localhost', '//127.0.0.1');
  const ready = !!getClientId() && !error; // already set up: just a Connect button
  showModal(`<div class="modal-card lg connect">
    <span class="kicker">Spotify Premium</span>
    <h2 class="title" data-text="Connect your account">Connect your account</h2>
    ${error ? `<p class="note error">${esc(error)}</p>` : ''}
    ${!valid ? `<p class="note error">Spotify doesn’t allow <b>localhost</b>. Open <a href="${esc(fixUrl)}">${esc(fixUrl)}</a> instead and connect from there.</p>` : ''}
    ${ready ? '<p class="muted">Sign in with Spotify and you’re in. Your music, playlists and lyrics, in glass.</p><details class="setup"><summary>Use a different Spotify app (Client ID)</summary>' : ''}
    <ol class="steps">
      <li>Go to <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a>, log in with your Premium account and press <b>Create app</b>.</li>
      <li>Under <b>Redirect URIs</b> paste this exactly, then press <b>Add</b>:
        <div class="copy-row"><code>${esc(uri)}</code><button class="circle lg small" data-copy="${esc(uri)}" aria-label="Copy redirect URI">${icons.copy}</button></div></li>
      <li>Tick <b>Web API</b>${isNative ? '' : ' and <b>Web Playback SDK</b>'}, accept the terms and <b>Save</b>.</li>
      <li>Open the app’s <b>Settings</b>, copy the <b>Client ID</b> and paste it below.</li>
    </ol>
    <label class="field"><span>Client ID</span><input id="client-id" value="${esc(getClientId())}" placeholder="32 letters and numbers" spellcheck="false" autocomplete="off" /></label>
    ${ready ? '</details>' : ''}
    <div class="modal-actions">
      <button class="pill-white" data-act="do-login">Connect Spotify</button>
      <button class="pill" data-act="close-modal">${isDemo() ? 'Explore the demo first' : 'Close'}</button>
    </div>
    <p class="fine">Your login stays on this device. Spotifier never sees your password and has no server.</p>
  </div>`);
}

// ---------- settings ----------
function renderSettings() {
  const s = S.settings;
  const seg = (key, opts) =>
    `<div class="seg lg" role="group">${opts.map(([v, l]) => `<button data-seg="${key}" data-val="${v}" class="${s[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const slider = (key, label, min, max, step, show = (v) => v) =>
    `<label class="slider"><span>${label}<em>${show(s[key])}</em></span><input type="range" data-set="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}" /></label>`;
  const toggle = (key, label) =>
    `<label class="toggle"><span>${label}</span><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''} /><i></i></label>`;
  const color = (key, label) => `<label class="swatch" style="--sw:${s[key]}"><input type="color" data-set="${key}" value="${s[key]}" /><span>${label}</span></label>`;
  const tplCard = (look, label, attrs, del = '') =>
    `<div class="tpl"><button class="preset tpl-btn" ${attrs} style="--p1:${look.c1};--p2:${look.c2};--p3:${look.c3};--pa:${look.bgA};--pb:${look.bgB}">
      <span class="preset-orb"></span><span>${esc(label)}</span></button>${del}</div>`;
  const mine = loadTemplates();
  $('#settings-body').innerHTML = `
    <section><h3>Templates</h3>
      <p class="fine">One tap changes the whole look. Tweak anything below, then save it as your own.</p>
      <div class="presets tpls">${Object.entries(TEMPLATES)
        .map(([k, t]) => tplCard(templateLook(t), t.label, `data-template="${k}" title="${esc(t.desc)}"`))
        .join('')}${mine
        .map((t, i) => tplCard({ ...templateLook({ look: {} }), ...t.look }, t.name, `data-my-template="${i}"`, `<button class="tpl-del" data-del-template="${i}" aria-label="Delete ${esc(t.name)}">×</button>`))
        .join('')}</div>
      <div class="tpl-actions">
        <button class="pill" data-act="template-save">Save look</button>
        <button class="pill" data-act="template-export">Share</button>
        <button class="pill" data-act="template-import">Import</button>
      </div>
    </section>
    <section><h3>Theme</h3>
      <div class="presets">${Object.entries(PRESETS)
        .map(
          ([k, p]) => `<button class="preset ${s.preset === k ? 'on' : ''}" data-preset="${k}" style="--p1:${p.c1};--p2:${p.c2};--p3:${p.c3};--pa:${p.bgA};--pb:${p.bgB}">
            <span class="preset-orb"></span><span>${p.label}</span></button>`,
        )
        .join('')}</div>
      ${seg('mode', [['dark', 'Dark'], ['light', 'Light']])}
    </section>
    <section><h3>Album cover</h3>
      ${seg('cover', [['melt', 'Liquid melt'], ['frame', 'Rounded card']])}
      ${seg('backdrop', [['art', 'Cover backdrop'], ['aurora', 'Color glow']])}
      <p class="fine">Colors follow the album art</p>
      ${seg('reactive', [['off', 'Off'], ['background', 'Background'], ['all', 'Everything']])}
      <div class="swatches">${color('c1', 'Accent')}${color('c2', 'Glow')}${color('c3', 'Spark')}${color('bgA', 'Sky')}${color('bgB', 'Depth')}</div>
    </section>
    <section><h3>Liquid glass</h3>
      ${slider('refraction', 'Edge refraction', 0, 120, 1)}
      ${supportsRefraction() ? '' : '<p class="fine">Refraction needs Chrome, Edge, Brave, Opera or the Android app. Other browsers get frosted glass.</p>'}
      ${slider('blur', 'Frost', 0, 40, 1, (v) => `${v}px`)}
      ${slider('glass', 'Glass tint', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
      ${slider('radius', 'Card roundness', 8, 44, 1, (v) => `${v}px`)}
    </section>
    <section><h3>Motion & light</h3>
      ${slider('motion', 'Movement', 0, 1.6, 0.05, (v) => (v == 0 ? 'Still' : `${Math.round(v * 100)}%`))}
      ${toggle('tilt', 'Covers tilt toward the mouse')}
      ${toggle('light', 'Light follows the cursor')}
      ${toggle('bubbles', 'Floating soap bubbles')}
      ${s.bubbles ? slider('bubbleCount', 'Bubble count', 4, 50, 1) : ''}
    </section>
    <section><h3>Titles</h3>
      ${seg('titleStyle', [['clean', 'Clean'], ['chrome', 'Chrome'], ['bubbly', 'Bubbly'], ['serif', 'Serif']])}
      <p class="title title-preview" data-text="Liquid Glass">Liquid Glass</p>
    </section>
    <section><h3>Lyrics</h3>
      ${seg('lyricsStyle', [['bubbles', 'Bubbles'], ['karaoke', 'Karaoke'], ['glow', 'Glow']])}
      ${seg('lyricAlign', [['left', 'Left'], ['center', 'Centered']])}
      <p class="fine">Full-screen lyrics</p>
      ${seg('immersiveStyle', [['classic', 'Classic'], ['vivid', 'Vivid glow']])}
      ${slider('lyricSize', 'Lyric size', 0.8, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`)}
    </section>
    <section><h3>Layout</h3>
      <p class="fine">Song lists</p>
      ${seg('songCols', [['auto', 'Auto'], ['1', '1 row'], ['2', '2'], ['3', '3'], ['4', '4']])}
      <p class="fine">Spacing</p>
      ${seg('density', [['compact', 'Compact'], ['normal', 'Normal'], ['roomy', 'Roomy']])}
      <p class="fine">Card size</p>
      ${seg('cardSize', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']])}
      <p class="fine">Font</p>
      ${seg('font', [['default', 'Default'], ['rounded', 'Rounded'], ['serif', 'Serif'], ['mono', 'Mono']])}
      ${toggle('rowArt', 'Album art in song lists')}
    </section>
    <section><h3>More</h3>
      <p class="fine">Background photo</p>
      <div class="photo-row">
        <label class="pill file-btn">${s.bgPhoto ? 'Change photo' : 'Choose a photo'}<input type="file" accept="image/*" data-photo hidden /></label>
        ${s.bgPhoto ? '<button class="pill" data-act="photo-remove">Remove</button>' : ''}
      </div>
      ${s.bgPhoto ? slider('photoBlur', 'Photo blur', 0, 40, 1, (v) => `${v}px`) + slider('photoDim', 'Photo dim', 0, 0.85, 0.01, (v) => `${Math.round(v * 100)}%`) : ''}
      <p class="fine">Open the app on</p>
      ${seg('startPage', [['home', 'Home'], ['library', 'Library'], ['liked', 'Liked'], ['search', 'Search']])}
      <p class="fine">Home shows</p>
      ${toggle('homeWrapped', 'Your Wrapped card')}
      ${toggle('homeMix', 'Make a mix card')}
      ${toggle('homeJump', 'Jump back in')}
      ${toggle('homePlaylists', 'Your playlists')}
      <p class="fine">Details</p>
      ${toggle('liquidDrag', 'Drag the glass across the tabs')}
      ${toggle('tabLabels', 'Labels under the tab icons')}
      ${toggle('showDurations', 'Song lengths in lists')}
    </section>
    <section><h3>Custom CSS</h3>
      <p class="fine">For full control, like Spicetify: anything you write here is applied on top of the app (and saved in your templates).</p>
      <textarea class="css-box" data-css spellcheck="false" placeholder=".title { letter-spacing: 0.02em; }\n.mini { border-radius: 12px; }">${esc(s.customCss || '')}</textarea>
    </section>
    <button class="pill wide" data-act="reset-look">Reset the look</button>`;
}

// ---------- Mix maker ----------
const AI_KEY = 'spotifier.anthropicKey';
const getAiKey = () => {
  try {
    return localStorage.getItem(AI_KEY) || '';
  } catch {
    return '';
  }
};
S.mixSize = 25;
let lastMix = null;

function renderMix() {
  const ai = !!getAiKey() && !isDemo();
  const engine = ai ? 'AI picks · Claude' : S.settings.localAi && !isDemo() ? 'On-device AI · Qwen 3' : 'Smart mix';
  setView(`
    <button class="circle lg back-fab" data-act="back" aria-label="Back" data-icon="back"></button>
    <div class="mix-head">
      <span class="kicker">${engine}</span>
      <h1 class="title page-title">Mix maker</h1>
      <p class="muted">Describe a vibe, a moment or a genre, and get a playlist.</p>
    </div>
    <label class="search-field lg"><span data-icon="sparkle"></span><input id="mix-input" placeholder="Late night drive, rainy day indie…" autocomplete="off" value="${esc(S.mixPrompt || '')}" /></label>
    <div class="chips-row">${['Late night drive', 'Gym hype', 'Rainy day indie', '2000s throwback', 'Focus beats', 'Sad but hopeful']
      .map((i) => `<button class="tag" data-idea="${esc(i)}">${esc(i)}</button>`)
      .join('')}</div>
    <div class="seg lg mix-size" role="group">${[15, 25, 40].map((n) => `<button data-mix-size="${n}" class="${S.mixSize === n ? 'on' : ''}">${n} songs</button>`).join('')}</div>
    <button class="pill-white wide" data-act="make-mix">${icons.sparkle}<span>Make mix</span></button>
    ${ai || isDemo() || S.settings.localAi ? '' : '<p class="fine">Want it to understand you better? Turn on the free on-device AI, or add a Claude key, in You → Mix maker.</p>'}
    <div id="mix-result">${lastMix ? mixResultHTML(lastMix) : ''}</div>`);
  const input = $('#mix-input');
  input.addEventListener('input', () => (S.mixPrompt = input.value));
  input.addEventListener('keydown', (e) => e.key === 'Enter' && actions['make-mix']());
}

function mixResultHTML(m) {
  const by = { ai: 'Picked by Claude', local: 'Understood on-device', smart: 'Smart mix', demo: 'Demo mix' }[m.engine];
  return `<div class="mix-result">
    <span class="kicker">${by} · ${m.tracks.length} songs</span>
    <h2 class="title">${esc(m.title)}</h2>
    <div class="coll-actions">
      <button class="pill-white" data-act="play-mix">${icons.play}<span>Play</span></button>
      <button class="pill" data-act="save-mix">Save to Spotify</button>
      <button class="circle lg small" data-act="make-mix" aria-label="Make another">${icons.shuffle}</button>
    </div>
    <div class="list rows">${m.tracks.map((t, i) => trackRow(t, i, { attr: 'data-mi' })).join('')}</div>
  </div>`;
}

function aiKeyMenu() {
  const has = !!getAiKey();
  showModal(`<div class="modal-card lg">
    <span class="kicker">Mix maker</span>
    <h2 class="title">AI picks with Claude</h2>
    <p class="muted">Optional. With your own Anthropic API key, Claude chooses the songs for your mixes. Without one, the built-in smart mix is used.</p>
    <ol class="steps">
      <li>Get a key at <a href="https://console.anthropic.com" target="_blank" rel="noopener">console.anthropic.com</a> (Settings → API keys).</li>
      <li>Paste it here. It stays on this device, and requests go straight to Anthropic.</li>
      <li>Each mix costs a few cents, billed to your Anthropic account.</li>
    </ol>
    <label class="field"><span>Anthropic API key</span><input id="ai-key" type="password" placeholder="${has ? 'Saved (paste to replace)' : 'sk-ant-…'}" autocomplete="off" spellcheck="false" /></label>
    <div class="modal-actions">
      <button class="pill-white" data-act="save-ai-key">Save</button>
      ${has ? '<button class="pill" data-act="remove-ai-key">Remove key</button>' : ''}
      <button class="pill" data-act="close-modal">Close</button>
    </div>
  </div>`);
}

// ---------- on-device AI ----------
async function localAiMenu(progressHTML = '') {
  const { LOCAL_MODEL, isDownloaded } = await localai();
  const have = await isDownloaded();
  const on = !!S.settings.localAi;
  showModal(`<div class="modal-card lg">
    <span class="kicker">Mix maker</span>
    <h2 class="title">On-device AI</h2>
    <p class="muted">A small AI model (${LOCAL_MODEL.name} by ${LOCAL_MODEL.by}, ${LOCAL_MODEL.license}) runs right on your phone and understands what you ask for, like “something to cry to but kinda upbeat”, then turns it into precise Spotify searches. Free, and nothing you type leaves your phone.</p>
    <ul class="facts">
      <li><b>${LOCAL_MODEL.size}</b> one-time download${have ? ' (already on this phone)' : '. Wi-Fi recommended'}</li>
      <li>A mix takes about 10–20 seconds to think</li>
      <li>It understands requests; the songs come from Spotify search</li>
    </ul>
    <div id="ai-progress">${progressHTML}</div>
    <div class="modal-actions">
      ${on ? '<button class="pill" data-act="local-ai-off">Turn off</button>' : `<button class="pill-white" data-act="local-ai-on">${have ? 'Turn on' : 'Download and turn on'}</button>`}
      ${have ? '<button class="pill" data-act="local-ai-delete">Delete model</button>' : ''}
      <button class="pill" data-act="close-modal">Close</button>
    </div>
  </div>`);
}
const progressBar = (loaded, total) => {
  const pct = total ? Math.round((loaded / total) * 100) : 0;
  return `<div class="dl"><i style="width:${pct}%"></i></div><p class="fine">${total ? `${Math.round(loaded / 1e6)} of ${Math.round(total / 1e6)} MB` : 'Starting…'}</p>`;
};

// ---------- song menu (right-click on PC, press and hold on a phone) ----------
function songMenu(t) {
  S.menuTrack = t;
  const sp = !t.local && t.uri?.startsWith('spotify:');
  const row = (act, icon, label, extra = '') => `<button class="row" ${act} ${extra}><span class="row-icon">${icon}</span><span class="row-meta"><b>${label}</b></span></button>`;
  showModal(`<div class="modal-card lg menu song-menu">
    <div class="sm-head"><img src="${esc(t.image || PLACEHOLDER)}" alt="" /><span class="row-meta"><b>${esc(t.name)}</b><span>${esc(t.artists)}</span></span></div>
    ${row('data-act="sm-next"', icons.queue, 'Play next')}
    ${sp && !isDemo() ? row('data-act="sm-radio"', icons.sparkle, 'Start song radio') : ''}
    ${sp && !isDemo() ? row('data-act="sm-like"', icons.heartOutline, 'Save to Liked Songs') : ''}
    ${sp && !isDemo() ? row('data-act="sm-add"', icons.music, 'Add to playlist…') : ''}
    ${sp && t.albumId ? row('data-act="sm-album"', icons.library, 'Go to album') : ''}
    ${t.artistList?.[0] && !t.local ? row(`data-artist="${esc(t.artistList[0])}"`, icons.user, `More by ${esc(t.artistList[0])}`) : ''}
    ${sp ? row(`data-copy="https://open.spotify.com/track/${esc(t.uri.split(':').pop())}"`, icons.link, 'Copy song link') : ''}
    ${t.local ? row('data-act="sm-remove"', icons.close, 'Remove from Your files') : ''}
    <button class="pill wide" data-act="close-modal">Close</button>
  </div>`);
}
document.addEventListener('contextmenu', (e) => {
  const el = e.target.closest('[data-tid]');
  const t = el && trackCache.get(el.dataset.tid);
  if (!t) return;
  e.preventDefault();
  songMenu(t);
});
let pressTimer = 0;
let pressSwallow = 0;
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const el = e.target.closest('[data-tid]');
  const t = el && trackCache.get(el.dataset.tid);
  if (!t) return;
  const x = e.clientX, y = e.clientY;
  const cancel = () => clearTimeout(pressTimer);
  pressTimer = setTimeout(() => {
    pressSwallow = performance.now() + 700;
    haptic('Medium');
    songMenu(t);
  }, 520);
  const mv = (ev) => Math.hypot(ev.clientX - x, ev.clientY - y) > 10 && cancel();
  el.addEventListener('pointermove', mv, { passive: true });
  el.addEventListener('pointerup', cancel, { once: true });
  el.addEventListener('pointercancel', cancel, { once: true });
});
document.addEventListener(
  'click',
  (e) => {
    if (performance.now() < pressSwallow && e.target.closest('[data-tid]')) {
      e.preventDefault();
      e.stopPropagation();
    }
  },
  true,
);

// ---------- mix mode ----------
function mixMenu() {
  const st = S.settings;
  const p = S.player;
  const t = p?.state.track;
  const nx = p?.state.next;
  const card = (x, label) =>
    x
      ? `<div class="mix-song"><img src="${esc(x.image || PLACEHOLDER)}" alt="" /><span class="row-meta"><small>${label}</small><b>${esc(x.name)}</b><span>${esc(x.artists)}</span></span></div>`
      : `<div class="mix-song empty"><span class="row-meta"><small>${label}</small><b>${label === 'Now' ? 'Nothing playing' : 'The next song'}</b></span></div>`;
  const preset = st.mixPreset || 'auto';
  showModal(`<div class="modal-card lg dj-card">
    <div class="eq-head"><h2 class="title">Mix mode</h2>
      <label class="toggle"><input type="checkbox" data-mix-toggle ${st.mixMode ? 'checked' : ''} /><i></i></label></div>
    <p class="muted">Songs glide into each other instead of stopping and starting.</p>
    ${card(t, 'Now')}
    <div class="mix-visual" id="mix-visual">${mixCurves(st, t?.duration)}</div>
    ${card(nx, 'Next')}
    <div class="chips-row mix-presets">${Object.entries(MIX_PRESETS)
      .map(([k, v]) => `<button class="tag ${preset === k ? 'on' : ''}" data-mix-preset="${k}">${k === 'auto' ? icons.sparkle : ''}${v.label}</button>`)
      .join('')}</div>
    <p class="fine" id="mix-desc">${MIX_PRESETS[preset].desc}</p>
    <label class="slider ${preset === 'auto' ? 'off' : ''}" id="mix-len-row"><span>Length<em id="mix-len">${st.mixLength || 6}s</em></span><input type="range" data-mix-len min="2" max="12" step="1" value="${st.mixLength || 6}" /></label>
    <label class="toggle"><span>Skip the quiet end of songs</span><input type="checkbox" data-mix-trim ${st.mixTrim === false ? '' : 'checked'} /><i></i></label>
    <p class="fine">Spotify plays one song at a time, so songs can’t overlap; the volume glides instead. Smoothest when music plays inside Spotifier.</p>
    <div class="modal-actions"><button class="pill-white" data-act="close-modal">Done</button></div>
  </div>`);
}
function refreshMixPanel() {
  const st = S.settings;
  const vis = $('#mix-visual');
  if (!vis) return;
  vis.innerHTML = mixCurves(st, S.player?.state.track?.duration);
  const preset = st.mixPreset || 'auto';
  $$('[data-mix-preset]').forEach((b) => b.classList.toggle('on', b.dataset.mixPreset === preset));
  $('#mix-desc').textContent = MIX_PRESETS[preset].desc;
  $('#mix-len-row').classList.toggle('off', preset === 'auto');
}
let cssTimer = 0;
document.addEventListener('input', (e) => {
  if (e.target.matches?.('[data-css]')) {
    clearTimeout(cssTimer);
    cssTimer = setTimeout(() => updateSetting('customCss', e.target.value.slice(0, 20000)), 300);
    return;
  }
  if (e.target.matches?.('[data-mix-len]')) {
    updateSetting('mixLength', Number(e.target.value));
    $('#mix-len').textContent = `${e.target.value}s`;
    refreshMixPanel();
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.matches?.('[data-add-files]')) return importFiles(e.target.files);
  if (e.target.matches?.('[data-photo]')) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(bmp.width * k);
      cv.height = Math.round(bmp.height * k);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.86));
      await kv.set('bgPhoto', blob);
      updateSetting('bgPhoto', true);
      applyPhoto();
      renderSettings();
      toast('Background photo set', 'ok');
    } catch {
      toast('Couldn’t use that image.', 'error');
    }
    return;
  }
  if (e.target.matches?.('[data-mix-toggle]')) {
    updateSetting('mixMode', e.target.checked);
    toast(e.target.checked ? 'Mix mode on: songs will glide into each other' : 'Mix mode off');
    if (route().name === 'settings') renderSettingsPage();
  } else if (e.target.matches?.('[data-mix-trim]')) {
    updateSetting('mixTrim', e.target.checked);
    refreshMixPanel();
  }
});

// ---------- equalizer ----------
const EQ_PRESETS = {
  Flat: [[60, 0], [16000, 0]],
  'Bass boost': [[60, 6], [150, 5], [400, 1.5], [1000, 0], [16000, 0]],
  'Bass & treble': [[60, 5], [250, 2], [1000, -1], [4000, 2], [14000, 5]],
  Vocal: [[60, -2], [250, -1], [1000, 3], [3000, 4], [14000, 1]],
  Treble: [[60, 0], [1000, 0], [4000, 3], [14000, 6]],
  Acoustic: [[60, 2], [250, 1], [1000, 1.5], [4000, 2.5], [14000, 2]],
};
/** dB for a frequency on a preset curve (interpolated on a log scale). */
function curveAt(points, hz) {
  if (hz <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [f1, d1] = points[i - 1], [f2, d2] = points[i];
    if (hz <= f2) return d1 + ((d2 - d1) * Math.log(hz / f1)) / Math.log(f2 / f1);
  }
  return points[points.length - 1][1];
}
let eqState = null;
const hzLabel = (hz) => (hz >= 1000 ? `${+(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)}k` : `${hz}`);

async function eqMenu() {
  const info = await eqInfo().catch(() => ({ supported: false }));
  if (!info.supported) {
    return showModal(`<div class="modal-card lg menu">
      <h2 class="title">Equalizer</h2>
      <p class="muted">${info.web ? 'The equalizer is part of the Android app.' : 'This phone doesn’t let apps use the system equalizer, but your phone’s own equalizer works for Spotifier too.'}</p>
      ${info.web ? '' : '<button class="pill-white wide" data-act="eq-system">Open phone equalizer</button>'}
      <button class="pill wide" data-act="close-modal">Close</button></div>`);
  }
  const saved = S.settings.eqLevels;
  const levels = saved?.length === info.bands.length ? saved : info.bands.map((b) => b.level);
  eqState = { ...info, levels, enabled: !!S.settings.eqEnabled };
  showModal(`<div class="modal-card lg eq-card">
    <div class="eq-head"><h2 class="title">Equalizer</h2>
      <label class="toggle"><input type="checkbox" data-eq-toggle ${eqState.enabled ? 'checked' : ''} /><i></i></label></div>
    <div class="chips-row">${Object.keys(EQ_PRESETS).map((k) => `<button class="tag" data-eq-preset="${k}">${k}</button>`).join('')}</div>
    <div class="eq-bands lg">${info.bands
      .map(
        (b, i) => `<label class="eq-band"><em data-eq-db="${i}">${(levels[i] / 100).toFixed(1)}</em>
          <input type="range" data-band="${i}" min="${info.min}" max="${info.max}" step="50" value="${levels[i]}" aria-label="${hzLabel(b.hz)} Hz" />
          <span>${hzLabel(b.hz)}</span></label>`,
      )
      .join('')}</div>
    <p class="fine">Works on everything your phone plays. Not hearing a difference? Some phones ignore it; use your phone’s own equalizer instead.</p>
    <div class="modal-actions"><button class="pill" data-act="eq-system">Phone equalizer</button><button class="pill-white" data-act="close-modal">Done</button></div>
  </div>`);
}
function applyEq() {
  if (!eqState) return;
  S.settings.eqLevels = eqState.levels;
  S.settings.eqEnabled = eqState.enabled;
  saveSettings(S.settings);
  eqSet({ levels: eqState.levels, enabled: eqState.enabled });
}
let eqFrame = 0;
document.addEventListener('input', (e) => {
  const band = e.target.closest?.('[data-band]');
  if (band && eqState) {
    const i = Number(band.dataset.band);
    eqState.levels[i] = Number(band.value);
    $(`[data-eq-db="${i}"]`).textContent = (band.value / 100).toFixed(1);
    if (!eqState.enabled) {
      eqState.enabled = true;
      $('[data-eq-toggle]').checked = true;
    }
    cancelAnimationFrame(eqFrame);
    eqFrame = requestAnimationFrame(applyEq);
  }
  if (e.target.matches?.('[data-eq-toggle]') && eqState) {
    eqState.enabled = e.target.checked;
    applyEq();
  }
});

// ---------- Settings page (You tab): everything that isn't about the look ----------
function renderSettingsPage() {
  const s = S.settings;
  const on = (k) => s[k] !== false;
  const tog = (key, label, sub = '') =>
    `<label class="set-row"><span class="set-text"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="toggle"><input type="checkbox" data-set="${key}" ${on(key) ? 'checked' : ''} /><i></i></span></label>`;
  const link = (act, label, value = '', icon = icons.chevronRight) =>
    `<button class="set-row" data-act="${act}"><span class="set-text"><b>${label}</b></span><span class="set-value">${value}</span>${icon}</button>`;
  const avatar = S.me?.images?.length ? bestImage(S.me.images, 120) : '';
  const sleepState = S.sleep ? (S.sleep.endOfSong ? 'End of song' : `${Math.max(0, Math.round((S.sleep.until - Date.now()) / 60000))} min`) : 'Off';
  setView(`
    <h1 class="title page-title">You</h1>
    <div class="account lg">
      <span class="avatar-lg">${avatar ? `<img src="${esc(avatar)}" alt="" />` : icons.user}</span>
      <span class="set-text"><b>${isDemo() ? 'Demo mode' : esc(S.me?.display_name || 'Spotify')}</b><small>${isDemo() ? 'Not connected' : S.me?.product === 'premium' ? 'Spotify Premium' : esc(S.me?.product || '')}</small></span>
      ${isDemo() ? '<button class="pill-white small" data-act="connect">Connect</button>' : '<button class="pill small" data-act="logout">Disconnect</button>'}
    </div>

    <h2 class="group-title">Playback</h2>
    <div class="group lg">
      ${isNative ? tog('inAppPlayback', 'Play inside Spotifier', 'Music plays right here, no Spotify app needed (experimental). Restarts the app.') : ''}
      <div class="set-row column"><span class="set-text"><b>Start music on</b><small>When another device is already playing</small></span>
        <div class="seg lg" role="group"><button data-seg="playOn" data-val="here" class="${s.playOn !== 'active' ? 'on' : ''}">This device</button><button data-seg="playOn" data-val="active" class="${s.playOn === 'active' ? 'on' : ''}">Device that’s playing</button></div></div>
      ${tog('skipExplicit', 'Skip explicit songs')}
      ${tog('songRadio', 'Song radio', 'A song you pick from search plays on into similar songs')}
      ${link('mix-mode', 'Mix mode', S.settings.mixMode ? MIX_PRESETS[S.settings.mixPreset || 'auto'].label : 'Off')}
      ${link('eq', 'Equalizer', S.settings.eqEnabled ? 'On' : 'Off')}
      ${link('sleep', 'Sleep timer', sleepState)}
      ${isDemo() ? '' : link('device', 'Devices')}
    </div>

    <h2 class="group-title">Mix maker</h2>
    <div class="group lg">
      ${link('mix', 'Make a mix')}
      ${link('local-ai', 'On-device AI (Qwen 3)', S.settings.localAi ? 'On' : 'Off')}
      ${isDemo() ? '' : link('ai-key', 'AI picks with Claude', getAiKey() ? 'On' : 'Off')}
    </div>

    <h2 class="group-title">Lyrics</h2>
    <div class="group lg">
      <div class="set-row column"><span class="set-text"><b>Lyric colors</b><small>The glow on each word</small></span>
        <div class="seg lg" role="group"><button data-seg="lyricColors" data-val="album" class="${s.lyricColors !== 'theme' ? 'on' : ''}">Album cover</button><button data-seg="lyricColors" data-val="theme" class="${s.lyricColors === 'theme' ? 'on' : ''}">My theme</button></div></div>
      <div class="set-row column"><span class="set-text"><b>Highlight style</b><small>How the words light up as they’re sung</small></span>
        <div class="seg lg" role="group">${[['apple', 'Apple'], ['sweep', 'Glow sweep'], ['fade', 'Word fade']].map(([v, l]) => `<button data-seg="highlight" data-val="${v}" class="${(s.highlight || 'apple') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      ${tog('wordSync', 'Word-by-word highlight', 'Off lights up the whole line at once')}
      ${tog('keepAwake', 'Keep screen on in full-screen lyrics')}
      ${link('lyrics-timing', 'Lyrics timing for this song')}
    </div>

    <h2 class="group-title">Now Playing</h2>
    <div class="group lg">
      ${tog('showArtist', 'About the artist', 'Photo, bio and genres under the lyrics')}
      ${tog('doubleTapLike', 'Double-tap cover to like')}
      ${tog('swipeSkip', 'Swipe mini player to skip')}
      ${isNative ? tog('haptics', 'Vibration on taps') : ''}
    </div>

    <h2 class="group-title">Data</h2>
    <div class="group lg">
      ${tog('dataSaver', 'Data saver', 'Smaller covers and a still background')}
      ${link('clear-cache', 'Clear saved lyrics and artist info', '', '')}
      ${link('reset-timing', 'Reset lyric timing for all songs', '', '')}
    </div>

    <h2 class="group-title">Look</h2>
    <div class="group lg">${link('customize', 'Customize the look')}</div>

    <h2 class="group-title">About</h2>
    <div class="group about-app">
      <div class="set-row"><span class="set-text"><b>Spotifier</b></span><span class="set-value">${__APP_VERSION__}</span></div>
      <p class="fine pad-x">Spotifier is an unofficial app and isn’t affiliated with Spotify. Lyrics from LRCLIB · artist bios from Wikipedia · on-device AI: Qwen 3 0.6B (Apache-2.0) via transformers.js.</p>
    </div>`);
}

const COLOR_KEYS = ['c1', 'c2', 'c3', 'bgA', 'bgB'];
function updateSetting(key, value) {
  S.settings[key] = value;
  if (COLOR_KEYS.includes(key)) S.settings.preset = 'custom';
  theme();
  saveSettings(S.settings);
}

document.addEventListener('input', (e) => {
  const el = e.target.closest?.('[data-set]');
  if (!el) return;
  const key = el.dataset.set;
  const v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
  updateSetting(key, v);
  if (key === 'bubbles') renderSettings();
  if (key === 'inAppPlayback') setTimeout(() => location.reload(), 400);
  const em = el.closest('.slider')?.querySelector('em');
  if (em) {
    const pct = (x) => `${Math.round(x * 100)}%`;
    const fmts = { blur: (x) => `${x}px`, radius: (x) => `${x}px`, glass: pct, lyricSize: pct, motion: (x) => (x == 0 ? 'Still' : pct(x)) };
    em.textContent = (fmts[key] || String)(v);
  }
  const sw = el.closest('.swatch');
  if (sw) sw.style.setProperty('--sw', v);
});

// ---------- clicks ----------
const actions = {
  toggle: () => S.player.toggle(),
  next: () => S.player.next(),
  prev: () => S.player.prev(),
  shuffle: () => S.player.setShuffle(!S.player.state.shuffle),
  repeat: () => S.player.setRepeat({ off: 'context', context: 'track', track: 'off' }[S.player.state.repeat] || 'off'),
  mute: () => {
    const v = S.player.state.volume;
    if (v > 0) {
      S.muteFrom = v;
      S.player.setVolume(0);
    } else S.player.setVolume(S.muteFrom || 0.7);
  },
  save: toggleSave,
  share: () => {
    closeModal();
    shareTrack();
  },
  device: devicePicker,
  more: moreMenu,
  'play-here': () => S.player.playHere?.(),
  'open-spotify': () => {
    closeModal();
    openSpotifyApp();
  },
  'open-player': openPlayer,
  'close-player': closePlayer,
  'lyrics-timing': lyricTimingMenu,
  sleep: sleepMenu,
  'sm-next': async () => {
    const t = S.menuTrack;
    closeModal();
    const p = S.player;
    if (t.local !== (p.mode === 'local')) return toast(t.local ? 'Play one of your files first to queue more of them.' : 'Switch back to Spotify songs to queue this.');
    if (p.mode === 'local') return p.enqueue(t), toast('Playing next');
    if (p.mode === 'demo') {
      p.queue.splice(p.index + 1, 0, t);
      p.set({ next: t });
      return toast('Playing next');
    }
    try {
      await api(`/me/player/queue?uri=${encodeURIComponent(t.uri)}`, { method: 'POST' });
      toast('Playing next', 'ok');
    } catch (e) {
      toast(e.status === 404 ? 'Start playing something first, then add to the queue.' : e.message, 'error');
    }
  },
  'sm-radio': () => {
    closeModal();
    playWithRadio([S.menuTrack], 0, 'Radio');
  },
  'sm-like': async () => {
    closeModal();
    try {
      await Spotify.setSaved(S.menuTrack.uri, true);
      toast('Saved to Liked Songs', 'ok');
    } catch (e) {
      toast(e.message, 'error');
    }
  },
  'sm-album': () => {
    closeModal();
    closePlayer?.();
    location.hash = `#/album/${S.menuTrack.albumId}`;
  },
  'sm-remove': async () => {
    closeModal();
    await removeLocal(S.menuTrack.key);
    toast('Removed from Your files');
    if (route().name === 'local') renderLocal();
  },
  'sm-add': () => {
    const mine = S.playlists.filter((p) => !p.ownerId || !S.me?.id || p.ownerId === S.me.id);
    showModal(`<div class="modal-card lg menu">
      <h2 class="title">Add to playlist</h2>
      <label class="search-field lg"><span data-icon="search"></span><input id="add-filter" type="search" placeholder="Find a playlist" autocomplete="off" /></label>
      <div class="list rows add-list">${mine
        .map((p) => `<button class="row" data-add-to="${esc(p.id)}" data-name="${esc(p.name.toLowerCase())}"><img src="${esc(p.image || PLACEHOLDER)}" alt="" loading="lazy" /><span class="row-meta"><b>${esc(p.name)}</b></span></button>`)
        .join('') || '<p class="muted pad">You don’t have playlists of your own yet.</p>'}</div>
      <button class="pill wide" data-act="close-modal">Cancel</button>
    </div>`);
    $('#add-filter')?.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase();
      $$('[data-add-to]').forEach((b) => (b.style.display = b.dataset.name.includes(q) ? '' : 'none'));
    });
  },
  'clear-recent-q': () => {
    try {
      localStorage.removeItem(RQ);
    } catch {
      /* ignore */
    }
    runSearch('');
  },
  'lib-view': () => {
    updateSetting('libView', S.settings.libView === 'grid' ? 'list' : 'grid');
    renderLibrary();
  },
  'local-shuffle': () => {
    if (!S.localTracks?.length) return toast('Add some songs first.');
    getLocalPlayer().setShuffle(true);
    playFrom(S.localTracks, Math.floor(Math.random() * S.localTracks.length), null, 'Your files');
  },
  'wrapped-save': async () => {
    if (isDemo()) return toast('Connect Spotify to save playlists.');
    const { RANGES } = await wrappedMod();
    try {
      const { saveMix } = await mixer();
      await saveMix(`My Wrapped · ${RANGES[S.wrRange || 'medium_term']}`, S.wrapped.tracks);
      toast('Saved to your playlists', 'ok');
      loadLibrary();
    } catch (e) {
      toast(e.status === 403 ? 'Spotify needs permission to make playlists. Disconnect in You, then connect again.' : e.message, 'error');
    }
  },
  'photo-remove': async () => {
    await kv.del('bgPhoto').catch(() => {});
    updateSetting('bgPhoto', false);
    applyPhoto();
    renderSettings();
  },
  shortcuts: () =>
    showModal(`<div class="modal-card lg"><h2 class="title">Keyboard shortcuts</h2><div class="keys">${[
      ['Space or K', 'Play / pause'], ['N / B', 'Next / previous song'], ['→ / ←', 'Forward / back 5 seconds'], ['M', 'Mute'],
      ['L', 'Full-screen lyrics'], ['P', 'Now Playing'], ['/ or Ctrl+K', 'Search'], ['Esc', 'Close'], ['?', 'This list'],
    ].map(([k, d]) => `<div><kbd>${k}</kbd><span>${d}</span></div>`).join('')}</div><div class="modal-actions"><button class="pill-white" data-act="close-modal">Got it</button></div></div>`),
  'template-save': () =>
    showModal(`<div class="modal-card lg">
      <h2 class="title">Save this look</h2>
      <label class="field"><span>Name</span><input id="tpl-name" maxlength="40" placeholder="My look" autocomplete="off" /></label>
      <div class="modal-actions"><button class="pill-white" data-act="template-save-ok">Save</button><button class="pill" data-act="close-modal">Cancel</button></div>
    </div>`),
  'template-save-ok': () => {
    const name = $('#tpl-name')?.value.trim() || `My look ${loadTemplates().length + 1}`;
    saveTemplates([...loadTemplates(), { name, look: pickLook(S.settings) }]);
    closeModal();
    renderSettings();
    toast(`Saved “${name}”`, 'ok');
  },
  'template-export': () => {
    const code = exportTemplate('Shared look', S.settings);
    showModal(`<div class="modal-card lg">
      <h2 class="title">Share this look</h2>
      <p class="muted">Send this code to anyone with Spotifier. They paste it in Customize → Templates → Import.</p>
      <textarea class="css-box code" readonly>${esc(code)}</textarea>
      <div class="modal-actions"><button class="pill-white" data-copy="${esc(code)}">Copy code</button><button class="pill" data-act="close-modal">Done</button></div>
    </div>`);
  },
  'template-import': () =>
    showModal(`<div class="modal-card lg">
      <h2 class="title">Import a look</h2>
      <p class="muted">Paste a template code (it starts with SPTF1:).</p>
      <textarea class="css-box code" id="tpl-code" spellcheck="false" placeholder="SPTF1:…"></textarea>
      <div class="modal-actions"><button class="pill-white" data-act="template-import-ok">Import and apply</button><button class="pill" data-act="close-modal">Cancel</button></div>
    </div>`),
  'template-import-ok': () => {
    try {
      const t = importTemplate($('#tpl-code')?.value || '');
      saveTemplates([...loadTemplates(), t]);
      S.settings = { ...S.settings, ...pickLook(DEFAULTS), ...t.look };
      theme();
      saveSettings(S.settings);
      closeModal();
      renderSettings();
      toast(`Imported “${t.name}”`, 'ok');
    } catch (e) {
      toast(e.message?.includes('look') ? e.message : 'That doesn’t look like a template code.', 'error');
    }
  },
  'mix-mode': mixMenu,
  immersive: toggleImmersive,
  'immersive-from-menu': () => {
    closeModal();
    toggleImmersive();
  },
  back: () => (history.length > 1 ? history.back() : (location.hash = '#/home')),
  settings: () => {
    closeModal();
    if (playerOpen()) closePlayer();
    if (immersiveOpen()) toggleImmersive();
    location.hash = '#/settings';
  },
  customize: () => {
    closeModal();
    openSheet();
  },
  queue: () => {
    closeModal();
    queueMenu();
  },
  'open-album': () => {
    const t = S.player.state.track;
    if (!t?.albumId || isDemo()) return toast(isDemo() ? 'Albums open once you connect Spotify.' : 'No album for this song.');
    closePlayer();
    location.hash = `#/album/${t.albumId}`;
  },
  'toggle-bio': (el) => el.classList.toggle('open'),
  mix: () => {
    closeModal();
    location.hash = '#/mix';
  },
  'make-mix': async () => {
    const prompt = ($('#mix-input')?.value || S.mixPrompt || '').trim();
    if (!prompt) return toast('Describe a vibe first, like “late night drive”.');
    S.mixPrompt = prompt;
    const out = $('#mix-result');
    const claude = !!getAiKey() && !isDemo();
    const status = (html) => $('#mix-result') && ($('#mix-result').innerHTML = html);
    status(`<div class="loader"><i></i><i></i><i></i></div><p class="muted center">${claude ? 'Claude is picking songs…' : S.settings.localAi && !isDemo() ? 'Understanding your request on-device…' : 'Mixing…'}</p>`);
    try {
      let aiSearches = [];
      if (!claude && S.settings.localAi && !isDemo()) {
        try {
          const { understand } = await localai();
          aiSearches = await understand(prompt, (l, t) =>
            status(`<p class="muted center">Loading the on-device AI…</p>${progressBar(l, t)}`),
          );
          status(`<div class="loader"><i></i><i></i><i></i></div><p class="muted center">Finding songs for: ${aiSearches.map(esc).join(' · ') || esc(prompt)}</p>`);
        } catch {
          toast('The on-device AI couldn’t run, so this mix uses keyword matching.', 'warn');
        }
      }
      const { makeMix } = await mixer();
      lastMix = await makeMix(prompt, { size: S.mixSize, apiKey: isDemo() ? '' : getAiKey(), demo: isDemo(), demoTracks: demoTracks(), aiSearches });
      if (!lastMix.tracks.length) throw new Error('Couldn’t find songs for that. Try other words.');
      if (route().name === 'mix') {
        $('#mix-result').innerHTML = mixResultHTML(lastMix);
        hydrateIcons($('#mix-result'));
        markPlayingRows();
      }
    } catch (e) {
      if ($('#mix-result')) $('#mix-result').innerHTML = '';
      toast(e.message || 'Couldn’t make a mix.', 'error', 6000);
    }
  },
  'play-mix': () => lastMix && playFrom(lastMix.tracks, 0, null, lastMix.title),
  'save-mix': async () => {
    if (!lastMix) return;
    if (isDemo()) return toast('Connect Spotify to save mixes.');
    try {
      const { saveMix } = await mixer();
      await saveMix(lastMix.title, lastMix.tracks);
      toast('Saved to your Spotify library ♥', 'ok');
      loadLibrary();
    } catch (e) {
      toast(
        [401, 403].includes(e.status)
          ? 'Spotify didn’t allow saving. Disconnect and connect again to give Spotifier playlist access. Some apps in Spotify’s Development Mode can’t create playlists; you can still play the mix.'
          : e.message,
        'error',
        8000,
      );
    }
  },
  'ai-key': aiKeyMenu,
  'save-ai-key': () => {
    const v = $('#ai-key').value.trim();
    if (!/^sk-ant-/.test(v)) return toast('That doesn’t look like an Anthropic API key (it starts with sk-ant-).', 'error');
    try {
      localStorage.setItem(AI_KEY, v);
    } catch {
      /* ignore */
    }
    closeModal();
    toast('Saved. Mixes are now picked by Claude.', 'ok');
    if (route().name === 'settings') renderSettingsPage();
    if (route().name === 'mix') renderMix();
  },
  'remove-ai-key': () => {
    try {
      localStorage.removeItem(AI_KEY);
    } catch {
      /* ignore */
    }
    closeModal();
    toast('Key removed. Mixes use the built-in smart mix.');
    if (route().name === 'settings') renderSettingsPage();
  },
  'local-ai': () => localAiMenu(),
  'local-ai-on': async () => {
    const { loadModel } = await localai();
    const box = () => $('#ai-progress');
    if (box()) box().innerHTML = progressBar(0, 0);
    try {
      await loadModel((l, t) => box() && (box().innerHTML = progressBar(l, t)));
      updateSetting('localAi', true);
      closeModal();
      toast('On-device AI is on. Your next mix is understood right on your phone.', 'ok');
      if (route().name === 'settings') renderSettingsPage();
      if (route().name === 'mix') renderMix();
    } catch (e) {
      if (box()) box().innerHTML = `<p class="note error">Couldn’t download the model: ${esc(e.message)}. Check your connection and try again.</p>`;
    }
  },
  'local-ai-off': () => {
    updateSetting('localAi', false);
    closeModal();
    toast('On-device AI is off.');
    if (route().name === 'settings') renderSettingsPage();
  },
  'local-ai-delete': async () => {
    const { deleteModels } = await localai();
    await deleteModels();
    updateSetting('localAi', false);
    closeModal();
    toast('Model deleted. Space freed.');
    if (route().name === 'settings') renderSettingsPage();
  },
  eq: eqMenu,
  'eq-system': async () => {
    const r = await eqOpenSystem()?.catch(() => null);
    if (r?.opened === 'sound-settings') toast('Opened Sound settings. Look for “Sound quality and effects” → Equalizer.');
  },
  'clear-cache': () => {
    clearLyricsCache();
    clearArtistCache();
    aboutFor = null;
    toast('Cleared. Lyrics and artist info will load fresh.');
  },
  'reset-timing': () => {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith('spotifier.lyricOffset.')).forEach((k) => localStorage.removeItem(k));
    } catch {
      /* ignore */
    }
    lyMain.setOffset(0);
    lyImm.setOffset(0);
    toast('Lyric timing reset for all songs');
  },
  'close-sheet': closeSheet,
  'close-modal': closeModal,
  connect: () => {
    closeSheet();
    openConnect();
  },
  'do-login': async () => {
    const id = $('#client-id').value.trim();
    if (!/^[0-9a-f]{32}$/i.test(id)) return toast('That doesn’t look like a Client ID. It should be 32 letters and numbers.', 'error');
    setClientId(id);
    try {
      await login();
    } catch (e) {
      toast(e.message, 'error');
    }
  },
  logout: () => {
    logout();
    location.reload();
  },
  'reset-look': () => {
    S.settings = { ...S.settings, ...pickLook(DEFAULTS) };
    theme();
    saveSettings(S.settings);
    renderSettings();
  },
};

document.addEventListener('click', (e) => {
  const t = e.target;
  if (swallowClick) {
    swallowClick = false;
    e.preventDefault();
    return;
  }
  let el;
  const act = t.closest('[data-act]');
  if (t.closest('button, a, [role="button"]')) haptic();
  if (act) {
    e.preventDefault();
    return actions[act.dataset.act]?.(act, e);
  }
  if ((el = t.closest('[data-offset]'))) return setLyricOffset(Number(el.dataset.offset));
  if ((el = t.closest('[data-mi]'))) return playFrom(lastMix.tracks, Number(el.dataset.mi), null, lastMix.title);
  if ((el = t.closest('[data-idea]'))) {
    $('#mix-input').value = S.mixPrompt = el.dataset.idea;
    return actions['make-mix']();
  }
  if ((el = t.closest('[data-mix-size]'))) {
    S.mixSize = Number(el.dataset.mixSize);
    return $$('[data-mix-size]').forEach((b) => b.classList.toggle('on', b === el));
  }
  if ((el = t.closest('[data-eq-preset]')) && eqState) {
    const pts = EQ_PRESETS[el.dataset.eqPreset];
    eqState.levels = eqState.bands.map((b) => Math.round(clamp(curveAt(pts, b.hz) * 100, eqState.min, eqState.max) / 50) * 50);
    eqState.enabled = true;
    $$('[data-band]').forEach((r, i) => {
      r.value = eqState.levels[i];
      $(`[data-eq-db="${i}"]`).textContent = (eqState.levels[i] / 100).toFixed(1);
    });
    $('[data-eq-toggle]').checked = true;
    return applyEq();
  }
  if ((el = t.closest('[data-sleep]'))) return setSleep(el.dataset.sleep);
  if ((el = t.closest('[data-chip]'))) {
    S.chip = el.dataset.chip;
    return renderHome();
  }
  if ((el = t.closest('[data-qi]'))) {
    const i = Number(el.dataset.qi);
    const p = S.player;
    if (p.mode === 'demo') return p.play({ tracks: p.queue, index: (p.index + 1 + i) % p.queue.length });
    return p.play({ uris: S.queue.slice(i).map((x) => x.uri) });
  }
  if ((el = t.closest('[data-ci]'))) return playFrom(S.collection.tracks, Number(el.dataset.ci), S.collection.contextUri, S.collection.name);
  if (t.closest('[data-coll-play]') || t.closest('[data-coll-shuffle]')) {
    const c = S.collection;
    if (!c.tracks.length && !c.contextUri) return toast('Nothing to play here yet.');
    const shuffle = !!t.closest('[data-coll-shuffle]');
    S.player.setShuffle(shuffle);
    const start = shuffle && c.tracks.length ? Math.floor(Math.random() * c.tracks.length) : 0;
    return playFrom(c.tracks, start, c.contextUri, c.name);
  }
  if (t.closest('[data-coll-share]')) return shareUrl(S.collection.share, S.collection.name);
  if ((el = t.closest('[data-si]'))) return playWithRadio(S.searchTracks, Number(el.dataset.si), 'Search');
  if ((el = t.closest('[data-ri]'))) return playWithRadio(S.recent, Number(el.dataset.ri), 'Recently played');
  if ((el = t.closest('[data-open-playlist]'))) return (location.hash = `#/playlist/${el.dataset.openPlaylist}`);
  if ((el = t.closest('[data-open-album]'))) return (location.hash = `#/album/${el.dataset.openAlbum}`);
  if (t.closest('[data-open-liked]')) return (location.hash = '#/liked');
  if ((el = t.closest('[data-artist]'))) {
    if (playerOpen()) closePlayer();
    S.query = el.dataset.artist;
    if (route().name === 'search') {
      $('#search-input').value = S.query;
      return runSearch(S.query);
    }
    return (location.hash = '#/search');
  }
  if ((el = t.closest('[data-device]'))) {
    closeModal();
    const id = el.dataset.device;
    if (id === S.player.deviceId) return S.player.playHere();
    return Spotify.transfer(id, true)
      .then(() => setTimeout(() => S.player.refresh(), 800))
      .catch((err) => toast(err.message, 'error'));
  }
  if ((el = t.closest('[data-preset]'))) {
    const k = el.dataset.preset;
    const { label, ...colors } = PRESETS[k];
    Object.assign(S.settings, colors, { preset: k });
    theme();
    saveSettings(S.settings);
    return renderSettings();
  }
  if ((el = t.closest('[data-li]'))) return playFrom(S.localTracks, Number(el.dataset.li), null, 'Your files');
  if ((el = t.closest('[data-wr-play]'))) return playFrom(S.wrapped.tracks, Number(el.dataset.wrPlay), null, 'Your Wrapped');
  if ((el = t.closest('[data-wr-range]'))) {
    S.wrRange = el.dataset.wrRange;
    return renderWrapped();
  }
  if ((el = t.closest('[data-wr-step]'))) {
    const deck = $('#wr-deck');
    return deck?.scrollBy({ left: Number(el.dataset.wrStep) * deck.clientWidth, behavior: 'smooth' });
  }
  if ((el = t.closest('[data-add-to]'))) {
    const pl = S.playlists.find((p) => p.id === el.dataset.addTo);
    closeModal();
    api(`/playlists/${el.dataset.addTo}/items`, { method: 'POST', body: { uris: [S.menuTrack.uri] } })
      .then(() => toast(`Added to ${pl?.name || 'playlist'}`, 'ok'))
      .catch((e) => toast(e.status === 403 ? 'Spotify only lets you add songs to your own playlists.' : e.message, 'error'));
    return;
  }
  if ((el = t.closest('[data-q]'))) {
    const input = $('#search-input');
    if (input) input.value = el.dataset.q;
    return runSearch(el.dataset.q);
  }
  if ((el = t.closest('[data-del-template]'))) {
    const list = loadTemplates();
    const [gone] = list.splice(Number(el.dataset.delTemplate), 1);
    saveTemplates(list);
    renderSettings();
    return toast(`Deleted “${gone?.name || 'template'}”`);
  }
  if ((el = t.closest('[data-template], [data-my-template]'))) {
    const t0 = el.dataset.template ? TEMPLATES[el.dataset.template] : null;
    const look = t0 ? templateLook(t0) : { ...pickLook(DEFAULTS), ...loadTemplates()[Number(el.dataset.myTemplate)]?.look };
    S.settings = { ...S.settings, ...look };
    theme();
    saveSettings(S.settings);
    renderSettings();
    if (route().name === 'settings') renderSettingsPage();
    return toast(`${t0 ? t0.label : 'Your look'} applied`);
  }
  if ((el = t.closest('[data-mix-preset]'))) {
    updateSetting('mixPreset', el.dataset.mixPreset);
    refreshMixPanel();
    if (route().name === 'settings') renderSettingsPage();
    return;
  }
  if ((el = t.closest('[data-seg]'))) {
    updateSetting(el.dataset.seg, el.dataset.val);
    if (el.dataset.seg === 'libSort') {
      $$('[data-seg="libSort"]').forEach((b) => b.classList.toggle('on', b === el));
      return drawLibList();
    }
    if (route().name === 'settings') renderSettingsPage();
    return renderSettings();
  }
  if ((el = t.closest('[data-ext]'))) return openExternal(el.dataset.ext);
  if ((el = t.closest('[data-copy]'))) {
    navigator.clipboard?.writeText(el.dataset.copy).then(() => toast('Copied'));
    return;
  }
  if (t.classList.contains('modal-wrap')) closeModal();
});

// Escape / Android back closes one layer at a time
function goBackOneLayer() {
  if ($('#modal').classList.contains('open')) return closeModal(), true;
  if (immersiveOpen()) return toggleImmersive(), true;
  if (document.body.classList.contains('sheet-open')) return closeSheet(), true;
  if (playerOpen()) return closePlayer(), true;
  return false;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return goBackOneLayer();
  if (e.key === 'Enter' && e.target.matches?.('[role="button"][data-act]')) return actions[e.target.dataset.act]?.();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    location.hash = '#/search';
    return setTimeout(() => $('#search-input')?.focus(), 50);
  }
  if (e.target.closest('input, textarea, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 'n') return S.player.next();
  if (key === 'b') return S.player.prev();
  if (key === 'k') return S.player.toggle();
  if (key === 'm') return actions.mute?.();
  if (e.key === '?') return actions.shortcuts();
  const onSlider = e.target.closest('[role="slider"]');
  if (e.code === 'Space' && !e.target.closest('button, a, [role="slider"], [role="button"]')) {
    e.preventDefault();
    S.player.toggle();
  } else if (e.key === 'ArrowRight' && !onSlider) S.player.seek(S.player.position() + 5000);
  else if (e.key === 'ArrowLeft' && !onSlider) S.player.seek(Math.max(0, S.player.position() - 5000));
  else if (e.key.toLowerCase() === 'l') toggleImmersive();
  else if (e.key.toLowerCase() === 'p') playerOpen() ? closePlayer() : openPlayer();
  else if (e.key === '/') {
    e.preventDefault();
    location.hash = '#/search';
  }
});

// ---------- frame loop ----------
let lastSec = -1;
let lastBar = 0;
const miniLine = $('.mini-line i');
const djMix = new DjMixer(() => S.player, () => S.settings); // Mix mode: smooth song-to-song transitions
const pcBar = matchMedia('(min-width: 1000px)'); // PC layout: the bottom bar has its own scrubber
function loop(now) {
  const p = S.player;
  if (p) {
    djMix.tick(now);
    document.documentElement.classList.toggle('mixing', djMix.active);
    const pos = p.position();
    const dur = p.state.duration;
    const frac = dur ? clamp(pos / dur, 0, 1) : 0;
    if (now - lastBar > 100) {
      lastBar = now;
      if (playerOpen() || immersiveOpen() || pcBar.matches) for (const r of ranges) if (r.kind === 'seek' && !r.dragging) r.el.style.setProperty('--p', frac.toFixed(4));
      if (S.sleep?.until && Date.now() > S.sleep.until) {
        S.sleep = null;
        if (!p.state.paused) p.toggle();
        toast('Sleep timer: music paused');
      }
      miniLine.style.transform = `scaleX(${frac.toFixed(4)})`;
    }
    const sec = Math.floor(pos / 1000);
    if (sec !== lastSec) {
      lastSec = sec;
      if (!ranges.some((r) => r.kind === 'seek' && r.dragging)) $$('.t-pos').forEach((el) => (el.textContent = fmt(pos)));
      $$('.t-left').forEach((el) => (el.textContent = `-${fmt(Math.max(0, dur - pos))}`));
    }
    if (immersiveOpen()) lyImm.update(pos);
    else if (playerOpen()) lyMain.update(pos);
  }
  if (!p || p.state.paused) setTimeout(() => requestAnimationFrame(loop), 200);
  else requestAnimationFrame(loop);
}

// ---------- gestures ----------
let swallowClick = false;

/** Drag down to dismiss (Now Playing, full-screen lyrics), like an iOS sheet. */
function swipeToClose(el, { canStart, onClose, handle }) {
  let y0 = null, x0 = 0, dy = 0, dragging = false;
  (handle || el).addEventListener('touchstart', (e) => {
    if (!canStart(e)) return;
    y0 = e.touches[0].clientY;
    x0 = e.touches[0].clientX;
    dy = 0;
    dragging = false;
  }, { passive: true });
  (handle || el).addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    const dx = Math.abs(e.touches[0].clientX - x0);
    if (!dragging && (dy < 8 || dx > dy)) {
      if (dy < -8 || dx > 12) y0 = null;
      return;
    }
    dragging = true;
    el.style.transition = 'none';
    el.style.translate = `0 ${Math.max(0, dy * 0.85)}px`;
    el.style.scale = String(1 - Math.min(0.06, dy / 4000));
  }, { passive: true });
  (handle || el).addEventListener('touchend', () => {
    if (y0 == null) return;
    y0 = null;
    el.style.transition = '';
    el.style.translate = '';
    el.style.scale = '';
    if (dragging && dy > 120) {
      haptic();
      onClose();
    }
  }, { passive: true });
}
swipeToClose($('#player'), { canStart: () => $('#player').scrollTop <= 0, onClose: closePlayer });
swipeToClose($('#immersive'), { canStart: (e) => !e.target.closest('.lyrics-box'), onClose: toggleImmersive });

// Mini player: swipe sideways to skip, swipe up to open
(() => {
  const mini = $('.mini');
  let x0 = null, y0 = 0;
  mini.addEventListener('touchstart', (e) => {
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
  }, { passive: true });
  mini.addEventListener('touchmove', (e) => {
    if (x0 == null) return;
    const dx = e.touches[0].clientX - x0;
    if (Math.abs(dx) > 10) mini.querySelector('.mini-meta').style.translate = `${dx * 0.4}px 0`;
  }, { passive: true });
  mini.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    const meta = mini.querySelector('.mini-meta');
    meta.style.translate = '';
    if (S.settings.swipeSkip !== false && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 450);
      haptic('Medium');
      dx < 0 ? S.player.next() : S.player.prev();
    } else if (dy < -40 && Math.abs(dy) > Math.abs(dx)) {
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 450);
      openPlayer();
    }
  }, { passive: true });
})();

// Cover: tap for full-screen lyrics, double-tap to like
(() => {
  const art = $('.player-art');
  let timer = null;
  art.addEventListener('click', () => {
    if (S.settings.doubleTapLike === false) return toggleImmersive();
    if (timer) {
      clearTimeout(timer);
      timer = null;
      haptic('Medium');
      const burst = art.querySelector('.like-burst');
      burst.classList.remove('go');
      void burst.offsetWidth;
      burst.classList.add('go');
      if (!S.saved) toggleSave();
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      toggleImmersive();
    }, 260);
  });
})();

// ---------- boot ----------
async function startSpotify() {
  wirePlayer(new SpotifyPlayer({ inApp: S.settings.inAppPlayback !== false }));
  try {
    S.me = await Spotify.me();
  } catch (e) {
    if (e.status === 401) {
      logout();
      return startDemo('Your Spotify session expired. Please connect again.');
    }
    if (e.status === 403)
      openConnect(`Spotify said: “${e.message}”. In your app on the Spotify dashboard, open User Management and add the name and email of your Spotify account, then connect again.`);
    else toast(e.message, 'error');
  }
  if (S.me && S.me.product !== 'premium') toast('This Spotify account isn’t Premium, so playback control won’t work. You can still browse and see lyrics.', 'warn', 8000);
  render();
  loadLibrary();
}

function startDemo(error) {
  const p = new DemoPlayer();
  p.queue = demoTracks();
  p.index = 0;
  p._load(false);
  S.context = 'Liquid Hours';
  wirePlayer(p);
  loadLibrary();
  render();
  openConnect(error);
}

function wireNative() {
  onAppUrl(async (url) => {
    if (!url.startsWith(NATIVE_REDIRECT)) return;
    closeBrowser();
    try {
      if (await handleCallback(url)) location.reload();
    } catch (e) {
      openConnect(e.message);
    }
  });
  onBackButton(() => {
    if (goBackOneLayer()) return;
    if (route().name !== 'home') return history.back();
    minimize();
  });
  onResume(() => S.player?.onResume?.());
}

async function boot() {
  hydrateIcons();
  theme();
  fx.start();
  initLens({ refraction: S.settings.refraction, supported: supportsRefraction() });
  wireNative();
  applyPhoto();
  // open on the page you picked (Customize → More)
  if (!location.hash && S.settings.startPage && S.settings.startPage !== 'home') history.replaceState(null, '', `#/${S.settings.startPage}`);
  if (isNative && S.settings.eqEnabled && S.settings.eqLevels?.length) eqSet({ levels: S.settings.eqLevels, enabled: true });
  let error;
  try {
    if (await handleCallback()) toast('Connected to Spotify', 'ok');
  } catch (e) {
    error = e.message;
  }
  if (isLoggedIn() && !error) startSpotify();
  else startDemo(error);
  requestAnimationFrame(loop);
}

// Windows app: tell the Spotifier.exe server this window is still open (it quits once no window checks in)
if (!isNative && location.hostname === '127.0.0.1' && !import.meta.env.DEV) {
  const alive = () => fetch('/__alive', { cache: 'no-store' }).catch(() => {});
  alive();
  setInterval(alive, 10_000);
}
boot();
