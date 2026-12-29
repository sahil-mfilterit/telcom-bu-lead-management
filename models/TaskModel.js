'use strict';

const crypto = require('node:crypto');
const excelStore = require('../config/excelStore');
const {
  TASK_TRACKS,
  TASK_STATUSES,
  TASK_PRIORITIES,
  TECH_STAGES
} = require('../config/constants');
const UserModel = require('./UserModel');
const ClientModel = require('./ClientModel');

function mapUpdate(row) {
  if (!row || !row.taskId || !row.text) return null;
  return {
    id: String(row.id || 'upd-' + crypto.randomUUID().slice(0, 8)),
    taskId: String(row.taskId),
    by: String(row.by || 'Team Member'),
    byEmail: String(row.byEmail || '').toLowerCase(),
    text: String(row.text),
    progress: excelStore.toNum(row.progress, 0),
    status: String(row.status || ''),
    stage: String(row.stage || ''),
    at: excelStore.toNum(row.at, Date.now())
  };
}

function mapTask(row, updates = [], idx = 0) {
  if (!row || !String(row.title || '').trim()) return null;
  const track = TASK_TRACKS.includes(row.track) ? row.track : 'Operations';
  const status = TASK_STATUSES.includes(row.status) ? row.status : 'Open';
  const priority = TASK_PRIORITIES.includes(row.priority) ? row.priority : 'Medium';

  const source =
    row.sourceSubject || row.sourceFrom || row.sourceEid
      ? {
          from: String(row.sourceFrom || ''),
          subject: String(row.sourceSubject || ''),
          date: String(row.sourceDate || ''),
          link: String(row.sourceLink || ''),
          eid: String(row.sourceEid || '')
        }
      : null;

  const auto =
    row.autoState || row.autoWhy
      ? {
          state: String(row.autoState || ''),
          why: String(row.autoWhy || ''),
          at: excelStore.toNum(row.autoAt, 0)
        }
      : null;

  const hasProg = row.progress !== '' && row.progress !== null && row.progress !== undefined;
  const id =
    row.id ||
    (track === 'Technical' ? 'tech-' : 'tsk-') +
      crypto.createHash('sha1').update(`${row.title}-${idx}`).digest('hex').slice(0, 8);

  return {
    id: String(id),
    title: String(row.title).trim(),
    clientId: String(row.clientId || ''),
    accountName: String(row.accountName || ''),
    ownerId: String(row.ownerId || ''),
    track,
    priority,
    due: String(row.due || '').slice(0, 10),
    status,
    kind: String(row.kind || ''),
    audience: String(row.audience || ''),
    manual: excelStore.toBool(row.manual),
    direct: excelStore.toBool(row.direct),
    pinned: excelStore.toBool(row.pinned),
    by: String(row.by || '').toLowerCase(),
    note: String(row.note || ''),
    techStage: String(row.techStage || ''),
    env: String(row.env || ''),
    progress: hasProg ? excelStore.toNum(row.progress, 0) : null,
    source,
    auto,
    closeNote: String(row.closeNote || ''),
    closedBy: String(row.closedBy || ''),
    closedAt: excelStore.toNum(row.closedAt, 0),
    doneAt: excelStore.toNum(row.doneAt, 0),
    checkedAt: excelStore.toNum(row.checkedAt, 0),
    dupOf: String(row.dupOf || ''),
    created: excelStore.toNum(row.created, Date.now()),
    updates
  };
}

function serializeTaskRow(t) {
  return {
    id: t.id,
    title: t.title,
    clientId: t.clientId || '',
    accountName: t.accountName || '',
    ownerId: t.ownerId || '',
    track: t.track,
    priority: t.priority,
    due: t.due || '',
    status: t.status,
    kind: t.kind || '',
    audience: t.audience || '',
    manual: Boolean(t.manual),
    direct: Boolean(t.direct),
    pinned: Boolean(t.pinned),
    by: t.by || '',
    note: t.note || '',
    techStage: t.techStage || '',
    env: t.env || '',
    progress: t.progress === null || t.progress === undefined ? '' : t.progress,
    sourceFrom: t.source?.from || '',
    sourceSubject: t.source?.subject || '',
    sourceDate: t.source?.date || '',
    sourceLink: t.source?.link || '',
    sourceEid: t.source?.eid || '',
    autoState: t.auto?.state || '',
    autoWhy: t.auto?.why || '',
    autoAt: t.auto?.at || '',
    closeNote: t.closeNote || '',
    closedBy: t.closedBy || '',
    closedAt: t.closedAt || 0,
    doneAt: t.doneAt || 0,
    checkedAt: t.checkedAt || 0,
    dupOf: t.dupOf || '',
    created: t.created || Date.now()
  };
}

const TaskModel = {
  listAll() {
    const allUpdates = excelStore
      .getSheet('Task_Updates')
      .map(mapUpdate)
      .filter(Boolean)
      .sort((a, b) => b.at - a.at);

    const byTask = new Map();
    for (const u of allUpdates) {
      if (!byTask.has(u.taskId)) byTask.set(u.taskId, []);
      byTask.get(u.taskId).push(u);
    }

    return excelStore
      .getSheet('Tasks')
      .map((r, i) => mapTask(r, byTask.get(String(r.id)) || [], i))
      .filter(Boolean)
      .sort((a, b) => b.created - a.created);
  },

  findById(id) {
    if (!id) return null;
    return this.listAll().find((t) => t.id === String(id)) || null;
  },

  canUserSeeTask(task, user, emailMap, subtreeSet) {
    if (!user) return false;
    if (user.fullAccess || user.isAdmin) return true;
    if (task.track === 'Technical') return true;
    const em = user.email.toLowerCase();
    if (subtreeSet.has(task.ownerId) || String(task.by || '').toLowerCase() === em) {
      return true;
    }
    if (task.source?.eid) {
      const email = emailMap.get(task.source.eid);
      if (email) {
        if (email.scope === 'common') return true;
        if ((email.owners || []).some((id) => subtreeSet.has(id))) return true;
        if ((email.sharedWith || []).includes(user.id) || (email.sharedWith || []).includes('*')) {
          return true;
        }
        return false;
      }
      return Boolean(task.clientId);
    }
    return Boolean(task.clientId) && !task.manual;
  },

  listVisibleForUser(user, emailsAll = []) {
    const all = this.listAll();
    if (!user) return [];
    if (user.fullAccess || user.isAdmin) return all;
    const subtree = UserModel.getSubtreeIds(user.id);
    const emailMap = new Map(emailsAll.map((e) => [e.id, e]));
    return all.filter((t) => this.canUserSeeTask(t, user, emailMap, subtree));
  },

  create(payload, creatorUser) {
    const title = String(payload.title || '').trim().slice(0, 220);
    if (!title) throw new Error('Task title is required.');

    const track = TASK_TRACKS.includes(payload.track) ? payload.track : 'Operations';
    const status = TASK_STATUSES.includes(payload.status) ? payload.status : 'Open';
    const priority = TASK_PRIORITIES.includes(payload.priority) ? payload.priority : 'Medium';
    const due = /^\d{4}-\d{2}-\d{2}$/.test(payload.due || '') ? payload.due : '';

    let clientId = payload.clientId || '';
    let accountName = String(payload.accountName || '').trim();
    if (clientId) {
      const cl = ClientModel.findById(clientId);
      if (cl) accountName = cl.name;
    } else if (accountName && !/^internal$/i.test(accountName)) {
      const cl = ClientModel.ensureByName(accountName, { ownerId: payload.ownerId || '' });
      if (cl) {
        clientId = cl.id;
        accountName = cl.name;
      }
    }

    const isTech = track === 'Technical';
    const techStage = isTech
      ? TECH_STAGES.some((s) => s.id === payload.techStage)
        ? payload.techStage
        : 'Scoping'
      : '';
    const env = isTech ? payload.env || 'Staging' : '';
    const progress =
      isTech || (payload.progress !== undefined && payload.progress !== null && payload.progress !== '')
        ? Math.max(0, Math.min(100, Number(payload.progress ?? (status === 'Done' ? 100 : 20))))
        : null;

    const now = Date.now();
    const id = payload.id || (isTech ? 'tech-' : 'tsk-') + crypto.randomUUID().slice(0, 8);
    const doneAt = status === 'Done' ? payload.doneAt || now : 0;

    const doc = {
      id,
      title,
      clientId,
      accountName,
      ownerId: payload.ownerId || '',
      track,
      priority,
      due,
      status,
      kind: payload.kind || '',
      audience: payload.audience || '',
      manual: Boolean(payload.manual),
      direct: Boolean(payload.direct),
      pinned: Boolean(payload.pinned || isTech),
      by: String(payload.by || creatorUser?.email || '').toLowerCase(),
      note: String(payload.note || '').trim().slice(0, 400),
      techStage,
      env,
      progress,
      source: payload.source || null,
      auto: payload.auto || null,
      closeNote: payload.closeNote || '',
      closedBy: payload.closedBy || '',
      closedAt: status === 'Done' ? payload.closedAt || now : 0,
      doneAt,
      checkedAt: payload.checkedAt || 0,
      dupOf: payload.dupOf || '',
      created: payload.created || now
    };

    const existing = this.listAll().map(serializeTaskRow);
    existing.unshift(serializeTaskRow(doc));
    excelStore.setSheet('Tasks', existing);

    if (isTech) {
      const initialNote =
        String(payload.note || '').trim() ||
        `Created technical task in ${techStage} (${env || 'Staging'}).`;
      this.addUpdate(
        id,
        {
          text: initialNote,
          progress: progress ?? 20,
          status,
          stage: techStage,
          skipTaskSync: true
        },
        creatorUser
      );
    }

    return this.findById(id);
  },

  update(id, patch, actorUser) {
    const all = this.listAll();
    const idx = all.findIndex((t) => t.id === String(id));
    if (idx === -1) return null;
    const cur = all[idx];

    const nextTrack =
      patch.track !== undefined && TASK_TRACKS.includes(patch.track) ? patch.track : cur.track;
    let nextStatus =
      patch.status !== undefined && TASK_STATUSES.includes(patch.status)
        ? patch.status
        : cur.status;
    let nextStage = patch.techStage !== undefined ? patch.techStage : cur.techStage;
    let nextProgress =
      patch.progress !== undefined
        ? patch.progress === null || patch.progress === ''
          ? null
          : Math.max(0, Math.min(100, Number(patch.progress)))
        : cur.progress;

    if (nextTrack === 'Technical') {
      if (!nextStage) nextStage = 'Scoping';
      if (nextProgress === null) nextProgress = nextStatus === 'Done' ? 100 : 20;
      if (patch.status === 'Done') {
        nextProgress = 100;
        nextStage = 'Live in Prod';
      } else if (patch.techStage === 'Live in Prod') {
        nextProgress = 100;
        nextStatus = 'Done';
      } else if (patch.progress === 100) {
        nextStatus = 'Done';
        nextStage = 'Live in Prod';
      } else if (patch.progress !== undefined && patch.progress < 100 && nextStatus === 'Done') {
        nextStatus = 'In progress';
      }
    }

    const now = Date.now();
    const isClosing = nextStatus === 'Done' && cur.status !== 'Done';
    const nextDoneAt = nextStatus === 'Done' ? patch.doneAt || cur.doneAt || now : 0;
    const nextCloseNote =
      patch.closeNote !== undefined ? String(patch.closeNote).slice(0, 500) : cur.closeNote;
    const nextClosedBy =
      patch.closedBy !== undefined
        ? patch.closedBy
        : isClosing
        ? actorUser?.name || cur.closedBy
        : nextStatus === 'Done'
        ? cur.closedBy
        : '';
    const nextClosedAt =
      patch.closedAt !== undefined
        ? patch.closedAt
        : isClosing
        ? now
        : nextStatus === 'Done'
        ? cur.closedAt
        : 0;

    let nextOwnerId = patch.ownerId !== undefined ? patch.ownerId : cur.ownerId;
    if (patch.ownerEmail && patch.ownerId === undefined) {
      const m = UserModel.findByEmail(patch.ownerEmail);
      if (m) nextOwnerId = m.id;
    }

    if (
      patch.track &&
      patch.track !== cur.track &&
      patch.ownerId === undefined &&
      !patch.ownerEmail &&
      cur.clientId
    ) {
      const cl = ClientModel.findById(cur.clientId);
      if (cl) {
        const autoOwner =
          nextTrack === 'Commercial' ? cl.salesId || cl.ownerId : cl.ownerId || cl.salesId;
        if (autoOwner) nextOwnerId = autoOwner;
      }
    }

    all[idx] = {
      ...cur,
      title: patch.title !== undefined ? String(patch.title).trim().slice(0, 220) : cur.title,
      clientId: patch.clientId !== undefined ? patch.clientId : cur.clientId,
      accountName: patch.accountName !== undefined ? patch.accountName : cur.accountName,
      ownerId: nextOwnerId,
      track: nextTrack,
      priority:
        patch.priority !== undefined && TASK_PRIORITIES.includes(patch.priority)
          ? patch.priority
          : cur.priority,
      due: patch.due !== undefined ? patch.due : cur.due,
      status: nextStatus,
      pinned: patch.pinned !== undefined ? Boolean(patch.pinned) : cur.pinned,
      note: patch.note !== undefined ? String(patch.note).slice(0, 400) : cur.note,
      techStage: nextStage,
      env: patch.env !== undefined ? patch.env : cur.env,
      progress: nextProgress,
      auto: patch.auto !== undefined ? patch.auto : cur.auto,
      closeNote: nextCloseNote,
      closedBy: nextClosedBy,
      closedAt: nextClosedAt,
      doneAt: nextDoneAt,
      checkedAt: patch.checkedAt !== undefined ? patch.checkedAt : cur.checkedAt,
      dupOf: patch.dupOf !== undefined ? patch.dupOf : cur.dupOf
    };

    excelStore.setSheet('Tasks', all.map(serializeTaskRow));

    if (nextTrack === 'Technical' && isClosing && nextCloseNote) {
      this.addUpdate(
        id,
        {
          text: nextCloseNote,
          progress: 100,
          status: 'Done',
          stage: 'Live in Prod',
          skipTaskSync: true
        },
        actorUser
      );
    }

    return this.findById(id);
  },

  addUpdate(taskId, { text, progress, status, stage, skipTaskSync = false }, actorUser) {
    const task = this.findById(taskId);
    if (!task) return null;
    const cleanText = String(text || '').trim();
    if (!cleanText) throw new Error('Update note cannot be empty.');

    const nextProgress =
      progress !== undefined && progress !== null && progress !== ''
        ? Math.max(0, Math.min(100, Number(progress)))
        : task.progress ?? 0;
    let nextStatus = status && TASK_STATUSES.includes(status) ? status : task.status;
    let nextStage = stage || task.techStage || '';

    if (nextProgress === 100) {
      nextStatus = 'Done';
      if (task.track === 'Technical') nextStage = 'Live in Prod';
    } else if (nextProgress > 0 && nextStatus === 'Open') {
      nextStatus = 'In progress';
    } else if (nextProgress < 100 && nextStatus === 'Done') {
      nextStatus = 'In progress';
    }

    const updates = excelStore.getSheet('Task_Updates').map(mapUpdate).filter(Boolean);
    updates.unshift({
      id: 'upd-' + crypto.randomUUID().slice(0, 8),
      taskId: String(taskId),
      by: actorUser?.name || 'Team Member',
      byEmail: actorUser?.email || '',
      text: cleanText.slice(0, 600),
      progress: nextProgress,
      status: nextStatus,
      stage: nextStage,
      at: Date.now()
    });
    excelStore.setSheet('Task_Updates', updates);

    if (!skipTaskSync) {
      const noteLine =
        task.track === 'Technical'
          ? `[${nextStage || 'Tech'} · ${nextProgress}%] ${cleanText}`
          : `[${nextProgress}%] ${cleanText}`;
      this.update(
        taskId,
        {
          progress: nextProgress,
          status: nextStatus,
          techStage: nextStage,
          note: noteLine.slice(0, 350),
          closeNote: nextStatus === 'Done' ? cleanText : task.closeNote,
          closedBy: nextStatus === 'Done' ? actorUser?.name || '' : task.closedBy
        },
        actorUser
      );
    }

    return this.findById(taskId);
  },

  delete(id) {
    const all = this.listAll();
    const next = all.filter((t) => t.id !== String(id));
    if (next.length === all.length) return false;
    excelStore.setSheet('Tasks', next.map(serializeTaskRow));
    const updates = excelStore
      .getSheet('Task_Updates')
      .map(mapUpdate)
      .filter((u) => u && u.taskId !== String(id));
    excelStore.setSheet('Task_Updates', updates);
    return true;
  }
};

module.exports = TaskModel;
