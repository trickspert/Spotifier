// Song radio: when you play a single song (from search or Recently played), the songs that
// follow are similar ones, not just the rest of the search results.
//
// Spotify no longer gives new apps its "recommendations" or "related artists" data, so:
//  1. Similar artists come from Deezer's free public API (the Android app calls it natively;
//     the Windows app and the dev server pass it through their local server, since Deezer
//     doesn't let web pages call it directly).
//  2. Their songs are found with Spotify search, plus a few more by the same artist.
// If Deezer can't be reached (e.g. the GitHub Pages website), the artist's genres are used.
import { CapacitorHttp } from '@capacitor/core';
import { api, normTrack, Spotify } from './api.js';
import { isNative } from './native.js';

const DEEZER = 'https://api.deezer.com/';
const cache = new Map();

async function deezer(path) {
  if (isNative) {
    const r = await CapacitorHttp.get({ url: DEEZER + path, connectTimeout: 4000, readTimeout: 4000 });
    return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  }
  const r = await fetch('/__deezer/' + path);
  if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) throw new Error('Deezer not reachable here');
  return r.json();
}

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Up to 10 artists that sound like this one (names), or [] if unknown. */
export async function similarArtists(name) {
  const found = await deezer(`search/artist?q=${encodeURIComponent(name)}&limit=5`);
  const want = norm(name);
  const hit = (found?.data || []).find((a) => norm(a.name) === want) || found?.data?.[0];
  if (!hit) return [];
  const rel = await deezer(`artist/${hit.id}/related?limit=12`);
  return (rel?.data || []).map((a) => a.name).filter((n) => norm(n) !== want).slice(0, 10);
}

const searchTracks = async (text, limit = 6) =>
  ((await api(`/search?${new URLSearchParams({ q: text, type: 'track', limit: String(limit) })}`))?.tracks?.items || []).map((t) => normTrack(t)).filter(Boolean);

/** Builds a list of similar songs to play after `track`. */
export async function songRadio(track, { skipExplicit = false, size = 25 } = {}) {
  if (cache.has(track.id)) return cache.get(track.id);
  const main = track.artistList?.[0] || track.artists?.split(', ')[0];
  if (!main) return [];
  let names = await similarArtists(main).catch(() => []);
  let queries;
  if (names.length) {
    queries = names.map((n) => ({ q: `artist:"${n}"`, take: 2, by: n }));
  } else {
    // fallback: the artist's genres (when Spotify still provides them)
    const id = track.artistRefs?.[0]?.id;
    const genres = id ? ((await Spotify.artist(id).catch(() => null))?.genres || []) : [];
    queries = genres.slice(0, 4).map((g) => ({ q: `genre:"${g}"`, take: 4 }));
  }
  queries.push({ q: `artist:"${main}"`, take: 3, by: main });
  const lists = await Promise.all(
    queries.map(async ({ q, take, by }) => {
      const items = await searchTracks(q).catch(() => []);
      // keep songs really by that artist (search can be loose), most popular first as Spotify ranks them
      return items.filter((t) => !by || t.artistList?.some((a) => norm(a) === norm(by))).slice(0, take);
    }),
  );
  // mix them so the same artist never plays twice in a row
  const out = [];
  const seen = new Set([track.id, `${norm(track.name)}|${norm(main)}`]);
  for (let round = 0; out.length < size && lists.some((l) => l.length > round); round++) {
    for (const l of lists) {
      const t = l[round];
      if (!t) continue;
      const key = `${norm(t.name)}|${norm(t.artistList?.[0] || t.artists)}`;
      if (seen.has(t.id) || seen.has(key) || (skipExplicit && t.explicit)) continue;
      seen.add(t.id);
      seen.add(key);
      out.push(t);
    }
  }
  // a little shuffle so every radio feels fresh, keeping the first few close to the song
  for (let i = out.length - 1; i > 3; i--) {
    const j = 3 + Math.floor(Math.random() * (i - 2));
    [out[i], out[j]] = [out[j], out[i]];
  }
  const result = out.slice(0, size);
  if (result.length) cache.set(track.id, result);
  return result;
}
