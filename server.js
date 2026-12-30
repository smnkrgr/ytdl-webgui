'use strict';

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

app.get('/api/groups', (req, res) => {
  try {
    const data = readSubscriptions(SUBSCRIPTIONS_PATH);
    res.json({ groups: getGroups(data, PRESET_NAME) });
  } catch (err) {
    res.status(500).json({ error: `Could not read subscriptions file: ${err.message}` });
  }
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

  try {
    const data = readSubscriptions(SUBSCRIPTIONS_PATH);
    addEntry(data, PRESET_NAME, GROUP_MODIFIER, { group, name, url });
    writeSubscriptionsAtomic(SUBSCRIPTIONS_PATH, data);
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
});
