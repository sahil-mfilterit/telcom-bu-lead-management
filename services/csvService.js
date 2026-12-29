'use strict';

const AopModel = require('../models/AopModel');
const BdModel = require('../models/BdModel');
const ClientModel = require('../models/ClientModel');
const UserModel = require('../models/UserModel');

function splitRow(line) {
  if (line.includes('|')) return line.split('|').map((c) => c.trim());
  if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
  // Basic CSV parser handling quoted values
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

async function fetchCsvFromUrl(url) {
  const cleanUrl = String(url || '').trim();
  if (!/^https:\/\/(docs\.google\.com|sheets\.googleapis\.com)\//i.test(cleanUrl)) {
    throw new Error('Only https://docs.google.com/... published CSV URLs are supported.');
  }
  const resp = await fetch(cleanUrl);
  if (!resp.ok) {
    throw new Error(`Could not fetch Google Sheet CSV (HTTP ${resp.status}). Make sure the sheet is published to web as CSV.`);
  }
  return await resp.text();
}

const csvService = {
  splitRow,
  fetchCsvFromUrl,

  importAopRows(rawCsv, actorUser) {
    const lines = String(rawCsv || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let count = 0;

    for (const line of lines) {
      const cols = splitRow(line);
      if (!cols[0] || /^(client|partner|name)$/i.test(cols[0])) continue;

      const aopMtd = Number(cols[3]) || 50;
      const revMtd = Number(cols[4]) || 50;
      const aopYtd = Number(cols[5]) || aopMtd * 9;
      const revYtd = Number(cols[6]) || revMtd * 9;
      const aopFy = Number(cols[7]) || Math.round(aopYtd * (12 / 9));
      const potential = Number(cols[8]) || 100;
      const colYtd = cols[9] !== undefined && cols[9] !== '' ? Number(cols[9]) : Math.round(revYtd * 0.9);

      AopModel.upsertByName(
        {
          name: cols[0],
          segment: cols[1] || 'Telco',
          billing: cols[2] || 'Monthly paid',
          aopMtd,
          revMtd,
          aopYtd,
          revYtd,
          aopFy,
          potential,
          colYtd,
          ownerEmail: actorUser?.email
        },
        actorUser
      );
      count++;
    }
    return count;
  },

  importBdRows(rawCsv, actorUser) {
    const lines = String(rawCsv || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let count = 0;

    for (const line of lines) {
      const cols = splitRow(line);
      if (!cols[0] || /^(prospect|client|name)$/i.test(cols[0])) continue;

      BdModel.create(
        {
          name: cols[0],
          segment: cols[1] || 'Telco',
          stage: cols[2] || 'Connected',
          billing: cols[3] || 'Monthly paid',
          potential: Number(cols[4]) || 200,
          goLive: cols[5] || 'Q2 2027',
          nextStep: cols[6] || 'Follow up',
          ownerEmail: actorUser?.email
        },
        actorUser
      );
      count++;
    }
    return count;
  },

  importClientRows(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let count = 0;
    const missing = [];

    for (const line of lines) {
      const cols = line.split(/\t|\|/).map((x) => x.trim());
      if (!cols[0] || /^client$/i.test(cols[0])) continue;
      const ops = cols[3] ? UserModel.findByEmail(cols[3]) : null;
      const sales = cols[4] ? UserModel.findByEmail(cols[4]) : null;
      if (cols[3] && !ops) missing.push(cols[3]);
      if (cols[4] && !sales) missing.push(cols[4]);

      const existing = ClientModel.findByName(cols[0]);
      if (existing) {
        ClientModel.update(existing.id, {
          domains: cols[1] || existing.domains,
          pods: cols[2] || existing.pods,
          ownerId: ops?.id || existing.ownerId,
          salesId: sales?.id || existing.salesId
        });
      } else {
        ClientModel.create({
          name: cols[0],
          domains: cols[1] || '',
          pods: cols[2] || '',
          ownerId: ops?.id || '',
          salesId: sales?.id || ''
        });
      }
      count++;
    }
    return { count, missing: [...new Set(missing)] };
  }
};

module.exports = csvService;
