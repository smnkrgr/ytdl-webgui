(function () {
  'use strict';

  const { getConfig, getGroups, addEntry, resolveUrl, setStatus } = window.YtdlApi;

  const form = document.getElementById('add-form');
  const submitBtn = document.getElementById('submit-btn');

  const modeChannelBtn = document.getElementById('mode-channel-btn');
  const modeVideoBtn = document.getElementById('mode-video-btn');
  const channelFields = document.getElementById('channel-fields');
  const videoFields = document.getElementById('video-fields');

  const urlInput = document.getElementById('input-url');
  const groupSelect = document.getElementById('input-group');
  const newGroupInput = document.getElementById('input-new-group');

  const videoUrlInput = document.getElementById('input-video-url');
  const videoGroupHint = document.getElementById('video-group-hint');

  const NEW_GROUP_VALUE = '__new__';

  let mode = 'video'; // 'video' | 'channel' - video is the default/first mode
  let singleVideoGroupName = 'Single Videos'; // overwritten by /api/config on load

  // ---- mode toggle ----------------------------------------------------

  function setMode(nextMode) {
    mode = nextMode;
    const isChannel = mode === 'channel';

    modeChannelBtn.classList.toggle('active', isChannel);
    modeChannelBtn.setAttribute('aria-pressed', String(isChannel));
    modeVideoBtn.classList.toggle('active', !isChannel);
    modeVideoBtn.setAttribute('aria-pressed', String(!isChannel));

    channelFields.classList.toggle('hidden', !isChannel);
    videoFields.classList.toggle('hidden', isChannel);

    setStatus('');
  }

  modeChannelBtn.addEventListener('click', () => setMode('channel'));
  modeVideoBtn.addEventListener('click', () => setMode('video'));

  // ---- group select (channel mode) ------------------------------------

  function populateGroupSelect(groups) {
    const previousValue = groupSelect.value;
    groupSelect.innerHTML = '';

    groups.forEach((group) => {
      const option = document.createElement('option');
      option.value = group.name;
      option.textContent = group.name;
      groupSelect.appendChild(option);
    });

    const newOption = document.createElement('option');
    newOption.value = NEW_GROUP_VALUE;
    newOption.textContent = '+ New group…';
    groupSelect.appendChild(newOption);

    const stillExists = Array.from(groupSelect.options).some((o) => o.value === previousValue);
    groupSelect.value = stillExists ? previousValue : NEW_GROUP_VALUE;
    toggleNewGroupInput();
  }

  function toggleNewGroupInput() {
    const isNew = groupSelect.value === NEW_GROUP_VALUE;
    newGroupInput.classList.toggle('visible', isNew);
  }

  groupSelect.addEventListener('change', toggleNewGroupInput);

  async function loadGroups() {
    try {
      const data = await getGroups();
      populateGroupSelect(data.groups || []);
    } catch (err) {
      setStatus(err.message, 'error');
    }
  }

  // ---- video mode hint ---------------------------------------------------

  function renderVideoGroupHint() {
    videoGroupHint.textContent = `This will be added to the "${singleVideoGroupName}" group, named after the video automatically.`;
  }

  // ---- submit ------------------------------------------------------------

  function setBusy(isBusy, label) {
    submitBtn.disabled = isBusy;
    submitBtn.textContent = label || 'Add';
  }

  async function submitChannel() {
    const url = urlInput.value.trim();
    const group = groupSelect.value === NEW_GROUP_VALUE ? newGroupInput.value.trim() : groupSelect.value;

    if (!url || !group) {
      setStatus('Please fill in the channel URL and group.', 'error');
      return;
    }

    setBusy(true, 'Looking up name…');
    setStatus('');

    // The channel's name is always resolved server-side at submit time -
    // same pattern as video mode, no separate while-typing auto-fill to
    // keep in sync. Falls back to the URL itself if resolution fails,
    // rather than blocking the add.
    const resolvedName = await resolveUrl(url, 'channel');
    const name = resolvedName || url;

    setBusy(true, 'Adding…');
    try {
      const data = await addEntry({ group, name, url });
      populateGroupSelect(data.groups || []);
      groupSelect.value = group;
      toggleNewGroupInput();

      urlInput.value = '';
      newGroupInput.value = '';
      urlInput.focus();
      setStatus(`Added "${name}". Download will start within a couple of minutes.`, 'success');
    } catch (err) {
      setStatus(err.message, 'error');
    } finally {
      setBusy(false, 'Add');
    }
  }

  async function submitVideo() {
    const url = videoUrlInput.value.trim();
    if (!url) {
      setStatus('Please enter a video URL.', 'error');
      return;
    }

    setBusy(true, 'Resolving…');
    setStatus('');

    // Best-effort title resolution - this mode never shows the user a name
    // field, so if resolution fails we fall back to the URL itself rather
    // than blocking the add entirely.
    const resolvedName = await resolveUrl(url, 'video');
    const name = resolvedName || url;

    setBusy(true, 'Adding…');
    try {
      const data = await addEntry({ group: singleVideoGroupName, name, url });
      populateGroupSelect(data.groups || []);
      videoUrlInput.value = '';
      videoUrlInput.focus();
      setStatus(`Added "${name}" to "${singleVideoGroupName}". Download will start within a couple of minutes.`, 'success');
    } catch (err) {
      setStatus(err.message, 'error');
    } finally {
      setBusy(false, 'Add');
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (mode === 'channel') {
      submitChannel();
    } else {
      submitVideo();
    }
  });

  // ---- init ----------------------------------------------------------

  async function init() {
    try {
      const config = await getConfig();
      if (config && config.singleVideoGroupName) {
        singleVideoGroupName = config.singleVideoGroupName;
      }
    } catch {
      // keep the default - this is only used for display text + the fixed
      // group name, and the server-side default matches it anyway.
    }
    renderVideoGroupHint();
    loadGroups();
  }

  init();
})();
