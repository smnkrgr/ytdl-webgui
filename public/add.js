(function () {
  'use strict';

  const { getConfig, getGroups, addEntry, resolveUrl, setStatus } = window.YtdlApi;

  const form = document.getElementById('add-form');
  const submitBtn = document.getElementById('submit-btn');

  const modeChannelBtn = document.getElementById('mode-channel-btn');
  const modeVideoBtn = document.getElementById('mode-video-btn');
  const channelFields = document.getElementById('channel-fields');
  const videoFields = document.getElementById('video-fields');

  const nameInput = document.getElementById('input-name');
  const urlInput = document.getElementById('input-url');
  const groupSelect = document.getElementById('input-group');
  const newGroupInput = document.getElementById('input-new-group');

  const videoUrlInput = document.getElementById('input-video-url');
  const videoGroupHint = document.getElementById('video-group-hint');

  const NEW_GROUP_VALUE = '__new__';
  const RESOLVE_DEBOUNCE_MS = 600;

  let mode = 'channel'; // 'channel' | 'video'
  let singleVideoGroupName = 'Single Videos'; // overwritten by /api/config on load
  let lastAutoFilledName = ''; // tracks the last name *we* filled in, so we don't clobber a user edit
  let resolveTimer = null;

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

  // ---- name auto-fill from URL (channel mode) --------------------------

  nameInput.addEventListener('input', () => {
    // Any keystroke the user themselves makes here stops future resolves
    // from overwriting it (see applyResolvedName below).
    if (nameInput.value !== lastAutoFilledName) {
      lastAutoFilledName = '__user_edited__';
    }
  });

  function applyResolvedName(name) {
    if (!name) return; // resolution failing is not an error - just leave the field alone
    const userHasntTypedSomethingElse = nameInput.value === '' || nameInput.value === lastAutoFilledName;
    if (userHasntTypedSomethingElse) {
      nameInput.value = name;
      lastAutoFilledName = name;
    }
  }

  async function resolveChannelName() {
    const url = urlInput.value.trim();
    if (!url) return;
    const name = await resolveUrl(url, 'channel');
    applyResolvedName(name);
  }

  urlInput.addEventListener('input', () => {
    if (resolveTimer) clearTimeout(resolveTimer);
    resolveTimer = setTimeout(resolveChannelName, RESOLVE_DEBOUNCE_MS);
  });

  urlInput.addEventListener('blur', () => {
    if (resolveTimer) clearTimeout(resolveTimer);
    resolveChannelName();
  });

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
    const name = nameInput.value.trim();
    const url = urlInput.value.trim();
    const group = groupSelect.value === NEW_GROUP_VALUE ? newGroupInput.value.trim() : groupSelect.value;

    if (!url || !group) {
      setStatus('Please fill in the URL and group (name is optional - a blank name will be filled in once resolved, or you can type your own).', 'error');
      return;
    }
    if (!name) {
      setStatus('Please enter a name, or give the URL field a moment to auto-detect one.', 'error');
      return;
    }

    setBusy(true, 'Adding…');
    try {
      const data = await addEntry({ group, name, url });
      populateGroupSelect(data.groups || []);
      groupSelect.value = group;
      toggleNewGroupInput();

      nameInput.value = '';
      urlInput.value = '';
      newGroupInput.value = '';
      lastAutoFilledName = '';
      urlInput.focus();
      setStatus(`Added "${name}".`, 'success');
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
      setStatus(`Added "${name}" to "${singleVideoGroupName}".`, 'success');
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
