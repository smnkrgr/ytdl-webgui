'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const {
  getGroups,
  addEntry,
  removeEntry,
  isValidUrl,
  readSubscriptions,
  writeSubscriptionsAtomic,
} = require('./lib/subscriptions');

const PORT = process.env.PORT || 3000;
const SUBSCRIPTIONS_PATH = process.env.SUBSCRIPTIONS_PATH || '/config/subscriptions.yaml';
const PRESET_NAME = process.env.PRESET_NAME || 'Jellyfin TV Show by Date';
const GROUP_MODIFIER = process.env.GROUP_MODIFIER || 'Only Recent';
const SINGLE_VIDEO_GROUP_NAME = process.env.SINGLE_VIDEO_GROUP_NAME || 'Single Videos';
const RESOLVE_TIMEOUT_MS = 5000;

// Dropped next to subscriptions.yaml whenever a new entry is added. A watcher
// cron job inside the ytdl-sub container (added via its custom-cont-init.d
// hook, not by this app) polls for this file every couple of minutes and
// runs a real download pass only when it's present - this app never talks to
// Docker or triggers anything itself, it just leaves a marker on the shared
// config volume it already has write access to.
const TRIGGER_FILE_PATH = path.join(path.dirname(SUBSCRIPTIONS_PATH), '.trigger-download');

/** Best-effort - failing to drop the trigger file should never fail the add itself. */
function requestDownloadRun() {
  try {
    fs.writeFileSync(TRIGGER_FILE_PATH, '');
  } catch {
    // Not fatal: the entry was already saved, and the daily schedule will
    // still pick it up even if this marker couldn't be written.
  }
}

const app = express();
app.use(express.json());
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  next(err);
});
app.use(express.static(path.join(__dirname, 'public')));

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Name resolution helpers (title-guessing for the /api/resolve endpoint).
 *
 * This is a best-effort nicety, never a hard requirement - every function
 * in this section is written to resolve to `null` rather than throw, so a
 * flaky network or an unexpected response shape never turns into a 500 or
 * a hung request.
 */

function decodeHtmlEntities(str) {
  if (typeof str !== 'string') return str;
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function stripYouTubeSuffix(name) {
  if (typeof name !== 'string') return name;
  return name.replace(/\s*-\s*YouTube\s*$/i, '').trim();
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Try YouTube's oEmbed endpoint. Works for specific video/playlist URLs;
 * generally fails (404) for a bare channel URL. `mode` picks which oEmbed
 * field to prefer: 'channel' wants the channel's name (author_name) over a
 * video title, 'video' wants the video's title.
 */
async function resolveViaOembed(url, mode) {
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetchWithTimeout(oembedUrl, {}, RESOLVE_TIMEOUT_MS);
    if (!res.ok) return null;
    const data = await res.json();
    const preferred = mode === 'channel' ? data.author_name : data.title;
    const fallback = mode === 'channel' ? data.title : data.author_name;
    const name = isNonEmptyString(preferred) ? preferred : fallback;
    return isNonEmptyString(name) ? stripYouTubeSuffix(name) : null;
  } catch {
    return null;
  }
}

/** Fall back to fetching the page's HTML and pulling <meta property="og:title">. */
async function resolveViaOgTitle(url) {
  try {
    const res = await fetchWithTimeout(
      url,
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ytdl-webgui/1.0)' } },
      RESOLVE_TIMEOUT_MS
    );
    if (!res.ok) return null;
    const html = await res.text();
    const match =
      html.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']*)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*property=["']og:title["']/i);
    if (!match) return null;
    const name = decodeHtmlEntities(match[1]);
    return isNonEmptyString(name) ? stripYouTubeSuffix(name) : null;
  } catch {
    return null;
  }
}

/** Best-effort: resolve a URL to a display name, or null if nothing worked. */
async function resolveDisplayName(url, mode) {
  const viaOembed = await resolveViaOembed(url, mode);
  if (viaOembed) return viaOembed;
  const viaOgTitle = await resolveViaOgTitle(url);
  if (viaOgTitle) return viaOgTitle;
  return null;
}

app.get('/api/config', (req, res) => {
  res.json({ singleVideoGroupName: SINGLE_VIDEO_GROUP_NAME });
});

app.get('/api/groups', (req, res) => {
  try {
    const data = readSubscriptions(SUBSCRIPTIONS_PATH);
    res.json({ groups: getGroups(data, PRESET_NAME) });
  } catch (err) {
    res.status(500).json({ error: `Could not read subscriptions file: ${err.message}` });
  }
});

app.get('/api/resolve', async (req, res) => {
  const url = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const mode = req.query.mode === 'channel' ? 'channel' : 'video';

  if (!isValidUrl(url)) {
    return res.json({ name: null });
  }

  const name = await resolveDisplayName(url, mode);
  res.json({ name });
});

app.post('/api/entries', (req, res) => {
  const body = req.body || {};
  const group = typeof body.group === 'string' ? body.group.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const url = typeof body.url === 'string' ? body.url.trim() : '';

  if (!isNonEmptyString(group) || !isNonEmptyString(name) || !isNonEmptyString(url)) {
    return res.status(400).json({ error: 'group, name and url are all required.' });
  }
  if (!isValidUrl(url)) {
    return res.status(400).json({ error: 'That does not look like a valid URL (missing http(s):// ?).' });
  }

  // The fixed "Single Videos" group (used by video-mode adds) never gets
  // the GROUP_MODIFIER "| Only Recent"-style suffix when first created: a
  // recency filter makes no sense for a single hand-picked video URL, and
  // could even cause ytdl-sub to skip it. This only matters the first time
  // the group is created - if it already exists, addEntry() just reuses it.
  const addOptions = group === SINGLE_VIDEO_GROUP_NAME ? { modifiers: [] } : {};

  try {
    const data = readSubscriptions(SUBSCRIPTIONS_PATH);
    addEntry(data, PRESET_NAME, GROUP_MODIFIER, { group, name, url }, addOptions);
    writeSubscriptionsAtomic(SUBSCRIPTIONS_PATH, data);
    requestDownloadRun();
    res.json({ groups: getGroups(data, PRESET_NAME) });
  } catch (err) {
    res.status(500).json({ error: `Could not save subscriptions file: ${err.message}` });
  }
});

app.delete('/api/entries', (req, res) => {
  const body = req.body || {};
  const group = typeof body.group === 'string' ? body.group.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';

  if (!isNonEmptyString(group) || !isNonEmptyString(name)) {
    return res.status(400).json({ error: 'group and name are both required.' });
  }

  try {
    const data = readSubscriptions(SUBSCRIPTIONS_PATH);
    const result = removeEntry(data, PRESET_NAME, { group, name });
    if (!result.ok) {
      const message = result.reason === 'group-not-found' ? 'Group not found.' : 'Entry not found in that group.';
      return res.status(404).json({ error: message });
    }
    writeSubscriptionsAtomic(SUBSCRIPTIONS_PATH, data);
    res.json({ groups: getGroups(data, PRESET_NAME) });
  } catch (err) {
    res.status(500).json({ error: `Could not save subscriptions file: ${err.message}` });
  }
});

app.listen(PORT, () => {
  console.log(`ytdl-webgui listening on port ${PORT}`);
  console.log(`subscriptions file: ${SUBSCRIPTIONS_PATH}`);
  console.log(`preset name: ${PRESET_NAME}`);
  console.log(`new-group modifier: ${GROUP_MODIFIER}`);
  console.log(`single-video group name: ${SINGLE_VIDEO_GROUP_NAME}`);
});
