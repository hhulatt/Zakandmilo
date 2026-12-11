/* Zak & Milo — all-time wagered totals for every player under the affiliate code.
   Data is a static JSON snapshot refreshed by a scheduled job; nothing here
   touches the Rainbet API directly, so the affiliate key never reaches a browser. */
(() => {
  'use strict';

  const TZ = 'Europe/London';
  const DATA_URL = 'data/leaderboard.json';

  const $ = (id) => document.getElementById(id);

  const money = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', maximumFractionDigits: 0,
  });
  const moneyExact = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2,
  });

  let board = null;

  /** "14 Aug 2026" */
  function dayLabel(iso) {
    return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ---------- Rendering ------------------------------------------------ */

  function renderRows(entries) {
    const tbody = $('lb-body');
    if (!entries.length) {
      tbody.innerHTML = `<tr class="lb__empty"><td colspan="3">No players recorded yet.</td></tr>`;
      return;
    }
    // Every player is listed, highest total first.
    tbody.innerHTML = entries.map((e) => `
      <tr data-hash="${e.hash}">
        <td><span class="lb__rank">${e.position}</span></td>
        <td class="lb__name">${escapeHtml(e.masked)}</td>
        <td class="num">${moneyExact.format(e.wagered)}</td>
      </tr>`).join('');
  }

  function renderBoard(data) {
    board = data;
    $('stat-players').textContent = data.playerCount.toLocaleString('en-GB');
    $('stat-wagered').textContent = money.format(data.totalWagered);
    $('stat-since').textContent = dayLabel(data.since);
    $('period-label').textContent = `${dayLabel(data.since)} to ${dayLabel(data.through)}`;
    $('updated-at').textContent = new Date(data.updatedAt)
      .toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ }) + ' UK';
    renderRows(data.entries);
  }

  async function loadBoard() {
    try {
      const res = await fetch(`${DATA_URL}?v=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      renderBoard(await res.json());
    } catch (err) {
      console.error('Could not load player totals', err);
      $('lb-body').innerHTML = `<tr class="lb__empty"><td colspan="3">
        Player totals are temporarily unavailable. Please refresh in a moment.</td></tr>`;
    }
  }

  /* ---------- Search --------------------------------------------------- */

  /* Rows ship with a hash of the username rather than the username itself, so a
     player can find their own row without the page exposing anyone else's. */
  async function hashUsername(name) {
    const bytes = new TextEncoder().encode(name.trim().toLowerCase());
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  }

  const searchResult = $('search-result');

  function setResult(message, state) {
    searchResult.textContent = message;
    searchResult.className = `search__result${state ? ' search__result--' + state : ''}`;
  }

  async function runSearch() {
    const query = $('search-input').value.trim();
    document.querySelectorAll('tr.is-you').forEach((tr) => tr.classList.remove('is-you'));

    if (!query) { setResult('Enter your Rainbet username to find your row.', null); return; }
    if (!board) { setResult('Still loading — try again in a second.', 'miss'); return; }
    if (!window.crypto?.subtle) {
      setResult('Search needs a secure (https) connection.', 'miss');
      return;
    }

    const hash = await hashUsername(query);
    const match = board.entries.find((e) => e.hash === hash);

    if (!match) {
      setResult(`No wagers found for "${query}". Make sure you signed up with code ZAKANDMILO and that the spelling matches exactly.`, 'miss');
      return;
    }

    setResult(`${query} — #${match.position} of ${board.playerCount}, ${moneyExact.format(match.wagered)} wagered in total. Thank you for playing!`, 'hit');

    const row = document.querySelector(`tr[data-hash="${hash}"]`);
    if (row) {
      row.classList.add('is-you');
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  $('search-btn').addEventListener('click', runSearch);
  $('search-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); runSearch(); }
  });

  /* ---------- Copy code ------------------------------------------------ */

  const copyBtn = $('copy-code');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(copyBtn.dataset.code);
      copyBtn.textContent = 'Copied!';
    } catch {
      copyBtn.textContent = 'Press Ctrl+C';
    }
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 2000);
  });

  loadBoard();
})();
