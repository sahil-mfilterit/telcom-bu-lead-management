'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ExcelJS = require('exceljs');
const {
  SAURABH_EMAIL,
  SAURABH_ID,
  NILAY_EMAIL,
  NILAY_ID,
  LEGACY_PASSCODE_SHA256
} = require('./constants');

const PROJECT_ROOT = path.join(__dirname, '..');
const DEFAULT_EXCEL_PATH = path.join(PROJECT_ROOT, 'data', 'telecom-bu-data.xlsx');
const EXCEL_FILE_PATH = process.env.EXCEL_FILE_PATH
  ? path.resolve(PROJECT_ROOT, process.env.EXCEL_FILE_PATH)
  : DEFAULT_EXCEL_PATH;

const SHEET_SCHEMAS = {
  Team: [
    'id', 'name', 'email', 'role', 'dept', 'reportsTo',
    'fullAccess', 'isAdmin', 'hasAopAccess', 'order', 'created'
  ],
  Clients: [
    'id', 'name', 'domains', 'pods', 'ownerId', 'salesId', 'lastEmailAt', 'created'
  ],
  AOP_Revenue: [
    'id', 'clientId', 'name', 'segment', 'billing', 'ownerEmail',
    'aopMtd', 'revMtd', 'aopYtd', 'revYtd', 'colYtd', 'colStatus',
    'aopFy', 'potential', 'product', 'created'
  ],
  BD_Pipeline: [
    'id', 'name', 'segment', 'stage', 'billing', 'potential',
    'ownerEmail', 'contact', 'goLive', 'nextStep', 'created'
  ],
  Tasks: [
    'id', 'title', 'clientId', 'accountName', 'ownerId', 'track', 'priority',
    'due', 'status', 'kind', 'audience', 'manual', 'direct', 'pinned',
    'by', 'note', 'techStage', 'env', 'progress',
    'sourceFrom', 'sourceSubject', 'sourceDate', 'sourceLink', 'sourceEid',
    'autoState', 'autoWhy', 'autoAt',
    'closeNote', 'closedBy', 'closedAt', 'doneAt', 'checkedAt', 'dupOf', 'created'
  ],
  Task_Updates: [
    'id', 'taskId', 'by', 'byEmail', 'text', 'progress', 'status', 'stage', 'at'
  ],
  Emails: [
    'id', 'scope', 'owners', 'sharedWith', 'clientId', 'direct', 'noise',
    'needsReply', 'followup', 'thread', 'from', 'fromAddr', 'to', 'subject',
    'at', 'preview', 'body', 'link', 'uri', 'hasAtt', 'tasks'
  ],
  Meetings: [
    'id', 'clientId', 'external', 'subject', 'start', 'organizer',
    'ours', 'link', 'cancelled', 'allDay'
  ],
  Config: ['key', 'value']
};

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value ?? '')).digest('hex');
}

function unwrapCell(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    // Format date cleanly as YYYY-MM-DD if midnight, else ISO
    const iso = val.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  if (typeof val === 'object') {
    if ('result' in val) return unwrapCell(val.result);
    if ('text' in val) return String(val.text ?? '');
    if (Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || '').join('');
    }
    if ('hyperlink' in val) return String(val.text || val.hyperlink || '');
  }
  return val;
}

function toBool(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'y';
}

function toNum(v, fallback = 0) {
  if (v === '' || v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toList(v) {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v ?? '')
    .split(/[,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function emptyState() {
  return {
    Team: [],
    Clients: [],
    AOP_Revenue: [],
    BD_Pipeline: [],
    Tasks: [],
    Task_Updates: [],
    Emails: [],
    Meetings: [],
    Config: []
  };
}

let cache = emptyState();
let lastLoadedMtime = 0;
let initialized = false;
let writeQueue = Promise.resolve();

function ensureDefaultsInCache() {
  const now = Date.now();
  const initialHash = process.env.TELECOM_BU_PASSCODE
    ? sha256Hex(process.env.TELECOM_BU_PASSCODE.trim())
    : LEGACY_PASSCODE_SHA256;

  const cfgMap = new Map(cache.Config.map((r) => [String(r.key), r.value]));
  const defaultCfg = {
    passcodeHash: initialHash,
    strictListOnly: 'false',
    blockedEmails: '[]',
    currency: 'USD',
    sheetUrl: '',
    oneDrivePath: '',
    oneDriveOwner: '',
    lastSyncAt: '0',
    syncVersion: '0'
  };
  let cfgChanged = false;
  for (const [k, v] of Object.entries(defaultCfg)) {
    if (!cfgMap.has(k)) {
      cache.Config.push({ key: k, value: v });
      cfgChanged = true;
    }
  }

  const ensureAdmin = (id, name, email, order) => {
    const idx = cache.Team.findIndex(
      (m) => String(m.email || '').toLowerCase() === email
    );
    if (idx === -1) {
      cache.Team.push({
        id,
        name,
        email,
        role: 'Admin · Telecom BU',
        dept: 'Operations',
        reportsTo: '',
        fullAccess: true,
        isAdmin: true,
        hasAopAccess: true,
        order,
        created: now
      });
      cfgChanged = true;
    } else {
      cache.Team[idx].fullAccess = true;
      cache.Team[idx].isAdmin = true;
      cache.Team[idx].hasAopAccess = true;
    }
  };

  ensureAdmin(SAURABH_ID, 'Saurabh Jasuja', SAURABH_EMAIL, 0);
  ensureAdmin(NILAY_ID, 'Nilay Kumar', NILAY_EMAIL, 1);

  return cfgChanged;
}

function findMatchingSheetName(workbook, canonicalName) {
  const exact = workbook.getWorksheet(canonicalName);
  if (exact) return exact;
  const target = canonicalName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliases = {
    aoprevenue: ['aop', 'revenue', 'aoprevenue', 'partners', 'collection'],
    bdpipeline: ['bd', 'pipeline', 'bdpipeline', 'prospects', 'leads'],
    taskupdates: ['taskupdates', 'updates', 'techupdates']
  };
  const allowed = new Set([target, ...(aliases[target] || [])]);
  return workbook.worksheets.find((ws) => {
    const clean = ws.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return allowed.has(clean);
  });
}

function parseWorksheet(ws, expectedCols) {
  if (!ws || ws.rowCount < 2) return [];
  const headerRow = ws.getRow(1);
  const colIndexByKey = new Map();

  headerRow.eachCell((cell, colNumber) => {
    const rawH = String(unwrapCell(cell.value) || '').trim();
    if (!rawH) return;
    const normH = rawH.toLowerCase().replace(/[^a-z0-9]/g, '');
    const matched = expectedCols.find(
      (c) => c.toLowerCase().replace(/[^a-z0-9]/g, '') === normH
    );
    if (matched) colIndexByKey.set(matched, colNumber);
  });

  const rows = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const obj = {};
    let hasAnyValue = false;
    for (const col of expectedCols) {
      const idx = colIndexByKey.get(col);
      const val = idx ? unwrapCell(row.getCell(idx).value) : '';
      if (val !== '' && val !== null && val !== undefined) hasAnyValue = true;
      obj[col] = val;
    }
    if (!hasAnyValue) continue;
    rows.push(obj);
  }
  return rows;
}

function excelSerialToYmd(serial) {
  const n = Number(serial);
  if (!Number.isFinite(n) || n < 25000 || n > 80000) return String(serial ?? '');
  const ms = Math.round((n - 25569) * 86400 * 1000);
  return new Date(ms).toISOString().slice(0, 10);
}

function parseMatrix(values, expectedCols) {
  if (!Array.isArray(values) || values.length < 2) return [];
  const headerRow = values[0] || [];
  const colIndexByKey = new Map();

  headerRow.forEach((rawCell, idx) => {
    const rawH = String(rawCell ?? '').trim();
    if (!rawH) return;
    const normH = rawH.toLowerCase().replace(/[^a-z0-9]/g, '');
    const matched = expectedCols.find(
      (c) => c.toLowerCase().replace(/[^a-z0-9]/g, '') === normH
    );
    if (matched) colIndexByKey.set(matched, idx);
  });

  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r] || [];
    const obj = {};
    let hasAnyValue = false;
    for (const col of expectedCols) {
      const idx = colIndexByKey.get(col);
      let val = idx !== undefined && idx < row.length ? row[idx] : '';
      if (val === null || val === undefined) val = '';
      if (col === 'due' && typeof val === 'number' && val > 25000 && val < 80000) {
        val = excelSerialToYmd(val);
      }
      if (val !== '' && val !== null && val !== undefined) hasAnyValue = true;
      obj[col] = val;
    }
    if (!hasAnyValue) continue;
    rows.push(obj);
  }
  return rows;
}

function matchCanonicalSheetName(rawSheetName) {
  const clean = String(rawSheetName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean) return null;
  const aliases = {
    AOP_Revenue: ['aoprevenue', 'aop', 'revenue', 'partners', 'collection'],
    BD_Pipeline: ['bdpipeline', 'bd', 'pipeline', 'prospects', 'leads'],
    Task_Updates: ['taskupdates', 'updates', 'techupdates']
  };
  for (const canonical of Object.keys(SHEET_SCHEMAS)) {
    const target = canonical.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (clean === target || (aliases[canonical] || []).includes(clean)) {
      return canonical;
    }
  }
  return null;
}

function applyParsedImport(parsed, mode = 'smart') {
  if (mode === 'smart') {
    // Replace Excel-managed business sheets directly from OneDrive so edits/deletions reflect 1-to-1
    for (const s of ['Team', 'Clients', 'AOP_Revenue', 'BD_Pipeline', 'Task_Updates']) {
      if (parsed[s]) cache[s] = parsed[s];
    }
    // For Tasks: take all Excel rows + preserve live Outlook-sourced tasks not in the OneDrive file
    const excelTaskIds = new Set((parsed.Tasks || []).map((t) => String(t.id || '')));
    const outlookTasks = (cache.Tasks || []).filter(
      (t) => t.sourceEid && !excelTaskIds.has(String(t.id || ''))
    );
    cache.Tasks = [...(parsed.Tasks || []), ...outlookTasks];

    // For Emails & Meetings: merge Excel rows with live Outlook-synced rows (never wipe Outlook sync!)
    const mergeById = (curArr, incomingArr) => {
      const map = new Map();
      for (const item of curArr || []) {
        if (item.id) map.set(String(item.id), item);
      }
      for (const item of incomingArr || []) {
        if (item.id) map.set(String(item.id), item);
      }
      return [...map.values()];
    };
    cache.Emails = mergeById(cache.Emails, parsed.Emails);
    cache.Meetings = mergeById(cache.Meetings, parsed.Meetings);
  } else if (mode === 'merge') {
    for (const sheetName of Object.keys(SHEET_SCHEMAS)) {
      if (sheetName === 'Config') continue;
      if ((parsed[sheetName] || []).length > 0) {
        cache[sheetName] = parsed[sheetName];
      }
    }
  } else {
    // Preserve Config if uploaded workbook did not include a Config sheet
    if (!(parsed.Config || []).length && cache.Config.length) {
      parsed.Config = cache.Config;
    }
    cache = parsed;
  }

  ensureDefaultsInCache();
}

async function loadWorkbookFromPath(filePath = EXCEL_FILE_PATH) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const next = emptyState();
  for (const [sheetName, cols] of Object.entries(SHEET_SCHEMAS)) {
    const ws = findMatchingSheetName(wb, sheetName);
    next[sheetName] = parseWorksheet(ws, cols);
  }
  return next;
}

async function buildExcelWorkbookFromState(stateData) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'mFilterIt Telecom BU Tracker';
  wb.created = new Date();
  wb.modified = new Date();

  for (const [sheetName, cols] of Object.entries(SHEET_SCHEMAS)) {
    const ws = wb.addWorksheet(sheetName, {
      views: [{ state: 'frozen', ySplit: 1 }]
    });

    ws.columns = cols.map((key) => ({
      header: key,
      key,
      width:
        key === 'title' || key === 'subject' || key === 'nextStep' || key === 'text'
          ? 38
          : key === 'body' || key === 'preview' || key === 'note' || key === 'closeNote'
          ? 44
          : key.toLowerCase().includes('email') || key === 'name' || key === 'pods'
          ? 26
          : 16
    }));

    // Style header row cleanly for Microsoft Excel users
    const hdr = ws.getRow(1);
    hdr.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Calibri', size: 11 };
    hdr.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF4B0F8F' }
    };
    hdr.alignment = { vertical: 'middle', horizontal: 'left' };
    hdr.height = 24;

    const list = stateData[sheetName] || [];
    for (const item of list) {
      const rowObj = {};
      for (const col of cols) {
        let v = item[col];
        if (Array.isArray(v)) v = v.join(', ');
        else if (typeof v === 'boolean') v = v ? 'TRUE' : 'FALSE';
        else if (v === undefined || v === null) v = '';
        rowObj[col] = v;
      }
      ws.addRow(rowObj);
    }

    if (cols.length > 0) {
      ws.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: cols.length }
      };
    }
  }

  return wb;
}

async function writeWorkbookAtomic(stateSnapshot) {
  fs.mkdirSync(path.dirname(EXCEL_FILE_PATH), { recursive: true });
  const wb = await buildExcelWorkbookFromState(stateSnapshot);
  const tmpPath = `${EXCEL_FILE_PATH}.${process.pid}.${Date.now()}.tmp`;
  await wb.xlsx.writeFile(tmpPath);
  fs.renameSync(tmpPath, EXCEL_FILE_PATH);
  const st = fs.statSync(EXCEL_FILE_PATH);
  lastLoadedMtime = st.mtimeMs;
}

function schedulePersist() {
  const snapshot = JSON.parse(JSON.stringify(cache));
  writeQueue = writeQueue
    .then(() => writeWorkbookAtomic(snapshot))
    .catch((err) => {
      console.error('[ExcelStore] Failed writing workbook:', err.message);
    });
  return writeQueue;
}

const excelStore = {
  EXCEL_FILE_PATH,
  SHEET_SCHEMAS,
  sha256Hex,
  toBool,
  toNum,
  toList,

  async init() {
    fs.mkdirSync(path.dirname(EXCEL_FILE_PATH), { recursive: true });
    if (fs.existsSync(EXCEL_FILE_PATH)) {
      cache = await loadWorkbookFromPath(EXCEL_FILE_PATH);
      const changed = ensureDefaultsInCache();
      lastLoadedMtime = fs.statSync(EXCEL_FILE_PATH).mtimeMs;
      if (changed) {
        await schedulePersist();
      }
    } else {
      cache = emptyState();
      ensureDefaultsInCache();
      await schedulePersist();
    }
    initialized = true;
    return cache;
  },

  async reloadIfChanged(force = false) {
    if (!initialized) return this.init();
    await writeQueue;
    if (!fs.existsSync(EXCEL_FILE_PATH)) {
      return this.init();
    }
    const st = fs.statSync(EXCEL_FILE_PATH);
    if (force || st.mtimeMs > lastLoadedMtime + 5) {
      cache = await loadWorkbookFromPath(EXCEL_FILE_PATH);
      ensureDefaultsInCache();
      lastLoadedMtime = st.mtimeMs;
      console.log('[ExcelStore] Reloaded Excel workbook from disk:', EXCEL_FILE_PATH);
    }
    return cache;
  },

  getSheet(name) {
    return cache[name] || [];
  },

  setSheet(name, rows) {
    cache[name] = rows;
    return schedulePersist();
  },

  getConfigMap() {
    const map = {};
    for (const r of cache.Config || []) {
      if (r.key) map[String(r.key)] = r.value;
    }
    return map;
  },

  setConfigValues(patchObj) {
    const map = new Map((cache.Config || []).map((r) => [String(r.key), r.value]));
    for (const [k, v] of Object.entries(patchObj)) {
      map.set(k, String(v ?? ''));
    }
    cache.Config = [...map.entries()].map(([key, value]) => ({ key, value }));
    return schedulePersist();
  },

  async exportBuffer() {
    await this.reloadIfChanged(false);
    const wb = await buildExcelWorkbookFromState(cache);
    return wb.xlsx.writeBuffer();
  },

  async importFromSheetValues(sheetValuesByName, mode = 'smart') {
    const parsed = emptyState();
    const sheetCounts = {};
    let matchedSheets = 0;

    const matchedMap = new Map();
    for (const [rawName, values] of Object.entries(sheetValuesByName || {})) {
      const canonical = matchCanonicalSheetName(rawName);
      if (canonical && !matchedMap.has(canonical)) {
        matchedMap.set(canonical, values);
      }
    }

    for (const [sheetName, cols] of Object.entries(SHEET_SCHEMAS)) {
      if (matchedMap.has(sheetName)) {
        parsed[sheetName] = parseMatrix(matchedMap.get(sheetName), cols);
        sheetCounts[sheetName] = parsed[sheetName].length;
        matchedSheets++;
      } else if (mode === 'merge' || mode === 'smart') {
        parsed[sheetName] = cache[sheetName] || [];
      }
    }

    if (matchedSheets === 0) {
      throw new Error(
        'No recognized sheets found in live workbook.'
      );
    }

    applyParsedImport(parsed, mode);
    await schedulePersist();
    return { matchedSheets, sheetCounts };
  },

  async importFromBuffer(buffer, mode = 'smart') {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    const parsed = emptyState();
    const sheetCounts = {};
    let matchedSheets = 0;

    for (const [sheetName, cols] of Object.entries(SHEET_SCHEMAS)) {
      const ws = findMatchingSheetName(wb, sheetName);
      if (ws) {
        parsed[sheetName] = parseWorksheet(ws, cols);
        sheetCounts[sheetName] = parsed[sheetName].length;
        matchedSheets++;
      } else if (mode === 'merge' || mode === 'smart') {
        parsed[sheetName] = cache[sheetName] || [];
      }
    }

    if (matchedSheets === 0) {
      throw new Error(
        'No recognized sheets found. Expected sheets like AOP_Revenue, BD_Pipeline, Tasks, Clients, Team, Meetings, or Emails.'
      );
    }

    applyParsedImport(parsed, mode);
    await schedulePersist();
    return { matchedSheets, sheetCounts };
  },

  getStats() {
    const st = fs.existsSync(EXCEL_FILE_PATH) ? fs.statSync(EXCEL_FILE_PATH) : null;
    const counts = {};
    for (const name of Object.keys(SHEET_SCHEMAS)) {
      if (name !== 'Config') counts[name] = (cache[name] || []).length;
    }
    return {
      filePath: EXCEL_FILE_PATH,
      fileName: path.basename(EXCEL_FILE_PATH),
      sizeBytes: st?.size || 0,
      lastModified: st?.mtimeMs || 0,
      counts
    };
  },

  async flush() {
    await writeQueue;
  }
};

module.exports = excelStore;
