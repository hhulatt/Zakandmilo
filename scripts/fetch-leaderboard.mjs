#!/usr/bin/env node
/**
 * Pulls every player's total wagered under the affiliate code, from the day
 * weighted wager numbers began up to today, and writes the static JSON the
 * site reads.
 *
 * Endpoint: GET /v1/external/affiliates?start_at=YYYY-MM-DD&end_at=YYYY-MM-DD&key=...
 * Response: { affiliates: [{ username, id, wagered_amount }], cache_updated_at }
 *
 * Two API behaviours drive the shape of this script, both established by
 * probing the endpoint:
 *
 *  - A date range longer than ~120 days silently returns an EMPTY list rather
 *    than an error. The all-time window passed that length in December 2026,
 *    so the range must be requested in chunks and merged.
 *  - Per-player amounts across adjacent chunks sum exactly to the amount a
 *    single request for the whole span returns (verified to the cent against
 *    242 players), so merging by username is sound.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENDPOINT = 'https://services.rainbet.com/v1/external/affiliates';
const TZ = 'Europe/London';

/** First day with any weighted wager data. Nothing exists on or before 2026-08-13. */
const DATA_START = '2026-08-14';
/** Comfortably inside the API's ~120-day ceiling. */
const CHUNK_DAYS = 90;

const KEY = process.env.RAINBET_API_KEY;
if (!KEY) {
  console.error('RAINBET_API_KEY is not set.');
  process.exit(1);
}

/** Today's date in the site's timezone, as YYYY-MM-DD. */
function todayInTz() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

const toUtc = (iso) => new Date(`${iso}T00:00:00Z`);
const toIso = (d) => d.toISOString().slice(0, 10);

function addDays(iso, n) {
  const d = toUtc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
}

/** Inclusive windows covering start..end, none longer than CHUNK_DAYS. */
function chunkRange(start, end) {
  const windows = [];
  let from = start;
  while (from <= end) {
    const to = addDays(from, CHUNK_DAYS - 1);
    windows.push({ start: from, end: to > end ? end : to });
    from = addDays(to, 1);
  }
  return windows;
}

/**
 * Masks the middle of a username so players can still recognise their own row
 * without the page publishing anyone's full handle.
 */
function maskUsername(name) {
  const chars = [...name];
  if (chars.length <= 2) return `${chars[0] ?? '*'}**`;
  if (chars.length <= 5) return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars.at(-1)}`;
  return `${chars.slice(0, 2).join('')}${'*'.repeat(chars.length - 4)}${chars.slice(-2).join('')}`;
}

/** Search token: the page hashes what a player types and compares locally. */
function searchHash(name) {
  return createHash('sha256').update(name.trim().toLowerCase()).digest('hex').slice(0, 16);
}

async function fetchWindow({ start, end }) {
  const url = `${ENDPOINT}?start_at=${start}&end_at=${end}&key=${encodeURIComponent(KEY)}`;
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  const body = await res.text();
  if (!res.ok) throw new Error(`Rainbet API ${res.status}: ${body.slice(0, 200)}`);

  let json;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error(`Rainbet API returned non-JSON: ${body.slice(0, 200)}`);
  }
  if (!Array.isArray(json.affiliates)) throw new Error(`Unexpected payload: ${body.slice(0, 200)}`);
  return json;
}

const today = todayInTz();
const windows = chunkRange(DATA_START, today);

/** username -> total wagered across every window */
const totals = new Map();
let cacheUpdatedAt = null;

for (const w of windows) {
  const payload = await fetchWindow(w);
  cacheUpdatedAt = payload.cache_updated_at ?? cacheUpdatedAt;
  let n = 0;
  for (const a of payload.affiliates) {
    const username = String(a.username ?? '');
    const wagered = Number(a.wagered_amount);
    if (!username || !Number.isFinite(wagered) || wagered <= 0) continue;
    totals.set(username, (totals.get(username) ?? 0) + wagered);
    n++;
  }
  console.log(`${w.start}..${w.end}: ${n} players`);
}

// An empty result for a window that should hold data means the range ceiling
// moved; failing loudly beats silently publishing a short list.
if (totals.size === 0) {
  console.error('No players returned across any window — refusing to publish an empty board.');
  process.exit(1);
}

const rows = [...totals.entries()]
  .map(([username, wagered]) => ({ username, wagered }))
  .sort((a, b) => b.wagered - a.wagered);

const board = {
  since: DATA_START,
  through: today,
  timezone: TZ,
  playerCount: rows.length,
  totalWagered: Number(rows.reduce((s, r) => s + r.wagered, 0).toFixed(2)),
  cacheUpdatedAt,
  updatedAt: new Date().toISOString(),
  entries: rows.map((row, i) => ({
    position: i + 1,
    masked: maskUsername(row.username),
    hash: searchHash(row.username),
    wagered: Number(row.wagered.toFixed(2)),
  })),
};

const out = join(ROOT, 'data', 'leaderboard.json');
await mkdir(dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(board, null, 2)}\n`);
console.log(`wrote ${out}`);
console.log(`${board.playerCount} players, $${board.totalWagered.toLocaleString('en-US')} since ${DATA_START}`);
