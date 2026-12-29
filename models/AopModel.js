'use strict';

const crypto = require('node:crypto');
const excelStore = require('../config/excelStore');
const {
  PARTNER_SEGMENTS,
  BILLING_CYCLES,
  COLLECTION_STATUSES
} = require('../config/constants');
const ClientModel = require('./ClientModel');
const UserModel = require('./UserModel');

function mapAccount(row, idx = 0) {
  if (!row || !String(row.name || '').trim()) return null;
  const name = String(row.name).trim();
  const id =
    row.id ||
    'aop-' + crypto.createHash('sha1').update(`${name}-${idx}`).digest('hex').slice(0, 8);
  const revYtd = excelStore.toNum(row.revYtd, 0);
  const hasCol = row.colYtd !== '' && row.colYtd !== null && row.colYtd !== undefined;

  return {
    id: String(id),
    clientId: String(row.clientId || ''),
    name,
    segment: PARTNER_SEGMENTS.includes(row.segment) ? row.segment : 'Telco',
    billing: BILLING_CYCLES.includes(row.billing)
      ? row.billing
      : /year/i.test(String(row.billing || ''))
      ? 'Yearly paid'
      : 'Monthly paid',
    ownerEmail: String(row.ownerEmail || '').trim().toLowerCase(),
    aopMtd: excelStore.toNum(row.aopMtd, 0),
    revMtd: excelStore.toNum(row.revMtd, 0),
    aopYtd: excelStore.toNum(row.aopYtd, 0),
    revYtd,
    colYtd: hasCol ? excelStore.toNum(row.colYtd, 0) : Math.round(revYtd * 0.9),
    colStatus: COLLECTION_STATUSES.includes(row.colStatus)
      ? row.colStatus
      : 'Cleared / Current',
    aopFy: excelStore.toNum(row.aopFy, 0),
    potential: excelStore.toNum(row.potential, 0),
    product: String(row.product || 'Media & Brand Trust'),
    created: excelStore.toNum(row.created, Date.now())
  };
}

const AopModel = {
  list() {
    return excelStore
      .getSheet('AOP_Revenue')
      .map((r, i) => mapAccount(r, i))
      .filter(Boolean);
  },

  findById(id) {
    if (!id) return null;
    return this.list().find((a) => a.id === String(id)) || null;
  },

  findByName(name) {
    const clean = String(name || '').trim().toLowerCase();
    if (!clean) return null;
    return this.list().find((a) => a.name.toLowerCase() === clean) || null;
  },

  create(payload, actorUser) {
    const name = String(payload.name || '').trim();
    if (!name) throw new Error('Partner name is required.');

    const ownerEmail = String(
      payload.ownerEmail || actorUser?.email || 'saurabh.jasuja@mfilterit.com'
    )
      .trim()
      .toLowerCase();
    const ownerMember = UserModel.findByEmail(ownerEmail);

    let clientId = payload.clientId || '';
    if (!clientId) {
      const cl = ClientModel.ensureByName(name, { ownerId: ownerMember?.id || '' });
      if (cl) clientId = cl.id;
    }

    const aopMtd = Number(payload.aopMtd) || 0;
    const revMtd = Number(payload.revMtd) || 0;
    const aopYtd =
      payload.aopYtd !== undefined && payload.aopYtd !== '' ? Number(payload.aopYtd) : aopMtd * 9;
    const revYtd =
      payload.revYtd !== undefined && payload.revYtd !== '' ? Number(payload.revYtd) : revMtd * 9;
    const colYtd =
      payload.colYtd !== undefined && payload.colYtd !== ''
        ? Number(payload.colYtd)
        : Math.round(revYtd * 0.9);
    const aopFy =
      payload.aopFy !== undefined && payload.aopFy !== ''
        ? Number(payload.aopFy)
        : Math.round(aopYtd * (12 / 9));

    const doc = {
      id: payload.id || 'aop-' + crypto.randomUUID().slice(0, 8),
      clientId,
      name,
      segment: PARTNER_SEGMENTS.includes(payload.segment) ? payload.segment : 'Telco',
      billing: /year/i.test(String(payload.billing || '')) ? 'Yearly paid' : 'Monthly paid',
      ownerEmail,
      aopMtd,
      revMtd,
      aopYtd,
      revYtd,
      colYtd,
      colStatus: COLLECTION_STATUSES.includes(payload.colStatus)
        ? payload.colStatus
        : 'Cleared / Current',
      aopFy,
      potential: Number(payload.potential) || 0,
      product: payload.product || 'Media & Brand Trust',
      created: Date.now()
    };

    const rows = this.list();
    rows.push(doc);
    excelStore.setSheet('AOP_Revenue', rows);
    return doc;
  },

  upsertByName(payload, actorUser) {
    const existing = this.findByName(payload.name);
    if (existing) return this.update(existing.id, payload);
    return this.create(payload, actorUser);
  },

  update(id, patch) {
    const rows = this.list();
    const idx = rows.findIndex((a) => a.id === String(id));
    if (idx === -1) return null;
    const cur = rows[idx];

    rows[idx] = {
      ...cur,
      name: patch.name !== undefined ? String(patch.name).trim() : cur.name,
      segment:
        patch.segment !== undefined && PARTNER_SEGMENTS.includes(patch.segment)
          ? patch.segment
          : cur.segment,
      billing:
        patch.billing !== undefined
          ? /year/i.test(String(patch.billing))
            ? 'Yearly paid'
            : 'Monthly paid'
          : cur.billing,
      ownerEmail:
        patch.ownerEmail !== undefined ? String(patch.ownerEmail).toLowerCase() : cur.ownerEmail,
      aopMtd: patch.aopMtd !== undefined ? Number(patch.aopMtd) || 0 : cur.aopMtd,
      revMtd: patch.revMtd !== undefined ? Number(patch.revMtd) || 0 : cur.revMtd,
      aopYtd: patch.aopYtd !== undefined ? Number(patch.aopYtd) || 0 : cur.aopYtd,
      revYtd: patch.revYtd !== undefined ? Number(patch.revYtd) || 0 : cur.revYtd,
      colYtd: patch.colYtd !== undefined ? Number(patch.colYtd) || 0 : cur.colYtd,
      colStatus:
        patch.colStatus !== undefined && COLLECTION_STATUSES.includes(patch.colStatus)
          ? patch.colStatus
          : cur.colStatus,
      aopFy: patch.aopFy !== undefined ? Number(patch.aopFy) || 0 : cur.aopFy,
      potential: patch.potential !== undefined ? Number(patch.potential) || 0 : cur.potential,
      product: patch.product !== undefined ? patch.product : cur.product
    };
    excelStore.setSheet('AOP_Revenue', rows);
    return rows[idx];
  },

  delete(id) {
    const rows = this.list();
    const next = rows.filter((a) => a.id !== String(id));
    if (next.length === rows.length) return false;
    excelStore.setSheet('AOP_Revenue', next);
    return true;
  }
};

module.exports = AopModel;
