(function () {
  'use strict';

  const { getGroups, removeEntry, escapeHtml, setStatus } = window.YtdlApi;

  const groupsEl = document.getElementById('groups');

  function renderGroups(groups) {
    if (!groups || groups.length === 0) {
      groupsEl.innerHTML = '<p class="empty">No subscriptions yet. Add one from the add page.</p>';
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

  async function loadGroups() {
    try {
      const data = await getGroups();
      renderGroups(data.groups);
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
      const data = await removeEntry({ group, name });
      renderGroups(data.groups);
      setStatus(`Removed "${name}".`, 'success');
    } catch (err) {
      btn.disabled = false;
      setStatus(err.message, 'error');
    }
  }

  loadGroups();
})();
