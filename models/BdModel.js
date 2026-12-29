'use strict';

const crypto = require('node:crypto');
const excelStore = require('../config/excelStore');
const { BD_STAGES, PARTNER_SEGMENTS } = require('../config/constants');

function resolveStage(raw) {
  const found = BD_STAGES.find(
    (s) => s.id.toLowerCase() === String(raw || '').trim().toLowerCase()
  );
  return found ? found.id : 'Connected';
}

function mapProspect(row, idx = 0) {
  if (!row || !String(row.name || '').trim()) return null;
  const name = String(row.name).trim();
  const id =
    row.id ||
    'bd-' + crypto.createHash('sha1').update(`${name}-${idx}`).digest('hex').slice(0, 8);
  return {
    id: String(id),
    name,
    segment: PARTNER_SEGMENTS.includes(row.segment) ? row.segment : 'Telco',
    stage: resolveStage(row.stage),
    billing: /year/i.test(String(row.billing || '')) ? 'Yearly paid' : 'Monthly paid',
    potential: excelStore.toNum(row.potential, 0),
    ownerEmail: String(row.ownerEmail || '').trim().toLowerCase(),
    contact: String(row.contact || ''),
    goLive: String(row.goLive || ''),
    nextStep: String(row.nextStep || ''),
    created: excelStore.toNum(row.created, Date.now())
  };
}

const BdModel = {
  list() {
    return excelStore
      .getSheet('BD_Pipeline')
      .map((r, i) => mapProspect(r, i))
      .filter(Boolean);
  },

  findById(id) {
    if (!id) return null;
    return this.list().find((p) => p.id === String(id)) || null;
  },

  create(payload, actorUser) {
    const name = String(payload.name || '').trim();
    if (!name) throw new Error('Prospect name is required.');

    const doc = {
      id: payload.id || 'bd-' + crypto.randomUUID().slice(0, 8),
      name,
      segment: PARTNER_SEGMENTS.includes(payload.segment) ? payload.segment : 'Telco',
      stage: resolveStage(payload.stage),
      billing: /year/i.test(String(payload.billing || '')) ? 'Yearly paid' : 'Monthly paid',
      potential: Number(payload.potential) || 0,
      ownerEmail: String(
        payload.ownerEmail || actorUser?.email || 'saurabh.jasuja@mfilterit.com'
      )
        .trim()
        .toLowerCase(),
      contact: String(payload.contact || '').trim(),
      goLive: String(payload.goLive || 'Q2 2027').trim(),
      nextStep: String(payload.nextStep || 'Initial discovery follow-up').trim(),
      created: Date.now()
    };

    const rows = this.list();
    rows.push(doc);
    excelStore.setSheet('BD_Pipeline', rows);
    return doc;
  },

  update(id, patch) {
    const rows = this.list();
    const idx = rows.findIndex((p) => p.id === String(id));
    if (idx === -1) return null;
    const cur = rows[idx];

    rows[idx] = {
      ...cur,
      name: patch.name !== undefined ? String(patch.name).trim() : cur.name,
      segment:
        patch.segment !== undefined && PARTNER_SEGMENTS.includes(patch.segment)
          ? patch.segment
          : cur.segment,
      stage: patch.stage !== undefined ? resolveStage(patch.stage) : cur.stage,
      billing:
        patch.billing !== undefined
          ? /year/i.test(String(patch.billing))
            ? 'Yearly paid'
            : 'Monthly paid'
          : cur.billing,
      potential: patch.potential !== undefined ? Number(patch.potential) || 0 : cur.potential,
      ownerEmail:
        patch.ownerEmail !== undefined ? String(patch.ownerEmail).toLowerCase() : cur.ownerEmail,
      contact: patch.contact !== undefined ? String(patch.contact).trim() : cur.contact,
      goLive: patch.goLive !== undefined ? String(patch.goLive).trim() : cur.goLive,
      nextStep: patch.nextStep !== undefined ? String(patch.nextStep).trim() : cur.nextStep
    };
    excelStore.setSheet('BD_Pipeline', rows);
    return rows[idx];
  },

  delete(id) {
    const rows = this.list();
    const next = rows.filter((p) => p.id !== String(id));
    if (next.length === rows.length) return false;
    excelStore.setSheet('BD_Pipeline', next);
    return true;
  }
};

module.exports = BdModel;
