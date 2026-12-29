'use strict';

const crypto = require('node:crypto');
const excelStore = require('../config/excelStore');
const { OWN_DOMAINS } = require('../config/constants');

function splitList(val, keepFullAddress) {
  const arr = Array.isArray(val)
    ? val
    : String(val || '').split(/[,;\s]+/);
  return [
    ...new Set(
      arr
        .map((x) => String(x || '').trim().toLowerCase())
        .filter(Boolean)
        .map((x) => (keepFullAddress ? x : x.replace(/^.*@/, '')))
    )
  ];
}

function mapClient(row, idx) {
  if (!row || !String(row.name || '').trim()) return null;
  const name = String(row.name).trim();
  const id =
    row.id ||
    'cl-' + crypto.createHash('sha1').update(`${name}-${idx}`).digest('hex').slice(0, 8);
  return {
    id: String(id),
    name,
    domains: splitList(row.domains, false),
    pods: splitList(row.pods, true).filter((x) => x.includes('@')),
    ownerId: String(row.ownerId || ''),
    salesId: String(row.salesId || ''),
    lastEmailAt: excelStore.toNum(row.lastEmailAt, 0),
    created: excelStore.toNum(row.created, Date.now())
  };
}

const ClientModel = {
  list() {
    return excelStore
      .getSheet('Clients')
      .map((r, i) => mapClient(r, i))
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  findById(id) {
    if (!id) return null;
    return this.list().find((c) => c.id === String(id)) || null;
  },

  findByName(name) {
    const clean = String(name || '').trim().toLowerCase();
    if (!clean) return null;
    return this.list().find((c) => c.name.toLowerCase() === clean) || null;
  },

  create({ id, name, domains, pods, ownerId, salesId, lastEmailAt }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Client name is required.');

    const rows = this.list();
    const cid = id || 'cl-' + crypto.randomUUID().slice(0, 8);
    const doc = {
      id: cid,
      name: cleanName,
      domains: splitList(domains, false),
      pods: splitList(pods, true).filter((x) => x.includes('@')),
      ownerId: ownerId || '',
      salesId: salesId || '',
      lastEmailAt: excelStore.toNum(lastEmailAt, 0),
      created: Date.now()
    };
    rows.push(doc);
    excelStore.setSheet('Clients', rows);
    return doc;
  },

  update(id, patch) {
    const rows = this.list();
    const idx = rows.findIndex((c) => c.id === String(id));
    if (idx === -1) return null;
    const cur = rows[idx];

    const nextName = patch.name !== undefined ? String(patch.name).trim() : cur.name;
    if (!nextName) throw new Error('Client name is required.');

    rows[idx] = {
      ...cur,
      name: nextName,
      domains: patch.domains !== undefined ? splitList(patch.domains, false) : cur.domains,
      pods:
        patch.pods !== undefined
          ? splitList(patch.pods, true).filter((x) => x.includes('@'))
          : cur.pods,
      ownerId: patch.ownerId !== undefined ? patch.ownerId : cur.ownerId,
      salesId: patch.salesId !== undefined ? patch.salesId : cur.salesId,
      lastEmailAt: patch.lastEmailAt !== undefined ? excelStore.toNum(patch.lastEmailAt, 0) : cur.lastEmailAt
    };
    excelStore.setSheet('Clients', rows);
    return rows[idx];
  },

  delete(id) {
    const rows = this.list();
    const next = rows.filter((c) => c.id !== String(id));
    if (next.length === rows.length) return false;
    excelStore.setSheet('Clients', next);
    return true;
  },

  ensureByName(name, defaults = {}) {
    const cleanName = String(name || '').trim();
    if (!cleanName || /^internal$/i.test(cleanName)) return null;
    const existing = this.findByName(cleanName);
    if (existing) return existing;
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '');
    return this.create({
      name: cleanName,
      domains: defaults.domains || (slug ? [slug + '.com'] : []),
      pods: defaults.pods || (slug ? [slug + '.pod@mfilterit.com'] : []),
      ownerId: defaults.ownerId || '',
      salesId: defaults.salesId || '',
      lastEmailAt: defaults.lastEmailAt || 0
    });
  },

  matchClient(addrs = [], hint = '', fromAddr = '') {
    const clients = this.list();
    const lowAddrs = addrs.map((a) => String(a || '').toLowerCase());

    for (const a of lowAddrs) {
      const c = clients.find((cl) => (cl.pods || []).includes(a));
      if (c) return { client: c, why: 'pod ' + a };
    }
    for (const a of [fromAddr, ...lowAddrs].filter(Boolean)) {
      const d = String(a).toLowerCase().split('@')[1];
      if (!d || OWN_DOMAINS.includes(d)) continue;
      const c = clients.find((cl) =>
        (cl.domains || []).some((x) => d === x || d.endsWith('.' + x))
      );
      if (c) return { client: c, why: 'domain ' + d };
    }
    if (hint) {
      const h = String(hint).toLowerCase().trim();
      const c = clients.find(
        (cl) =>
          cl.name.toLowerCase() === h ||
          h.includes(cl.name.toLowerCase()) ||
          cl.name.toLowerCase().includes(h)
      );
      if (c) return { client: c, why: 'name' };
    }
    return null;
  }
};

module.exports = ClientModel;
