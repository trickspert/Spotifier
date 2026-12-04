// Mix mode: smooth transitions from one song into the next.
//
// Spotify's audio is copy-protected and only one song can stream at a time per account, so
// songs can't truly overlap. Instead the volume glides down at the end of a song, the next
// one starts the moment it's quiet (skipping the silence most songs end with), and the volume
// glides back up. Inside Spotifier the volume steps are local and silky; when controlling
// another device they go through Spotify's API, so they're coarser.

export const MIX_PRESETS = {
  auto: { label: 'Auto', out: 1, in: 0.5, desc: 'Picks the length for each song' },
  fade: { label: 'Fade', out: 1, in: 0.6, desc: 'Smooth fade out, gentle fade in' },
  rise: { label: 'Rise', out: 0.55, in: 0.12, desc: 'Quick dip, the next song hits at full energy' },
  blend: { label: 'Blend', out: 1, in: 1, desc: 'Long and soft, like a DJ blend' },
};

const ease = (k) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, k))); // 0 → 1, smooth both ends

/** Length of the fade-out and fade-in in ms, for a song of `durMs`. */
export function mixTiming(settings, durMs = 210000) {
  const preset = MIX_PRESETS[settings.mixPreset] || MIX_PRESETS.auto;
  let L = Number(settings.mixLength) || 6;
  if ((settings.mixPreset || 'auto') === 'auto') L = durMs < 150000 ? 4 : durMs < 240000 ? 6 : 8;
  return { out: L * preset.out * 1000, in: Math.max(150, L * preset.in * 1000), trim: settings.mixTrim === false ? 0 : 1800 };
}

export class Mixer {
  constructor(getPlayer, getSettings) {
    this.player = getPlayer;
    this.settings = getSettings;
    this.phase = 'idle';
    this.doneFor = null; // track already handled (e.g. the user cancelled its fade)
    this.lastStep = 0;
  }

  get active() {
    return this.phase !== 'idle';
  }

  _set(v) {
    this.lastSet = v;
    this.player().setVolume(v);
  }

  _finish(restore = true) {
    if (restore && this.base != null) this._set(this.base);
    this.phase = 'idle';
    this.base = null;
  }

  /** Called every frame from the app's main loop. */
  tick(now) {
    const p = this.player();
    const st = this.settings();
    if (!p) return;
    const s = p.state;
    const id = s.track?.id;
    const local = p.sdkActive || p.mode === 'demo' || p.mode === 'local';
    const stepEvery = local ? 50 : 420; // API volume calls are slower
    if (this.phase === 'idle') {
      if (!st.mixMode || s.paused || !id || id === this.doneFor || s.repeat === 'track' || s.duration < 45000) return;
      const t = mixTiming(st, s.duration);
      const left = s.duration - p.position() - t.trim;
      if (left > t.out || left < 250) return;
      if (s.volume < 0.03) return; // muted: nothing to fade
      this.phase = 'out';
      this.from = id;
      this.base = s.volume;
      this.lastSet = s.volume;
      this.t0 = now;
      this.outMs = Math.max(300, left);
      this.inMs = t.in;
      return;
    }
    // the user moved the volume or paused: stop mixing and leave things as they are
    // (another device reports its volume late, so only trust the volume check when playing here)
    if ((local && Math.abs(s.volume - this.lastSet) > 0.04) || (s.paused && this.phase === 'out')) {
      this.doneFor = this.from;
      return this._finish(s.paused);
    }
    if (this.phase === 'out') {
      if (id !== this.from) return this._startIn(now); // song changed early (skipped by hand)
      const k = (now - this.t0) / this.outMs;
      if (k >= 1) {
        this._set(0);
        p.next();
        return this._startIn(now);
      }
      if (now - this.lastStep >= stepEvery) {
        this.lastStep = now;
        this._set(this.base * (1 - ease(k)));
      }
      return;
    }
    if (this.phase === 'in') {
      if (id === this.from && now - this.t1 < 4000) return; // waiting for the next song to start
      if (!this.started) {
        this.started = now;
        this.doneFor = null;
      }
      const k = (now - this.started) / this.inMs;
      if (k >= 1) return this._finish(true);
      if (now - this.lastStep >= stepEvery) {
        this.lastStep = now;
        this._set(this.base * ease(k));
      }
    }
  }

  _startIn(now) {
    this.phase = 'in';
    this.t1 = now;
    this.started = 0;
  }
}

/** SVG of the two volume curves, for the Mix panel. */
export function mixCurves(st, durMs) {
  const t = mixTiming(st, durMs);
  const W = 320, H = 120, pad = 10;
  const span = t.out + t.in + 400;
  const xo = (t.out / span) * (W - 2 * pad);
  const xi = (t.in / span) * (W - 2 * pad);
  const curve = (x0, x1, down) => {
    let d = '';
    for (let i = 0; i <= 24; i++) {
      const k = i / 24;
      const y = down ? 1 - ease(k) : ease(k);
      d += `${i ? 'L' : 'M'}${(x0 + (x1 - x0) * k).toFixed(1)},${(pad + (1 - y) * (H - 2 * pad)).toFixed(1)}`;
    }
    return d;
  };
  const gap = pad + xo + ((400 / span) * (W - 2 * pad));
  return `<svg class="mix-curves" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <line x1="${pad}" x2="${W - pad}" y1="${H - pad}" y2="${H - pad}" class="mc-base"/>
    <path d="M0,${pad} L${pad},${pad} ${curve(pad, pad + xo, true).slice(1)}" class="mc-out"/>
    <path d="${curve(gap, gap + xi, false)} L${W},${pad}" class="mc-in"/>
    <text x="${pad}" y="${H - pad - 8}" class="mc-label">${(t.out / 1000).toFixed(1)}s out</text>
    <text x="${W - pad}" y="${H - pad - 8}" text-anchor="end" class="mc-label">${(t.in / 1000).toFixed(1)}s in</text>
  </svg>`;
}
