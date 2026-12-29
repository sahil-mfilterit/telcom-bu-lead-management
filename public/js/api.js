'use strict';

window.TBU = (function () {
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));

  function ymd(dateOrOffset = 0) {
    const d =
      dateOrOffset instanceof Date
        ? dateOrOffset
        : new Date(Date.now() + Number(dateOrOffset || 0) * 86400000);
    return (
      d.getFullYear() +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    );
  }

  function today() {
    return ymd(new Date());
  }

  function fmtDate(d) {
    if (!d) return '';
    const [y, m, dd] = String(d).split('-').map(Number);
    if (!y || !m || !dd) return d;
    return new Date(y, m - 1, dd).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short'
    });
  }

  function relTime(ts) {
    if (!ts) return '';
    const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60000));
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  function pct(actual, target) {
    if (!target) return 0;
    return Math.round((Number(actual || 0) / Number(target)) * 100);
  }

  function fmtMoney(valK, currency = 'USD', compact = true) {
    const n = Number(valK || 0);
    if (currency === 'INR') {
      const lakhs = n * 0.85;
      if (compact && Math.abs(lakhs) >= 100) {
        return '₹' + (lakhs / 100).toFixed(2) + ' Cr';
      }
      return '₹' + Math.round(lakhs).toLocaleString('en-IN') + ' L';
    }
    if (compact && Math.abs(n) >= 1000) {
      return '$' + (n / 1000).toFixed(2) + 'M';
    }
    return '$' + Math.round(n).toLocaleString('en-US') + 'K';
  }

  function progColor(p) {
    const v = Number(p || 0);
    if (v >= 90) return 'var(--grn)';
    if (v >= 60) return 'var(--teal)';
    if (v >= 35) return 'var(--blu)';
    return 'var(--org)';
  }

  function cleanSubj(s) {
    return String(s || '')
      .replace(/^\s*((re|fw|fwd|aw|sv|wg)\s*(\[\d+\])?\s*:\s*)+/i, '')
      .trim();
  }

  function copyBtn(subject) {
    return `<button type="button" class="copy-subj-btn" data-copy="${esc(cleanSubj(subject))}" title="Copy subject to search in Outlook">Copy subject</button>`;
  }

  let toastTimer = null;
  function toast(msg, isError = false) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast' + (isError ? ' error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3400);
  }

  async function api(url, opts = {}) {
    const headers = { Accept: 'application/json', 'Cache-Control': 'no-cache', ...(opts.headers || {}) };
    const fetchOpts = { credentials: 'same-origin', cache: 'no-store', ...opts, headers };
    if (opts.body !== undefined && !(opts.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      fetchOpts.body = JSON.stringify(opts.body);
    }

    const resp = await fetch(url, fetchOpts);
    if (resp.status === 401 && !url.startsWith('/api/m365/')) {
      window.location.href = '/login';
      throw new Error('Session expired');
    }
    const text = await resp.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { ok: false, error: text || `HTTP ${resp.status}` };
    }
    if (!resp.ok || json.ok === false) {
      const err = new Error(json.error || `Request failed (${resp.status})`);
      err.code = json.code;
      err.status = resp.status;
      throw err;
    }
    return json;
  }

  return {
    esc,
    ymd,
    today,
    fmtDate,
    relTime,
    pct,
    fmtMoney,
    progColor,
    cleanSubj,
    copyBtn,
    toast,
    api
  };
})();
