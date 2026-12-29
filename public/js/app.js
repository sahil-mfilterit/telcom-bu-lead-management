'use strict';

(function () {
  const { esc, ymd, today, fmtDate, relTime, pct, fmtMoney, progColor, copyBtn, toast, api } = window.TBU;
  const Charts = window.TBUCharts;
  const Modals = window.TBUModals;
  const $ = (id) => document.getElementById(id);

  let state = window.__INITIAL_STATE__;
  window.__APP_STATE__ = state;

  // UI view state
  let currentTab = 'eod';
  let meId = state.user?.id || '';
  let followDays = Number(localStorage.getItem('followDays') || 2);
  let openPeople = new Set();
  let clientQuiet = false;
  let drill = null;
  let mailMode = '';
  let curMailId = '';
  const bodyCache = new Map();
  let pendingIntake = [];
  let intakeSource = null;
  let editingClientId = null;

  // AOP state
  let aopSubTab = 'revenue';
  let aopFilterSeg = '';
  let aopFilterBill = '';
  let aopFilterOwner = '';

  // BD state
  let bdMode = 'kanban';
  let bdStageFilter = '';
  let bdSegFilter = '';
  let bdBillFilter = '';
  let bdSearch = '';

  // Tech state
  let techStageFilter = '';
  let techStatusFilter = 'active';
  let techOwnerFilter = '';
  let techSearch = '';
  const expandedTechLogs = new Set();

  const TITLES = {
    eod: 'Overall summary',
    aop: 'AOP, Revenue & Collection',
    bd: 'BD Pipeline & Prospects',
    tech: 'Technical Tasks, Progress & Updates',
    me: 'My tasks',
    mail: 'Emails',
    clients: 'Clients',
    tasks: 'All tasks',
    meet: 'Meetings',
    intake: 'Sync & add',
    setup: 'Team & clients'
  };

  // ---------------- HELPERS ----------------
  const person = (id) => state.team.find((m) => m.id === id);
  const byEmail = (em) => state.team.find((m) => m.email === String(em || '').toLowerCase());
  const pName = (id) => person(id)?.name || 'Unassigned';
  const teamNameByEmail = (em) => byEmail(em)?.name || em || 'Unassigned';
  const cName = (id, fallback) =>
    state.clients.find((c) => c.id === id)?.name || fallback || (id ? 'Unmatched' : 'Internal');
  const isOver = (t) => t.status !== 'Done' && t.due && t.due < today();
  const isToday = (t) => t.status !== 'Done' && t.due === today();
  const mStart = (m) => new Date(String(m.start || '').slice(0, 19));
  const mDay = (m) => ymd(mStart(m));
  const memberOf = (x) => byEmail(x) || state.team.find((m) => m.name === x);
  const mPeople = (m) => (m.ours || []).map(memberOf).filter(Boolean);
  const days = (n) => {
    const out = [];
    const d = new Date();
    for (let i = n - 1; i >= 0; i--) {
      out.push(ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i)));
    }
    return out;
  };
  const lastAct = (c) =>
    Math.max(
      c.lastEmailAt || 0,
      ...state.tasks.filter((t) => t.clientId === c.id).map((t) => t.created || 0),
      ...state.meetings.filter((m) => m.clientId === c.id && mStart(m) <= new Date()).map((m) => +mStart(m) || 0)
    );
  const sortDue = (a, b) =>
    isOver(b) - isOver(a) || ((a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : 0);

  function personOpts(sel, firstLabel) {
    const depts = state.constants.DEPARTMENTS || ['Operations', 'Sales', 'Engineering'];
    return (
      (firstLabel != null ? `<option value="">${esc(firstLabel)}</option>` : '') +
      depts
        .map((d) => {
          const list = state.team.filter((m) => (m.dept || 'Operations') === d);
          return list.length
            ? `<optgroup label="${esc(d)}">${list
                .map((m) => `<option value="${esc(m.id)}"${m.id === sel ? ' selected' : ''}>${esc(m.name)}</option>`)
                .join('')}</optgroup>`
            : '';
        })
        .join('')
    );
  }

  function opts(list, sel, firstLabel) {
    return (
      (firstLabel != null ? `<option value="">${esc(firstLabel)}</option>` : '') +
      list.map((o) => `<option value="${esc(o.v)}"${o.v === sel ? ' selected' : ''}>${esc(o.l)}</option>`).join('')
    );
  }

  function subtreeIds(rootId) {
    const out = new Set(rootId ? [rootId] : []);
    let grew = true;
    while (grew) {
      grew = false;
      for (const m of state.team) {
        if (m.reportsTo && out.has(m.reportsTo) && !out.has(m.id)) {
          out.add(m.id);
          grew = true;
        }
      }
    }
    return out;
  }

  function G() {
    return {
      c: $('gClient')?.value || '',
      o: $('gOwner')?.value || '',
      d: $('gDept')?.value || '',
      t: $('gTrack')?.value || '',
      s: $('gStatus')?.value || 'active',
      r: Number($('gRange')?.value || 7)
    };
  }

  function ftasks(ignoreStatus) {
    const g = G();
    return state.tasks.filter(
      (t) =>
        (!g.c || t.clientId === g.c) &&
        (!g.o || t.ownerId === g.o) &&
        (!g.d || person(t.ownerId)?.dept === g.d) &&
        (!g.t || (t.track || 'Operations') === g.t) &&
        (ignoreStatus || !g.s || (g.s === 'active' ? t.status !== 'Done' : t.status === g.s))
    );
  }

  function fmeet() {
    const g = G();
    return state.meetings.filter(
      (m) =>
        !m.cancelled &&
        (!g.c || m.clientId === g.c) &&
        (!g.o || mPeople(m).some((p) => p.id === g.o)) &&
        (!g.d || mPeople(m).some((p) => p.dept === g.d))
    );
  }

  const techTasksAll = () => state.tasks.filter((t) => t.track === 'Technical');

  async function refreshState() {
    const res = await api('/api/bootstrap');
    state = res.data;
    window.__APP_STATE__ = state;
    renderAll();
  }

  // ---------------- NAVIGATION & GLOBAL SHELL ----------------
  function showTab(tab) {
    if (tab === 'aop' && !state.permissions.hasAopAccess) {
      toast('AOP & Revenue is restricted to authorized users.', true);
      tab = 'eod';
    }
    currentTab = tab;
    document.querySelectorAll('#sideNav button').forEach((b) => {
      b.setAttribute('aria-selected', String(b.dataset.t === tab));
    });
    document.querySelectorAll('section.view').forEach((sec) => {
      sec.hidden = sec.id !== 'v-' + tab;
    });
    const pt = $('pageTitle');
    if (pt) pt.textContent = TITLES[tab] || 'Dashboard';
    if (tab === 'eod') drawEodCharts();
    if (tab === 'aop') renderAopView();
    if (tab === 'bd') renderBdBody();
    if (tab === 'tech') renderTechBody();
  }

  function fillGlobalSelects() {
    const cVal = $('gClient').value;
    const oVal = $('gOwner').value;
    $('gClient').innerHTML = opts(state.clients.map((c) => ({ v: c.id, l: c.name })), cVal, 'All clients');
    $('gOwner').innerHTML = personOpts(oVal, 'All');
    $('gOwner').value = oVal;

    const tcOwn = $('tcOwnSel');
    if (tcOwn) {
      const cur = tcOwn.value;
      tcOwn.innerHTML =
        '<option value="">All engineers</option>' +
        state.team.map((m) => `<option value="${esc(m.id)}"${m.id === cur ? ' selected' : ''}>${esc(m.name)}</option>`).join('');
    }
  }

  function updateM365TopButton() {
    const btn = $('m365ConnectTopBtn');
    if (!btn) return;
    const email = state.m365.user?.email || state.user.email;
    if (state.m365.connected) {
      btn.classList.add('connected');
      btn.title = `M365 Live · ${email}`;
      btn.innerHTML = `<span class="dot" style="background:#34d399"></span>M365 Live`;
    } else {
      btn.classList.remove('connected');
      btn.title = `Link Microsoft 365 · ${email}`;
      btn.innerHTML = `<span class="dot" style="background:var(--org)"></span>Link M365`;
    }
    if (state.meta.lastSyncAt) {
      const s = new Date(state.meta.lastSyncAt).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit'
      });
      $('sideSync').textContent = 'Last synced ' + s;
      if ($('syncInfo')) {
        $('syncInfo').textContent = 'Last synced ' + s + '. Pulls new Outlook emails and calendar meetings.';
      }
    }
  }

  // ---------------- TAB: OVERALL SUMMARY (EOD) ----------------
  function computeAopTotals(rows) {
    const sum = (k) => rows.reduce((s, r) => s + Number(r[k] || 0), 0);
    const aopMtd = sum('aopMtd'), revMtd = sum('revMtd');
    const aopYtd = sum('aopYtd'), revYtd = sum('revYtd');
    const colYtd = sum('colYtd'), aopFy = sum('aopFy'), potential = sum('potential');
    return {
      aopMtd,
      revMtd,
      aopYtd,
      revYtd,
      colYtd,
      pendingColYtd: Math.max(0, revYtd - colYtd),
      aopFy,
      potential,
      forecastFy: Math.round(revYtd + revMtd * 3 + potential * 0.5),
      monthlyYtd: rows.filter((r) => r.billing === 'Monthly paid').reduce((s, r) => s + Number(r.revYtd || 0), 0),
      yearlyYtd: rows.filter((r) => r.billing === 'Yearly paid').reduce((s, r) => s + Number(r.revYtd || 0), 0),
      monthlyColYtd: rows.filter((r) => r.billing === 'Monthly paid').reduce((s, r) => s + Number(r.colYtd || 0), 0),
      yearlyColYtd: rows.filter((r) => r.billing === 'Yearly paid').reduce((s, r) => s + Number(r.colYtd || 0), 0)
    };
  }

  function renderExecutiveStrip() {
    const strip = $('execPulseStrip');
    if (!strip) return;
    const cur = state.meta.currency || 'USD';
    const stageProb = Object.fromEntries(state.constants.BD_STAGES.map((s) => [s.id, s.prob]));
    const bdGross = state.bdProspects.reduce((s, p) => s + Number(p.potential || 0), 0);
    const bdWeighted = Math.round(
      state.bdProspects.reduce((s, p) => s + Number(p.potential || 0) * (stageProb[p.stage] || 0.2), 0)
    );
    const intLive = state.bdProspects.filter((p) => p.stage === 'Integration' || p.stage === 'Live');
    const intLiveVal = intLive.reduce((s, p) => s + Number(p.potential || 0), 0);

    const allTech = techTasksAll();
    const activeTech = allTech.filter((t) => t.status !== 'Done');
    const avgTechProg = activeTech.length
      ? Math.round(activeTech.reduce((s, t) => s + Number(t.progress || 0), 0) / activeTech.length)
      : allTech.length
      ? 100
      : 0;

    if (!state.permissions.hasAopAccess) {
      strip.innerHTML = `
        <div class="card pulse-card">
          <div class="pulse-head">
            <div class="pulse-title">
              <span class="pulse-dot" style="background:var(--teal)"></span>
              <b>Operations &amp; Technical Pulse</b>
              <span class="mut">Basic Access</span>
            </div>
            <div class="pulse-links">
              <button type="button" class="pulse-link" data-goto-tab="bd">BD Pipeline →</button>
              <button type="button" class="pulse-link" data-goto-tab="tech">Technical Tasks →</button>
            </div>
          </div>
          <div class="pulse-grid pulse-grid-2">
            <div class="pulse-tile" data-goto-tab="tech">
              <small>Active Technical Tasks</small>
              <b style="color:var(--teal)">${activeTech.length} active · ${avgTechProg}% <small>avg</small></b>
            </div>
            <div class="pulse-tile" data-goto-tab="bd">
              <small>Active BD Prospects</small>
              <b style="color:var(--org)">${state.bdProspects.length} prospects · ${intLive.length} Integration/Live</b>
            </div>
          </div>
        </div>`;
    } else {
      const aopTot = computeAopTotals(state.aopAccounts);
      strip.innerHTML = `
        <div class="card pulse-card">
          <div class="pulse-head">
            <div class="pulse-title">
              <span class="pulse-dot"></span>
              <b>Executive Pulse</b>
              <span class="mut">Telco · CP · Aggregator</span>
            </div>
            <div class="pulse-links">
              <button type="button" class="pulse-link" data-goto-aop="revenue">Revenue &amp; AOP →</button>
              <button type="button" class="pulse-link" data-goto-aop="collection">Collection →</button>
              <button type="button" class="pulse-link" data-goto-tab="bd">BD Pipeline →</button>
              <button type="button" class="pulse-link" data-goto-tab="tech">Technical →</button>
            </div>
          </div>
          <div class="pulse-grid">
            <div class="pulse-tile" data-goto-aop="revenue">
              <small>Revenue MTD</small>
              <b style="color:var(--grn)">${esc(fmtMoney(aopTot.revMtd, cur))} <span>${pct(aopTot.revMtd, aopTot.aopMtd)}%</span></b>
            </div>
            <div class="pulse-tile" data-goto-aop="revenue">
              <small>Revenue YTD</small>
              <b style="color:var(--blu)">${esc(fmtMoney(aopTot.revYtd, cur))} <span>${pct(aopTot.revYtd, aopTot.aopYtd)}%</span></b>
            </div>
            <div class="pulse-tile" data-goto-aop="collection">
              <small>Collection YTD</small>
              <b style="color:var(--grn)">${esc(fmtMoney(aopTot.colYtd, cur))} <span>${pct(aopTot.colYtd, aopTot.revYtd)}%</span></b>
            </div>
            <div class="pulse-tile" data-goto-tab="bd">
              <small>BD Pipeline (${state.bdProspects.length})</small>
              <b style="color:var(--org)">${esc(fmtMoney(bdGross, cur))} <span>${esc(fmtMoney(bdWeighted, cur))} wt</span></b>
            </div>
            <div class="pulse-tile" data-goto-tab="bd">
              <small>Integration &amp; Live</small>
              <b style="color:var(--pur)">${intLive.length} deal${intLive.length === 1 ? '' : 's'} · ${esc(fmtMoney(intLiveVal, cur))}</b>
            </div>
            <div class="pulse-tile" data-goto-tab="tech">
              <small>Technical Delivery</small>
              <b style="color:var(--teal)">${activeTech.length} active · ${avgTechProg}%</b>
            </div>
          </div>
        </div>`;
    }

    strip.querySelectorAll('[data-goto-tab]').forEach((el) => {
      el.addEventListener('click', () => showTab(el.dataset.gotoTab));
    });
    strip.querySelectorAll('[data-goto-aop]').forEach((el) => {
      el.addEventListener('click', () => {
        aopSubTab = el.dataset.gotoAop || 'revenue';
        showTab('aop');
      });
    });
  }

  function renderEodKpis() {
    const all = ftasks(true);
    const open = all.filter((t) => t.status !== 'Done');
    const g = G();
    const since = Date.now() - g.r * 86400000;
    const wk = Date.now() - 7 * 86400000;
    const tm = fmeet().filter((m) => mDay(m) === today());

    // Fixed: Operations, Commercial, and Technical counted cleanly & distinctly!
    $('kOps').textContent = open.filter((t) => !t.track || t.track === 'Operations').length;
    $('kCom').textContent = open.filter((t) => t.track === 'Commercial').length;
    $('kTech').textContent = open.filter((t) => t.track === 'Technical').length;
    $('kOver').textContent = open.filter(isOver).length;
    $('kDue').textContent = open.filter(isToday).length;
    $('kDone').textContent = all.filter((t) => t.status === 'Done' && (t.doneAt || 0) >= since).length;
    $('kNew').textContent = all.filter((t) => (t.created || 0) >= since).length;
    $('kMC').textContent = tm.filter((m) => m.clientId).length;
    $('kMI').textContent = tm.filter((m) => !m.clientId).length;
    $('kWait').textContent = open.filter((t) => t.status === 'Waiting on client').length;
    $('kQuiet').textContent = state.clients.filter((c) => lastAct(c) < wk).length;
  }

  function drawEodCharts() {
    if ($('v-eod')?.hidden) return;
    const L = days(G().r);
    const all = ftasks(true);
    const ms = fmeet();
    const ct = (tr) => L.map((d) => all.filter((t) => (t.track || 'Operations') === tr && t.created && ymd(new Date(t.created)) === d).length);

    Charts.barChart(
      $('chTasks'),
      L,
      [
        { n: 'Operations', c: 'var(--grn)', v: ct('Operations') },
        { n: 'Commercial', c: 'var(--pur)', v: ct('Commercial') },
        { n: 'Technical', c: 'var(--teal)', v: ct('Technical') }
      ],
      { c: 'var(--dred)', v: L.map((d) => all.filter((t) => t.doneAt && ymd(new Date(t.doneAt)) === d).length) },
      'Closed'
    );

    Charts.barChart(
      $('chMeet'),
      L,
      [
        { n: 'Client', c: 'var(--blu)', v: L.map((d) => ms.filter((m) => m.clientId && mDay(m) === d).length) },
        { n: 'Internal', c: 'var(--org)', v: L.map((d) => ms.filter((m) => !m.clientId && mDay(m) === d).length) }
      ],
      {
        c: 'var(--dred)',
        v: L.map((d) => new Set(ms.filter((m) => mDay(m) === d).flatMap((m) => mPeople(m).map((p) => p.id))).size)
      },
      'Team members'
    );
  }

  function renderDayWise() {
    const g = G();
    const L = days(g.r).reverse();
    const all = ftasks(true);
    const on = (d) => all.filter((t) => t.created && ymd(new Date(t.created)) === d);
    $('dayRange').textContent = `Newest first · last ${g.r} days`;
    const rows = L.map((d) => {
      const n = on(d);
      return {
        d,
        n: n.length,
        ops: n.filter((t) => !t.track || t.track === 'Operations').length,
        com: n.filter((t) => t.track === 'Commercial').length,
        tech: n.filter((t) => t.track === 'Technical').length,
        open: n.filter((t) => t.status !== 'Done').length,
        over: n.filter(isOver).length,
        closed: all.filter((t) => t.doneAt && ymd(new Date(t.doneAt)) === d).length
      };
    });
    const max = Math.max(1, ...rows.map((r) => r.n));
    const cell = (d, k, v, cls) =>
      v ? `<button type="button" class="dw ${cls || ''}" data-d="${d}" data-k="${k}">${v}</button>` : '<span class="mut">–</span>';

    $('dayWise').innerHTML = `
      <div class="scroll">
        <table class="daytab">
          <thead><tr><th>Date</th><th>New tasks</th><th>Ops</th><th>Commercial</th><th>Tech</th><th>Still open</th><th>Overdue</th><th>Closed</th></tr></thead>
          <tbody>
            ${rows
              .map(
                (r) => `<tr${r.d === today() ? ' class="today"' : ''}>
                  <td><b>${r.d === today() ? 'Today' : esc(new Date(r.d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</b></td>
                  <td><div class="dbar">${cell(r.d, 'all', r.n, 'big')}<span><i style="width:${(r.n / max) * 100}%"></i></span></div></td>
                  <td>${cell(r.d, 'ops', r.ops)}</td>
                  <td>${cell(r.d, 'com', r.com)}</td>
                  <td>${cell(r.d, 'tech', r.tech)}</td>
                  <td>${cell(r.d, 'open', r.open)}</td>
                  <td>${cell(r.d, 'over', r.over, 'late')}</td>
                  <td>${cell(r.d, 'closed', r.closed)}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`;
  }

  function renderOverallTechSection() {
    const sec = $('eodTechBlock');
    if (!sec) return;
    const allTech = techTasksAll();
    const activeTech = allTech.filter((t) => t.status !== 'Done');
    const avgProg = activeTech.length
      ? Math.round(activeTech.reduce((s, t) => s + Number(t.progress || 0), 0) / activeTech.length)
      : allTech.length
      ? 100
      : 0;
    const techColorMap = Object.fromEntries(state.constants.TECH_STAGES.map((s) => [s.id, s.color]));
    const recentUpdates = allTech
      .flatMap((t) => (t.updates || []).map((u) => ({ ...u, taskTitle: t.title, accountName: cName(t.clientId, t.accountName) })))
      .sort((a, b) => (b.at || 0) - (a.at || 0))
      .slice(0, 6);

    sec.innerHTML = `
      <div class="sect" style="margin:22px 0 12px"><h2 style="color:var(--teal);border-color:var(--teal)">Technical Tasks, Progress &amp; Updates</h2></div>
      <div class="cards2" style="margin-top:0">
        <div class="card" style="border-top:4px solid var(--teal)">
          <div class="ch">
            <i style="background:var(--teal)"><svg viewBox="0 0 24 24"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg></i>
            <h2>Technical Tasks &amp; Progress (${avgProg}% avg)</h2>
            <button type="button" class="ghost" id="eodOpenTechTab" style="min-height:36px;font-size:13px">All technical tasks →</button>
          </div>
          <div style="display:grid;gap:10px">
            ${activeTech.length
              ? activeTech
                  .map((t) => {
                    const stCol = techColorMap[t.techStage] || 'var(--teal)';
                    const latest = t.updates?.[0];
                    const prog = t.progress ?? 0;
                    return `
                      <div style="background:var(--chip);border-radius:11px;padding:10px 13px;border-left:4px solid ${stCol}">
                        <div style="display:flex;justify-content:space-between;align-items:start;gap:8px">
                          <div>
                            <b>${esc(cName(t.clientId, t.accountName))}</b> · <span>${esc(t.title)}</span>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;align-items:center">
                              <span class="tag" style="background:${stCol};color:#fff">${esc(t.techStage || 'Scoping')}</span>
                              <span class="tag">${esc(t.status)}</span>
                              <small class="mut">Owner: <b>${esc(pName(t.ownerId))}</b></small>
                            </div>
                          </div>
                          <button type="button" class="tm-inline-btn" data-eod-up="${esc(t.id)}" style="color:var(--teal);border-color:var(--teal)">+ Update</button>
                        </div>
                        <div style="display:flex;align-items:center;gap:10px;margin-top:8px">
                          <div style="flex:1;height:9px;background:var(--line);border-radius:99px;overflow:hidden">
                            <i style="display:block;height:100%;width:${prog}%;background:${progColor(prog)}"></i>
                          </div>
                          <b style="font-size:13px;color:${progColor(prog)};min-width:36px;text-align:right">${prog}%</b>
                        </div>
                        ${latest ? `<small class="mut" style="display:block;margin-top:5px">↳ <b>${esc(latest.by)}</b> (${esc(relTime(latest.at))}): ${esc(latest.text)}</small>` : ''}
                      </div>`;
                  })
                  .join('')
              : `<div class="empty">${allTech.length ? 'All technical tasks are 100% deployed!' : 'No technical tasks yet.'}</div>`}
          </div>
        </div>

        <div class="card" style="border-top:4px solid var(--blu)">
          <div class="ch">
            <i style="background:var(--blu)"><svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></i>
            <h2>Live Technical Progress Updates</h2>
            <button type="button" class="tm-inline-btn" id="eodAddTechBtn" style="color:var(--teal);border-color:var(--teal)">+ Tech Task</button>
          </div>

          <div style="background:var(--chip);border-radius:11px;padding:10px 12px;margin-bottom:12px">
            <div style="display:grid;grid-template-columns:minmax(0,1.2fr) 90px;gap:8px;margin-bottom:7px">
              <select id="eodQuickTechSel" aria-label="Select technical task" style="min-height:36px;font-size:13px">
                ${allTech.length
                  ? allTech.map((t) => `<option value="${esc(t.id)}">${esc(cName(t.clientId, t.accountName))}: ${esc(t.title.slice(0, 40))} (${t.progress ?? 0}%)</option>`).join('')
                  : '<option value="">Add a technical task first…</option>'}
              </select>
              <input id="eodQuickProg" type="number" min="0" max="100" step="5" value="${allTech[0]?.progress ?? 50}" aria-label="Progress %" style="min-height:36px;font-size:13px;padding:4px 8px">
            </div>
            <div class="inline-row">
              <input id="eodQuickNote" placeholder="Post quick progress update…" style="min-height:36px;font-size:13.5px">
              <button type="button" id="eodQuickPostBtn" style="min-height:36px;background:var(--teal)">Post</button>
            </div>
          </div>

          <div style="display:grid;gap:8px;max-height:330px;overflow-y:auto;padding-right:4px">
            ${recentUpdates.length
              ? recentUpdates
                  .map(
                    (u) => `
                  <div style="padding:8px 10px;border-radius:9px;border:1px solid var(--line);font-size:13px">
                    <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
                      <span><b>${esc(u.accountName)}</b> · <span class="tag" style="background:var(--teal);color:#fff;font-size:11px">${u.progress ?? 0}%</span> <span class="tag" style="font-size:11px">${esc(u.status || '')}</span></span>
                      <small class="mut">${esc(u.by)} · ${esc(relTime(u.at))}</small>
                    </div>
                    <div style="margin-top:4px;line-height:1.45">${esc(u.text)}</div>
                    <small class="mut">${esc(u.taskTitle)}</small>
                  </div>`
                  )
                  .join('')
              : '<div class="empty">No technical updates posted yet.</div>'}
          </div>
        </div>
      </div>`;

    sec.querySelector('#eodOpenTechTab')?.addEventListener('click', () => showTab('tech'));
    sec.querySelector('#eodAddTechBtn')?.addEventListener('click', () =>
      Modals.openQuickTaskModal(state, { track: 'Technical', priority: 'High' }, refreshState)
    );
    sec.querySelectorAll('[data-eod-up]').forEach((b) => {
      b.addEventListener('click', () => {
        const task = state.tasks.find((x) => x.id === b.dataset.eodUp);
        if (task) Modals.openProgressUpdateModal(state, task, refreshState);
      });
    });

    const qSel = sec.querySelector('#eodQuickTechSel');
    const qProg = sec.querySelector('#eodQuickProg');
    qSel?.addEventListener('change', () => {
      const t = allTech.find((x) => x.id === qSel.value);
      if (t && qProg) qProg.value = t.progress ?? 0;
    });
    sec.querySelector('#eodQuickPostBtn')?.addEventListener('click', async () => {
      const tid = qSel?.value;
      const text = (sec.querySelector('#eodQuickNote')?.value || '').trim();
      if (!tid || !text) return;
      await api(`/api/tasks/${encodeURIComponent(tid)}/updates`, {
        method: 'POST',
        body: { text, progress: +qProg.value }
      });
      toast('✓ Technical update posted.');
      await refreshState();
    });
  }

  function peopleRows() {
    const g = G();
    const open = ftasks(true).filter((t) => t.status !== 'Done');
    const tm = fmeet().filter((m) => mDay(m) === today());
    const rows = state.team
      .filter((m) => (!g.d || m.dept === g.d) && (!g.o || m.id === g.o))
      .map((m) => {
        const ts = open.filter((t) => t.ownerId === m.id);
        return {
          m,
          ts,
          o: ts.filter(isOver).length,
          d: ts.filter(isToday).length,
          mt: tm.filter((x) => mPeople(x).some((p) => p.id === m.id)).length
        };
      })
      .filter((r) => r.ts.length || r.mt);
    if (!g.d && !g.o) {
      const un = open.filter((t) => !person(t.ownerId));
      if (un.length) rows.push({ m: { id: '', name: 'Unassigned', role: 'Assign in All tasks' }, ts: un, o: un.filter(isOver).length, d: un.filter(isToday).length, mt: 0 });
    }
    rows.forEach((r) => r.ts.sort(sortDue));
    return rows.sort((a, b) => b.o - a.o || b.ts.length - a.ts.length || b.mt - a.mt);
  }

  function renderPeople() {
    const rows = peopleRows();
    const badge = (tr) => (tr === 'Commercial' ? 'Com' : tr === 'Technical' ? 'Tech' : 'Ops');
    $('people').innerHTML = rows.length
      ? rows
          .map(
            (r) => `<div class="person" data-p="${esc(r.m.id)}">
              <button type="button" aria-expanded="${openPeople.has(r.m.id)}">
                <span><b>${esc(r.m.name)}</b><small style="display:block">${esc([r.m.role, r.m.dept].filter(Boolean).join(' · '))}</small></span>
                <b class="n">${r.ts.length}</b>
                <b class="n o">${r.o || ''}</b>
                <b class="n">${r.d || ''}</b>
                <b class="n m">${r.mt || ''}</b>
              </button>
              ${
                openPeople.has(r.m.id)
                  ? `<ul>${r.ts
                      .map(
                        (t) =>
                          `<li><span class="tag ${esc(t.track || 'Operations')}">${badge(t.track)}</span><b>${esc(cName(t.clientId, t.accountName))}</b> ${esc(t.title)} ${t.due ? `<span class="${isOver(t) ? 'late' : 'mut'}">${isOver(t) ? 'overdue · ' : 'due '}${esc(fmtDate(t.due))}</span>` : ''}</li>`
                      )
                      .join('') || '<li class="mut">No open tasks</li>'}</ul>`
                  : ''
              }
            </div>`
          )
          .join('')
      : '<div class="empty">Nothing pending for these filters.</div>';
  }

  function renderDonut() {
    const open = ftasks(true).filter((t) => t.status !== 'Done');
    const cnt = {};
    open.forEach((t) => {
      cnt[t.clientId || ''] = (cnt[t.clientId || ''] || 0) + 1;
    });
    const arr = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
    const top = arr.slice(0, 5);
    const rest = arr.slice(5).reduce((s, x) => s + x[1], 0);
    if (rest) top.push(['__o', rest]);
    const cols = ['var(--grn)', 'var(--act)', 'var(--red)', 'var(--blu)', 'var(--org)', '#9a95a8'];
    const tot = open.length;
    if (!tot) {
      $('donut').innerHTML = '<div class="empty" style="grid-column:1/-1">No open tasks.</div>';
      return;
    }
    let off = 0;
    const C = 2 * Math.PI * 70;
    let s = `<svg viewBox="0 0 180 180"><circle cx="90" cy="90" r="70" fill="none" style="stroke:var(--chip)" stroke-width="22"/>`;
    top.forEach(([k, v], i) => {
      const len = (C * v) / tot;
      s += `<circle class="dseg" data-dc="${esc(k)}" cx="90" cy="90" r="70" fill="none" style="stroke:${cols[i]}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 90 90)"/>`;
      off += len;
    });
    s += `<text x="90" y="88" text-anchor="middle" font-size="30" font-weight="700" style="fill:var(--ink)">${tot}</text><text x="90" y="110" text-anchor="middle" font-size="12" style="fill:var(--mut)">open tasks</text></svg>`;
    $('donut').innerHTML =
      s +
      `<div class="dl">${top
        .map(
          ([k, v], i) =>
            `<div class="dlg" role="button" tabindex="0" data-dc="${esc(k)}" style="--c:${cols[i]}"><i></i><span>${esc(k === '__o' ? 'Others' : k ? cName(k) : 'Internal')}: <b>${v}</b> (${Math.round((v / tot) * 100)}%)</span></div>`
        )
        .join('')}</div>`;
  }

  function meetItem(m) {
    const s = mStart(m);
    const ppl = mPeople(m).map((p) => p.name);
    return `<div class="meet">
      <time>${esc(s.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}${mDay(m) !== today() ? ' · ' + esc(fmtDate(mDay(m))) : ''}</time>
      <b>${m.clientId ? esc(cName(m.clientId)) + ': ' : ''}${esc(m.subject)}</b>
      <small>${m.clientId ? 'Client' : 'Internal'}${ppl.length ? ' · ' + esc(ppl.join(', ')) : ''}${/^https:\/\//.test(m.link || '') ? ` · <a href="${esc(m.link)}" target="_blank" rel="noopener" style="color:inherit">Join / Open ↗</a>` : ''}</small>
    </div>`;
  }

  function renderTodayMeet() {
    const ms = fmeet().filter((m) => mDay(m) === today()).sort((a, b) => mStart(a) - mStart(b));
    $('todayMeet').innerHTML = ms.length ? ms.map(meetItem).join('') : '<div class="empty">No meetings today.</div>';
  }

  // ---------------- TAB: AOP & REVENUE + COLLECTION (YTD) ----------------
  function renderAopView() {
    const host = $('aopContent');
    if (!host || !state.permissions.hasAopAccess) return;

    const cur = state.meta.currency || 'USD';
    const rows = state.aopAccounts.filter(
      (a) =>
        (!aopFilterSeg || a.segment === aopFilterSeg) &&
        (!aopFilterBill || a.billing === aopFilterBill) &&
        (!aopFilterOwner || a.ownerEmail === aopFilterOwner.toLowerCase())
    );
    const tot = computeAopTotals(rows);
    const mtdPct = pct(tot.revMtd, tot.aopMtd);
    const ytdPct = pct(tot.revYtd, tot.aopYtd);
    const fyPct = pct(tot.forecastFy, tot.aopFy);
    const colYtdPct = pct(tot.colYtd, tot.revYtd);

    host.innerHTML = `
      <div class="card toolbar-card" style="border-left:5px solid var(--act)">
        <div class="toolbar-group">
          <div class="mseg" style="margin:0">
            <button type="button" data-aop-sub="revenue" aria-pressed="${aopSubTab === 'revenue'}">1 · Revenue &amp; AOP (MTD &amp; YTD)</button>
            <button type="button" data-aop-sub="collection" aria-pressed="${aopSubTab === 'collection'}">2 · Collection (YTD Only)</button>
          </div>
          <span class="tag" style="background:color-mix(in srgb,var(--act) 14%,transparent);color:var(--pur);font-size:12px;padding:5px 10px">
            🔒 Restricted View · ${state.meta.aopAuthorizedCount} Authorized Users
          </span>
        </div>
        <div class="toolbar-group">
          ${state.permissions.isAdmin ? '<button type="button" class="ghost btn-admin" id="aopAccessBtn">🔒 Manage User Access</button>' : ''}
          <button type="button" class="ghost" id="aopSyncExcelBtn">↻ Sync Excel</button>
          <button type="button" class="ghost" id="aopCurBtn">Currency: <b>${cur === 'USD' ? 'USD ($)' : 'INR (₹)'}</b></button>
          <button type="button" class="ghost" id="aopSheetBtn">Link Google Sheet / CSV</button>
          <button type="button" id="aopAddRowBtn" class="btn-accent">+ Add Partner</button>
        </div>
      </div>

      <div class="card toolbar-card" style="padding:10px 16px">
        <div class="toolbar-group">
          <label class="chip sm-chip"><span>Segment</span>
            <select id="aopSegSel">
              <option value="">All (Telco / CP / Aggregator)</option>
              ${['Telco', 'CP', 'Aggregator'].map((s) => `<option value="${s}"${aopFilterSeg === s ? ' selected' : ''}>${s}</option>`).join('')}
            </select>
          </label>
          <label class="chip sm-chip"><span>Billing</span>
            <select id="aopBillSel">
              <option value="">All cycles</option>
              ${['Monthly paid', 'Yearly paid'].map((b) => `<option value="${b}"${aopFilterBill === b ? ' selected' : ''}>${b}</option>`).join('')}
            </select>
          </label>
          <label class="chip sm-chip"><span>Owner</span>
            <select id="aopOwnSel">
              <option value="">All owners</option>
              ${state.team.map((m) => `<option value="${esc(m.email)}"${aopFilterOwner === m.email ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}
            </select>
          </label>
        </div>
      </div>

      <div class="card" id="aopAddDrawer" hidden style="margin-bottom:16px;border-top:4px solid var(--act)">
        <h3 style="margin-bottom:10px">Add Partner Revenue, AOP &amp; YTD Collection Row</h3>
        <div class="grid-form">
          <input id="naName" placeholder="Partner (e.g. Telco 3)">
          <select id="naSeg"><option>Telco</option><option>CP</option><option>Aggregator</option></select>
          <select id="naBill"><option>Monthly paid</option><option>Yearly paid</option></select>
          <input id="naAopMtd" type="number" placeholder="MTD AOP ($K)">
          <input id="naRevMtd" type="number" placeholder="MTD Revenue ($K)">
          <input id="naAopYtd" type="number" placeholder="YTD AOP ($K)">
          <input id="naRevYtd" type="number" placeholder="YTD Revenue ($K)">
          <input id="naColYtd" type="number" placeholder="YTD Collection ($K)">
          <input id="naPot" type="number" placeholder="Potential ($K)">
        </div>
        <div class="row">
          <button type="button" id="naSave">Save Partner</button>
          <button type="button" class="ghost" id="naCancel">Cancel</button>
        </div>
      </div>

      ${aopSubTab === 'revenue' ? `
        <div class="kpis">
          <div class="kc" style="--c:${mtdPct >= 100 ? 'var(--grn)' : 'var(--org)'}">
            <h3>MTD Revenue &amp; AOP</h3>
            <div class="r">MTD Actual<b>${esc(fmtMoney(tot.revMtd, cur))}</b></div>
            <div class="r">MTD Target (AOP)<b style="font-size:18px;color:var(--ink)">${esc(fmtMoney(tot.aopMtd, cur))}<small>${mtdPct}%</small></b></div>
          </div>
          <div class="kc" style="--c:${ytdPct >= 100 ? 'var(--grn)' : 'var(--blu)'}">
            <h3>YTD Revenue &amp; AOP</h3>
            <div class="r">YTD Actual<b>${esc(fmtMoney(tot.revYtd, cur))}</b></div>
            <div class="r">YTD Target (AOP)<b style="font-size:18px;color:var(--ink)">${esc(fmtMoney(tot.aopYtd, cur))}<small>${ytdPct}%</small></b></div>
          </div>
          <div class="kc" style="--c:var(--pur)">
            <h3>FY Forecast vs AOP</h3>
            <div class="r">Projected FY<b>${esc(fmtMoney(tot.forecastFy, cur))}<small>${fyPct}%</small></b></div>
            <div class="r">Full-Year AOP<b style="font-size:18px;color:var(--ink)">${esc(fmtMoney(tot.aopFy, cur))}</b></div>
          </div>
          <div class="kc" style="--c:var(--org)">
            <h3>Potential Revenue</h3>
            <div class="r">Partner Upsell<b>${esc(fmtMoney(tot.potential, cur))}</b></div>
            <div class="r">Weighted (50%)<b style="font-size:18px;color:var(--ink)">${esc(fmtMoney(tot.potential * 0.5, cur))}</b></div>
          </div>
          <div class="kc" style="--c:var(--grn)">
            <h3>Billing Mix (YTD)</h3>
            <div class="r">Monthly paid<b>${esc(fmtMoney(tot.monthlyYtd, cur))}<small>${pct(tot.monthlyYtd, tot.revYtd)}%</small></b></div>
            <div class="r">Yearly paid<b style="color:var(--pur)">${esc(fmtMoney(tot.yearlyYtd, cur))}<small>${pct(tot.yearlyYtd, tot.revYtd)}%</small></b></div>
          </div>
        </div>

        <div class="cards2">
          <div class="card">
            <div class="ch">
              <i style="background:var(--act)"><svg viewBox="0 0 24 24"><path d="M3 20h18M6 16v-5M10 16V9M14 16v-7M18 16V5"/></svg></i>
              <h2>Revenue Forecast vs AOP Target</h2>
            </div>
            <div class="chart" id="aopForecastChart"></div>
            <div class="legend">
              <span style="--c:var(--grn)">Monthly paid</span>
              <span style="--c:var(--act)">Yearly paid</span>
              <span style="--c:var(--blu)">Q4 Forecast</span>
              <span style="--c:var(--red)">AOP Target</span>
            </div>
          </div>
          <div class="card">
            <div class="ch">
              <i style="background:var(--grn)"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h12M4 18h14"/></svg></i>
              <h2>Partner-Wise YTD &amp; Potential vs FY AOP</h2>
            </div>
            <div id="aopClientBars" style="max-height:265px;overflow-y:auto"></div>
          </div>
        </div>

        <div class="card" style="margin-top:16px">
          <div class="ch"><h2>Partner-Wise Revenue Breakdown</h2><span class="mut">${rows.length} partner${rows.length === 1 ? '' : 's'} · inline editable</span></div>
          <div class="scroll">
            <table>
              <thead><tr><th>Partner &amp; Segment</th><th>Billing</th><th>Owner</th><th>MTD Rev &amp; %</th><th>YTD Rev &amp; %</th><th>Potential ($K)</th><th>FY Forecast</th><th>Actions</th></tr></thead>
              <tbody>
                ${rows.length
                  ? rows
                      .map((r) => {
                        const mAch = pct(r.revMtd, r.aopMtd);
                        const yAch = pct(r.revYtd, r.aopYtd);
                        const rf = Math.round(r.revYtd + r.revMtd * 3 + r.potential * 0.5);
                        const fAch = pct(rf, r.aopFy);
                        return `<tr data-aid="${esc(r.id)}">
                          <td><b>${esc(r.name)}</b> <span class="tag">${esc(r.segment)}</span><div class="src">${esc(r.product)}</div></td>
                          <td><select data-af="billing"><option value="Monthly paid"${r.billing === 'Monthly paid' ? ' selected' : ''}>Monthly paid</option><option value="Yearly paid"${r.billing === 'Yearly paid' ? ' selected' : ''}>Yearly paid</option></select></td>
                          <td>${esc(teamNameByEmail(r.ownerEmail))}</td>
                          <td><b>${esc(fmtMoney(r.revMtd, cur))}</b> <span class="tag" style="background:${mAch >= 100 ? 'var(--grn)' : mAch >= 90 ? 'var(--org)' : 'var(--red)'};color:#fff">${mAch}%</span><div class="src">AOP Target: <b>${esc(fmtMoney(r.aopMtd, cur))}</b>${cur === 'USD' && Math.abs(r.aopMtd) >= 1000 ? ` ($${Math.round(r.aopMtd).toLocaleString('en-US')}K)` : ''}</div></td>
                          <td><b>${esc(fmtMoney(r.revYtd, cur))}</b> <span class="tag" style="background:${yAch >= 100 ? 'var(--grn)' : yAch >= 90 ? 'var(--org)' : 'var(--red)'};color:#fff">${yAch}%</span><div class="src">AOP Target: <b>${esc(fmtMoney(r.aopYtd, cur))}</b>${cur === 'USD' && Math.abs(r.aopYtd) >= 1000 ? ` ($${Math.round(r.aopYtd).toLocaleString('en-US')}K)` : ''}</div></td>
                          <td><input type="number" data-af="potential" value="${r.potential}" style="width:92px;min-height:34px;padding:4px 8px"></td>
                          <td><b>${esc(fmtMoney(rf, cur))}</b> <span class="tag" style="background:${fAch >= 100 ? 'var(--pur)' : 'var(--org)'};color:#fff">${fAch}%</span><div class="src">FY: ${esc(fmtMoney(r.aopFy, cur))}</div></td>
                          <td style="white-space:nowrap">
                            <button type="button" class="tm-inline-btn" data-aop-task="${esc(r.id)}" style="color:var(--pur);border-color:var(--pur)">+ Task</button>
                            <button type="button" class="tm-inline-btn" data-aop-meet="${esc(r.id)}">📅 Teams</button>
                            <button type="button" class="x" data-aop-del="${esc(r.id)}" style="margin-left:4px">✕</button>
                          </td>
                        </tr>`;
                      })
                      .join('')
                  : '<tr><td colspan="8"><div class="empty">No partner revenue rows yet.</div></td></tr>'}
              </tbody>
            </table>
          </div>
        </div>` : `
        <div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">
          <div class="kc" style="--c:var(--grn)"><h3>YTD Collection &amp; %</h3><div class="r">Collected YTD<b>${esc(fmtMoney(tot.colYtd, cur))}</b></div><div class="r">Collection Rate<b>${colYtdPct}%</b></div></div>
          <div class="kc" style="--c:var(--blu)"><h3>YTD Billed Revenue</h3><div class="r">Invoiced YTD<b>${esc(fmtMoney(tot.revYtd, cur))}</b></div><div class="r">Partners<b style="font-size:18px;color:var(--ink)">${rows.length}</b></div></div>
          <div class="kc" style="--c:var(--org)"><h3>YTD Pending Collection</h3><div class="r">Outstanding<b>${esc(fmtMoney(tot.pendingColYtd, cur))}</b></div><div class="r">Uncollected<b>${Math.max(0, 100 - colYtdPct)}%</b></div></div>
          <div class="kc" style="--c:var(--pur)"><h3>Collection by Cycle</h3><div class="r">Monthly<b>${esc(fmtMoney(tot.monthlyColYtd, cur))}<small>${pct(tot.monthlyColYtd, tot.monthlyYtd)}%</small></b></div><div class="r">Yearly<b style="color:var(--pur)">${esc(fmtMoney(tot.yearlyColYtd, cur))}<small>${pct(tot.yearlyColYtd, tot.yearlyYtd)}%</small></b></div></div>
        </div>

        <div class="cards2">
          <div class="card">
            <div class="ch"><i style="background:var(--grn)"><svg viewBox="0 0 24 24"><path d="M3 20h18M6 16v-5M11 16V8M16 16v-7"/></svg></i><h2>Partner-Wise YTD Collection vs Revenue</h2></div>
            <div class="chart" id="colYtdChart"></div>
            <div class="legend"><span style="--c:var(--grn)">YTD Collected</span><span style="--c:var(--org)">YTD Pending</span></div>
          </div>
          <div class="card">
            <div class="ch"><i style="background:var(--blu)"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/></svg></i><h2>Segment-Wise YTD Collection</h2></div>
            <div id="colSegBox"></div>
          </div>
        </div>

        <div class="card" style="margin-top:16px">
          <div class="ch"><h2>Partner-Wise YTD Collection Data</h2><span class="mut">YTD only · inline editable</span></div>
          <div class="scroll">
            <table>
              <thead><tr><th>Partner</th><th>Billing</th><th>Owner</th><th>YTD Billed</th><th>YTD Collected ($K)</th><th>Collection %</th><th>Pending</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                ${rows.length
                  ? rows
                      .map((r) => {
                        const rate = pct(r.colYtd, r.revYtd);
                        const pend = Math.max(0, Number(r.revYtd || 0) - Number(r.colYtd || 0));
                        const rc = rate >= 92 ? 'var(--grn)' : rate >= 85 ? 'var(--blu)' : 'var(--red)';
                        return `<tr data-aid="${esc(r.id)}">
                          <td><b>${esc(r.name)}</b> <span class="tag">${esc(r.segment)}</span></td>
                          <td><span class="tag" style="background:${r.billing === 'Yearly paid' ? 'var(--pur)' : 'var(--grn)'};color:#fff">${esc(r.billing)}</span></td>
                          <td>${esc(teamNameByEmail(r.ownerEmail))}</td>
                          <td><b>${esc(fmtMoney(r.revYtd, cur))}</b></td>
                          <td><input type="number" data-af="colYtd" value="${r.colYtd ?? 0}" style="width:94px;min-height:34px;padding:4px 8px"></td>
                          <td><span class="tag" style="background:${rc};color:#fff">${rate}%</span></td>
                          <td><b style="color:${pend > 0 ? 'var(--org)' : 'var(--grn)'}">${esc(fmtMoney(pend, cur))}</b></td>
                          <td><select data-af="colStatus">${state.constants.COLLECTION_STATUSES.map((st) => `<option value="${st}"${r.colStatus === st ? ' selected' : ''}>${st}</option>`).join('')}</select></td>
                          <td style="white-space:nowrap">
                            <button type="button" class="tm-inline-btn" data-col-task="${esc(r.id)}" style="color:var(--org);border-color:var(--org)">+ Follow-up</button>
                            <button type="button" class="tm-inline-btn" data-aop-meet="${esc(r.id)}">📅 Teams</button>
                          </td>
                        </tr>`;
                      })
                      .join('')
                  : '<tr><td colspan="9"><div class="empty">No partner collection rows yet.</div></td></tr>'}
              </tbody>
            </table>
          </div>
        </div>`}`;

    if (aopSubTab === 'revenue') {
      Charts.aopForecastChart($('aopForecastChart'), rows, cur);
      const bars = $('aopClientBars');
      if (bars) {
        if (!rows.length) {
          bars.innerHTML = '<div class="empty">No accounts match filter.</div>';
        } else {
          const maxS = Math.max(100, ...rows.map((r) => Math.max(r.aopFy, r.revYtd + r.revMtd * 3 + r.potential)));
          bars.innerHTML = rows
            .map((r) => {
              const ytdW = (r.revYtd / maxS) * 100;
              const runW = ((r.revMtd * 3) / maxS) * 100;
              const potW = (r.potential / maxS) * 100;
              const aopM = Math.min(99, (r.aopFy / maxS) * 100);
              return `<div style="margin-bottom:13px">
                <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
                  <span><b>${esc(r.name)}</b> <small class="mut">· ${pct(r.revYtd, r.aopYtd)}% YTD</small></span>
                  <span><b>${esc(fmtMoney(r.revYtd, cur))}</b> <small class="mut">/ FY ${esc(fmtMoney(r.aopFy, cur))}</small></span>
                </div>
                <div style="position:relative;height:13px;background:var(--chip);border-radius:6px;overflow:hidden;display:flex">
                  <i style="width:${ytdW}%;background:var(--grn)"></i>
                  <i style="width:${runW}%;background:var(--blu)"></i>
                  <i style="width:${potW}%;background:var(--org);opacity:.75"></i>
                  <span style="position:absolute;left:${aopM}%;top:0;bottom:0;width:2.5px;background:var(--red)"></span>
                </div>
              </div>`;
            })
            .join('');
        }
      }
    } else {
      Charts.collectionYtdChart($('colYtdChart'), rows, cur);
      const segBox = $('colSegBox');
      if (segBox) {
        segBox.innerHTML = `<div style="display:grid;gap:12px">${['Telco', 'CP', 'Aggregator']
          .map((sg) => {
            const l = rows.filter((r) => r.segment === sg);
            const rev = l.reduce((s, r) => s + Number(r.revYtd || 0), 0);
            const col = l.reduce((s, r) => s + Number(r.colYtd || 0), 0);
            const rate = pct(col, rev);
            const bc = rate >= 92 ? 'var(--grn)' : rate >= 85 ? 'var(--blu)' : 'var(--org)';
            return `<div style="background:var(--chip);border-radius:11px;padding:10px 14px">
              <div style="display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:5px">
                <span><b>${sg}</b> <small class="mut">(${l.length})</small></span>
                <span><b style="color:${bc}">${esc(fmtMoney(col, cur))}</b> / ${esc(fmtMoney(rev, cur))} (<b>${rate}%</b>)</span>
              </div>
              <div style="height:9px;background:var(--line);border-radius:99px;overflow:hidden"><i style="display:block;height:100%;width:${Math.min(100, rate)}%;background:${bc}"></i></div>
            </div>`;
          })
          .join('')}</div>`;
      }
    }

    // Wire AOP listeners
    host.querySelectorAll('[data-aop-sub]').forEach((b) =>
      b.addEventListener('click', () => {
        aopSubTab = b.dataset.aopSub;
        renderAopView();
      })
    );
    host.querySelector('#aopAccessBtn')?.addEventListener('click', () => Modals.openAccessControlModal(state, refreshState));
    host.querySelector('#aopSegSel')?.addEventListener('change', (e) => { aopFilterSeg = e.target.value; renderAopView(); });
    host.querySelector('#aopBillSel')?.addEventListener('change', (e) => { aopFilterBill = e.target.value; renderAopView(); });
    host.querySelector('#aopOwnSel')?.addEventListener('change', (e) => { aopFilterOwner = e.target.value; renderAopView(); });
    host.querySelector('#aopSyncExcelBtn')?.addEventListener('click', () => runExcelAutoSync(true));
    host.querySelector('#aopCurBtn')?.addEventListener('click', async () => {
      await api('/api/aop/currency', { method: 'PATCH', body: { currency: cur === 'USD' ? 'INR' : 'USD' } });
      await refreshState();
    });
    host.querySelector('#aopSheetBtn')?.addEventListener('click', () => Modals.openSheetModal(state, 'aop', refreshState));
    host.querySelector('#aopAddRowBtn')?.addEventListener('click', () => {
      const dr = host.querySelector('#aopAddDrawer');
      if (dr) dr.hidden = !dr.hidden;
    });
    host.querySelector('#naCancel')?.addEventListener('click', () => {
      host.querySelector('#aopAddDrawer').hidden = true;
    });
    host.querySelector('#naSave')?.addEventListener('click', async () => {
      const name = (host.querySelector('#naName').value || '').trim();
      if (!name) return;
      await api('/api/aop', {
        method: 'POST',
        body: {
          name,
          segment: host.querySelector('#naSeg').value,
          billing: host.querySelector('#naBill').value,
          aopMtd: +host.querySelector('#naAopMtd').value || 50,
          revMtd: +host.querySelector('#naRevMtd').value || 45,
          aopYtd: host.querySelector('#naAopYtd').value,
          revYtd: host.querySelector('#naRevYtd').value,
          colYtd: host.querySelector('#naColYtd').value,
          potential: +host.querySelector('#naPot').value || 100
        }
      });
      toast('✓ Partner added to AOP & Revenue.');
      await refreshState();
    });
    host.querySelectorAll('[data-af]').forEach((el) =>
      el.addEventListener('change', async (e) => {
        const aid = e.target.closest('tr')?.dataset.aid;
        const k = e.target.dataset.af;
        const val = k === 'potential' || k === 'colYtd' ? +e.target.value || 0 : e.target.value;
        await api(`/api/aop/${encodeURIComponent(aid)}`, { method: 'PATCH', body: { [k]: val } });
        await refreshState();
      })
    );
    host.querySelectorAll('[data-aop-del]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        await api(`/api/aop/${encodeURIComponent(btn.dataset.aopDel)}`, { method: 'DELETE' });
        toast('Partner removed.');
        await refreshState();
      })
    );
    host.querySelectorAll('[data-aop-task]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const acc = state.aopAccounts.find((x) => x.id === btn.dataset.aopTask);
        if (!acc) return;
        Modals.openQuickTaskModal(state, {
          title: `${acc.name}: Unlock ${fmtMoney(acc.potential, cur)} expansion (${acc.billing})`,
          clientId: acc.clientId,
          clientName: acc.name,
          ownerEmail: acc.ownerEmail,
          track: 'Commercial',
          priority: 'High'
        }, refreshState);
      })
    );
    host.querySelectorAll('[data-col-task]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const acc = state.aopAccounts.find((x) => x.id === btn.dataset.colTask);
        if (!acc) return;
        const pend = Math.max(0, acc.revYtd - acc.colYtd);
        Modals.openQuickTaskModal(state, {
          title: `${acc.name}: Follow up on ${fmtMoney(pend, cur)} YTD pending collection`,
          clientId: acc.clientId,
          clientName: acc.name,
          ownerEmail: acc.ownerEmail,
          track: 'Commercial',
          priority: 'High'
        }, refreshState);
      })
    );
    host.querySelectorAll('[data-aop-meet]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const acc = state.aopAccounts.find((x) => x.id === btn.dataset.aopMeet);
        if (!acc) return;
        Modals.openTeamsScheduler(state, {
          subject: `${acc.name} × mFilterIt — Revenue & Collection Review`,
          clientId: acc.clientId,
          teamEmails: [state.user.email, acc.ownerEmail]
        }, refreshState);
      })
    );
  }

  // ---------------- TAB: BD PIPELINE (Fixed: search input stays mounted!) ----------------
  function renderBdBody() {
    const host = $('bdBody');
    if (!host) return;
    const cur = state.meta.currency || 'USD';
    const stages = state.constants.BD_STAGES;
    const stageProb = Object.fromEntries(stages.map((s) => [s.id, s.prob]));
    const stageColor = Object.fromEntries(stages.map((s) => [s.id, s.color]));
    const q = bdSearch.toLowerCase();

    const list = state.bdProspects.filter(
      (p) =>
        (!bdStageFilter || p.stage === bdStageFilter) &&
        (!bdSegFilter || p.segment === bdSegFilter) &&
        (!bdBillFilter || p.billing === bdBillFilter) &&
        (!q || (p.name + ' ' + p.segment + ' ' + p.nextStep + ' ' + p.stage).toLowerCase().includes(q))
    );

    const clearBtn = $('bdClearStage');
    if (clearBtn) {
      clearBtn.hidden = !bdStageFilter;
      clearBtn.innerHTML = `Stage: <b>${esc(bdStageFilter)}</b> ✕`;
    }

    host.innerHTML = `
      <div class="kpis">
        ${stages
          .map((st) => {
            const items = state.bdProspects.filter((p) => p.stage === st.id);
            const gross = items.reduce((s, p) => s + Number(p.potential || 0), 0);
            const w = Math.round(gross * st.prob);
            return `<div class="kc" data-stage-card="${esc(st.id)}" style="--c:${st.color};cursor:pointer;${bdStageFilter === st.id ? 'outline:3px solid ' + st.color : ''}">
              <h3>${esc(st.id)}</h3>
              <div class="r">Prospects<b>${items.length}</b></div>
              <div class="r">Potential<b style="font-size:19px">${esc(fmtMoney(gross, cur))}<small>${Math.round(st.prob * 100)}% wt: ${esc(fmtMoney(w, cur))}</small></b></div>
            </div>`;
          })
          .join('')}
      </div>

      <div class="cards2">
        <div class="card">
          <div class="ch"><i style="background:var(--act)"><svg viewBox="0 0 24 24"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg></i><h2>BD Pipeline Funnel &amp; Forecast</h2><span class="mut">Gross vs Weighted</span></div>
          <div class="chart" id="bdFunnelChart" style="height:245px"></div>
          <div class="legend"><span style="--c:#9a95a8">Gross Potential</span><span style="--c:var(--act)">Stage-Weighted</span></div>
        </div>
        <div class="card">
          <div class="ch"><i style="background:var(--blu)"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3v9l6 6"/></svg></i><h2>Pipeline by Segment &amp; Billing</h2></div>
          <div id="bdSegMix"></div>
        </div>
      </div>

      ${bdMode === 'kanban'
        ? `<div style="display:grid;grid-template-columns:repeat(5,minmax(220px,1fr));gap:12px;margin-top:16px;overflow-x:auto;padding-bottom:6px">
            ${stages
              .map((st) => {
                const col = list.filter((p) => p.stage === st.id);
                const sum = col.reduce((s, p) => s + Number(p.potential || 0), 0);
                return `<div class="card" style="padding:14px;border-top:4px solid ${st.color}">
                  <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px">
                    <b style="font-size:14.5px">${esc(st.id)}</b>
                    <span class="mut">${col.length} · <b>${esc(fmtMoney(sum, cur))}</b></span>
                  </div>
                  <div style="display:grid;gap:10px">
                    ${col.length
                      ? col
                          .map(
                            (p) => `<div data-pid="${esc(p.id)}" style="background:var(--chip);border:1px solid var(--line);border-radius:11px;padding:11px 12px;display:grid;gap:6px">
                              <div style="display:flex;justify-content:space-between;gap:6px"><b>${esc(p.name)}</b><b style="color:${st.color}">${esc(fmtMoney(p.potential, cur))}</b></div>
                              <div style="display:flex;gap:5px;flex-wrap:wrap">
                                <span class="tag">${esc(p.segment)}</span>
                                <span class="tag" style="background:${p.billing === 'Yearly paid' ? 'var(--pur)' : 'var(--grn)'};color:#fff">${esc(p.billing)}</span>
                              </div>
                              <small class="mut">${esc(p.nextStep)}</small>
                              <small class="mut">Owner: <b>${esc(teamNameByEmail(p.ownerEmail))}</b> · ${esc(p.goLive)}</small>
                              <select data-bf="stage" style="min-height:32px;padding:3px 8px;font-size:12.5px">
                                ${stages.map((s) => `<option value="${esc(s.id)}"${s.id === p.stage ? ' selected' : ''}>Stage: ${esc(s.id)}</option>`).join('')}
                              </select>
                              <div style="display:flex;gap:6px">
                                <button type="button" class="tm-inline-btn" data-bd-task="${esc(p.id)}" style="color:var(--pur);border-color:var(--pur);flex:1;text-align:center">+ Task</button>
                                <button type="button" class="tm-inline-btn" data-bd-meet="${esc(p.id)}" style="flex:1;text-align:center">📅 Teams</button>
                              </div>
                            </div>`
                          )
                          .join('')
                      : '<div class="mut" style="font-size:13px;padding:8px 2px">No prospects</div>'}
                  </div>
                </div>`;
              })
              .join('')}
          </div>`
        : `<div class="card" style="margin-top:16px"><div class="scroll">
            <table>
              <thead><tr><th>Prospect</th><th>Segment</th><th>Billing</th><th>Stage</th><th>Potential</th><th>Weighted</th><th>Owner</th><th>Go-Live &amp; Next Step</th><th>Actions</th></tr></thead>
              <tbody>
                ${list.length
                  ? list
                      .map(
                        (p) => `<tr data-pid="${esc(p.id)}">
                          <td><b>${esc(p.name)}</b></td>
                          <td><span class="tag">${esc(p.segment)}</span></td>
                          <td><select data-bf="billing"><option value="Monthly paid"${p.billing === 'Monthly paid' ? ' selected' : ''}>Monthly paid</option><option value="Yearly paid"${p.billing === 'Yearly paid' ? ' selected' : ''}>Yearly paid</option></select></td>
                          <td><select data-bf="stage" style="font-weight:600;color:${stageColor[p.stage] || 'inherit'}">${stages.map((s) => `<option value="${esc(s.id)}"${s.id === p.stage ? ' selected' : ''}>${esc(s.id)}</option>`).join('')}</select></td>
                          <td><b>${esc(fmtMoney(p.potential, cur))}</b></td>
                          <td>${esc(fmtMoney(p.potential * (stageProb[p.stage] || 0.2), cur))}</td>
                          <td><select data-bf="ownerEmail">${state.team.map((m) => `<option value="${esc(m.email)}"${m.email === p.ownerEmail ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></td>
                          <td><b>${esc(p.goLive)}</b><div class="src">${esc(p.nextStep)}</div></td>
                          <td style="white-space:nowrap">
                            <button type="button" class="tm-inline-btn" data-bd-task="${esc(p.id)}" style="color:var(--pur);border-color:var(--pur)">+ Task</button>
                            <button type="button" class="tm-inline-btn" data-bd-meet="${esc(p.id)}">📅 Teams</button>
                            <button type="button" class="x" data-bd-del="${esc(p.id)}" style="margin-left:4px">✕</button>
                          </td>
                        </tr>`
                      )
                      .join('')
                  : '<tr><td colspan="9"><div class="empty">No prospects match filters.</div></td></tr>'}
              </tbody>
            </table>
          </div></div>`}`;

    Charts.bdFunnelChart($('bdFunnelChart'), list, stages, cur);
    const mix = $('bdSegMix');
    if (mix) {
      const totGross = Math.max(1, list.reduce((s, p) => s + Number(p.potential || 0), 0));
      const monthly = list.filter((p) => p.billing === 'Monthly paid').reduce((s, p) => s + p.potential, 0);
      const yearly = list.filter((p) => p.billing === 'Yearly paid').reduce((s, p) => s + p.potential, 0);
      mix.innerHTML = `<div style="display:grid;gap:12px">
        ${['Telco', 'CP', 'Aggregator']
          .map((sg) => {
            const items = list.filter((p) => p.segment === sg);
            const g = items.reduce((s, p) => s + p.potential, 0);
            const w = items.reduce((s, p) => s + p.potential * (stageProb[p.stage] || 0.2), 0);
            const col = sg === 'Telco' ? 'var(--act)' : sg === 'CP' ? 'var(--blu)' : 'var(--grn)';
            return `<div>
              <div style="display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:4px">
                <span><b>${sg}</b> <span class="mut">(${items.length} deal${items.length === 1 ? '' : 's'})</span></span>
                <span><b>${esc(fmtMoney(g, cur))}</b> gross · <b style="color:${col}">${esc(fmtMoney(w, cur))}</b> wt.</span>
              </div>
              <div style="height:12px;background:var(--chip);border-radius:6px;overflow:hidden;display:flex">
                <i style="width:${(w / totGross) * 100}%;background:${col}"></i>
                <i style="width:${((g - w) / totGross) * 100}%;background:${col};opacity:.32"></i>
              </div>
            </div>`;
          })
          .join('')}
        <div style="border-top:1px solid var(--line);padding-top:10px;display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div style="background:var(--chip);border-radius:10px;padding:10px 14px"><small class="mut">Monthly paid</small><b style="display:block;font-size:19px;color:var(--grn)">${esc(fmtMoney(monthly, cur))}</b></div>
          <div style="background:var(--chip);border-radius:10px;padding:10px 14px"><small class="mut">Yearly paid</small><b style="display:block;font-size:19px;color:var(--pur)">${esc(fmtMoney(yearly, cur))}</b></div>
        </div>
      </div>`;
    }

    host.querySelectorAll('[data-stage-card]').forEach((card) =>
      card.addEventListener('click', () => {
        bdStageFilter = bdStageFilter === card.dataset.stageCard ? '' : card.dataset.stageCard;
        renderBdBody();
      })
    );
    host.querySelectorAll('[data-bf]').forEach((el) =>
      el.addEventListener('change', async (e) => {
        const pid = e.target.closest('[data-pid]')?.dataset.pid;
        await api(`/api/bd/${encodeURIComponent(pid)}`, {
          method: 'PATCH',
          body: { [e.target.dataset.bf]: e.target.value }
        });
        await refreshState();
      })
    );
    host.querySelectorAll('[data-bd-del]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        await api(`/api/bd/${encodeURIComponent(btn.dataset.bdDel)}`, { method: 'DELETE' });
        toast('Prospect removed.');
        await refreshState();
      })
    );
    host.querySelectorAll('[data-bd-task]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const p = state.bdProspects.find((x) => x.id === btn.dataset.bdTask);
        if (!p) return;
        Modals.openQuickTaskModal(state, {
          title: `[BD · ${p.stage}] ${p.name}: ${p.nextStep || 'Advance deal'}`,
          clientName: p.name,
          ownerEmail: p.ownerEmail,
          track: p.stage === 'Integration' ? 'Technical' : 'Commercial',
          priority: p.stage === 'Commercial stage' || p.stage === 'Integration' ? 'High' : 'Medium'
        }, refreshState);
      })
    );
    host.querySelectorAll('[data-bd-meet]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const p = state.bdProspects.find((x) => x.id === btn.dataset.bdMeet);
        if (!p) return;
        Modals.openTeamsScheduler(state, {
          subject: `${p.name} × mFilterIt — ${p.stage} Review`,
          teamEmails: [state.user.email, p.ownerEmail],
          externalEmails: p.contact ? [p.contact] : []
        }, refreshState);
      })
    );
  }

  // ---------------- TAB: TECHNICAL TASKS (Fixed: search focus & Updates toggle!) ----------------
  function renderTechBody() {
    const host = $('techBody');
    if (!host) return;
    const all = techTasksAll();
    const q = techSearch.toLowerCase();
    const list = all.filter(
      (t) =>
        (!techStageFilter || t.techStage === techStageFilter) &&
        (!techStatusFilter || (techStatusFilter === 'active' ? t.status !== 'Done' : t.status === techStatusFilter)) &&
        (!techOwnerFilter || t.ownerId === techOwnerFilter) &&
        (!q || (t.title + ' ' + cName(t.clientId, t.accountName) + ' ' + t.techStage + ' ' + (t.updates?.[0]?.text || '')).toLowerCase().includes(q))
    );

    const active = all.filter((t) => t.status !== 'Done');
    const avgProg = active.length
      ? Math.round(active.reduce((s, t) => s + Number(t.progress || 0), 0) / active.length)
      : all.length
      ? 100
      : 0;
    const intQa = active.filter((t) => t.techStage === 'API & S2S Integration' || t.techStage === 'QA & Traffic Validation').length;
    const blocked = active.filter((t) => t.techStage === 'Blocked' || t.status === 'Waiting on client').length;
    const prodDone = all.filter((t) => t.status === 'Done' || t.techStage === 'Live in Prod').length;
    const techStages = state.constants.TECH_STAGES;
    const techColor = Object.fromEntries(techStages.map((s) => [s.id, s.color]));
    const maxCnt = Math.max(1, ...techStages.map((s) => all.filter((t) => t.techStage === s.id).length));

    host.innerHTML = `
      <div class="kpis">
        <div class="kc" style="--c:var(--teal)"><h3>Active Technical</h3><div class="r">Open &amp; In Progress<b>${active.length}</b></div><div class="r">High Priority<b style="font-size:18px;color:var(--red)">${active.filter((t) => t.priority === 'High').length}</b></div></div>
        <div class="kc" style="--c:var(--blu)"><h3>Avg Progress</h3><div class="r">Active Completion<b>${avgProg}%</b></div><div style="height:8px;background:var(--chip);border-radius:99px;overflow:hidden;margin-top:6px"><i style="display:block;height:100%;width:${avgProg}%;background:var(--teal)"></i></div></div>
        <div class="kc" style="--c:var(--org)"><h3>Integration &amp; QA</h3><div class="r">API / S2S &amp; QA<b>${intQa}</b></div><div class="r">Production<b style="font-size:18px;color:var(--ink)">${active.filter((t) => t.env === 'Production').length}</b></div></div>
        <div class="kc" style="--c:var(--red)"><h3>Blocked / Waiting</h3><div class="r">Needs Action<b>${blocked}</b></div></div>
        <div class="kc" style="--c:var(--grn)"><h3>Deployed / Live</h3><div class="r">Live in Prod<b>${prodDone}</b></div></div>
      </div>

      <div class="cards2">
        <div class="card">
          <div class="ch"><i style="background:var(--teal)"><svg viewBox="0 0 24 24"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg></i><h2>Technical Pipeline by Stage</h2><span class="mut">Click stage to filter</span></div>
          <div style="display:grid;gap:10px">
            ${techStages
              .map((st) => {
                const items = all.filter((t) => t.techStage === st.id);
                const ap = items.length ? Math.round(items.reduce((s, x) => s + Number(x.progress || 0), 0) / items.length) : 0;
                return `<div data-tech-st="${esc(st.id)}" style="cursor:pointer">
                  <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:3px">
                    <span><b>${esc(st.id)}</b> <span class="mut">(${items.length})</span></span>
                    <span style="font-weight:600;color:${st.color}">${items.length ? ap + '% avg' : '—'}</span>
                  </div>
                  <div style="height:11px;background:var(--chip);border-radius:6px;overflow:hidden"><i style="display:block;height:100%;width:${(items.length / maxCnt) * 100}%;background:${st.color}"></i></div>
                </div>`;
              })
              .join('')}
          </div>
        </div>
        <div class="card">
          <div class="ch"><i style="background:var(--blu)"><svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></i><h2>Engineer Progress &amp; Updates</h2></div>
          ${(() => {
            if (!all.length) return '<div class="empty">No technical tasks yet.</div>';
            const byOwn = new Map();
            all.forEach((t) => {
              const k = t.ownerId || 'unassigned';
              if (!byOwn.has(k)) byOwn.set(k, []);
              byOwn.get(k).push(t);
            });
            return [...byOwn.entries()]
              .map(([oid, l]) => {
                const ap = Math.round(l.reduce((s, x) => s + Number(x.progress || 0), 0) / l.length);
                return `<div style="background:var(--chip);border-radius:10px;padding:9px 12px;margin-bottom:8px">
                  <div style="display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:5px">
                    <span><b>${esc(pName(oid))}</b> <small class="mut">· ${l.filter((x) => x.status !== 'Done').length} active / ${l.length} total</small></span>
                    <b style="color:${progColor(ap)}">${ap}% avg</b>
                  </div>
                  <div style="height:8px;background:var(--line);border-radius:99px;overflow:hidden"><i style="display:block;height:100%;width:${ap}%;background:${progColor(ap)}"></i></div>
                </div>`;
              })
              .join('');
          })()}
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <div class="ch"><h2>Technical Tasks, Progress &amp; Updates Log</h2><span class="mut">${list.length} deliverable${list.length === 1 ? '' : 's'}</span></div>
        <div style="display:grid;gap:12px">
          ${list.length
            ? list
                .map((t) => {
                  const latest = t.updates?.[0];
                  const openLog = expandedTechLogs.has(t.id);
                  const stCol = techColor[t.techStage] || 'var(--teal)';
                  const prog = t.progress ?? 0;
                  const acct = cName(t.clientId, t.accountName);
                  return `<div data-tid="${esc(t.id)}" style="border:1px solid var(--line);border-left:5px solid ${stCol};border-radius:12px;padding:14px 16px">
                    <div style="display:flex;justify-content:space-between;align-items:start;gap:12px;flex-wrap:wrap">
                      <div style="flex:1;min-width:220px">
                        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:4px">
                          <span class="tag Technical">Technical</span>
                          <b>${esc(acct)}</b>
                          <span class="tag" style="background:${stCol};color:#fff">${esc(t.techStage || 'Scoping')}</span>
                          <span class="tag">${esc(t.env || 'Staging')}</span>
                          ${t.priority === 'High' ? '<span class="tag High">High</span>' : ''}
                        </div>
                        <b style="font-size:16px;display:block">${esc(t.title)}</b>
                      </div>
                      <div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap">
                        <select data-tf="techStage" style="width:auto;min-height:36px;font-size:13px">${techStages.map((s) => `<option value="${esc(s.id)}"${s.id === t.techStage ? ' selected' : ''}>${esc(s.id)}</option>`).join('')}</select>
                        <select data-tf="ownerId" style="width:auto;min-height:36px;font-size:13px">${state.team.map((m) => `<option value="${esc(m.id)}"${m.id === t.ownerId ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
                        <select data-tf="status" style="width:auto;min-height:36px;font-size:13px;font-weight:600">${state.constants.TASK_STATUSES.map((s) => `<option value="${s}"${s === t.status ? ' selected' : ''}>${s}</option>`).join('')}</select>
                        <button type="button" class="tm-inline-btn" data-tech-up="${esc(t.id)}" style="color:var(--teal);border-color:var(--teal)">+ Post Update</button>
                        <button type="button" class="tm-inline-btn" data-tech-meet="${esc(t.id)}">📅 Teams</button>
                      </div>
                    </div>

                    <div style="display:grid;grid-template-columns:minmax(180px,310px) minmax(0,1fr);gap:14px;align-items:center;margin-top:10px">
                      <div>
                        <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:3px"><span class="mut">Progress</span><b style="color:${progColor(prog)}">${prog}%</b></div>
                        <div style="display:flex;align-items:center;gap:8px">
                          <div style="flex:1;height:10px;background:var(--chip);border-radius:99px;overflow:hidden"><i style="display:block;height:100%;width:${prog}%;background:${progColor(prog)}"></i></div>
                          <input type="range" min="0" max="100" step="5" value="${prog}" data-tf-prog style="width:90px;min-height:24px;padding:0">
                        </div>
                      </div>
                      <div style="background:var(--chip);border-radius:9px;padding:8px 12px;font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
                        <div>${latest ? `<b>Latest (${esc(latest.by)} · ${esc(relTime(latest.at))}):</b> ${esc(latest.text)}` : '<span class="mut">No progress updates yet.</span>'}</div>
                        <button type="button" class="toggle-log-btn" data-toggle-log="${esc(t.id)}">${openLog ? 'Hide updates ▲' : `Updates history (${(t.updates || []).length}) ▼`}</button>
                      </div>
                    </div>

                    ${openLog ? `
                      <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line)">
                        <div class="inline-row" style="margin-bottom:8px">
                          <input data-inline-note placeholder="Write a quick technical progress update…" style="min-height:38px;font-size:14px">
                          <button type="button" data-inline-post="${esc(t.id)}" style="min-height:38px;background:var(--teal)">Post Update</button>
                        </div>
                        <div style="display:grid;gap:6px;padding-left:8px;border-left:2px solid var(--teal)">
                          ${(t.updates || []).map((u) => `<div style="font-size:13px"><b>${esc(u.by)}</b> <span class="tag" style="background:var(--teal);color:#fff;font-size:11px">${u.progress ?? prog}%</span> <span class="mut">· ${esc(u.status || '')} · ${esc(relTime(u.at))}</span><div style="margin-top:2px">${esc(u.text)}</div></div>`).join('')}
                        </div>
                      </div>` : ''}
                  </div>`;
                })
                .join('')
            : '<div class="empty">No technical tasks match these filters.</div>'}
        </div>
      </div>`;

    host.querySelectorAll('[data-tech-st]').forEach((el) =>
      el.addEventListener('click', () => {
        techStageFilter = techStageFilter === el.dataset.techSt ? '' : el.dataset.techSt;
        $('tcStageSel').value = techStageFilter;
        if (techStageFilter === 'Live in Prod') {
          techStatusFilter = '';
          $('tcStatSel').value = '';
        }
        renderTechBody();
      })
    );
    host.querySelectorAll('[data-tf]').forEach((el) =>
      el.addEventListener('change', async (e) => {
        const tid = e.target.closest('[data-tid]').dataset.tid;
        await api(`/api/tasks/${encodeURIComponent(tid)}`, {
          method: 'PATCH',
          body: { [e.target.dataset.tf]: e.target.value }
        });
        await refreshState();
      })
    );
    host.querySelectorAll('[data-tf-prog]').forEach((rng) =>
      rng.addEventListener('change', async (e) => {
        const tid = e.target.closest('[data-tid]').dataset.tid;
        const val = +e.target.value;
        await api(`/api/tasks/${encodeURIComponent(tid)}/updates`, {
          method: 'POST',
          body: { text: `Updated completion progress to ${val}%.`, progress: val }
        });
        await refreshState();
      })
    );
    host.querySelectorAll('[data-toggle-log]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = btn.dataset.toggleLog;
        if (expandedTechLogs.has(id)) expandedTechLogs.delete(id);
        else expandedTechLogs.add(id);
        renderTechBody();
      })
    );
    host.querySelectorAll('[data-inline-post]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const id = btn.dataset.inlinePost;
        const inp = btn.closest('[data-tid]')?.querySelector('[data-inline-note]');
        const text = (inp?.value || '').trim();
        if (!text) return;
        await api(`/api/tasks/${encodeURIComponent(id)}/updates`, { method: 'POST', body: { text } });
        toast('✓ Update posted.');
        await refreshState();
      })
    );
    host.querySelectorAll('[data-tech-up]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const t = state.tasks.find((x) => x.id === btn.dataset.techUp);
        if (t) Modals.openProgressUpdateModal(state, t, refreshState);
      })
    );
    host.querySelectorAll('[data-tech-meet]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const t = state.tasks.find((x) => x.id === btn.dataset.techMeet);
        if (!t) return;
        const ownerMail = person(t.ownerId)?.email;
        Modals.openTeamsScheduler(state, {
          subject: `[Tech · ${cName(t.clientId, t.accountName)}] ${t.title.slice(0, 60)}`,
          clientId: t.clientId,
          teamEmails: [state.user.email, ownerMail].filter(Boolean)
        }, refreshState);
      })
    );
  }

  // ---------------- TAB: MY TASKS ----------------
  function taskLi(t, showWho) {
    const trBadge = t.track === 'Commercial' ? 'Com' : t.track === 'Technical' ? 'Tech' : 'Ops';
    return `<li data-id="${esc(t.id)}">
      <div>
        ${t.closeNote && t.status === 'Done' ? `<small class="closed">✓ ${esc(t.closedBy || 'Closed')}: ${esc(t.closeNote)}</small>` : ''}
        ${t.kind === 'followup'
          ? `<span class="tag" style="background:var(--org);color:#fff">Follow-up · ${esc(t.audience || '')}</span>`
          : `<span class="tag ${esc(t.track || 'Operations')}">${trBadge}</span>`}
        ${t.progress != null ? `<span class="tag" style="background:${progColor(t.progress)};color:#fff">${t.progress}%</span>` : ''}
        <b>${esc(cName(t.clientId, t.accountName))}</b> · ${esc(t.title)}
        <small>
          ${showWho ? esc(pName(t.ownerId)) + ' · ' : ''}
          ${t.due ? `<span class="${isOver(t) ? 'late' : ''}">${isOver(t) ? 'Overdue · ' : 'Due '}${esc(fmtDate(t.due))}</span>` : 'No due date'}
          ${t.source?.subject ? ` · “${esc(t.source.subject)}”` : ''}
          ${t.note ? ` · ${esc(t.note)}` : ''}
          ${t.source?.eid ? ` · <a href="#" data-eid="${esc(t.source.eid)}" style="color:inherit">View email</a>` : ''}
          ${t.source?.subject ? ' · ' + copyBtn(t.source.subject) : ''}
        </small>
      </div>
      <select data-st aria-label="Status">${opts(state.constants.TASK_STATUSES.map((s) => ({ v: s, l: s })), t.status)}</select>
    </li>`;
  }

  function renderMe() {
    if (!state.permissions.fullAccess && !state.permissions.isAdmin) {
      const sub = subtreeIds(state.user.id);
      if (!sub.has(meId)) meId = state.user.id;
      $('meSel').innerHTML = state.team
        .filter((m) => sub.has(m.id))
        .map((m) => `<option value="${esc(m.id)}"${m.id === meId ? ' selected' : ''}>${esc(m.name)}${m.id === state.user.id ? ' (you)' : ''}</option>`)
        .join('');
    } else {
      $('meSel').innerHTML = personOpts(meId, null);
      $('meSel').value = meId;
    }

    const oVal = $('tkOwner').value || meId;
    const cVal = $('tkClient').value;
    $('tkOwner').innerHTML = personOpts(oVal, 'Choose a person');
    $('tkOwner').value = oVal;
    $('tkClient').innerHTML = opts(state.clients.map((c) => ({ v: c.id, l: c.name })), cVal, 'No client / internal');

    const p = person(meId) || state.user;
    const em = p.email.toLowerCase();
    const wk = Date.now() - 7 * 86400000;
    const mine = state.tasks.filter((t) => t.ownerId === p.id);
    const open = mine.filter((t) => t.status !== 'Done');
    const openT = open.filter((t) => t.kind !== 'followup');
    const del = state.tasks.filter((t) => t.by === em && t.ownerId !== p.id && t.status !== 'Done').sort(sortDue);
    const fol = open.filter((t) => t.kind === 'followup').sort(sortDue);
    const mm = state.meetings.filter((m) => !m.cancelled && mDay(m) === today() && mPeople(m).some((x) => x.id === p.id)).sort((a, b) => mStart(a) - mStart(b));

    $('meOps').textContent = openT.filter((t) => !t.track || t.track === 'Operations').length;
    $('meCom').textContent = openT.filter((t) => t.track === 'Commercial').length;
    $('meTech').textContent = openT.filter((t) => t.track === 'Technical').length;
    $('meOver').textContent = open.filter(isOver).length;
    $('meDue').textContent = open.filter(isToday).length;
    $('meDel').textContent = del.length;
    $('meWait').textContent = open.filter((t) => t.status === 'Waiting on client').length;
    $('meFol').textContent = fol.length;
    $('meMC').textContent = mm.filter((m) => m.clientId).length;
    $('meMI').textContent = mm.filter((m) => !m.clientId).length;
    $('meNew').textContent = state.tasks.filter((t) => t.direct && (t.created || 0) >= wk && (t.ownerId === p.id || t.by === em)).length;
    $('meDone').textContent = mine.filter((t) => t.status === 'Done' && (t.doneAt || 0) >= wk).length;
    $('folDays').value = String(followDays);

    const groups = [
      ['Overdue', openT.filter(isOver)],
      ['Due today', openT.filter(isToday)],
      ['Coming up', openT.filter((t) => t.due && t.due > today())],
      ['No due date', openT.filter((t) => !t.due)]
    ];
    $('meTodo').innerHTML = openT.length
      ? groups.filter((g) => g[1].length).map(([h, l]) => `<h3 class="sub">${h} · ${l.length}</h3><ul class="tl">${l.sort(sortDue).map((t) => taskLi(t, false)).join('')}</ul>`).join('')
      : '<div class="empty">Nothing on your plate.</div>';
    $('meFolList').innerHTML = fol.length ? `<ul class="tl">${fol.map((t) => taskLi(t, false)).join('')}</ul>` : '<div class="empty">No replies pending.</div>';
    $('meDelList').innerHTML = del.length ? `<ul class="tl">${del.map((t) => taskLi(t, true)).join('')}</ul>` : '<div class="empty">Nothing you\'re waiting on.</div>';
    $('meMeet').innerHTML = mm.length ? mm.map(meetItem).join('') : '<div class="empty">No meetings today.</div>';
  }

  // ---------------- TAB: EMAILS ----------------
  const hasReply = (e) => state.emails.some((x) => x.thread && x.thread === e.thread && (x.at || 0) > (e.at || 0) && x.fromAddr !== e.fromAddr);
  const whenFmt = (ts) => {
    const d = new Date(ts);
    return ymd(d) === today()
      ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
      : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };

  function visLabel(e) {
    if (e.scope === 'common') return 'Everyone (client email)';
    if ((e.sharedWith || []).includes('*')) return 'Everyone (shared)';
    const names = [...new Set([...(e.owners || []), ...(e.sharedWith || [])])].map(pName).filter((n) => n !== 'Unassigned');
    return (names.length ? names.join(', ') + ', ' : '') + 'reporting managers & admins';
  }

  function renderMailList() {
    const g = G();
    const q = ($('mailSearch')?.value || '').toLowerCase();
    const em = (person(meId)?.email || state.user.email).toLowerCase();
    const list = state.emails
      .filter(
        (e) =>
          (mailMode === 'noise' ? e.noise : !e.noise) &&
          (mailMode !== 'sent' || e.fromAddr === em) &&
          (mailMode !== 'await' || (e.fromAddr === em && e.needsReply && !hasReply(e))) &&
          (!g.c || e.clientId === g.c) &&
          (mailMode !== 'client' || e.clientId) &&
          (mailMode !== 'direct' || e.direct) &&
          (mailMode !== 'tasks' || e.tasks > 0) &&
          (!q || (e.subject + ' ' + e.from + ' ' + e.fromAddr + ' ' + e.preview + ' ' + cName(e.clientId)).toLowerCase().includes(q))
      )
      .sort((a, b) => (b.at || 0) - (a.at || 0))
      .slice(0, 300);

    $('mailList').innerHTML = list.length
      ? list
          .map(
            (e) => `<button type="button" class="mi" data-e="${esc(e.id)}" aria-current="${e.id === curMailId}">
              <div class="t"><b>${esc(e.from || e.fromAddr)}</b><span>${esc(whenFmt(e.at))}</span></div>
              <div class="s">${esc(e.subject || '(no subject)')}</div>
              <div class="p">${esc(e.preview)}</div>
              <div class="tags">
                ${e.clientId ? `<span class="tag cl">${esc(cName(e.clientId))}</span>` : ''}
                ${e.direct ? '<span class="tag dm">Me</span>' : ''}
                ${e.tasks ? `<span class="tag Operations">${e.tasks} task${e.tasks === 1 ? '' : 's'}</span>` : ''}
                ${e.hasAtt ? '<span class="tag">Attachment</span>' : ''}
                ${e.needsReply && e.fromAddr === em ? (hasReply(e) ? '<span class="tag Operations">Replied</span>' : '<span class="tag High">Awaiting reply</span>') : ''}
              </div>
            </button>`
          )
          .join('')
      : '<div class="empty" style="margin:6px">No emails match this filter.</div>';
  }

  async function fetchEmailBody(id) {
    if (bodyCache.has(id)) return bodyCache.get(id);
    try {
      const res = await api(`/api/emails/${encodeURIComponent(id)}/body`);
      bodyCache.set(id, res.body || '');
      return res.body || '';
    } catch {
      const em = state.emails.find((x) => x.id === id);
      return em?.preview || '';
    }
  }

  async function openMail(id) {
    curMailId = id;
    renderMailList();
    const e = state.emails.find((x) => x.id === id);
    if (!e) return;
    const ts = state.tasks.filter((t) => t.source?.eid === id);

    $('mailView').innerHTML = `
      <h2>${esc(e.subject || '(no subject)')}</h2>
      <div class="mh">
        <b>${esc(e.from)}</b> &lt;${esc(e.fromAddr)}&gt;<br>
        To: ${esc((e.to || []).join(', '))}<br>
        ${esc(new Date(e.at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}
        ${e.clientId ? ' · ' + esc(cName(e.clientId)) : ''}
        ${/^https:\/\//.test(e.link || '') ? ` · <a href="${esc(e.link)}" target="_blank" rel="noopener" style="color:inherit">Open in Outlook ↗</a>` : ''}
        · ${copyBtn(e.subject)}
        <div class="vis">
          <span>👁 Visible to: <b>${esc(visLabel(e))}</b></span>
          ${e.scope !== 'common' ? '<button type="button" class="toggle-log-btn" id="shareBtn">Share with team</button>' : ''}
          <button type="button" class="tm-inline-btn" id="mailTeamsBtn">📅 Schedule Teams meeting</button>
        </div>
        <div id="sharePanel" hidden></div>
      </div>
      ${ts.length ? `<div class="mtasks"><b>Tasks from this email</b><ul class="tl">${ts.map((t) => taskLi(t, true)).join('')}</ul></div>` : ''}
      <div class="mbody" id="mbody">${esc(bodyCache.get(id) || e.preview || 'Loading…')}</div>`;

    $('mailTeamsBtn')?.addEventListener('click', () => {
      const participants = [e.fromAddr, ...(e.to || [])].filter(Boolean).map((x) => x.toLowerCase());
      Modals.openTeamsScheduler(state, {
        subject: 'Discuss: ' + window.TBU.cleanSubj(e.subject),
        clientId: e.clientId,
        teamEmails: participants.filter((p) => p.endsWith('@mfilterit.com')),
        externalEmails: participants.filter((p) => !p.endsWith('@mfilterit.com')),
        agenda: `Context from email (${e.from || e.fromAddr}):\n“${e.preview || ''}”`
      }, refreshState);
    });

    if (!bodyCache.has(id)) {
      const full = await fetchEmailBody(id);
      if (curMailId === id && $('mbody')) $('mbody').textContent = full;
    }
  }

  // ---------------- TAB: CLIENTS ----------------
  function renderClients() {
    if (!state.clients.length) {
      $('clientCards').innerHTML = '<div class="empty">No clients yet. Add them under Team &amp; clients.</div>';
      return;
    }
    const g = G();
    const now = new Date();
    const wk7 = Date.now() - 7 * 86400000;
    const badge = (tr) => (tr === 'Commercial' ? 'Com' : tr === 'Technical' ? 'Tech' : 'Ops');

    $('clientCards').innerHTML =
      (clientQuiet
        ? `<div style="grid-column:1/-1;display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:var(--chip);border-left:4px solid var(--act);border-radius:10px;padding:10px 14px">
            <span>Showing <b>clients with no activity for 7+ days</b></span>
            <button type="button" class="ghost" id="quietClear" style="min-height:36px">Show all clients</button>
          </div>`
        : '') +
      state.clients
        .filter((c) => (!g.c || c.id === g.c) && (!clientQuiet || lastAct(c) < wk7))
        .map((c) => {
          const op = state.tasks.filter((t) => t.clientId === c.id && t.status !== 'Done');
          const cm = state.meetings.filter((m) => m.clientId === c.id && !m.cancelled);
          const next = cm.filter((m) => mStart(m) >= now).sort((a, b) => mStart(a) - mStart(b))[0];
          const recent = [...op].sort((a, b) => isOver(b) - isOver(a) || (b.created || 0) - (a.created || 0)).slice(0, 3);
          const la = lastAct(c);
          return `<div class="cc" data-c="${esc(c.id)}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <h3>${esc(c.name)}</h3>
              <button type="button" class="tm-inline-btn" data-client-meet="${esc(c.id)}">+ Teams call</button>
            </div>
            <small>Ops: ${esc(pName(c.ownerId))} · Sales: ${esc(pName(c.salesId))}<br>Last activity ${la ? esc(new Date(la).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })) : 'none yet'}${next ? ' · next meeting ' + esc(fmtDate(mDay(next))) : ''}</small>
            <div class="nums">
              <button type="button" data-cg="ops"><b>${op.filter((t) => !t.track || t.track === 'Operations').length}</b>ops</button>
              <button type="button" class="cm" data-cg="com"><b>${op.filter((t) => t.track === 'Commercial').length}</b>commercial</button>
              <button type="button" class="tc" data-cg="tech"><b>${op.filter((t) => t.track === 'Technical').length}</b>tech</button>
              <button type="button" class="od" data-cg="over"><b>${op.filter(isOver).length}</b>overdue</button>
              <button type="button" class="mt" data-cg="meet"><b>${cm.filter((m) => mStart(m) >= new Date(wk7) && mStart(m) <= now).length}</b>meets 7d</button>
            </div>
            <div class="latest">
              ${recent.length
                ? recent.map((t) => `<button type="button" class="ct" data-task="${esc(t.id)}"><span class="tag ${esc(t.track || 'Operations')}">${badge(t.track)}</span> ${esc(t.title)}${t.due ? ` <span class="${isOver(t) ? 'late' : 'mut'}">· ${esc(fmtDate(t.due))}</span>` : ''}<small>${esc(pName(t.ownerId))}</small></button>`).join('') + (op.length > 3 ? `<button type="button" class="ct more" data-cg="all">See all ${op.length} open tasks →</button>` : '')
                : '<span class="mut">No open tasks</span>'}
            </div>
          </div>`;
        })
        .join('');
  }

  // ---------------- TAB: ALL TASKS ----------------
  function goTasks(label, listFn) {
    drill = { label, listFn };
    $('fSearch').value = '';
    showTab('tasks');
    renderTaskTable();
    window.scrollTo(0, 0);
  }

  function renderTaskTable() {
    const q = ($('fSearch')?.value || '').toLowerCase();
    const pr = { High: 0, Medium: 1, Low: 2 };
    const base = drill ? drill.listFn() : ftasks(false);
    $('drillBar').hidden = !drill;
    if (drill) {
      $('drillLabel').textContent = drill.label;
      $('drillCount').textContent = base.length + ' task' + (base.length === 1 ? '' : 's');
    }
    const list = base
      .filter((t) => !q || (t.title + ' ' + (t.source?.subject || '') + ' ' + cName(t.clientId, t.accountName)).toLowerCase().includes(q))
      .sort((a, b) => isOver(b) - isOver(a) || ((a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : 0) || (pr[a.priority] ?? 1) - (pr[b.priority] ?? 1));

    if (!list.length) {
      $('taskTable').innerHTML = '<div class="empty">No tasks match these filters.</div>';
      return;
    }

    $('taskTable').innerHTML = `<div class="scroll"><table>
      <thead><tr><th>Task</th><th>Client</th><th>Type</th><th>Owner</th><th>Status</th><th>Due</th><th>Actions</th></tr></thead>
      <tbody>
        ${list
          .map(
            (t) => `<tr data-id="${esc(t.id)}"${t.source?.subject ? ' class="hasmail"' : ''}>
              <td>
                ${t.progress != null ? `<span class="tag" style="background:${progColor(t.progress)};color:#fff;margin-right:4px">${t.progress}%</span>` : ''}
                ${t.priority === 'High' ? '<span class="tag High">High</span> ' : ''}
                ${esc(t.title)}
                ${t.status === 'Done' && t.closeNote ? `<div class="src closed">✓ Closed${t.closedBy ? ' by ' + esc(t.closedBy) : ''}: ${esc(t.closeNote)}</div>` : ''}
                ${t.manual ? `<div class="src">Added by ${esc(teamNameByEmail(t.by))}${t.note ? ': ' + esc(t.note) : ''}</div>` : ''}
                ${t.source?.subject ? `<div class="src">${esc(t.source.from || 'Email')}: “${esc(t.source.subject)}”${t.source.eid ? ` · <a href="#" data-eid="${esc(t.source.eid)}">View email</a>` : ''} · ${copyBtn(t.source.subject)}</div>` : ''}
              </td>
              <td>${esc(cName(t.clientId, t.accountName))}</td>
              <td><select data-f="track">${opts(state.constants.TASK_TRACKS.map((s) => ({ v: s, l: s })), t.track || 'Operations')}</select></td>
              <td><select data-f="ownerId">${personOpts(t.ownerId, 'Unassigned')}</select></td>
              <td><select data-f="status">${opts(state.constants.TASK_STATUSES.map((s) => ({ v: s, l: s })), t.status)}</select></td>
              <td class="${isOver(t) ? 'late' : ''}" style="white-space:nowrap">${t.due ? esc(fmtDate(t.due)) : '<span class="mut">—</span>'}</td>
              <td style="white-space:nowrap">
                <button type="button" class="tm-inline-btn" data-up-task="${esc(t.id)}" style="color:var(--teal);border-color:var(--teal)">+ Update</button>
                <button type="button" class="tm-inline-btn" data-meet-task="${esc(t.id)}" style="margin-left:4px">📅 Teams</button>
                <button type="button" class="x" data-del style="margin-left:4px">Delete</button>
              </td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table></div>`;
  }

  async function handleStatusChange(taskId, selectEl) {
    const task = state.tasks.find((x) => x.id === taskId);
    const nextStatus = selectEl.value;
    const prevStatus = task?.status || 'Open';
    if (nextStatus === 'Done' && prevStatus !== 'Done' && task?.track !== 'Technical') {
      const note = await Modals.askClose(task, cName(task.clientId, task.accountName));
      if (!note) {
        selectEl.value = prevStatus;
        return;
      }
      await api(`/api/tasks/${encodeURIComponent(taskId)}`, {
        method: 'PATCH',
        body: { status: 'Done', pinned: true, closeNote: note }
      });
    } else {
      await api(`/api/tasks/${encodeURIComponent(taskId)}`, {
        method: 'PATCH',
        body: { status: nextStatus, pinned: true }
      });
    }
    toast('✓ Task status updated.');
    await refreshState();
  }

  // ---------------- TAB: MEETINGS ----------------
  function renderMeetings() {
    const sel = $('mDay').value || today();
    const L = [...days(7), ...[1, 2, 3, 4, 5, 6, 7].map((i) => ymd(i))];
    $('mDay').innerHTML = L.map(
      (d) => `<option value="${d}"${d === sel ? ' selected' : ''}>${d === today() ? 'Today' : esc(new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }))}</option>`
    ).join('');
    const ms = fmeet().filter((m) => mDay(m) === sel).sort((a, b) => mStart(a) - mStart(b));
    const per = state.team
      .map((p) => ({
        p,
        c: ms.filter((m) => m.clientId && mPeople(m).some((x) => x.id === p.id)).length,
        i: ms.filter((m) => !m.clientId && mPeople(m).some((x) => x.id === p.id)).length
      }))
      .filter((r) => r.c + r.i)
      .sort((a, b) => b.c + b.i - (a.c + a.i));
    const max = Math.max(1, ...per.map((r) => r.c + r.i));

    $('meetPeople').innerHTML = per.length
      ? per
          .map(
            (r) => `<div style="display:grid;grid-template-columns:9em minmax(0,1fr) 2em;gap:10px;align-items:center;margin:8px 0;font-size:14px">
              <span>${esc(r.p.name)}</span>
              <span style="display:flex;height:14px;border-radius:4px;overflow:hidden;background:var(--chip)">
                <i style="width:${(r.c / max) * 100}%;background:var(--blu)"></i>
                <i style="width:${(r.i / max) * 100}%;background:var(--org)"></i>
              </span>
              <b>${r.c + r.i}</b>
            </div>`
          )
          .join('') + '<div class="legend" style="justify-content:start"><span style="--c:var(--blu)">Client</span><span style="--c:var(--org)">Internal</span></div>'
      : '<div class="empty">No team members in meetings on this day.</div>';

    $('meetListTitle').textContent = `Meetings · ${ms.length}`;
    $('meetList').innerHTML = ms.length ? ms.map(meetItem).join('') : '<div class="empty">No meetings on this day.</div>';
  }

  // ---------------- TAB: SETUP (TEAM & CLIENTS) ----------------
  function renderSetup() {
    $('cOwner').innerHTML = personOpts($('cOwner').value, 'Operations owner');
    $('cSales').innerHTML = personOpts($('cSales').value, 'Sales owner');

    $('clientList').innerHTML =
      state.clients
        .map((c) => {
          const p = c.pods || [], d = c.domains || [];
          return `<div class="li" data-id="${esc(c.id)}">
            <div>
              <b>${esc(c.name)}</b>
              <small>${p.length ? 'Pod: ' + esc(p.join(', ')) : ''}${p.length && d.length ? ' · ' : ''}${d.length ? esc(d.join(', ')) : ''}<br>Ops: ${esc(pName(c.ownerId))} · Sales: ${esc(pName(c.salesId))}</small>
            </div>
            <div class="acts">
              <button type="button" class="ghost" data-editc>Edit</button>
              <button type="button" class="ghost" data-delc>Remove</button>
            </div>
          </div>`;
        })
        .join('') || '<p class="mut">No clients yet.</p>';

    const isAdmin = state.permissions.isAdmin;
    const kids = (id) => state.team.filter((m) => (m.reportsTo || '') === id && m.id !== id);
    const roots = state.team.filter((m) => !m.reportsTo || !person(m.reportsTo));
    const seen = new Set();

    const rowHtml = (m, depth) => {
      const n = state.clients.filter((c) => c.ownerId === m.id || c.salesId === m.id).length;
      return `<div class="li" data-id="${esc(m.id)}" style="padding-left:${depth * 22}px">
        <div>
          <b>${depth ? '↳ ' : ''}${esc(m.name)}
            ${m.isAdmin ? ' <span class="tag" style="background:#464eb8;color:#fff">Admin</span>' : ''}
            ${m.hasAopAccess && !m.isAdmin ? ' <span class="tag" style="background:var(--act);color:#fff">AOP</span>' : ''}
            ${m.fullAccess ? ' <span class="tag" style="background:var(--grn);color:#fff">All emails</span>' : ''}
          </b>
          <small>${esc([m.role, m.dept, m.email].filter(Boolean).join(' · '))}${n ? ` · ${n} client${n === 1 ? '' : 's'}` : ''}</small>
        </div>
        ${isAdmin ? `
          <div class="acts">
            <label class="mut" style="display:flex;gap:5px;align-items:center">Reports to
              <select data-rep style="width:auto;min-height:34px;font-size:12.5px">
                ${personOpts(m.reportsTo || '', 'No one (top)').replace(`value="${esc(m.id)}"`, `value="${esc(m.id)}" disabled`)}
              </select>
            </label>
            <label class="mut" style="display:flex;gap:5px;align-items:center"><input type="checkbox" data-full ${m.fullAccess ? 'checked' : ''} ${m.isPrimaryAdmin ? 'disabled' : ''} style="width:16px;min-height:16px">All emails</label>
            <label class="mut" style="display:flex;gap:5px;align-items:center;color:var(--pur);font-weight:600"><input type="checkbox" data-aop ${m.hasAopAccess ? 'checked' : ''} ${m.isPrimaryAdmin || m.isAdmin ? 'disabled' : ''} style="width:16px;min-height:16px">AOP</label>
            ${!m.isPrimaryAdmin ? '<button type="button" class="ghost" data-delm>Remove</button>' : ''}
          </div>` : ''}
      </div>`;
    };

    const walk = (m, d) => {
      if (seen.has(m.id)) return '';
      seen.add(m.id);
      return rowHtml(m, d) + kids(m.id).map((k) => walk(k, d + 1)).join('');
    };

    $('memberList').innerHTML =
      `<p class="mut">Reporting hierarchy controls who sees restricted direct emails. Primary Admins: Saurabh Jasuja &amp; Nilay Kumar.</p>` +
      roots.map((r) => walk(r, 0)).join('') +
      state.team.filter((m) => !seen.has(m.id)).map((m) => walk(m, 0)).join('');
  }

  // ---------------- SYNC (MANUAL = EVERYTHING, AUTO = EVERY 1 MIN) ----------------
  let syncing = false;
  let activeSyncPromise = null;

  function hasOpenModal() {
    return [...document.querySelectorAll('.ext-dlg')].some((d) => !d.hidden);
  }

  async function runSync(silent = false) {
    if (syncing) {
      if (silent) return;
      // Never drop a user's manual Sync click if a background auto-sync was running — wait for it, then run manual sync!
      if (activeSyncPromise) {
        try { await activeSyncPromise; } catch {}
      }
      if (syncing) return;
    }
    if (!state.m365.connected) {
      if (!silent) Modals.openM365Modal(state, refreshState, () => runSync(false));
      return;
    }
    syncing = true;
    $('syncTop').disabled = true;
    if ($('syncBtn')) $('syncBtn').disabled = true;
    if (!silent) {
      $('status').textContent = 'Syncing live OneDrive Excel + Outlook Mail & Calendar…';
      if ($('syncLog')) $('syncLog').textContent = 'Syncing live OneDrive Excel + Outlook Mail & Calendar…';
    }
    const work = (async () => {
      try {
        const res = await api('/api/m365/sync', { method: 'POST' });
        const r = res.result;
        const excelPart = r.excelSynced ? `Excel (${r.excelSheets} sheets) + ` : '';
        const summary = `Synced ${excelPart}${r.emailsRead} email(s), ${r.tasksCreated} task(s), ${r.meetingsCount} meeting(s).`;
        $('status').textContent = summary;
        if ($('syncLog')) $('syncLog').textContent = summary;
        if (!silent) toast('✓ ' + summary);
        if (!hasOpenModal()) await refreshState();
      } catch (err) {
        if (!silent) {
          $('status').textContent = err.message;
          if ($('syncLog')) $('syncLog').textContent = err.message;
          toast(err.message, true);
          if (err.code === 'needs_reauth' || err.code === 'server_not_connected') {
            Modals.openM365Modal(state, refreshState, () => runSync(false));
          }
        }
      } finally {
        syncing = false;
        activeSyncPromise = null;
        $('syncTop').disabled = false;
        if ($('syncBtn')) $('syncBtn').disabled = false;
      }
    })();
    activeSyncPromise = work;
    return work;
  }

  let lastAutoExcelAt = 0;

  async function runExcelAutoSync(manualTrigger = false) {
    if (syncing) {
      if (!manualTrigger) return;
      if (activeSyncPromise) {
        try { await activeSyncPromise; } catch {}
      }
      if (syncing) return;
    }
    if (!manualTrigger && (hasOpenModal() || document.hidden)) return;
    if (!state.m365.connected || !state.meta.oneDrivePath) {
      if (manualTrigger) toast('Link a OneDrive Excel file first from the Excel button.', true);
      return;
    }
    syncing = true;
    lastAutoExcelAt = Date.now();
    if (manualTrigger) $('status').textContent = 'Syncing live OneDrive Excel…';
    const work = (async () => {
      try {
        await api('/api/excel/sync-onedrive', {
          method: 'POST',
          body: {
            pathOrUrl: state.meta.oneDrivePath,
            ownerEmail: state.meta.oneDriveOwner || state.user.email,
            mode: 'smart'
          }
        });
        await refreshState();
        const tStr = new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
        $('sideSync').textContent = 'Excel synced ' + tStr;
        $('status').textContent = `Excel synced (${tStr})`;
        if (manualTrigger) toast('✓ Dashboard updated from live OneDrive Excel.');
      } catch (err) {
        console.warn('[Auto-sync 1m]', err.message);
        if (manualTrigger) toast(err.message, true);
      } finally {
        syncing = false;
        activeSyncPromise = null;
      }
    })();
    activeSyncPromise = work;
    return work;
  }

  // ---------------- RENDER ALL ----------------
  function renderAll() {
    fillGlobalSelects();
    updateM365TopButton();
    renderExecutiveStrip();
    renderEodKpis();
    drawEodCharts();
    renderDayWise();
    renderOverallTechSection();
    renderPeople();
    renderDonut();
    renderTodayMeet();
    if (state.permissions.hasAopAccess) renderAopView();
    renderBdBody();
    renderTechBody();
    renderMe();
    renderMailList();
    renderClients();
    renderTaskTable();
    renderMeetings();
    renderSetup();
  }

  // ---------------- WIRE STATIC LISTENERS ONCE ----------------
  $('sideNav').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-t]');
    if (!b) return;
    if (b.dataset.t === 'clients') clientQuiet = false;
    if (b.dataset.t === 'tasks') drill = null;
    showTab(b.dataset.t);
  });

  ['gClient', 'gOwner', 'gDept', 'gTrack', 'gStatus', 'gRange'].forEach((id) => {
    $(id)?.addEventListener('change', renderAll);
  });

  // Theme toggle (Light is default; toggle switches smoothly between Light and Dark)
  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = t;
    localStorage.setItem('tbu_theme', t);
    const label = t === 'dark' ? '☀️ Light' : '🌙 Dark';
    if ($('themeToggleTop')) $('themeToggleTop').textContent = label;
    if ($('themeToggle')) $('themeToggle').textContent = label;
  }
  applyTheme(localStorage.getItem('tbu_theme') === 'dark' ? 'dark' : 'light');
  const toggleTheme = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  $('themeToggle')?.addEventListener('click', toggleTheme);
  $('themeToggleTop')?.addEventListener('click', toggleTheme);

  // Sign out
  $('signOut')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  });

  // Top bar actions
  $('tbuAdminTopBtn')?.addEventListener('click', () => Modals.openAccessControlModal(state, refreshState));
  $('setupAdminAccessBtn')?.addEventListener('click', () => Modals.openAccessControlModal(state, refreshState));
  $('globalAddTaskBtn')?.addEventListener('click', () =>
    Modals.openQuickTaskModal(state, {
      clientId: $('gClient').value,
      track: currentTab === 'tech' ? 'Technical' : currentTab === 'bd' ? 'Commercial' : 'Operations'
    }, refreshState)
  );
  $('tasksTabAddBtn')?.addEventListener('click', () =>
    Modals.openQuickTaskModal(state, { clientId: $('gClient').value }, refreshState)
  );
  $('teamsScheduleTopBtn')?.addEventListener('click', () =>
    Modals.openTeamsScheduler(state, { clientId: $('gClient').value }, refreshState)
  );
  $('meetTabTeamsBtn')?.addEventListener('click', () =>
    Modals.openTeamsScheduler(state, { date: $('mDay').value || today(), clientId: $('gClient').value }, refreshState)
  );
  $('excelWorkbookBtn')?.addEventListener('click', () => Modals.openExcelModal(state, refreshState));
  $('m365ConnectTopBtn')?.addEventListener('click', () => Modals.openM365Modal(state, refreshState, runSync));
  $('intakeLinkM365Btn')?.addEventListener('click', () => Modals.openM365Modal(state, refreshState, runSync));
  $('syncTop')?.addEventListener('click', () => runSync(false));
  $('syncBtn')?.addEventListener('click', () => runSync(false));

  // Auto-sync switch (ON by default — syncs OneDrive Excel every 1 min + whenever you return to this tab!)
  let autoOn = localStorage.getItem('autoSync') !== '0';
  $('autoSw').checked = autoOn;
  $('sideAuto').textContent = autoOn ? 'Auto-sync on · every 1 min' : 'Auto-sync is off';
  $('autoSw').addEventListener('change', () => {
    autoOn = $('autoSw').checked;
    localStorage.setItem('autoSync', autoOn ? '1' : '0');
    $('sideAuto').textContent = autoOn ? 'Auto-sync on · every 1 min' : 'Auto-sync is off';
    if (autoOn && state.m365.connected) runExcelAutoSync(false);
  });
  setInterval(() => {
    if (autoOn && state.m365.connected) runExcelAutoSync(false);
  }, 60 * 1000);

  // Instant refresh when switching back from OneDrive Excel Online (throttled to 6s)
  const syncOnReturn = () => {
    if (!autoOn || !state.m365.connected || document.hidden) return;
    if (Date.now() - lastAutoExcelAt < 6000) return;
    runExcelAutoSync(false);
  };
  document.addEventListener('visibilitychange', syncOnReturn);
  window.addEventListener('focus', syncOnReturn);

  // Pull latest OneDrive Excel right after page load so a refresh always shows the newest sheet
  if (autoOn && state.m365.connected && state.meta.oneDrivePath) {
    setTimeout(() => runExcelAutoSync(false), 600);
  }

  // Copy subject button (scoped ONLY to .copy-subj-btn — no collision with Updates history!)
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('.copy-subj-btn');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(b.dataset.copy || '');
      b.textContent = 'Copied ✓';
    } catch {
      b.textContent = 'Copy blocked';
    }
    setTimeout(() => {
      b.textContent = 'Copy subject';
    }, 1500);
  });

  // View email links anywhere
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-eid]');
    if (!a) return;
    e.preventDefault();
    if (state.emails.some((x) => x.id === a.dataset.eid)) {
      showTab('mail');
      openMail(a.dataset.eid);
    } else {
      toast('Source email not found in visible inbox.', true);
    }
  });

  // KPI drill-downs
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.kpi-go');
    if (!b) return;
    const k = b.dataset.go;
    const g = G();
    const since = Date.now() - g.r * 86400000;
    const O = () => ftasks(true).filter((t) => t.status !== 'Done');
    const p = person(meId) || state.user;
    const em = p.email.toLowerCase();
    const wk = Date.now() - 7 * 86400000;
    const M = () => state.tasks.filter((t) => t.ownerId === p.id);
    const MO = () => M().filter((t) => t.status !== 'Done');

    if (k === 'kTech') { showTab('tech'); return; }
    if (k === 'kMC' || k === 'kMI' || k === 'meMC' || k === 'meMI') { $('mDay').value = today(); renderMeetings(); showTab('meet'); return; }
    if (k === 'kQuiet') { clientQuiet = true; renderClients(); showTab('clients'); return; }

    const map = {
      kOps: ['Open Operations tasks', () => O().filter((t) => !t.track || t.track === 'Operations')],
      kCom: ['Open Commercial tasks', () => O().filter((t) => t.track === 'Commercial')],
      kOver: ['Overdue tasks', () => O().filter(isOver)],
      kDue: ['Tasks due today', () => O().filter(isToday)],
      kDone: [`Tasks closed (last ${g.r} days)`, () => ftasks(true).filter((t) => t.status === 'Done' && (t.doneAt || 0) >= since)],
      kNew: [`New tasks (last ${g.r} days)`, () => ftasks(true).filter((t) => (t.created || 0) >= since)],
      kWait: ['Tasks waiting on client', () => O().filter((t) => t.status === 'Waiting on client')],
      meOps: ['My open Operations tasks', () => MO().filter((t) => (!t.track || t.track === 'Operations') && t.kind !== 'followup')],
      meCom: ['My open Commercial tasks', () => MO().filter((t) => t.track === 'Commercial')],
      meTech: ['My open Technical tasks', () => MO().filter((t) => t.track === 'Technical')],
      meOver: ['My overdue tasks', () => MO().filter(isOver)],
      meDue: ['My tasks due today', () => MO().filter(isToday)],
      meDel: ['Waiting on my team', () => state.tasks.filter((t) => t.by === em && t.ownerId !== p.id && t.status !== 'Done')],
      meWait: ['My tasks waiting on client', () => MO().filter((t) => t.status === 'Waiting on client')],
      meFol: ['My follow-ups', () => MO().filter((t) => t.kind === 'followup')],
      meNew: ['Tasks from my mail (7d)', () => state.tasks.filter((t) => t.direct && (t.created || 0) >= wk && (t.ownerId === p.id || t.by === em))],
      meDone: ['Tasks I closed (7d)', () => M().filter((t) => t.status === 'Done' && (t.doneAt || 0) >= wk)]
    };
    if (map[k]) goTasks(map[k][0], map[k][1]);
  });

  // Day-wise click drill-down
  $('dayWise')?.addEventListener('click', (e) => {
    const b = e.target.closest('.dw');
    if (!b) return;
    const d = b.dataset.d, k = b.dataset.k;
    const on = () => ftasks(true).filter((t) => t.created && ymd(new Date(t.created)) === d);
    const map = {
      all: [`Tasks created ${fmtDate(d)}`, on],
      ops: [`Operations tasks created ${fmtDate(d)}`, () => on().filter((t) => !t.track || t.track === 'Operations')],
      com: [`Commercial tasks created ${fmtDate(d)}`, () => on().filter((t) => t.track === 'Commercial')],
      tech: [`Technical tasks created ${fmtDate(d)}`, () => on().filter((t) => t.track === 'Technical')],
      open: [`Tasks from ${fmtDate(d)} still open`, () => on().filter((t) => t.status !== 'Done')],
      over: [`Tasks from ${fmtDate(d)} overdue`, () => on().filter(isOver)],
      closed: [`Tasks closed ${fmtDate(d)}`, () => ftasks(true).filter((t) => t.doneAt && ymd(new Date(t.doneAt)) === d)]
    };
    if (map[k]) goTasks(map[k][0], map[k][1]);
  });

  // People expand & copy EOD
  $('people')?.addEventListener('click', (e) => {
    const b = e.target.closest('.person > button');
    if (!b) return;
    const id = b.parentElement.dataset.p;
    if (openPeople.has(id)) openPeople.delete(id);
    else openPeople.add(id);
    renderPeople();
  });

  $('copyEod')?.addEventListener('click', async () => {
    const rows = peopleRows().filter((r) => r.ts.length);
    const txt =
      `Telecom BU Pending Tasks — ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}\n\n` +
      rows
        .map(
          (r) =>
            `${r.m.name} (${r.ts.length} open${r.o ? ', ' + r.o + ' overdue' : ''})\n` +
            r.ts.map((t) => `  - [${t.track}] ${cName(t.clientId, t.accountName)}: ${t.title}${t.due ? ' — due ' + fmtDate(t.due) : ''}`).join('\n')
        )
        .join('\n\n');
    try {
      await navigator.clipboard.writeText(txt);
      $('copyMsg').textContent = 'Copied to clipboard.';
    } catch {
      $('copyMsg').textContent = 'Copy blocked by browser.';
    }
  });

  // Donut drill-down
  $('donut')?.addEventListener('click', (e) => {
    const el = e.target.closest('[data-dc]');
    if (!el) return;
    const k = el.dataset.dc;
    const open = () => ftasks(true).filter((t) => t.status !== 'Done');
    if (k === '__o') {
      const shown = new Set([...$('donut').querySelectorAll('.dlg')].map((x) => x.dataset.dc));
      goTasks('Open tasks: other clients', () => open().filter((t) => !shown.has(t.clientId || '')));
    } else {
      goTasks(`${k ? cName(k) : 'Internal'}: open tasks`, () => open().filter((t) => (t.clientId || '') === k));
    }
  });

  // BD Pipeline static toolbar listeners (keeps search focus!)
  $('bdModeSeg')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-bd-mode]');
    if (!b) return;
    bdMode = b.dataset.bdMode;
    $('bdModeSeg').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderBdBody();
  });
  $('bdSegSel')?.addEventListener('change', (e) => { bdSegFilter = e.target.value; renderBdBody(); });
  $('bdBillSel')?.addEventListener('change', (e) => { bdBillFilter = e.target.value; renderBdBody(); });
  $('bdSearchInp')?.addEventListener('input', (e) => { bdSearch = e.target.value; renderBdBody(); });
  $('bdClearStage')?.addEventListener('click', () => { bdStageFilter = ''; renderBdBody(); });
  $('bdSheetBtn')?.addEventListener('click', () => Modals.openSheetModal(state, 'bd', refreshState));
  $('bdAddBtn')?.addEventListener('click', () => { $('bdAddDrawer').hidden = !$('bdAddDrawer').hidden; });
  $('nbCancel')?.addEventListener('click', () => { $('bdAddDrawer').hidden = true; });
  $('nbSave')?.addEventListener('click', async () => {
    const name = ($('nbName').value || '').trim();
    if (!name) return;
    await api('/api/bd', {
      method: 'POST',
      body: {
        name,
        segment: $('nbSeg').value,
        stage: $('nbStage').value,
        billing: $('nbBill').value,
        potential: +$('nbPot').value || 200,
        goLive: $('nbLive').value || 'Q2 2027',
        nextStep: $('nbNext').value || 'Initial discovery'
      }
    });
    $('nbName').value = '';
    $('bdAddDrawer').hidden = true;
    toast('✓ Prospect added to BD Pipeline.');
    await refreshState();
  });

  // Technical Tasks static toolbar listeners (keeps search focus!)
  $('tcStageSel')?.addEventListener('change', (e) => { techStageFilter = e.target.value; renderTechBody(); });
  $('tcStatSel')?.addEventListener('change', (e) => { techStatusFilter = e.target.value; renderTechBody(); });
  $('tcOwnSel')?.addEventListener('change', (e) => { techOwnerFilter = e.target.value; renderTechBody(); });
  $('tcSearchInp')?.addEventListener('input', (e) => { techSearch = e.target.value; renderTechBody(); });
  $('tcNewBtn')?.addEventListener('click', () =>
    Modals.openQuickTaskModal(state, { track: 'Technical', priority: 'High' }, refreshState)
  );

  // My Tasks & Task Maker
  $('meSel')?.addEventListener('change', () => { meId = $('meSel').value; renderMe(); });
  $('folDays')?.addEventListener('change', () => { followDays = +$('folDays').value; localStorage.setItem('followDays', String(followDays)); });
  $('v-me')?.addEventListener('change', (e) => {
    const s = e.target.closest('select[data-st]');
    if (s) handleStatusChange(s.closest('li').dataset.id, s);
  });
  $('tkReset')?.addEventListener('click', () => {
    ['tkText', 'tkTitle', 'tkNote', 'tkDue'].forEach((i) => { $(i).value = ''; });
    $('tkTrack').value = 'Operations';
    $('tkPri').value = 'Medium';
    $('tkClient').value = '';
    $('tkOwner').value = meId;
    $('tkMsg').textContent = '';
  });
  $('tkFill')?.addEventListener('click', async () => {
    const text = ($('tkText').value || '').trim();
    if (!text) { $('tkMsg').textContent = 'Type a task note first.'; return; }
    $('tkFill').disabled = true;
    $('tkMsg').textContent = 'Parsing note…';
    try {
      const res = await api('/api/tasks/parse-note', { method: 'POST', body: { text } });
      const p = res.parsed;
      $('tkTitle').value = p.title || text;
      if (p.ownerId) $('tkOwner').value = p.ownerId;
      if (p.clientId) $('tkClient').value = p.clientId;
      if (p.due) $('tkDue').value = p.due;
      if (p.track) $('tkTrack').value = p.track;
      if (p.priority) $('tkPri').value = p.priority;
      if (p.note) $('tkNote').value = p.note;
      $('tkMsg').textContent = 'Review fields, then click Add task.';
    } catch (err) {
      $('tkMsg').textContent = err.message;
    } finally {
      $('tkFill').disabled = false;
    }
  });
  $('tkAdd')?.addEventListener('click', async () => {
    const title = ($('tkTitle').value || $('tkText').value || '').trim();
    if (!title) { $('tkMsg').textContent = 'Give the task a title.'; return; }
    await api('/api/tasks', {
      method: 'POST',
      body: {
        title,
        ownerId: $('tkOwner').value || meId,
        clientId: $('tkClient').value,
        due: $('tkDue').value,
        track: $('tkTrack').value,
        priority: $('tkPri').value,
        note: $('tkNote').value,
        manual: true,
        direct: true
      }
    });
    $('tkReset').click();
    toast('✓ Task added.');
    await refreshState();
  });

  // Emails listeners
  $('mailSeg')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    mailMode = b.dataset.m;
    $('mailSeg').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderMailList();
  });
  $('mailSearch')?.addEventListener('input', renderMailList);
  $('mailList')?.addEventListener('click', (e) => {
    const b = e.target.closest('.mi');
    if (b) openMail(b.dataset.e);
  });
  $('mailView')?.addEventListener('click', async (e) => {
    if (e.target.id === 'shareBtn') {
      const em = state.emails.find((x) => x.id === curMailId);
      if (!em) return;
      const sw = new Set(em.sharedWith || []);
      $('sharePanel').hidden = false;
      $('sharePanel').innerHTML = `
        <p class="mut" style="margin:0 0 6px">Share this email inside the tracker:</p>
        <label class="shr"><input type="checkbox" value="*" ${sw.has('*') ? 'checked' : ''}> <b>Everyone on the team</b></label>
        <div class="shgrid">${state.team.map((m) => `<label class="shr"><input type="checkbox" value="${esc(m.id)}" ${sw.has(m.id) ? 'checked' : ''}> ${esc(m.name)}</label>`).join('')}</div>
        <div class="row"><button type="button" id="shareSave">Save</button><button type="button" class="ghost" id="shareCancel">Cancel</button></div>`;
    }
    if (e.target.id === 'shareCancel') $('sharePanel').hidden = true;
    if (e.target.id === 'shareSave') {
      const ids = [...$('sharePanel').querySelectorAll('input:checked')].map((i) => i.value);
      await api(`/api/emails/${encodeURIComponent(curMailId)}/share`, { method: 'PATCH', body: { sharedWith: ids } });
      toast('✓ Email sharing updated.');
      await refreshState();
      openMail(curMailId);
    }
  });
  $('mailView')?.addEventListener('change', (e) => {
    const s = e.target.closest('select[data-st]');
    if (s) handleStatusChange(s.closest('li').dataset.id, s);
  });

  // Clients click drill-downs
  $('clientCards')?.addEventListener('click', (e) => {
    if (e.target.id === 'quietClear') { clientQuiet = false; renderClients(); return; }
    const meetBtn = e.target.closest('[data-client-meet]');
    if (meetBtn) { e.stopPropagation(); Modals.openTeamsScheduler(state, { clientId: meetBtn.dataset.clientMeet }, refreshState); return; }
    const card = e.target.closest('.cc');
    if (!card) return;
    const c = state.clients.find((x) => x.id === card.dataset.c);
    if (!c) return;
    const op = () => state.tasks.filter((t) => t.clientId === c.id && t.status !== 'Done');
    const tb = e.target.closest('[data-task]');
    if (tb) {
      goTasks(`${c.name}: open tasks`, op);
      return;
    }
    const g = e.target.closest('[data-cg]')?.dataset.cg;
    if (g === 'meet') { $('gClient').value = c.id; renderAll(); showTab('meet'); return; }
    if (g === 'ops') { goTasks(`${c.name}: Operations tasks`, () => op().filter((t) => !t.track || t.track === 'Operations')); return; }
    if (g === 'com') { goTasks(`${c.name}: Commercial tasks`, () => op().filter((t) => t.track === 'Commercial')); return; }
    if (g === 'tech') { goTasks(`${c.name}: Technical tasks`, () => op().filter((t) => t.track === 'Technical')); return; }
    if (g === 'over') { goTasks(`${c.name}: Overdue tasks`, () => op().filter(isOver)); return; }
    goTasks(`${c.name}: open tasks`, op);
  });

  // All Tasks listeners + hover preview
  $('fSearch')?.addEventListener('input', renderTaskTable);
  $('drillClear')?.addEventListener('click', () => { drill = null; renderTaskTable(); });
  $('taskTable')?.addEventListener('change', async (e) => {
    const s = e.target.closest('select[data-f]');
    if (!s) return;
    const id = s.closest('tr').dataset.id;
    if (s.dataset.f === 'status') {
      await handleStatusChange(id, s);
      return;
    }
    await api(`/api/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: { [s.dataset.f]: s.value } });
    await refreshState();
  });
  $('taskTable')?.addEventListener('click', async (e) => {
    const up = e.target.closest('[data-up-task]');
    if (up) {
      const t = state.tasks.find((x) => x.id === up.dataset.upTask);
      if (t) Modals.openProgressUpdateModal(state, t, refreshState);
      return;
    }
    const mt = e.target.closest('[data-meet-task]');
    if (mt) {
      const t = state.tasks.find((x) => x.id === mt.dataset.meetTask);
      if (t) {
        Modals.openTeamsScheduler(state, {
          subject: `${cName(t.clientId, t.accountName)}: ${t.title.slice(0, 70)}`,
          clientId: t.clientId,
          teamEmails: [state.user.email, person(t.ownerId)?.email].filter(Boolean)
        }, refreshState);
      }
      return;
    }
    if (e.target.closest('[data-del]')) {
      const id = e.target.closest('tr').dataset.id;
      await api(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast('Task deleted.');
      await refreshState();
    }
  });

  // Hover preview of source email in All Tasks
  const pop = $('mailPop');
  let popFor = null, popTimer = 0;
  function placePop(x, y) {
    const w = Math.min(520, innerWidth - 24), hh = pop.offsetHeight || 280;
    let l = x + 18, t = y + 14;
    if (l + w > innerWidth - 12) l = Math.max(12, x - w - 18);
    if (t + hh > innerHeight - 12) t = Math.max(12, innerHeight - hh - 12);
    pop.style.left = l + 'px';
    pop.style.top = t + 'px';
  }
  $('taskTable')?.addEventListener('mouseover', (e) => {
    const tr = e.target.closest('tr.hasmail');
    if (!tr || tr === popFor || e.target.closest('select,button')) return;
    popFor = tr;
    clearTimeout(popTimer);
    const x = e.clientX, y = e.clientY;
    popTimer = setTimeout(async () => {
      const t = state.tasks.find((z) => z.id === tr.dataset.id);
      if (!t?.source?.eid) return;
      const em = state.emails.find((z) => z.id === t.source.eid);
      pop.innerHTML = `<b>${esc(em?.subject || t.source.subject)}</b><small>${esc(em?.from || t.source.from)}</small><div class="pb"></div>`;
      const pb = pop.querySelector('.pb');
      pb.textContent = bodyCache.get(t.source.eid) || em?.preview || 'Loading…';
      pop.hidden = false;
      placePop(x, y);
      if (em && !bodyCache.has(em.id)) {
        const full = await fetchEmailBody(em.id);
        if (popFor === tr) { pb.textContent = full; placePop(x, y); }
      }
    }, 300);
  });
  $('taskTable')?.addEventListener('mouseleave', () => { clearTimeout(popTimer); popFor = null; pop.hidden = true; });

  // Meetings day picker
  $('mDay')?.addEventListener('change', renderMeetings);

  // Sync & Add (Paste Email intake)
  function renderIntakePreview(summary, matched, guess) {
    const cO = state.clients.map((c) => ({ v: c.id, l: c.name }));
    const head =
      (summary ? `<p style="margin:0 0 6px">${esc(summary)}</p>` : '') +
      (matched ? `<div class="ok">✓ ${esc(matched.name)} (matched by ${esc(matched.why)})</div>` : `<div class="mut">No client matched${guess ? ' for “' + esc(guess) + '”' : ''}. Pick one below.</div>`);
    if (!pendingIntake.length) {
      $('preview').innerHTML = head + '<p class="mut">No action items found.</p>';
      return;
    }
    $('preview').innerHTML =
      head +
      pendingIntake
        .map(
          (t, i) => `<div class="pt" data-i="${i}">
            <input data-k="title" value="${esc(t.title)}" placeholder="Task title">
            <div class="r">
              <select data-k="clientId">${opts(cO, t.clientId, 'Client')}</select>
              <select data-k="track">${opts(state.constants.TASK_TRACKS.map((s) => ({ v: s, l: s })), t.track)}</select>
              <select data-k="ownerId">${personOpts(t.ownerId, 'Owner')}</select>
            </div>
            <div class="r">
              <input data-k="due" type="date" value="${esc(t.due)}">
              <select data-k="status">${opts(state.constants.TASK_STATUSES.map((s) => ({ v: s, l: s })), t.status)}</select>
              <button type="button" class="ghost" data-drop>Skip</button>
            </div>
          </div>`
        )
        .join('') +
      `<div class="row"><button type="button" id="saveAll">Add ${pendingIntake.length} task${pendingIntake.length === 1 ? '' : 's'}</button></div>`;
  }

  $('extract')?.addEventListener('click', async () => {
    const text = ($('mail').value || '').trim();
    if (!text) { $('exMsg').textContent = 'Paste an email first.'; return; }
    $('extract').disabled = true;
    $('exMsg').textContent = 'Extracting tasks…';
    try {
      const res = await api('/api/tasks/extract-email', { method: 'POST', body: { text } });
      intakeSource = res.result.source;
      pendingIntake = res.result.tasks || [];
      $('exMsg').textContent = '';
      renderIntakePreview(res.result.summary, res.result.matchedClient, res.result.clientGuess);
    } catch (err) {
      $('exMsg').textContent = err.message;
    } finally {
      $('extract').disabled = false;
    }
  });
  $('manual')?.addEventListener('click', () => {
    intakeSource = null;
    pendingIntake = [{ title: '', clientId: '', track: 'Operations', ownerId: state.user.id, priority: 'Medium', due: ymd(2), status: 'Open' }];
    renderIntakePreview('', null, '');
  });
  $('preview')?.addEventListener('input', (e) => {
    const el = e.target.closest('[data-k]');
    if (!el) return;
    const idx = +el.closest('.pt').dataset.i;
    pendingIntake[idx][el.dataset.k] = el.value;
  });
  $('preview')?.addEventListener('click', async (e) => {
    if (e.target.closest('[data-drop]')) {
      pendingIntake.splice(+e.target.closest('.pt').dataset.i, 1);
      renderIntakePreview('', null, '');
      return;
    }
    if (e.target.id === 'saveAll') {
      const ok = pendingIntake.filter((t) => t.title.trim());
      if (!ok.length) return;
      await api('/api/tasks/bulk', { method: 'POST', body: { tasks: ok, source: intakeSource } });
      pendingIntake = [];
      $('mail').value = '';
      $('preview').innerHTML = `<span class="ok">✓ Added ${ok.length} task${ok.length === 1 ? '' : 's'}.</span>`;
      toast(`✓ Added ${ok.length} task(s).`);
      await refreshState();
    }
  });

  // Setup: Clients & Team
  function endEditClient() {
    editingClientId = null;
    $('clientForm').reset();
    $('cSubmit').textContent = 'Add client';
    $('cCancel').hidden = true;
  }
  $('cCancel')?.addEventListener('click', endEditClient);
  $('clientForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: $('cName').value,
      domains: $('cDomains').value,
      pods: $('cPods').value,
      ownerId: $('cOwner').value,
      salesId: $('cSales').value
    };
    if (editingClientId) {
      await api(`/api/clients/${encodeURIComponent(editingClientId)}`, { method: 'PATCH', body: payload });
      toast('✓ Client updated.');
    } else {
      await api('/api/clients', { method: 'POST', body: payload });
      toast('✓ Client added.');
    }
    endEditClient();
    await refreshState();
  });
  $('clientList')?.addEventListener('click', async (e) => {
    const id = e.target.closest('.li')?.dataset.id;
    if (!id) return;
    if (e.target.closest('[data-delc]')) {
      await api(`/api/clients/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast('Client removed.');
      await refreshState();
    }
    if (e.target.closest('[data-editc]')) {
      const c = state.clients.find((x) => x.id === id);
      if (!c) return;
      editingClientId = id;
      $('cName').value = c.name;
      $('cDomains').value = (c.domains || []).join(', ');
      $('cPods').value = (c.pods || []).join(', ');
      $('cOwner').value = c.ownerId || '';
      $('cSales').value = c.salesId || '';
      $('cSubmit').textContent = 'Save changes';
      $('cCancel').hidden = false;
      $('cName').focus();
    }
  });
  $('bulkBtn')?.addEventListener('click', async () => {
    const res = await api('/api/clients/bulk', { method: 'POST', body: { text: $('bulk').value } });
    $('bulkMsg').textContent = `Imported ${res.count} client(s).` + (res.missing.length ? ` Unknown emails: ${res.missing.join(', ')}` : '');
    if (res.count) $('bulk').value = '';
    await refreshState();
  });
  $('discBtn')?.addEventListener('click', async () => {
    if (!state.m365.connected) {
      Modals.openM365Modal(state, refreshState, runSync);
      return;
    }
    $('discBtn').disabled = true;
    $('discMsg').textContent = 'Scanning last 30 days of Outlook mail…';
    try {
      const res = await api('/api/m365/discover-clients', { method: 'POST' });
      const sugg = res.suggestions || [];
      $('discMsg').textContent = sugg.length ? `Found ${sugg.length} new client domain(s).` : 'No new untracked client domains found.';
      $('disc').innerHTML = sugg.length
        ? sugg.map((s) => `<div class="li"><div><b>${esc(s.name)}</b><small>${esc(s.domains.join(', '))} · ${s.count} emails</small></div><button type="button" class="ghost" data-add-sugg="${esc(s.name)}" data-dom="${esc(s.domains.join(','))}" data-pod="${esc(s.pods.join(','))}">+ Add</button></div>`).join('')
        : '';
    } catch (err) {
      $('discMsg').textContent = err.message;
    } finally {
      $('discBtn').disabled = false;
    }
  });
  $('disc')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-add-sugg]');
    if (!btn) return;
    await api('/api/clients', {
      method: 'POST',
      body: { name: btn.dataset.addSugg, domains: btn.dataset.dom, pods: btn.dataset.pod }
    });
    btn.closest('.li').remove();
    toast('✓ Client added.');
    await refreshState();
  });

  $('memberForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/team', {
        method: 'POST',
        body: {
          name: $('mName').value,
          email: $('mEmail').value,
          role: $('mRole').value,
          dept: $('mDept').value
        }
      });
      e.target.reset();
      toast('✓ Team member added.');
      await refreshState();
    } catch (err) {
      toast(err.message, true);
    }
  });
  $('memberList')?.addEventListener('change', async (e) => {
    const id = e.target.closest('.li')?.dataset.id;
    if (!id) return;
    try {
      if (e.target.matches('[data-rep]')) {
        await api(`/api/team/${encodeURIComponent(id)}`, { method: 'PATCH', body: { reportsTo: e.target.value } });
      } else if (e.target.matches('[data-full]')) {
        await api(`/api/team/${encodeURIComponent(id)}`, { method: 'PATCH', body: { fullAccess: e.target.checked } });
      } else if (e.target.matches('[data-aop]')) {
        await api(`/api/team/${encodeURIComponent(id)}`, { method: 'PATCH', body: { hasAopAccess: e.target.checked } });
      }
      await refreshState();
    } catch (err) {
      toast(err.message, true);
      renderSetup();
    }
  });
  $('memberList')?.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-delm]')) return;
    const id = e.target.closest('.li')?.dataset.id;
    try {
      await api(`/api/team/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast('Team member removed.');
      await refreshState();
    } catch (err) {
      toast(err.message, true);
    }
  });

  // Resize redraw for responsive SVG charts
  window.addEventListener('resize', () => {
    if (currentTab === 'eod') drawEodCharts();
    if (currentTab === 'aop') renderAopView();
    if (currentTab === 'bd') renderBdBody();
  });

  // Initial render
  renderAll();
  const params = new URLSearchParams(window.location.search);
  if (params.get('m365') === 'connected') {
    history.replaceState(null, '', '/');
    toast('✓ Microsoft 365 connected via OAuth!');
    setTimeout(runSync, 400);
  }
})();
