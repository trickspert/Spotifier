// Your own songs: audio files you add from your phone or PC. They're saved on this device
// (IndexedDB), their title/artist/cover are read from the file's tags (ID3), and they play
// through a normal <audio> element with the same controls as Spotify songs.
import { BasePlayer } from './player.js';
import { clamp } from './util.js';

const DB = 'spotifier-local';
let dbp = null;
function db() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('songs', { keyPath: 'key' });
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out?.result ?? out);
    t.onerror = () => rej(t.error);
  });
}

/** Small key-value storage for big things (like the background photo). */
export const kv = {
  get: (k) => tx('kv', 'readonly', (s) => s.get(k)),
  set: (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k)),
  del: (k) => tx('kv', 'readwrite', (s) => s.delete(k)),
};

// ---------- reading tags (ID3v2.2 / 2.3 / 2.4) ----------
function text(bytes) {
  const enc = bytes[0];
  const body = bytes.subarray(1);
  const dec = enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : enc === 3 ? 'utf-8' : 'latin1';
  return new TextDecoder(dec).decode(body).replace(/\0+$/g, '').replace(/\0/g, ' / ').trim();
}
async function readTags(file) {
  const tags = {};
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return tags; // "ID3"
    const ver = head[3];
    const size = (head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9];
    const b = new Uint8Array(await file.slice(10, 10 + Math.min(size, 8e6)).arrayBuffer());
    const v22 = ver === 2;
    const idLen = v22 ? 3 : 4, hdr = v22 ? 6 : 10;
    const names = v22 ? { TT2: 'title', TP1: 'artist', TAL: 'album', PIC: 'pic' } : { TIT2: 'title', TPE1: 'artist', TALB: 'album', APIC: 'pic' };
    for (let i = 0; i + hdr < b.length; ) {
      const id = String.fromCharCode(...b.subarray(i, i + idLen));
      if (!/^[A-Z0-9]+$/.test(id)) break;
      let len = v22 ? (b[i + 3] << 16) | (b[i + 4] << 8) | b[i + 5]
        : ver === 4 ? (b[i + 4] << 21) | (b[i + 5] << 14) | (b[i + 6] << 7) | b[i + 7]
        : ((b[i + 4] << 24) | (b[i + 5] << 16) | (b[i + 6] << 8) | b[i + 7]) >>> 0;
      const data = b.subarray(i + hdr, i + hdr + len);
      const key = names[id];
      if (key === 'pic') {
        let p = 1, mime;
        if (v22) {
          mime = 'image/' + String.fromCharCode(...data.subarray(1, 4)).toLowerCase().replace('jpg', 'jpeg');
          p = 4;
        } else {
          const z = data.indexOf(0, 1);
          mime = new TextDecoder('latin1').decode(data.subarray(1, z)) || 'image/jpeg';
          p = z + 1;
        }
        p += 1; // picture type
        // description, then the image
        if (data[0] === 1 || data[0] === 2) {
          while (p + 1 < data.length && !(data[p] === 0 && data[p + 1] === 0)) p += 2;
          p += 2;
        } else {
          while (p < data.length && data[p] !== 0) p++;
          p += 1;
        }
        if (!tags.pic) tags.pic = new Blob([data.subarray(p)], { type: mime.includes('/') ? mime : 'image/jpeg' });
      } else if (key) tags[key] = text(data);
      i += hdr + len;
      if (len <= 0) break;
    }
  } catch {
    /* a file without readable tags still plays */
  }
  return tags;
}

function fromName(name) {
  const base = name.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').replace(/^\d{1,3}[ .-]+/, '').trim();
  const m = base.match(/^(.+?)\s+-\s+(.+)$/);
  return m ? { artist: m[1], title: m[2] } : { title: base };
}

function duration(blob) {
  return new Promise((res) => {
    const a = new Audio();
    const url = URL.createObjectURL(blob);
    const done = (v) => {
      URL.revokeObjectURL(url);
      res(v);
    };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration * 1000 : 0);
    a.onerror = () => done(0);
    setTimeout(() => done(0), 6000);
    a.src = url;
  });
}

/** Adds audio files; returns how many were added. */
export async function addFiles(files) {
  let n = 0;
  for (const f of files) {
    if (!f.type.startsWith('audio/') && !/\.(mp3|m4a|aac|flac|wav|ogg|opus|webm)$/i.test(f.name)) continue;
    const tags = await readTags(f);
    const guess = fromName(f.name);
    const song = {
      key: `${f.name}|${f.size}`,
      name: tags.title || guess.title,
      artist: tags.artist || guess.artist || 'Unknown artist',
      album: tags.album || '',
      cover: tags.pic || null,
      file: f,
      duration: await duration(f),
      added: Date.now(),
    };
    await tx('songs', 'readwrite', (s) => s.put(song));
    n++;
  }
  return n;
}

export async function removeLocal(key) {
  await tx('songs', 'readwrite', (s) => s.delete(key));
}

const urls = new Map(); // key -> cover object URL (kept while the app runs)
/** All your songs as tracks the app can show and play. */
export async function listLocal() {
  const all = await tx('songs', 'readonly', (s) => s.getAll());
  return (all || [])
    .sort((a, b) => b.added - a.added)
    .map((s) => {
      if (s.cover && !urls.has(s.key)) urls.set(s.key, URL.createObjectURL(s.cover));
      return {
        id: `local:${s.key}`,
        uri: `local:${s.key}`,
        local: true,
        key: s.key,
        name: s.name,
        artists: s.artist,
        artistList: [s.artist],
        artistRefs: [],
        album: s.album,
        image: urls.get(s.key) || '',
        duration: s.duration,
        explicit: false,
      };
    });
}
async function fileFor(key) {
  return (await tx('songs', 'readonly', (s) => s.get(key)))?.file;
}

/** Plays your own files with the same controls as Spotify songs. */
export class LocalPlayer extends BasePlayer {
  constructor() {
    super();
    this.mode = 'local';
    this.queue = [];
    this.index = 0;
    this.state.device = 'This device (your files)';
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.volume = this.state.volume;
    this.url = null;
    this.audio.addEventListener('ended', () => {
      const s = this.state;
      if (s.repeat === 'track') return this.seek(0) || this.audio.play();
      if (s.repeat === 'off' && !s.shuffle && this.index === this.queue.length - 1) return this.set({ paused: true });
      this.next();
    });
    this.audio.addEventListener('pause', () => !this.state.paused && this.set({ paused: true }));
    this.audio.addEventListener('play', () => this.state.paused && this.set({ paused: false }));
    this.audio.addEventListener('loadedmetadata', () => isFinite(this.audio.duration) && this.set({ duration: this.audio.duration * 1000 }));
  }
  position() {
    return this.state.track ? this.audio.currentTime * 1000 : 0;
  }
  play({ tracks, index = 0 }) {
    this.queue = tracks;
    this.index = index;
    return this._load(true);
  }
  async _load(autoplay) {
    const t = this.queue[this.index];
    if (!t) return;
    const file = await fileFor(t.key);
    if (!file) return this.error('That file isn’t on this device anymore.');
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(file);
    this.audio.src = this.url;
    this.set({ track: t, next: this.queue[(this.index + 1) % this.queue.length], duration: t.duration, position: 0, paused: !autoplay });
    if (autoplay) this.audio.play().catch(() => this.set({ paused: true }));
  }
  toggle() {
    if (!this.state.track) return;
    if (this.audio.paused) this.audio.play().catch(() => {});
    else this.audio.pause();
  }
  pause() {
    if (!this.audio.paused) this.audio.pause();
  }
  next() {
    if (!this.queue.length) return;
    if (this.state.shuffle && this.queue.length > 1) {
      let i;
      do i = Math.floor(Math.random() * this.queue.length);
      while (i === this.index);
      this.index = i;
    } else this.index = (this.index + 1) % this.queue.length;
    this._load(true);
  }
  prev() {
    if (this.position() > 3000 || !this.queue.length) return this.seek(0);
    this.index = (this.index - 1 + this.queue.length) % this.queue.length;
    this._load(true);
  }
  seek(ms) {
    this.audio.currentTime = clamp(ms, 0, this.state.duration || 0) / 1000;
    this.set({});
  }
  setVolume(v) {
    this.audio.volume = clamp(v, 0, 1);
    this.set({ volume: v });
  }
  setShuffle(on) {
    this.set({ shuffle: on });
  }
  setRepeat(mode) {
    this.set({ repeat: mode });
  }
  /** "Play next" */
  enqueue(t) {
    this.queue.splice(this.index + 1, 0, t);
    this.set({ next: t });
  }
}
