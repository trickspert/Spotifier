// Your Wrapped, any time: top artists and songs for the last 4 weeks, 6 months or year,
// as swipeable story cards. Built from Spotify's "top items" data (it doesn't share
// minutes listened, so the cards are about what you played most, not for how long).
import { api, normTrack, bestImage } from './api.js';
import { esc } from './util.js';

export const RANGES = { short_term: 'Last 4 weeks', medium_term: 'Last 6 months', long_term: 'Last year' };

export async function loadWrapped(range, demoTracks) {
  if (demoTracks) {
    const tracks = demoTracks;
    const names = [...new Set(tracks.map((t) => t.artists))];
    return {
      range,
      tracks,
      artists: names.map((n) => ({ name: n, image: tracks.find((t) => t.artists === n)?.image, genres: ['dream pop', 'glass wave'] })),
    };
  }
  const [a, t] = await Promise.all([
    api(`/me/top/artists?time_range=${range}&limit=20`),
    api(`/me/top/tracks?time_range=${range}&limit=50`),
  ]);
  return {
    range,
    artists: (a?.items || []).map((x) => ({ id: x.id, name: x.name, image: bestImage(x.images, 640), genres: x.genres || [] })),
    tracks: (t?.items || []).map((x) => ({ ...normTrack(x), year: Number(String(x.album?.release_date || '').slice(0, 4)) || null })),
  };
}

function eras(tracks) {
  const by = {};
  for (const t of tracks) if (t.year) by[`${Math.floor(t.year / 10) * 10}s`] = (by[`${Math.floor(t.year / 10) * 10}s`] || 0) + 1;
  return Object.entries(by).sort((a, b) => b[1] - a[1]);
}

function genres(artists) {
  const by = {};
  artists.forEach((a, i) => a.genres?.forEach((g) => (by[g] = (by[g] || 0) + (20 - i))));
  return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([g]) => g);
}

/** The story cards. Every card is a full-height slide; they scroll-snap sideways. */
export function wrappedHTML(w, placeholder) {
  const A = w.artists, T = w.tracks;
  if (!A.length && !T.length) return `<div class="wr-card wr-empty"><h2>Not enough listening yet</h2><p>Play more music and check back, or try a longer time range.</p></div>`;
  const img = (src) => esc(src || placeholder);
  const era = eras(T);
  const gen = genres(A);
  const uniq = new Set(T.flatMap((t) => t.artistList || [t.artists])).size;
  const cards = [];
  cards.push(`<div class="wr-card wr-intro"><span class="wr-kicker">${esc(RANGES[w.range])}</span><h2>Your<br />Wrapped</h2><p>Swipe through what you played the most.</p><div class="wr-cover-stack">${T.slice(0, 5).map((t, i) => `<img style="--i:${i}" src="${img(t.image)}" alt="" />`).join('')}</div></div>`);
  if (A[0]) cards.push(`<div class="wr-card wr-hero" style="--img:url('${img(A[0].image)}')"><span class="wr-kicker">Your top artist</span><img class="wr-big round" src="${img(A[0].image)}" alt="" /><h2>${esc(A[0].name)}</h2>${A[0].genres?.length ? `<p>${esc(A[0].genres.slice(0, 2).join(' · '))}</p>` : ''}</div>`);
  if (A.length > 1)
    cards.push(`<div class="wr-card"><span class="wr-kicker">Your top artists</span><ol class="wr-list">${A.slice(0, 5)
      .map((a, i) => `<li><b class="wr-n">${i + 1}</b><img class="round" src="${img(a.image)}" alt="" /><span>${esc(a.name)}</span></li>`)
      .join('')}</ol></div>`);
  if (T[0]) cards.push(`<div class="wr-card wr-hero" style="--img:url('${img(T[0].image)}')"><span class="wr-kicker">Your top song</span><img class="wr-big" src="${img(T[0].image)}" alt="" /><h2>${esc(T[0].name)}</h2><p>${esc(T[0].artists)}</p><button class="pill-white" data-wr-play="0">Play it</button></div>`);
  if (T.length > 1)
    cards.push(`<div class="wr-card"><span class="wr-kicker">Your top songs</span><ol class="wr-list">${T.slice(0, 5)
      .map((t, i) => `<li data-wr-play="${i}" role="button"><b class="wr-n">${i + 1}</b><img src="${img(t.image)}" alt="" /><span>${esc(t.name)}<small>${esc(t.artists)}</small></span></li>`)
      .join('')}</ol></div>`);
  if (era.length) {
    const max = era[0][1];
    cards.push(`<div class="wr-card"><span class="wr-kicker">Your music era</span><h2>The ${esc(era[0][0])}</h2><p>${Math.round((era[0][1] / T.length) * 100)}% of your top songs came out then.</p><div class="wr-bars">${era
      .slice(0, 5)
      .map(([d, n]) => `<div><span>${esc(d)}</span><i style="--w:${(n / max) * 100}%"></i><b>${n}</b></div>`)
      .join('')}</div></div>`);
  }
  cards.push(`<div class="wr-card"><span class="wr-kicker">${gen.length ? 'Your sound' : 'Your range'}</span>${
    gen.length ? `<div class="wr-tags">${gen.map((g, i) => `<span style="--i:${i}">${esc(g)}</span>`).join('')}</div>` : ''
  }<h2>${uniq} artists</h2><p>made your top ${T.length} songs${uniq > T.length * 0.7 ? '. You love variety.' : uniq < T.length * 0.35 ? '. You know who you like.' : '.'}</p></div>`);
  cards.push(`<div class="wr-card wr-end"><span class="wr-kicker">That's a wrap</span><h2>Take it with you</h2><p>Your top ${T.length} songs, in order.</p>
    <div class="wr-actions"><button class="pill-white" data-wr-play="0">Play my top songs</button><button class="pill" data-act="wrapped-save">Save as a playlist</button></div></div>`);
  return cards.join('');
}
