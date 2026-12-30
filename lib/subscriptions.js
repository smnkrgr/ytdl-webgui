'use strict';

/**
 * Pure(ish) helpers for reading and writing a ytdl-sub subscriptions.yaml file.
 *
 * No Express/HTTP concerns live here on purpose - everything is plain
 * functions over plain JS data structures (plus the file read/write pair,
 * which is the one place this module touches disk) so it can be reasoned
 * about and tested in isolation.
 *
 * Shape recap (see README for a full example):
 *
 *   __preset__:
 *     overrides: { ... }        # never touched by this app
 *
 *   <presetName>:
 *     "= GroupName | Modifier1 | Modifier2":
 *       "Entry Name": "https://example.com/..."
 *       "Other Entry": ["https://a", "https://b"]   # rare, read-only here
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

/**
 * Parse a genre-group key like "= Cars | Only Recent" into its display
 * name and list of modifiers. Returns null if the key doesn't look like a
 * group key at all (defensive - so unrelated top-level keys are simply
 * left alone/untouched rather than crashing the app).
 */
function parseGroupKey(key) {
  if (typeof key !== 'string') return null;
  const trimmed = key.trim();
  if (!trimmed.startsWith('=')) return null;

  const withoutPrefix = trimmed.replace(/^=\s*/, '');
  const parts = withoutPrefix
    .split('|')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  if (parts.length === 0) return null;

  const [displayName, ...modifiers] = parts;
  return { displayName, modifiers };
}

/** Build a genre-group key string from a display name + modifier list. */
function buildGroupKey(displayName, modifiers) {
  const suffix = modifiers.map((m) => ` | ${m}`).join('');
  return `= ${displayName}${suffix}`;
}

/**
 * ytdl-sub allows an entry's value to be a single URL string or a list of
 * URLs. This app only ever writes single strings, but must not crash when
 * reading a file that has the list form - it just shows it as a joined,
 * read-only string.
 */
function normalizeEntryValue(value) {
  if (Array.isArray(value)) {
    return { display: value.join(', '), editable: false };
  }
  return { display: String(value), editable: true };
}

/** Find the raw group key under presetData whose display name matches. */
function findGroupKey(presetData, groupDisplayName) {
  for (const key of Object.keys(presetData)) {
    const parsed = parseGroupKey(key);
    if (parsed && parsed.displayName === groupDisplayName) return key;
  }
  return null;
}

/**
 * Read the groups + entries out of the parsed YAML data, for display.
 * Returns: [{ name, entries: [{ name, url, editable }] }, ...]
 */
function getGroups(data, presetName) {
  const presetData = data && data[presetName];
  if (!presetData || typeof presetData !== 'object') return [];

  const groups = [];
  for (const [key, value] of Object.entries(presetData)) {
    const parsed = parseGroupKey(key);
    if (!parsed) continue;
    if (!value || typeof value !== 'object') continue;

    const entries = [];
    for (const [entryName, entryValue] of Object.entries(value)) {
      const { display, editable } = normalizeEntryValue(entryValue);
      entries.push({ name: entryName, url: display, editable });
    }
    groups.push({ name: parsed.displayName, entries });
  }
  return groups;
}

/**
 * Add an entry to an existing group (matched by exact display name), or
 * create a new group if no group with that name exists yet. Mutates `data`
 * in place and also returns it.
 *
 * By default a brand-new group's key gets `groupModifier` appended (e.g.
 * "| Only Recent"). Pass `modifiers: []` in options to override that for
 * specific groups that should never get a modifier suffix (e.g. the fixed
 * "Single Videos" group used by video-mode adds - a recency filter is
 * meaningless, and potentially harmful, for a single hand-picked video).
 */
function addEntry(data, presetName, groupModifier, { group, name, url }, options = {}) {
  if (!data[presetName] || typeof data[presetName] !== 'object') {
    data[presetName] = {};
  }
  const presetData = data[presetName];

  let key = findGroupKey(presetData, group);
  if (!key) {
    const modifiers = Array.isArray(options.modifiers) ? options.modifiers : [groupModifier];
    key = buildGroupKey(group, modifiers);
    presetData[key] = {};
  }
  if (!presetData[key] || typeof presetData[key] !== 'object') {
    presetData[key] = {};
  }

  presetData[key][name] = url;
  return data;
}

/**
 * Remove a single entry by name from a group (matched by exact display
 * name). If the group has no entries left afterwards, the group itself is
 * removed too. Mutates `data` in place.
 *
 * Returns { ok: true } on success, or { ok: false, reason } where reason
 * is 'group-not-found' or 'entry-not-found'.
 */
function removeEntry(data, presetName, { group, name }) {
  const presetData = data && data[presetName];
  if (!presetData || typeof presetData !== 'object') {
    return { ok: false, reason: 'group-not-found' };
  }

  const key = findGroupKey(presetData, group);
  if (!key) {
    return { ok: false, reason: 'group-not-found' };
  }
  if (!presetData[key] || typeof presetData[key] !== 'object' || !(name in presetData[key])) {
    return { ok: false, reason: 'entry-not-found' };
  }

  delete presetData[key][name];
  if (Object.keys(presetData[key]).length === 0) {
    delete presetData[key];
  }
  return { ok: true };
}

/** Basic "does this look like a URL" check (has a scheme). */
function isValidUrl(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  try {
    const parsed = new URL(value.trim());
    return Boolean(parsed.protocol);
  } catch {
    return false;
  }
}

/** Read and parse the subscriptions YAML file into a plain JS object. */
function readSubscriptions(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const data = yaml.load(content);
  return data && typeof data === 'object' ? data : {};
}

/**
 * Serialize and write the subscriptions data back to filePath.
 * Writes to a temp file in the same directory first, then renames it over
 * the real path, so a crash mid-write can never leave a half-written /
 * corrupt YAML file behind (this file is the one piece of state a real
 * downloader depends on, so this is worth the extra few lines).
 */
function writeSubscriptionsAtomic(filePath, data) {
  const yamlText = yaml.dump(data, {
    indent: 2,
    lineWidth: -1,
    quotingType: '"',
    forceQuotes: true,
  });

  const dir = path.dirname(filePath);
  const tempPath = path.join(dir, `.${path.basename(filePath)}.tmp-${process.pid}-${Date.now()}`);

  fs.writeFileSync(tempPath, yamlText, 'utf8');
  fs.renameSync(tempPath, filePath);
}

module.exports = {
  parseGroupKey,
  buildGroupKey,
  normalizeEntryValue,
  findGroupKey,
  getGroups,
  addEntry,
  removeEntry,
  isValidUrl,
  readSubscriptions,
  writeSubscriptionsAtomic,
};
