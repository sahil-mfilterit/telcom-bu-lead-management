'use strict';

const crypto = require('node:crypto');
const excelStore = require('../config/excelStore');
const UserModel = require('./UserModel');

const seenIds = new Set();

function mapEmail(row, includeBody = false, idx = 0) {
  if (!row || (!row.subject && !row.from && !row.fromAddr)) return null;
  const id =
    row.id ||
    'em-' + crypto.createHash('sha1').update(`${row.subject}-${row.at}-${idx}`).digest('hex').slice(0, 8);
  const obj = {
    id: String(id),
    scope: row.scope || (row.clientId ? 'common' : 'restricted'),
    owners: excelStore.toList(row.owners),
    sharedWith: excelStore.toList(row.sharedWith),
    clientId: String(row.clientId || ''),
    direct: excelStore.toBool(row.direct),
    noise: excelStore.toBool(row.noise),
    needsReply: excelStore.toBool(row.needsReply),
    followup: String(row.followup || ''),
    thread: String(row.thread || ''),
    from: String(row.from || ''),
    fromAddr: String(row.fromAddr || '').toLowerCase(),
    to: excelStore.toList(row.to).map((a) => a.toLowerCase()),
    subject: String(row.subject || ''),
    at: excelStore.toNum(row.at, Date.now()),
    preview: String(row.preview || ''),
    link: String(row.link || ''),
    uri: String(row.uri || ''),
    hasAtt: excelStore.toBool(row.hasAtt),
    tasks: excelStore.toNum(row.tasks, 0)
  };
  if (includeBody) {
    obj.body = String(row.body || '');
  }
  return obj;
}

const EmailModel = {
  listAll(includeBody = false) {
    return excelStore
      .getSheet('Emails')
      .map((r, i) => mapEmail(r, includeBody, i))
      .filter(Boolean)
      .sort((a, b) => b.at - a.at);
  },

  findById(id, includeBody = true) {
    if (!id) return null;
    return this.listAll(includeBody).find((e) => e.id === String(id)) || null;
  },

  canUserSeeEmail(email, user, tasksAll = [], subtreeSet = null) {
    if (!user) return false;
    if (user.fullAccess || user.isAdmin) return true;
    if (email.scope === 'common') return true;
    const set = subtreeSet || UserModel.getSubtreeIds(user.id);
    if ((email.owners || []).some((id) => set.has(id))) return true;
    if ((email.sharedWith || []).includes(user.id) || (email.sharedWith || []).includes('*')) {
      return true;
    }
    return tasksAll.some((t) => t.source?.eid === email.id && set.has(t.ownerId));
  },

  listVisibleForUser(user, tasksAll = []) {
    const all = this.listAll(false);
    if (!user) return [];
    if (user.fullAccess || user.isAdmin) return all;
    const subtree = UserModel.getSubtreeIds(user.id);
    return all.filter((e) => this.canUserSeeEmail(e, user, tasksAll, subtree));
  },

  upsert(doc) {
    const all = this.listAll(true);
    const idx = all.findIndex((e) => e.id === String(doc.id));
    const existing = idx !== -1 ? all[idx] : null;

    const mergedOwners = [
      ...new Set([...(existing?.owners || []), ...(doc.owners || [])].filter(Boolean))
    ];
    const scope =
      doc.scope === 'common' || existing?.scope === 'common' ? 'common' : 'restricted';

    const next = {
      id: String(doc.id),
      scope,
      owners: mergedOwners,
      sharedWith: doc.sharedWith !== undefined ? doc.sharedWith : existing?.sharedWith || [],
      clientId: doc.clientId || '',
      direct: Boolean(doc.direct),
      noise: Boolean(doc.noise),
      needsReply: Boolean(doc.needsReply),
      followup: doc.followup || existing?.followup || '',
      thread: doc.thread || '',
      from: String(doc.from || '').slice(0, 120),
      fromAddr: String(doc.fromAddr || '').toLowerCase().slice(0, 160),
      to: (doc.to || []).slice(0, 12).map((a) => String(a).toLowerCase()),
      subject: String(doc.subject || '').slice(0, 240),
      at: doc.at || Date.now(),
      preview: String(doc.preview || '').slice(0, 500),
      body: String(doc.body || existing?.body || '').slice(0, 30000),
      link: String(doc.link || '').slice(0, 500),
      uri: String(doc.uri || '').slice(0, 600),
      hasAtt: Boolean(doc.hasAtt),
      tasks: doc.tasks || 0
    };

    if (idx !== -1) all[idx] = next;
    else all.unshift(next);

    excelStore.setSheet('Emails', all);
    seenIds.add(next.id);
    return mapEmail(next, false);
  },

  updateSharedWith(id, sharedWith) {
    const all = this.listAll(true);
    const idx = all.findIndex((e) => e.id === String(id));
    if (idx === -1) return null;
    all[idx].sharedWith = [...new Set(sharedWith || [])];
    excelStore.setSheet('Emails', all);
    return mapEmail(all[idx], false);
  },

  updateBody(id, body) {
    const all = this.listAll(true);
    const idx = all.findIndex((e) => e.id === String(id));
    if (idx === -1) return;
    all[idx].body = String(body || '').slice(0, 30000);
    excelStore.setSheet('Emails', all);
  },

  setFollowup(id, taskId) {
    const all = this.listAll(true);
    const idx = all.findIndex((e) => e.id === String(id));
    if (idx === -1) return;
    all[idx].followup = taskId || '';
    excelStore.setSheet('Emails', all);
  },

  isSeen(key) {
    if (seenIds.has(String(key))) return true;
    return this.listAll(false).some((e) => e.id === String(key));
  },

  markSeen(key) {
    seenIds.add(String(key));
  },

  pruneOlderThanDays(days = 90) {
    const cutoff = Date.now() - days * 86400000;
    const all = this.listAll(true);
    const kept = all.filter((e) => (e.at || 0) >= cutoff);
    if (kept.length !== all.length) {
      excelStore.setSheet('Emails', kept);
    }
  },

  clearSynced() {
    seenIds.clear();
    excelStore.setSheet('Emails', []);
  }
};

module.exports = EmailModel;
