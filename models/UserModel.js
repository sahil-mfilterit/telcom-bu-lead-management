'use strict';

const crypto = require('node:crypto');
const excelStore = require('../config/excelStore');
const {
  PRIMARY_ADMIN_EMAILS,
  SAURABH_EMAIL,
  SAURABH_ID,
  NILAY_EMAIL,
  NILAY_ID,
  LEGACY_PASSCODE_SHA256
} = require('../config/constants');

function safeJsonParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function isValidMfilteritEmail(email) {
  const em = String(email || '').trim().toLowerCase();
  return /^[a-z0-9._%+-]+@mfilterit\.com$/.test(em);
}

function formatNameFromEmail(email) {
  return String(email || '')
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function mapMember(row) {
  if (!row || !row.email) return null;
  const email = String(row.email).trim().toLowerCase();
  const isPrimary = PRIMARY_ADMIN_EMAILS.includes(email);
  const isAdmin = isPrimary || excelStore.toBool(row.isAdmin);
  const hasAopAccess = isAdmin || excelStore.toBool(row.hasAopAccess);
  const id =
    row.id ||
    (email === SAURABH_EMAIL
      ? SAURABH_ID
      : email === NILAY_EMAIL
      ? NILAY_ID
      : 'tm-' + crypto.createHash('sha1').update(email).digest('hex').slice(0, 8));
  return {
    id: String(id),
    name: String(row.name || formatNameFromEmail(email)).trim(),
    email,
    role: String(row.role || ''),
    dept: String(row.dept || 'Operations'),
    reportsTo: String(row.reportsTo || ''),
    fullAccess: isAdmin || excelStore.toBool(row.fullAccess),
    isAdmin,
    hasAopAccess,
    isPrimaryAdmin: isPrimary,
    order: excelStore.toNum(row.order, 50),
    created: excelStore.toNum(row.created, Date.now())
  };
}

function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

const UserModel = {
  isValidMfilteritEmail,
  formatNameFromEmail,

  listTeam() {
    return excelStore
      .getSheet('Team')
      .map(mapMember)
      .filter(Boolean)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  },

  findById(id) {
    if (!id) return null;
    return this.listTeam().find((m) => m.id === String(id)) || null;
  },

  findByEmail(email) {
    const em = String(email || '').trim().toLowerCase();
    if (!em) return null;
    return this.listTeam().find((m) => m.email === em) || null;
  },

  getAuthConfig() {
    const cfg = excelStore.getConfigMap();
    return {
      passcodeHash: String(cfg.passcodeHash || LEGACY_PASSCODE_SHA256),
      strictListOnly: excelStore.toBool(cfg.strictListOnly),
      blockedEmails: safeJsonParse(cfg.blockedEmails, []).map((e) =>
        String(e).toLowerCase().trim()
      ),
      currency: String(cfg.currency || 'USD'),
      sheetUrl: String(cfg.sheetUrl || ''),
      oneDrivePath: String(cfg.oneDrivePath || ''),
      oneDriveOwner: String(cfg.oneDriveOwner || ''),
      lastSyncAt: excelStore.toNum(cfg.lastSyncAt, 0),
      syncVersion: excelStore.toNum(cfg.syncVersion, 0)
    };
  },

  updateAuthConfig(patch) {
    const cur = this.getAuthConfig();
    const updates = {};
    if (patch.passcodeHash !== undefined) updates.passcodeHash = patch.passcodeHash;
    if (patch.strictListOnly !== undefined) updates.strictListOnly = String(Boolean(patch.strictListOnly));
    if (patch.blockedEmails !== undefined) {
      updates.blockedEmails = JSON.stringify([
        ...new Set(patch.blockedEmails.map((e) => String(e).toLowerCase().trim()))
      ]);
    }
    if (patch.currency !== undefined) updates.currency = patch.currency;
    if (patch.sheetUrl !== undefined) updates.sheetUrl = patch.sheetUrl;
    if (patch.oneDrivePath !== undefined) updates.oneDrivePath = patch.oneDrivePath;
    if (patch.oneDriveOwner !== undefined) updates.oneDriveOwner = patch.oneDriveOwner;
    if (patch.lastSyncAt !== undefined) updates.lastSyncAt = String(patch.lastSyncAt);
    if (patch.syncVersion !== undefined) updates.syncVersion = String(patch.syncVersion);

    excelStore.setConfigValues(updates);
    return { ...cur, ...patch };
  },

  ensureMember(email, displayNameOverride) {
    const em = String(email || '').trim().toLowerCase();
    const existing = this.findByEmail(em);
    if (existing) return existing;

    const isPrimary = PRIMARY_ADMIN_EMAILS.includes(em);
    const id =
      em === SAURABH_EMAIL
        ? SAURABH_ID
        : em === NILAY_EMAIL
        ? NILAY_ID
        : 'tm-' + crypto.createHash('sha1').update(em).digest('hex').slice(0, 10);

    const rows = this.listTeam();
    rows.push({
      id,
      name: displayNameOverride || formatNameFromEmail(em) || em.split('@')[0],
      email: em,
      role: isPrimary ? 'Admin · Telecom BU' : 'Telecom BU',
      dept: 'Operations',
      reportsTo: isPrimary ? '' : SAURABH_ID,
      fullAccess: isPrimary,
      isAdmin: isPrimary,
      hasAopAccess: isPrimary,
      order: isPrimary ? 1 : 50,
      created: Date.now()
    });
    excelStore.setSheet('Team', rows);
    return this.findById(id);
  },

  createOrUpdateMember({ name, email, role, dept, reportsTo, fullAccess, isAdmin, hasAopAccess }) {
    const em = String(email || '').trim().toLowerCase();
    if (!name || !String(name).trim()) {
      throw new Error('Team member name is required.');
    }
    if (!isValidMfilteritEmail(em)) {
      throw new Error('Only @mfilterit.com Telecom BU email IDs are permitted.');
    }

    const rows = this.listTeam();
    const idx = rows.findIndex((m) => m.email === em);
    const isPrimary = PRIMARY_ADMIN_EMAILS.includes(em);
    const adminFlag = isPrimary || Boolean(isAdmin);
    const aopFlag = adminFlag || Boolean(hasAopAccess);
    const fullFlag = adminFlag || Boolean(fullAccess);
    const cleanDept = ['Operations', 'Sales', 'Engineering'].includes(dept) ? dept : 'Operations';

    if (idx !== -1) {
      rows[idx] = {
        ...rows[idx],
        name: String(name).trim(),
        role: role || (adminFlag ? 'Admin · Telecom BU' : `${cleanDept} · Telecom BU`),
        dept: cleanDept,
        reportsTo: reportsTo !== undefined ? reportsTo : rows[idx].reportsTo,
        fullAccess: fullFlag,
        isAdmin: adminFlag,
        hasAopAccess: aopFlag
      };
    } else {
      rows.push({
        id: 'tm-' + crypto.randomUUID().slice(0, 8),
        name: String(name).trim(),
        email: em,
        role: role || (adminFlag ? 'Admin · Telecom BU' : `${cleanDept} · Telecom BU`),
        dept: cleanDept,
        reportsTo: reportsTo !== undefined ? reportsTo : SAURABH_ID,
        fullAccess: fullFlag,
        isAdmin: adminFlag,
        hasAopAccess: aopFlag,
        order: adminFlag ? 2 : 30,
        created: Date.now()
      });
    }

    excelStore.setSheet('Team', rows);

    const cfg = this.getAuthConfig();
    if (cfg.blockedEmails.includes(em)) {
      this.updateAuthConfig({
        blockedEmails: cfg.blockedEmails.filter((x) => x !== em)
      });
    }
    return this.findByEmail(em);
  },

  updateMember(id, patch) {
    const rows = this.listTeam();
    const idx = rows.findIndex((m) => m.id === String(id));
    if (idx === -1) return null;
    const member = rows[idx];

    if (patch.reportsTo !== undefined && patch.reportsTo) {
      const sub = this.getSubtreeIds(id);
      if (sub.has(patch.reportsTo)) {
        throw new Error('That would create a circular loop in the reporting line.');
      }
    }

    const isPrimary = member.isPrimaryAdmin;
    const nextAdmin = isPrimary ? true : patch.isAdmin !== undefined ? Boolean(patch.isAdmin) : member.isAdmin;
    const nextAop =
      nextAdmin || (patch.hasAopAccess !== undefined ? Boolean(patch.hasAopAccess) : member.hasAopAccess);
    const nextFull =
      nextAdmin || (patch.fullAccess !== undefined ? Boolean(patch.fullAccess) : member.fullAccess);
    const nextRole =
      patch.role !== undefined
        ? patch.role
        : patch.isAdmin !== undefined
        ? nextAdmin
          ? 'Admin · Telecom BU'
          : `${member.dept || 'Operations'} · Telecom BU`
        : member.role;

    rows[idx] = {
      ...member,
      name: patch.name !== undefined ? String(patch.name).trim() : member.name,
      role: nextRole,
      dept: patch.dept !== undefined ? patch.dept : member.dept,
      reportsTo: patch.reportsTo !== undefined ? patch.reportsTo : member.reportsTo,
      fullAccess: nextFull,
      isAdmin: nextAdmin,
      hasAopAccess: nextAop
    };
    excelStore.setSheet('Team', rows);
    return this.findById(id);
  },

  deleteMember(id, blockEmail = false) {
    const rows = this.listTeam();
    const member = rows.find((m) => m.id === String(id));
    if (!member) return false;
    if (member.isPrimaryAdmin) {
      throw new Error('Primary Telecom BU Admins cannot be removed.');
    }
    excelStore.setSheet(
      'Team',
      rows.filter((m) => m.id !== String(id))
    );
    if (blockEmail && member.email) {
      const cfg = this.getAuthConfig();
      this.updateAuthConfig({
        blockedEmails: [...new Set([...cfg.blockedEmails, member.email])]
      });
    }
    return true;
  },

  getSubtreeIds(rootId) {
    const all = this.listTeam();
    const out = new Set(rootId ? [rootId] : []);
    let grew = true;
    while (grew) {
      grew = false;
      for (const m of all) {
        if (m.reportsTo && out.has(m.reportsTo) && !out.has(m.id)) {
          out.add(m.id);
          grew = true;
        }
      }
    }
    return out;
  },

  verifyPasscodeLogin(rawEmail, rawPasscode) {
    const email = String(rawEmail || '').trim().toLowerCase();
    const pass = String(rawPasscode || '').trim();

    if (!email || !email.includes('@')) {
      return { ok: false, error: 'Enter your @mfilterit.com Telecom BU email ID.' };
    }
    if (!isValidMfilteritEmail(email)) {
      return {
        ok: false,
        error: 'Access Denied: Only @mfilterit.com Telecom BU IDs are permitted.'
      };
    }

    const cfg = this.getAuthConfig();
    if (cfg.blockedEmails.includes(email)) {
      return {
        ok: false,
        error: 'Access Denied: This @mfilterit.com ID is blocked from Telecom BU tracker access.'
      };
    }

    const existing = this.findByEmail(email);
    const isPrimary = PRIMARY_ADMIN_EMAILS.includes(email);
    if (cfg.strictListOnly && !existing && !isPrimary) {
      return {
        ok: false,
        error:
          'Access Denied: Your @mfilterit.com ID is not on the approved Telecom BU list. Contact Saurabh Jasuja or Nilay Kumar.'
      };
    }

    if (!pass) {
      return { ok: false, error: 'Enter the Telecom BU access passcode.' };
    }

    const digest = excelStore.sha256Hex(pass);
    const envPassHash = process.env.TELECOM_BU_PASSCODE
      ? excelStore.sha256Hex(process.env.TELECOM_BU_PASSCODE.trim())
      : '';

    const matched =
      timingSafeHexEqual(digest, cfg.passcodeHash) ||
      (envPassHash && timingSafeHexEqual(digest, envPassHash)) ||
      timingSafeHexEqual(digest, LEGACY_PASSCODE_SHA256);

    if (!matched) {
      return {
        ok: false,
        error:
          'Invalid Telecom BU passcode. Contact Saurabh Jasuja or Nilay Kumar if you need access.'
      };
    }

    const member = this.ensureMember(email);
    return { ok: true, user: member };
  },

  authorizeVerifiedMicrosoftEmail(rawEmail, displayName) {
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!isValidMfilteritEmail(email)) {
      return {
        ok: false,
        error: `Access Denied: Microsoft account (${email || 'unknown'}) is not an @mfilterit.com ID.`
      };
    }
    const cfg = this.getAuthConfig();
    if (cfg.blockedEmails.includes(email)) {
      return { ok: false, error: 'Access Denied: This ID is not authorized for Telecom BU.' };
    }
    const existing = this.findByEmail(email);
    const isPrimary = PRIMARY_ADMIN_EMAILS.includes(email);
    if (cfg.strictListOnly && !existing && !isPrimary) {
      return {
        ok: false,
        error:
          'Access Denied: Your @mfilterit.com ID is not on the approved Telecom BU list. Contact Saurabh Jasuja or Nilay Kumar.'
      };
    }
    const member = this.ensureMember(email, displayName);
    return { ok: true, user: member };
  }
};

module.exports = UserModel;
