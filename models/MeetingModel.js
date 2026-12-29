'use strict';

const crypto = require('node:crypto');
const excelStore = require('../config/excelStore');

function mapMeeting(row, idx = 0) {
  if (!row || !String(row.subject || '').trim()) return null;
  const id =
    row.id ||
    'mt-' + crypto.createHash('sha1').update(`${row.subject}-${row.start}-${idx}`).digest('hex').slice(0, 8);
  return {
    id: String(id),
    clientId: String(row.clientId || ''),
    external: excelStore.toBool(row.external),
    subject: String(row.subject).trim(),
    start: String(row.start || ''),
    organizer: String(row.organizer || ''),
    ours: excelStore.toList(row.ours),
    link: String(row.link || ''),
    cancelled: excelStore.toBool(row.cancelled),
    allDay: excelStore.toBool(row.allDay)
  };
}

const MeetingModel = {
  list() {
    return excelStore
      .getSheet('Meetings')
      .map((r, i) => mapMeeting(r, i))
      .filter((m) => m && !m.allDay)
      .sort((a, b) => String(a.start).localeCompare(String(b.start)));
  },

  findById(id) {
    if (!id) return null;
    return this.list().find((m) => m.id === String(id)) || null;
  },

  upsert(payload) {
    const all = excelStore
      .getSheet('Meetings')
      .map((r, i) => mapMeeting(r, i))
      .filter(Boolean);

    const id = String(payload.id || 'mt-' + crypto.randomUUID().slice(0, 8));
    const doc = {
      id,
      clientId: payload.clientId || '',
      external: Boolean(payload.external),
      subject: String(payload.subject || '(No title)').slice(0, 200),
      start: String(payload.start || ''),
      organizer: String(payload.organizer || '').slice(0, 100),
      ours: Array.isArray(payload.ours) ? payload.ours.slice(0, 40) : [],
      link: String(payload.link || '').slice(0, 600),
      cancelled: Boolean(payload.cancelled),
      allDay: Boolean(payload.allDay)
    };

    const idx = all.findIndex((m) => m.id === id);
    if (idx !== -1) all[idx] = doc;
    else all.push(doc);

    excelStore.setSheet('Meetings', all);
    return doc;
  },

  delete(id) {
    const all = this.list();
    const next = all.filter((m) => m.id !== String(id));
    if (next.length === all.length) return false;
    excelStore.setSheet('Meetings', next);
    return true;
  },

  clearAll() {
    excelStore.setSheet('Meetings', []);
  }
};

module.exports = MeetingModel;
