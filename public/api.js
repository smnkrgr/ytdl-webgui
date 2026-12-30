/**
 * Shared, framework-free helpers used by both add.js and manage.js: the
 * actual fetch() calls to the backend, plus a couple of tiny DOM utilities
 * every page needs (status line, HTML-escaping). Kept in one place so the
 * two page scripts never duplicate API-calling logic.
 */
(function () {
  'use strict';

  async function parseJsonResponse(res) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }

  async function getConfig() {
    const res = await fetch('/api/config');
    return parseJsonResponse(res);
  }

  async function getGroups() {
    const res = await fetch('/api/groups');
    return parseJsonResponse(res);
  }

  async function addEntry({ group, name, url }) {
    const res = await fetch('/api/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ group, name, url }),
    });
    return parseJsonResponse(res);
  }

  async function removeEntry({ group, name }) {
    const res = await fetch('/api/entries', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ group, name }),
    });
    return parseJsonResponse(res);
  }

  /**
   * Best-effort name resolution. Never throws - resolution failing is not
   * a hard error, it just means the caller gets back a null name and
   * leaves whatever field alone.
   */
  async function resolveUrl(url, mode) {
    try {
      const res = await fetch(`/api/resolve?url=${encodeURIComponent(url)}&mode=${encodeURIComponent(mode)}`);
      const data = await res.json().catch(() => ({ name: null }));
      return data && typeof data.name === 'string' ? data.name : null;
    } catch {
      return null;
    }
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function setStatus(message, kind) {
    const statusEl = document.getElementById('status');
    if (!statusEl) return;
    statusEl.textContent = message || '';
    statusEl.className = 'status' + (kind ? ' ' + kind : '');
  }

  window.YtdlApi = {
    getConfig,
    getGroups,
    addEntry,
    removeEntry,
    resolveUrl,
    escapeHtml,
    setStatus,
  };
})();
