'use strict';

window.TBUModals = (function () {
  const { esc, ymd, relTime, toast, api } = window.TBU;

  function setupBackdropClose(dlgId) {
    const dlg = document.getElementById(dlgId);
    if (!dlg) return;
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.hidden = true;
    });
  }

  ['quickTaskDlg', 'progUpdateDlg', 'teamsMeetDlg', 'm365Dlg', 'sheetLinkDlg', 'aopAccessDlg', 'excelDlg'].forEach(
    setupBackdropClose
  );

  // Close-task modal with required comment
  let closeResolve = null;
  const closeDlg = document.getElementById('closeDlg');
  const closeNote = document.getElementById('closeNote');
  const closeErr = document.getElementById('closeErr');

  function endClose(val) {
    closeDlg.hidden = true;
    const cb = closeResolve;
    closeResolve = null;
    if (cb) cb(val);
  }

  document.getElementById('closeOk')?.addEventListener('click', () => {
    const v = (closeNote.value || '').trim();
    if (v.length < 3) {
      closeErr.textContent = 'Write a short comment on how this task was closed.';
      closeNote.focus();
      return;
    }
    endClose(v);
  });
  document.getElementById('closeCancel')?.addEventListener('click', () => endClose(null));
  closeDlg?.addEventListener('click', (e) => {
    if (e.target === closeDlg) endClose(null);
  });
  closeDlg?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') endClose(null);
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      document.getElementById('closeOk').click();
    }
  });

  function askClose(task, clientName) {
    return new Promise((resolve) => {
      document.getElementById('closeTask').textContent = `${clientName} · ${task?.title || ''}`;
      closeNote.value = '';
      closeErr.textContent = '';
      closeDlg.hidden = false;
      closeResolve = resolve;
      setTimeout(() => closeNote.focus(), 30);
    });
  }

  function nextHalfHourTime() {
    const d = new Date();
    if (d.getMinutes() < 30) d.setMinutes(30, 0, 0);
    else d.setHours(d.getHours() + 1, 0, 0, 0);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function openQuickTaskModal(state, prefill = {}, onSaved) {
    const dlg = document.getElementById('quickTaskDlg');
    const box = document.getElementById('quickTaskContent');
    if (!dlg || !box) return;
    dlg.hidden = false;

    const initTrack = prefill.track || 'Operations';
    const defaultOwnerId = prefill.ownerId
      ? prefill.ownerId
      : prefill.ownerEmail
      ? state.team.find((m) => m.email === prefill.ownerEmail.toLowerCase())?.id || state.user.id
      : state.user.id;
    const techStages = state.constants.TECH_STAGES;

    box.innerHTML = `
      <h2 style="font-size:20px;margin:0 0 3px">Add &amp; Assign Task</h2>
      <small class="mut">Signed in as <b>${esc(state.user.name)}</b> (${esc(state.user.email)})</small>

      <label class="l" style="margin-top:10px">Task description
        <input id="qtTitle" value="${esc(prefill.title || '')}" placeholder="e.g. Deploy DCB header validation webhook for Telco One">
      </label>

      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:6px">
        <label class="l" style="margin:0">Assign to (Team member)
          <select id="qtOwner">
            ${state.team
              .map(
                (m) =>
                  `<option value="${esc(m.id)}"${m.id === defaultOwnerId ? ' selected' : ''}>${esc(m.name)} (${esc(m.dept)})</option>`
              )
              .join('')}
          </select>
        </label>
        <label class="l" style="margin:0">Client / Account
          <select id="qtClient">
            <option value="">Internal / BD Prospect</option>
            ${state.clients
              .map(
                (c) =>
                  `<option value="${esc(c.id)}"${
                    c.id === prefill.clientId ||
                    c.name.toLowerCase() === String(prefill.clientName || '').toLowerCase()
                      ? ' selected'
                      : ''
                  }>${esc(c.name)}</option>`
              )
              .join('')}
          </select>
        </label>
      </div>

      <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:10px">
        <label class="l" style="margin:0">Task type
          <select id="qtTrack">
            <option value="Operations"${initTrack === 'Operations' ? ' selected' : ''}>Operations</option>
            <option value="Commercial"${initTrack === 'Commercial' ? ' selected' : ''}>Commercial</option>
            <option value="Technical"${initTrack === 'Technical' ? ' selected' : ''}>Technical</option>
          </select>
        </label>
        <label class="l" style="margin:0">Status
          <select id="qtStatus">
            <option value="Open">Open</option>
            <option value="In progress"${initTrack === 'Technical' ? ' selected' : ''}>In progress</option>
            <option value="Waiting on client">Waiting on client</option>
          </select>
        </label>
        <label class="l" style="margin:0">Priority
          <select id="qtPri">
            <option value="High"${prefill.priority === 'High' ? ' selected' : ''}>High</option>
            <option value="Medium"${!prefill.priority || prefill.priority === 'Medium' ? ' selected' : ''}>Medium</option>
            <option value="Low"${prefill.priority === 'Low' ? ' selected' : ''}>Low</option>
          </select>
        </label>
        <label class="l" style="margin:0">Due date
          <input id="qtDue" type="date" value="${esc(prefill.due || ymd(2))}">
        </label>
      </div>

      <div id="qtTechRow" style="display:${initTrack === 'Technical' ? 'grid' : 'none'};grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:10px;background:var(--chip);padding:10px 12px;border-radius:10px">
        <label class="l" style="margin:0">Technical Stage
          <select id="qtTechStage">
            ${techStages.map((s) => `<option value="${esc(s.id)}">${esc(s.id)}</option>`).join('')}
          </select>
        </label>
        <label class="l" style="margin:0">Environment
          <select id="qtEnv"><option>Staging</option><option>Production</option></select>
        </label>
        <label class="l" style="margin:0">Initial Progress: <b id="qtProgVal">20%</b>
          <input id="qtProg" type="range" min="0" max="100" step="5" value="20" style="padding:0;min-height:34px">
        </label>
      </div>

      <label class="l" style="margin-top:10px">Progress update / Initial notes
        <input id="qtNote" value="${esc(prefill.note || '')}" placeholder="Initial status update, spec link, or stakeholder context">
      </label>

      <div id="qtMsg" class="err"></div>
      <div class="row" style="justify-content:flex-end">
        <button type="button" class="ghost" id="qtCancel">Cancel</button>
        <button type="button" id="qtSaveBtn" class="btn-accent">Save &amp; Assign Task</button>
      </div>
    `;

    const trackSel = box.querySelector('#qtTrack');
    const techRow = box.querySelector('#qtTechRow');
    trackSel.addEventListener('change', () => {
      techRow.style.display = trackSel.value === 'Technical' ? 'grid' : 'none';
    });
    box.querySelector('#qtProg').addEventListener('input', (e) => {
      box.querySelector('#qtProgVal').textContent = e.target.value + '%';
    });
    box.querySelector('#qtCancel').addEventListener('click', () => {
      dlg.hidden = true;
    });

    box.querySelector('#qtSaveBtn').addEventListener('click', async () => {
      const btn = box.querySelector('#qtSaveBtn');
      const msg = box.querySelector('#qtMsg');
      const title = (box.querySelector('#qtTitle').value || '').trim();
      if (!title) {
        msg.textContent = 'Please enter a task description.';
        return;
      }
      btn.disabled = true;
      msg.textContent = '';
      try {
        const track = trackSel.value;
        await api('/api/tasks', {
          method: 'POST',
          body: {
            title,
            ownerId: box.querySelector('#qtOwner').value,
            clientId: box.querySelector('#qtClient').value,
            accountName: prefill.clientName || '',
            track,
            status: box.querySelector('#qtStatus').value,
            priority: box.querySelector('#qtPri').value,
            due: box.querySelector('#qtDue').value,
            note: box.querySelector('#qtNote').value,
            manual: true,
            direct: true,
            techStage: track === 'Technical' ? box.querySelector('#qtTechStage').value : '',
            env: track === 'Technical' ? box.querySelector('#qtEnv').value : '',
            progress: track === 'Technical' ? +box.querySelector('#qtProg').value : null
          }
        });
        dlg.hidden = true;
        toast(`✓ ${track} task created & saved.`);
        if (onSaved) await onSaved();
      } catch (err) {
        msg.textContent = err.message;
        btn.disabled = false;
      }
    });
  }

  function openProgressUpdateModal(state, task, onSaved) {
    const dlg = document.getElementById('progUpdateDlg');
    const box = document.getElementById('progUpdateContent');
    if (!dlg || !box || !task) return;
    dlg.hidden = false;

    const isTech = task.track === 'Technical';
    const curProg = task.progress ?? (task.status === 'Done' ? 100 : task.status === 'In progress' ? 50 : 15);
    const curStage = task.techStage || 'API & S2S Integration';
    const clientName = state.clients.find((c) => c.id === task.clientId)?.name || task.accountName || 'Internal';

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:start;gap:10px;margin-bottom:10px">
        <div>
          <h2 style="font-size:20px;margin:0 0 3px">Post Progress &amp; Status Update</h2>
          <small class="mut">${esc(clientName)} · <b>${esc(task.title)}</b></small>
        </div>
        <span class="tag" style="background:var(--teal);color:#fff;font-size:12px">${curProg}% complete</span>
      </div>

      <div style="display:grid;grid-template-columns:repeat(${isTech ? 3 : 2},minmax(0,1fr));gap:10px;background:var(--chip);padding:12px;border-radius:12px">
        <label class="l" style="margin:0">Completion: <b id="puProgLbl" style="color:var(--teal)">${curProg}%</b>
          <input id="puProg" type="range" min="0" max="100" step="5" value="${curProg}" style="padding:0;min-height:34px">
        </label>
        ${isTech ? `
          <label class="l" style="margin:0">Technical Stage
            <select id="puStage" style="min-height:38px">
              ${state.constants.TECH_STAGES.map((s) => `<option value="${esc(s.id)}"${s.id === curStage ? ' selected' : ''}>${esc(s.id)}</option>`).join('')}
            </select>
          </label>` : ''}
        <label class="l" style="margin:0">Task Status
          <select id="puStatus" style="min-height:38px">
            ${state.constants.TASK_STATUSES.map((s) => `<option value="${s}"${s === task.status ? ' selected' : ''}>${s}</option>`).join('')}
          </select>
        </label>
      </div>

      <label class="l" style="margin-top:10px">Progress update / Technical note (recorded as ${esc(state.user.name)})
        <textarea id="puText" style="min-height:80px" placeholder="e.g. Completed S2S endpoint validation; moving to 48h shadow traffic QA…"></textarea>
      </label>

      ${(task.updates || []).length ? `
        <div style="margin-top:10px;max-height:150px;overflow-y:auto;background:var(--chip);border-radius:10px;padding:10px 12px">
          <b style="font-size:12.5px;display:block;margin-bottom:6px">Previous updates (${task.updates.length})</b>
          ${task.updates.map((u) => `
            <div style="font-size:12.5px;padding:5px 0;border-bottom:1px solid var(--line)">
              <b>${esc(u.by)}</b> <span class="tag" style="background:var(--teal);color:#fff;font-size:10.5px">${u.progress ?? 0}%</span>
              <span class="mut">· ${esc(u.status || '')} · ${esc(relTime(u.at))}</span>
              <div style="margin-top:2px">${esc(u.text)}</div>
            </div>`).join('')}
        </div>` : ''}

      <div id="puErr" class="err"></div>
      <div class="row" style="justify-content:flex-end">
        <button type="button" class="ghost" id="puCancel">Cancel</button>
        <button type="button" id="puSave" style="background:var(--teal)">Save Progress Update</button>
      </div>
    `;

    const progInp = box.querySelector('#puProg');
    const progLbl = box.querySelector('#puProgLbl');
    const stSel = box.querySelector('#puStatus');
    const stageSel = box.querySelector('#puStage');

    progInp.addEventListener('input', () => {
      const v = +progInp.value;
      progLbl.textContent = v + '%';
      if (v === 100) {
        stSel.value = 'Done';
        if (stageSel) stageSel.value = 'Live in Prod';
      } else if (v > 0 && stSel.value === 'Done') {
        stSel.value = 'In progress';
      }
    });

    box.querySelector('#puCancel').addEventListener('click', () => {
      dlg.hidden = true;
    });

    box.querySelector('#puSave').addEventListener('click', async () => {
      const text = (box.querySelector('#puText').value || '').trim();
      const errEl = box.querySelector('#puErr');
      if (!text) {
        errEl.textContent = 'Write a brief update note on what progressed or changed.';
        return;
      }
      const btn = box.querySelector('#puSave');
      btn.disabled = true;
      try {
        await api(`/api/tasks/${encodeURIComponent(task.id)}/updates`, {
          method: 'POST',
          body: {
            text,
            progress: +progInp.value,
            status: stSel.value,
            stage: stageSel ? stageSel.value : ''
          }
        });
        dlg.hidden = true;
        toast('✓ Progress update saved.');
        if (onSaved) await onSaved();
      } catch (err) {
        errEl.textContent = err.message;
        btn.disabled = false;
      }
    });
  }

  function openTeamsScheduler(state, prefill = {}, onSaved) {
    const dlg = document.getElementById('teamsMeetDlg');
    const box = document.getElementById('teamsMeetContent');
    if (!dlg || !box) return;
    dlg.hidden = false;

    const selClientId = prefill.clientId || '';
    const selClient = state.clients.find((c) => c.id === selClientId);
    const defaultTeamEmails = new Set([state.user.email.toLowerCase()]);
    (prefill.teamEmails || []).forEach((e) => e && defaultTeamEmails.add(e.toLowerCase()));
    if (selClient) {
      const ops = state.team.find((m) => m.id === selClient.ownerId)?.email;
      const sales = state.team.find((m) => m.id === selClient.salesId)?.email;
      if (ops) defaultTeamEmails.add(ops);
      if (sales) defaultTeamEmails.add(sales);
    }

    const defaultSubj =
      prefill.subject ||
      (selClient ? `${selClient.name} × mFilterIt — Telecom BU Sync` : 'mFilterIt Telecom BU — Sync Call');

    box.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
        <span style="width:36px;height:36px;border-radius:10px;background:#464eb8;color:#fff;display:grid;place-items:center;font-weight:700">T</span>
        <div>
          <h2 style="font-size:20px;margin:0">Schedule Microsoft Teams Meeting</h2>
          <small>Organizer: <b>${esc(state.user.email)}</b> · ${
            state.m365.connected
              ? '<span style="color:var(--grn);font-weight:600">Live Graph API (creates join link &amp; sends invites)</span>'
              : '<span>Saves to tracker &amp; opens Microsoft Teams web link</span>'
          }</small>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:10px">
        <label class="l" style="margin:4px 0">Meeting title
          <input id="tmSubj" value="${esc(defaultSubj)}">
        </label>
        <label class="l" style="margin:4px 0">Client
          <select id="tmClient">
            <option value="">Internal / No specific client</option>
            ${state.clients.map((c) => `<option value="${esc(c.id)}"${c.id === selClientId ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </label>
      </div>

      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:6px">
        <label class="l" style="margin:4px 0">Date<input id="tmDate" type="date" value="${esc(prefill.date || ymd(0))}"></label>
        <label class="l" style="margin:4px 0">Start time<input id="tmTime" type="time" value="${esc(prefill.time || nextHalfHourTime())}"></label>
        <label class="l" style="margin:4px 0">Duration
          <select id="tmDur">
            <option value="15">15 min</option>
            <option value="30" selected>30 min</option>
            <option value="45">45 min</option>
            <option value="60">60 min</option>
          </select>
        </label>
      </div>

      <div style="margin-top:10px">
        <span class="mut" style="display:block;margin-bottom:4px">mFilterIt team attendees</span>
        <div id="tmTeamGrid" style="display:flex;flex-wrap:wrap;gap:6px;background:var(--chip);padding:10px;border-radius:10px;max-height:115px;overflow-y:auto">
          ${state.team
            .map(
              (m) => `<label style="display:inline-flex;align-items:center;gap:5px;background:var(--panel);border:1px solid var(--line);border-radius:99px;padding:4px 10px;font-size:13px;cursor:pointer">
                <input type="checkbox" value="${esc(m.email)}" ${defaultTeamEmails.has(m.email) ? 'checked' : ''} style="width:15px;min-height:15px;margin:0">
                <span>${esc(m.name)}</span>
              </label>`
            )
            .join('')}
        </div>
      </div>

      <label class="l" style="margin-top:10px">Client &amp; external attendees (comma-separated emails)
        <input id="tmExt" value="${esc((prefill.externalEmails || []).join(', '))}" placeholder="e.g. khalid@telcoone.com">
      </label>

      <label class="l" style="margin-top:6px">Agenda / Context
        <textarea id="tmAgenda" style="min-height:70px">${esc(prefill.agenda || 'Agenda:\n1. Review pending action items & metrics\n2. Next steps & owners')}</textarea>
      </label>

      <div id="tmResult" style="margin-top:10px;font-size:13px"></div>

      <div class="row" style="justify-content:space-between;margin-top:12px">
        <button type="button" class="ghost" id="tmOpenTeamsWeb" style="border-color:#464eb8;color:#464eb8">Open in Microsoft Teams ↗</button>
        <div style="display:flex;gap:8px">
          <button type="button" class="ghost" id="tmCancel">Cancel</button>
          <button type="button" id="tmCreateBtn" class="btn-teams">${state.m365.connected ? 'Create & Send Invite' : 'Schedule & Save'}</button>
        </div>
      </div>
    `;

    box.querySelector('#tmCancel').addEventListener('click', () => {
      dlg.hidden = true;
    });

    async function submit(openWeb) {
      const subject = (box.querySelector('#tmSubj').value || '').trim();
      const resBox = box.querySelector('#tmResult');
      if (!subject) {
        resBox.innerHTML = `<span style="color:var(--red)">Enter a meeting title.</span>`;
        return;
      }
      const dateStr = box.querySelector('#tmDate').value || ymd(0);
      const timeStr = box.querySelector('#tmTime').value || '15:00';
      const durMin = parseInt(box.querySelector('#tmDur').value || '30', 10);
      const startDate = new Date(`${dateStr}T${timeStr}:00`);
      const endDate = new Date(startDate.getTime() + durMin * 60000);
      const pad = (n) => String(n).padStart(2, '0');
      const fmtLocal = (d) =>
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;

      const teamChecked = [...box.querySelectorAll('#tmTeamGrid input:checked')].map((i) => i.value.toLowerCase());
      const extRaw = (box.querySelector('#tmExt').value || '')
        .split(/[,;\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.includes('@'));
      const attendees = [...new Set([...teamChecked, ...extRaw])];

      const btn = box.querySelector('#tmCreateBtn');
      btn.disabled = true;
      try {
        const res = await api('/api/meetings/teams', {
          method: 'POST',
          body: {
            subject,
            clientId: box.querySelector('#tmClient').value,
            startDateTime: fmtLocal(startDate),
            endDateTime: fmtLocal(endDate),
            startIsoUtc: startDate.toISOString(),
            endIsoUtc: endDate.toISOString(),
            attendees,
            agenda: box.querySelector('#tmAgenda').value,
            openDesktopOnly: openWeb,
            generateTeamsLink: true
          }
        });
        if (openWeb && res.joinUrl) {
          window.open(res.joinUrl, '_blank', 'noopener');
        }
        toast('✓ Teams meeting scheduled & saved.');
        dlg.hidden = true;
        if (onSaved) await onSaved();
      } catch (err) {
        resBox.innerHTML = `<span style="color:var(--red)">${esc(err.message)}</span>`;
      } finally {
        btn.disabled = false;
      }
    }

    box.querySelector('#tmCreateBtn').addEventListener('click', () => submit(false));
    box.querySelector('#tmOpenTeamsWeb').addEventListener('click', () => submit(true));
  }

  function openM365Modal(state, onUpdated, onSyncNow) {
    const dlg = document.getElementById('m365Dlg');
    const box = document.getElementById('m365DlgContent');
    if (!dlg || !box) return;
    dlg.hidden = false;

    const connected = state.m365.connected;
    const activeMail = state.m365.user?.email || state.user.email;
    const redirectUri = state.m365.redirectUri || `${location.origin}/auth/m365/callback`;

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:start;gap:12px;margin-bottom:12px">
        <div>
          <h2 style="font-size:20px;margin:0 0 4px">Microsoft 365 Mailbox &amp; Teams</h2>
          <div class="mut">Account: <b>${esc(activeMail)}</b></div>
        </div>
        <span class="tag" style="padding:5px 12px;font-size:12px;background:${connected ? 'var(--grn)' : 'var(--org)'};color:#fff">
          ${connected ? '● Connected' : '● Not Connected'}
        </span>
      </div>

      ${connected ? `
        <div style="background:color-mix(in srgb,var(--grn) 12%,transparent);border:1px solid var(--grn);border-radius:12px;padding:12px 14px;margin-bottom:12px">
          <b>Live Microsoft 365 Connected: ${esc(activeMail)}</b>
          <div class="mut" style="margin-top:3px">${state.m365.mode === 'app_credentials' ? 'Mode: Entra App Credentials (Mail.Read · Calendars.ReadWrite · Files.Read.All — no Redirect URI required)' : 'Mode: Delegated Graph Token'}</div>
          <div class="row" style="margin-top:8px">
            <button type="button" id="m365SyncNowBtn" style="background:var(--grn)">Sync Live Mailbox Now</button>
            ${state.m365.mode !== 'app_credentials' ? '<button type="button" class="ghost" id="m365DisconnectBtn">Disconnect Token</button>' : ''}
          </div>
        </div>` : ''}

      <div style="display:grid;gap:12px">
        <details style="margin:0" ${connected ? '' : 'open'}>
          <summary>Option A · Manual Microsoft Graph Access Token (Optional override)</summary>
          <ol class="mut" style="margin:6px 0 10px;padding-left:18px;line-height:1.5">
            <li>Open <a href="https://developer.microsoft.com/en-us/graph/graph-explorer" target="_blank" rel="noopener" style="color:var(--pur);font-weight:700">Microsoft Graph Explorer ↗</a> as <b>${esc(activeMail)}</b>.</li>
            <li>Consent to <code>Mail.Read</code>, <code>Calendars.ReadWrite</code> &amp; <code>Files.Read</code>, then copy the <b>Access token</b>.</li>
          </ol>
          <div class="inline-row">
            <input id="m365TokenInput" type="password" placeholder="Paste Microsoft Graph Access Token">
            <button type="button" id="m365SaveTokenBtn" class="btn-accent">Connect &amp; Sync</button>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-top:8px;cursor:pointer">
            <input type="checkbox" id="m365ReplaceDemo" style="width:16px;min-height:16px">
            <span>Clear existing sample emails &amp; meetings before syncing</span>
          </label>
          <div id="m365TokenMsg" class="err"></div>
        </details>

        <details style="margin:0">
          <summary>Option B · Custom Entra Client / Tenant Override</summary>
          <p class="mut" style="margin:8px 0">Redirect URI: <code>${esc(redirectUri)}</code></p>
          <div style="display:grid;grid-template-columns:1.4fr 1fr;gap:8px;margin-top:8px">
            <input id="m365ClientId" placeholder="Application (client) ID (UUID)" value="${esc(state.m365.clientId || '')}">
            <input id="m365TenantId" placeholder="Tenant ID" value="${esc(state.m365.tenantId || 'organizations')}">
          </div>
          <div class="row">
            <button type="button" id="m365OAuthBtn" class="btn-teams">Sign in with Microsoft</button>
          </div>
        </details>

        <details style="margin:0">
          <summary>Option C · Upload .eml Files Exported from Outlook</summary>
          <p class="mut" style="margin:6px 0 8px">Upload one or more <code>.eml</code> files — parsed server-side with full body persistence and automatic task extraction:</p>
          <input id="emlFileInput" type="file" accept=".eml,message/rfc822" multiple style="font-size:13px">
          <div id="emlSyncMsg" style="font-size:13px;margin-top:6px"></div>
        </details>
      </div>

      <div class="row" style="justify-content:flex-end;margin-top:12px">
        <button type="button" class="ghost" id="m365CloseBtn">Close</button>
      </div>
    `;

    box.querySelector('#m365CloseBtn').addEventListener('click', () => {
      dlg.hidden = true;
    });

    box.querySelector('#m365SaveTokenBtn')?.addEventListener('click', async () => {
      const msg = box.querySelector('#m365TokenMsg');
      const btn = box.querySelector('#m365SaveTokenBtn');
      const token = (box.querySelector('#m365TokenInput').value || '').trim();
      if (!token) {
        msg.textContent = 'Paste your Microsoft Graph access token first.';
        return;
      }
      btn.disabled = true;
      msg.style.color = 'var(--mut)';
      msg.textContent = 'Verifying token against Microsoft Graph…';
      try {
        const res = await api('/api/m365/token', {
          method: 'POST',
          body: { access_token: token, replaceDemo: box.querySelector('#m365ReplaceDemo').checked }
        });
        toast(`✓ Connected to ${res.user.email} (${res.inbox.total} emails)`);
        dlg.hidden = true;
        if (onUpdated) await onUpdated();
        if (onSyncNow) await onSyncNow();
      } catch (err) {
        msg.style.color = 'var(--red)';
        msg.textContent = err.message;
        btn.disabled = false;
      }
    });

    box.querySelector('#m365QuickOAuthBtn')?.addEventListener('click', () => {
      window.location.href = '/auth/m365/start';
    });

    box.querySelector('#m365OAuthBtn')?.addEventListener('click', () => {
      const cid = (box.querySelector('#m365ClientId').value || '').trim();
      const tid = (box.querySelector('#m365TenantId').value || 'organizations').trim();
      if (!cid) {
        toast('Enter an Entra Application Client ID first.', true);
        return;
      }
      window.location.href = `/auth/m365/start?client_id=${encodeURIComponent(cid)}&tenant_id=${encodeURIComponent(tid)}`;
    });

    box.querySelector('#m365DisconnectBtn')?.addEventListener('click', async () => {
      await api('/api/m365/disconnect', { method: 'POST' });
      toast('Disconnected Microsoft 365.');
      dlg.hidden = true;
      if (onUpdated) await onUpdated();
    });

    box.querySelector('#m365SyncNowBtn')?.addEventListener('click', async () => {
      dlg.hidden = true;
      if (onSyncNow) await onSyncNow();
    });

    box.querySelector('#emlFileInput')?.addEventListener('change', async (ev) => {
      const files = [...(ev.target.files || [])];
      if (!files.length) return;
      const emlMsg = box.querySelector('#emlSyncMsg');
      emlMsg.style.color = 'var(--mut)';
      emlMsg.textContent = `Uploading & parsing ${files.length} .eml file(s)…`;
      try {
        const fd = new FormData();
        files.forEach((f) => fd.append('files', f));
        const res = await api('/api/emails/upload-eml', { method: 'POST', body: fd });
        emlMsg.style.color = 'var(--grn)';
        emlMsg.textContent = `✓ Imported ${res.imported} email(s) and extracted ${res.tasksMade} task(s).`;
        if (onUpdated) await onUpdated();
      } catch (err) {
        emlMsg.style.color = 'var(--red)';
        emlMsg.textContent = err.message;
      }
    });
  }

  function openSheetModal(state, targetKind, onImported) {
    const dlg = document.getElementById('sheetLinkDlg');
    const box = document.getElementById('sheetLinkContent');
    if (!dlg || !box) return;
    dlg.hidden = false;

    const isAop = targetKind === 'aop';
    box.innerHTML = `
      <h2 style="font-size:20px;margin:0 0 4px">Link Google Sheets / Import CSV (${isAop ? 'AOP & Revenue' : 'BD Pipeline'})</h2>
      <p class="mut" style="margin:0 0 12px">Our Node.js backend fetches published Google Sheets CSV links directly (no browser CORS limits!) or parses pasted rows.</p>

      <label class="l">Published Google Sheet CSV link (File → Share → Publish to web → CSV)
        <input id="shUrl" value="${esc(state.meta.sheetUrl || '')}" placeholder="https://docs.google.com/spreadsheets/d/.../export?format=csv">
      </label>

      <label class="l" style="margin-top:10px">Or paste rows directly (${
        isAop
          ? 'Partner | Segment | Billing | MTD AOP | MTD Actual | YTD AOP | YTD Actual | FY AOP | Potential | YTD Collection'
          : 'Prospect | Segment | Stage | Billing | Potential ($K) | Go-Live | Next Step'
      })
        <textarea id="shCsv" style="min-height:115px" placeholder="${
          isAop
            ? 'Telco 3 | Telco | Yearly paid | 85 | 92 | 765 | 790 | 1020 | 240 | 740'
            : 'Telco 6 | Telco | Commercial stage | Yearly paid | 410 | Mar 2027 | Commercial proposal review'
        }"></textarea>
      </label>

      <div id="shMsg" style="font-size:13px;margin-top:8px;min-height:1.1em"></div>
      <div class="row" style="justify-content:flex-end">
        <button type="button" class="ghost" id="shClose">Close</button>
        <button type="button" id="shImport" class="btn-accent">Import / Sync Data</button>
      </div>
    `;

    box.querySelector('#shClose').addEventListener('click', () => {
      dlg.hidden = true;
    });
    box.querySelector('#shImport').addEventListener('click', async () => {
      const btn = box.querySelector('#shImport');
      const msg = box.querySelector('#shMsg');
      btn.disabled = true;
      msg.style.color = 'var(--mut)';
      msg.textContent = 'Importing rows…';
      try {
        const res = await api(isAop ? '/api/aop/import' : '/api/bd/import', {
          method: 'POST',
          body: {
            url: box.querySelector('#shUrl').value,
            csv: box.querySelector('#shCsv').value
          }
        });
        toast(`✓ Imported ${res.count} ${isAop ? 'AOP account' : 'BD prospect'} row(s).`);
        dlg.hidden = true;
        if (onImported) await onImported();
      } catch (err) {
        msg.style.color = 'var(--red)';
        msg.textContent = err.message;
        btn.disabled = false;
      }
    });
  }

  async function openAccessControlModal(state, onUpdated) {
    if (!state.permissions.isAdmin) return;
    const dlg = document.getElementById('aopAccessDlg');
    const box = document.getElementById('aopAccessContent');
    if (!dlg || !box) return;
    dlg.hidden = false;

    const primary = state.constants.PRIMARY_ADMIN_EMAILS;
    const strictOnly = Boolean(state.meta.strictListOnly);
    const blocked = state.meta.blockedEmails || [];

    box.innerHTML = `
      <h2 style="font-size:20px;margin:0 0 4px">Telecom BU · Admin, Member &amp; Revenue Access</h2>
      <small class="mut">Server-enforced RBAC for <b>@mfilterit.com</b> members. Primary Admins: <b>Saurabh Jasuja</b> &amp; <b>Nilay Kumar</b>.</small>

      <div style="background:var(--chip);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:12px 0">
        <b style="font-size:13.5px;display:block;margin-bottom:8px">+ Authorize Telecom BU Member (@mfilterit.com only)</b>
        <div style="display:grid;grid-template-columns:1.1fr 1.3fr 0.85fr 1fr auto;gap:8px;align-items:center">
          <input id="tbuAddName" placeholder="Full name" style="min-height:38px;font-size:13.5px">
          <input id="tbuAddEmail" type="email" placeholder="name@mfilterit.com" style="min-height:38px;font-size:13.5px">
          <select id="tbuAddDept" style="min-height:38px;font-size:13.5px">
            <option>Operations</option>
            <option>Sales</option>
            <option>Engineering</option>
          </select>
          <select id="tbuAddTier" style="min-height:38px;font-size:13.5px">
            <option value="basic">Basic Access</option>
            <option value="aop">AOP &amp; Revenue</option>
            <option value="admin">Telecom BU Admin</option>
          </select>
          <button type="button" id="tbuAddBtn" style="min-height:38px;padding:0 14px;background:var(--grn);font-size:13px">Add</button>
        </div>
        <div id="tbuAddMsg" class="err"></div>
      </div>

      <div style="display:grid;gap:8px;max-height:270px;overflow-y:auto;margin:10px 0">
        ${state.team
          .map((m) => {
            const isPrimary = primary.includes(m.email);
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;background:var(--chip);border:1px solid ${
                m.isAdmin ? '#464eb8' : m.hasAopAccess ? 'var(--act)' : 'var(--line)'
              };border-radius:10px;padding:10px 14px;flex-wrap:wrap">
                <div>
                  <b>${esc(m.name)}</b> <small class="mut">(${esc(m.email)})</small>
                  <div class="src">${esc(m.role || m.dept)}${isPrimary ? ' · Primary Telecom BU Admin' : ''}</div>
                </div>
                <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                  <span class="tag" style="background:${
                    m.isAdmin ? '#464eb8' : m.hasAopAccess ? 'var(--act)' : 'var(--line)'
                  };color:${m.isAdmin || m.hasAopAccess ? '#fff' : 'var(--mut)'}">
                    ${m.isAdmin ? 'Admin · Full + AOP' : m.hasAopAccess ? 'AOP & Revenue' : 'Basic Access'}
                  </span>
                  <label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px">
                    <input type="checkbox" data-aop-id="${esc(m.id)}" ${m.hasAopAccess ? 'checked' : ''} ${
                      isPrimary || m.isAdmin ? 'disabled' : ''
                    } style="width:16px;min-height:16px">AOP
                  </label>
                  <label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px">
                    <input type="checkbox" data-admin-id="${esc(m.id)}" ${m.isAdmin ? 'checked' : ''} ${
                      isPrimary ? 'disabled' : ''
                    } style="width:16px;min-height:16px">Admin
                  </label>
                  ${!isPrimary ? `<button type="button" class="ghost" data-revoke-id="${esc(m.id)}" style="min-height:28px;padding:0 9px;font-size:12px;color:var(--red);border-color:color-mix(in srgb,var(--red) 40%,transparent)">Revoke</button>` : ''}
                </div>
              </div>`;
          })
          .join('')}
      </div>

      ${blocked.length ? `
        <div style="font-size:12.5px;margin:6px 0;color:var(--mut)">
          Blocked emails: ${blocked.map((em) => `<span class="tag" style="margin-right:4px">${esc(em)} <button type="button" data-unblock="${esc(em)}" style="all:unset;cursor:pointer;color:var(--pur);margin-left:4px">✕</button></span>`).join('')}
        </div>` : ''}

      <div style="background:var(--chip);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-top:10px;display:grid;gap:10px">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer">
          <input type="checkbox" id="tbuStrictToggle" ${strictOnly ? 'checked' : ''} style="width:17px;min-height:17px">
          <span><b>Strict Pre-Listed Emails Only</b> — only @mfilterit.com IDs listed above can sign in.</span>
        </label>
        <div class="inline-row">
          <input id="tbuNewPassInp" type="password" placeholder="Update Telecom BU Access Passcode (min 6 chars)" style="min-height:36px;font-size:13px">
          <button type="button" id="tbuSavePassBtn" class="ghost" style="min-height:36px;font-size:13px;border-color:var(--pur);color:var(--pur)">Update Passcode</button>
        </div>
        <div id="tbuPassMsg" style="font-size:12.5px"></div>
      </div>

      <div class="row" style="justify-content:flex-end;margin-top:12px">
        <button type="button" id="aopAccDoneBtn" class="btn-accent">Done</button>
      </div>
    `;

    const refreshModal = async () => {
      if (onUpdated) await onUpdated();
      openAccessControlModal(window.__APP_STATE__, onUpdated);
    };

    box.querySelector('#tbuAddBtn').addEventListener('click', async () => {
      const msg = box.querySelector('#tbuAddMsg');
      msg.textContent = '';
      const tier = box.querySelector('#tbuAddTier').value;
      try {
        await api('/api/team', {
          method: 'POST',
          body: {
            name: box.querySelector('#tbuAddName').value,
            email: box.querySelector('#tbuAddEmail').value,
            dept: box.querySelector('#tbuAddDept').value,
            isAdmin: tier === 'admin',
            hasAopAccess: tier === 'aop' || tier === 'admin',
            fullAccess: tier === 'admin'
          }
        });
        toast('✓ Telecom BU member authorized.');
        await refreshModal();
      } catch (err) {
        msg.textContent = err.message;
      }
    });

    box.querySelectorAll('[data-aop-id]').forEach((cb) => {
      cb.addEventListener('change', async () => {
        await api(`/api/team/${encodeURIComponent(cb.dataset.aopId)}`, {
          method: 'PATCH',
          body: { hasAopAccess: cb.checked }
        });
        toast('✓ AOP permission updated.');
        await refreshModal();
      });
    });

    box.querySelectorAll('[data-admin-id]').forEach((cb) => {
      cb.addEventListener('change', async () => {
        await api(`/api/team/${encodeURIComponent(cb.dataset.adminId)}`, {
          method: 'PATCH',
          body: { isAdmin: cb.checked }
        });
        toast('✓ Admin permission updated.');
        await refreshModal();
      });
    });

    box.querySelectorAll('[data-revoke-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/team/${encodeURIComponent(btn.dataset.revokeId)}?block=1`, {
          method: 'DELETE'
        });
        toast('✓ Member access revoked.');
        await refreshModal();
      });
    });

    box.querySelectorAll('[data-unblock]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api('/api/auth/config', {
          method: 'PATCH',
          body: { unblockEmail: btn.dataset.unblock }
        });
        toast('✓ Email unblocked.');
        await refreshModal();
      });
    });

    box.querySelector('#tbuStrictToggle').addEventListener('change', async (e) => {
      await api('/api/auth/config', {
        method: 'PATCH',
        body: { strictListOnly: e.target.checked }
      });
      toast('✓ Access policy updated.');
      if (onUpdated) await onUpdated();
    });

    box.querySelector('#tbuSavePassBtn').addEventListener('click', async () => {
      const msg = box.querySelector('#tbuPassMsg');
      try {
        await api('/api/auth/config', {
          method: 'PATCH',
          body: { newPasscode: box.querySelector('#tbuNewPassInp').value }
        });
        box.querySelector('#tbuNewPassInp').value = '';
        msg.style.color = 'var(--grn)';
        msg.textContent = '✓ Telecom BU passcode updated (stored as SHA-256 hash on server).';
      } catch (err) {
        msg.style.color = 'var(--red)';
        msg.textContent = err.message;
      }
    });

    box.querySelector('#aopAccDoneBtn').addEventListener('click', () => {
      dlg.hidden = true;
    });
  }

  function openExcelModal(state, onUpdated) {
    const dlg = document.getElementById('excelDlg');
    const box = document.getElementById('excelDlgContent');
    if (!dlg || !box) return;
    dlg.hidden = false;

    const ex = state.meta.excel || { fileName: 'telecom-bu-data.xlsx', filePath: 'data/telecom-bu-data.xlsx', counts: {} };
    const counts = ex.counts || {};
    const lastMod = ex.lastModified
      ? new Date(ex.lastModified).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
      : 'Just now';

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:start;gap:12px;margin-bottom:12px">
        <div>
          <h2 style="font-size:20px;margin:0 0 4px">Microsoft Excel Workbook (.xlsx)</h2>
          <div class="mut">No database used · Single source of truth: <code>${esc(ex.fileName)}</code> (updated ${esc(lastMod)})</div>
        </div>
        <span class="tag" style="background:var(--grn);color:#fff;padding:5px 10px;font-size:12px">Excel Live</span>
      </div>

      <div style="background:var(--chip);border-radius:12px;padding:12px 14px;margin-bottom:12px">
        <b style="font-size:13px;display:block;margin-bottom:8px">Worksheets inside <code>${esc(ex.filePath)}</code></b>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${Object.entries(counts)
            .map(([k, v]) => `<span class="tag" style="font-size:12px;padding:4px 10px"><b>${esc(k)}</b>: ${v} rows</span>`)
            .join('')}
        </div>
        <div class="row" style="margin-top:10px">
          <a href="/api/excel/download" download="telecom-bu-data.xlsx" style="text-decoration:none">
            <button type="button" style="background:var(--grn)">⬇ Download Excel (.xlsx)</button>
          </a>
          <button type="button" class="ghost" id="exReloadBtn">↻ Reload from Disk</button>
        </div>
        <small class="mut" style="display:block;margin-top:6px">Any manual save to <code>${esc(ex.fileName)}</code> in Microsoft Excel is also auto-reloaded automatically on the next click or page refresh.</small>
      </div>

      <div style="background:var(--chip);border-radius:12px;padding:12px 14px;margin-bottom:12px;border-left:4px solid var(--act)">
        <b style="font-size:14px;display:block;margin-bottom:4px">Upload Manually Filled Microsoft Excel (.xlsx)</b>
        <p class="mut" style="margin:0 0 8px">Fill data in Microsoft Excel (sheets: <code>AOP_Revenue</code>, <code>BD_Pipeline</code>, <code>Tasks</code>, <code>Clients</code>, <code>Team</code>, <code>Meetings</code>, <code>Emails</code>) and upload it here:</p>
        <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center">
          <input id="exUploadFile" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="font-size:13px">
          <select id="exUploadMode" style="width:auto;min-height:40px;font-size:13px">
            <option value="replace">Replace matching sheets</option>
            <option value="merge">Merge non-empty sheets</option>
          </select>
        </div>
        <div class="row">
          <button type="button" id="exUploadBtn" class="btn-accent">⬆ Upload &amp; Load Excel</button>
          <span id="exUploadMsg" style="font-size:13px"></span>
        </div>
      </div>

      <details style="margin:0" open>
        <summary>Sync Directly from Microsoft OneDrive / SharePoint Excel (Live ✓)</summary>
        <p class="mut" style="margin:6px 0 8px">Browse <code>.xlsx</code> files from your OneDrive or your manager's OneDrive (<code>@mfilterit.com</code>), or paste any SharePoint / OneDrive link:</p>
        <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;margin-bottom:8px">
          <input id="exOneDriveOwner" type="email" value="${esc(state.meta.oneDriveOwner || state.user.email)}" placeholder="Owner @mfilterit.com email" style="min-height:38px;font-size:13px">
          <button type="button" class="ghost" id="exBrowseOneDriveBtn" style="min-height:38px;border-color:#464eb8;color:#464eb8">🔍 Browse OneDrive .xlsx</button>
        </div>
        <div id="exOneDriveFiles" style="display:grid;gap:6px;margin-bottom:8px;max-height:170px;overflow-y:auto"></div>
        <div class="inline-row">
          <input id="exOneDrivePath" value="${esc(state.meta.oneDrivePath || '')}" placeholder="Documents/telecom-bu-data.xlsx or https://...sharepoint.com/...">
          <button type="button" id="exOneDriveSyncBtn" class="btn-teams">Sync OneDrive Excel</button>
        </div>
        <div id="exOneDriveMsg" style="font-size:13px;margin-top:6px"></div>
      </details>

      <div class="row" style="justify-content:flex-end;margin-top:12px">
        <button type="button" class="ghost" id="exCloseBtn">Close</button>
      </div>
    `;

    box.querySelector('#exCloseBtn').addEventListener('click', () => {
      dlg.hidden = true;
    });

    box.querySelector('#exReloadBtn').addEventListener('click', async () => {
      await api('/api/excel/reload', { method: 'POST' });
      toast('✓ Reloaded latest Microsoft Excel file from disk.');
      if (onUpdated) await onUpdated();
      openExcelModal(window.__APP_STATE__, onUpdated);
    });

    box.querySelector('#exUploadBtn').addEventListener('click', async () => {
      const fileInp = box.querySelector('#exUploadFile');
      const msg = box.querySelector('#exUploadMsg');
      const f = fileInp.files?.[0];
      if (!f) {
        msg.style.color = 'var(--red)';
        msg.textContent = 'Select an .xlsx file first.';
        return;
      }
      const btn = box.querySelector('#exUploadBtn');
      btn.disabled = true;
      msg.style.color = 'var(--mut)';
      msg.textContent = 'Reading Excel workbook…';
      try {
        const fd = new FormData();
        fd.append('file', f);
        fd.append('mode', box.querySelector('#exUploadMode').value);
        const res = await api('/api/excel/upload', { method: 'POST', body: fd });
        toast(`✓ Loaded ${res.matchedSheets} Excel worksheet(s).`);
        dlg.hidden = true;
        if (onUpdated) await onUpdated();
      } catch (err) {
        msg.style.color = 'var(--red)';
        msg.textContent = err.message;
        btn.disabled = false;
      }
    });

    box.querySelector('#exBrowseOneDriveBtn')?.addEventListener('click', async () => {
      const listEl = box.querySelector('#exOneDriveFiles');
      const msg = box.querySelector('#exOneDriveMsg');
      const ownerEmail = (box.querySelector('#exOneDriveOwner')?.value || state.user.email).trim();
      msg.textContent = '';
      listEl.innerHTML = `<small class="mut">Searching .xlsx files in ${esc(ownerEmail)}'s OneDrive…</small>`;
      try {
        const res = await api(`/api/excel/onedrive-files?ownerEmail=${encodeURIComponent(ownerEmail)}`);
        const files = res.files || [];
        if (!files.length) {
          listEl.innerHTML = '<small class="mut">No .xlsx files found for that account. Try another @mfilterit.com owner or paste a SharePoint sharing URL below.</small>';
          return;
        }
        listEl.innerHTML = files
          .map(
            (f) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:6px 10px;font-size:12.5px">
              <div><b>${esc(f.name)}</b> <span class="tag" style="font-size:10.5px">${esc(f.source)}</span><div class="src">${esc(f.pathOrUrl.slice(0, 75))}</div></div>
              <button type="button" class="tm-inline-btn" data-pick-od="${esc(f.pathOrUrl)}">Select &amp; Sync</button>
            </div>`
          )
          .join('');
        listEl.querySelectorAll('[data-pick-od]').forEach((b) =>
          b.addEventListener('click', () => {
            box.querySelector('#exOneDrivePath').value = b.dataset.pickOd;
            box.querySelector('#exOneDriveSyncBtn').click();
          })
        );
      } catch (err) {
        listEl.innerHTML = '';
        msg.style.color = 'var(--red)';
        msg.textContent = err.message;
      }
    });

    box.querySelector('#exOneDriveSyncBtn')?.addEventListener('click', async () => {
      const msg = box.querySelector('#exOneDriveMsg');
      const btn = box.querySelector('#exOneDriveSyncBtn');
      const pathOrUrl = (box.querySelector('#exOneDrivePath').value || '').trim();
      const ownerEmail = (box.querySelector('#exOneDriveOwner')?.value || state.user.email).trim();
      btn.disabled = true;
      msg.style.color = 'var(--mut)';
      msg.textContent = 'Fetching Excel workbook from Microsoft OneDrive…';
      try {
        const res = await api('/api/excel/sync-onedrive', {
          method: 'POST',
          body: { pathOrUrl, ownerEmail, mode: 'smart' }
        });
        toast(`✓ Synced ${res.matchedSheets} worksheet(s) from OneDrive Excel!`);
        dlg.hidden = true;
        if (onUpdated) await onUpdated();
      } catch (err) {
        msg.style.color = 'var(--red)';
        msg.textContent = err.message;
        btn.disabled = false;
      }
    });
  }

  return {
    askClose,
    openQuickTaskModal,
    openProgressUpdateModal,
    openTeamsScheduler,
    openM365Modal,
    openSheetModal,
    openAccessControlModal,
    openExcelModal
  };
})();
