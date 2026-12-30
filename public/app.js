(function () {
  'use strict';

  const statusEl = document.getElementById('status');
  const groupsEl = document.getElementById('groups');
  const form = document.getElementById('add-form');
  const nameInput = document.getElementById('input-name');
  const urlInput = document.getElementById('input-url');
  const groupSelect = document.getElementById('input-group');
  const newGroupInput = document.getElementById('input-new-group');
  const submitBtn = document.getElementById('submit-btn');

  const NEW_GROUP_VALUE = '__new__';

  function setStatus(message, kind) {
    statusEl.textContent = message || '';
    statusEl.className = 'status' + (kind ? ' ' + kind : '');
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function renderGroups(groups) {
    if (!groups || groups.length === 0) {
      groupsEl.innerHTML = '<p class="empty">No subscriptions yet. Add one below.</p>';
      return;
    }

    groupsEl.innerHTML = groups
      .map((group) => {
        const entriesHtml = group.entries
          .map(
            (entry) => `
            <div class="entry">
              <div class="entry-info">
                <div class="entry-name">${escapeHtml(entry.name)}</div>
                <div class="entry-url">${escapeHtml(entry.url)}</div>
              </div>
              <button class="remove-btn" type="button" data-group="${escapeHtml(group.name)}" data-name="${escapeHtml(entry.name)}">Remove</button>
            </div>`
          )
          .join('');

        return `
          <div class="group-card">
            <h2>${escapeHtml(group.name)}</h2>
            ${entriesHtml}
          </div>`;
      })
      .join('');

    groupsEl.querySelectorAll('.remove-btn').forEach((btn) => {
      btn.addEventListener('click', onRemoveClick);
    });
  }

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
    newGroupInput.required = isNew;
  }

  async function loadGroups() {
    try {
      const res = await fetch('/api/groups');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load subscriptions.');
      renderGroups(data.groups);
      populateGroupSelect(data.groups);
    } catch (err) {
      groupsEl.innerHTML = '';
      setStatus(err.message, 'error');
    }
  }

  async function onRemoveClick(event) {
    const btn = event.currentTarget;
    const group = btn.dataset.group;
    const name = btn.dataset.name;

    btn.disabled = true;
    setStatus('');

    try {
      const res = await fetch('/api/entries', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group, name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to remove entry.');
      renderGroups(data.groups);
      populateGroupSelect(data.groups);
      setStatus(`Removed "${name}".`, 'success');
    } catch (err) {
      btn.disabled = false;
      setStatus(err.message, 'error');
    }
  }

  groupSelect.addEventListener('change', toggleNewGroupInput);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setStatus('');

    const name = nameInput.value.trim();
    const url = urlInput.value.trim();
    const group = groupSelect.value === NEW_GROUP_VALUE ? newGroupInput.value.trim() : groupSelect.value;

    if (!name || !url || !group) {
      setStatus('Please fill in name, URL and group.', 'error');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Adding…';

    try {
      const res = await fetch('/api/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group, name, url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add entry.');

      renderGroups(data.groups);
      populateGroupSelect(data.groups);
      groupSelect.value = group;
      toggleNewGroupInput();

      nameInput.value = '';
      urlInput.value = '';
      newGroupInput.value = '';
      nameInput.focus();
      setStatus(`Added "${name}".`, 'success');
    } catch (err) {
      setStatus(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Add';
    }
  });

  loadGroups();
})();
