'use strict';

const excelStore = require('../config/excelStore');
const UserModel = require('../models/UserModel');
const constants = require('../config/constants');

async function attachUser(req, res, next) {
  try {
    // Automatically pick up any manual edits saved to the Microsoft Excel (.xlsx) file!
    await excelStore.reloadIfChanged(false);

    const sessionEmail = req.session?.userEmail;
    let user = null;

    if (sessionEmail) {
      const cfg = UserModel.getAuthConfig();
      const em = String(sessionEmail).toLowerCase();
      const blocked = cfg.blockedEmails.includes(em);
      if (!blocked) {
        user = UserModel.findByEmail(em);
      }
      if (!user || blocked) {
        req.session.userEmail = null;
        user = null;
      }
    }

    req.user = user;
    res.locals.currentUser = user;
    res.locals.constants = constants;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req, res, next) {
  if (!req.user) {
    if (req.path.startsWith('/api/') || req.xhr || req.headers.accept?.includes('application/json')) {
      return res.status(401).json({ ok: false, error: 'Authentication required.' });
    }
    return res.redirect('/login');
  }
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }
  if (!req.user.isAdmin) {
    return res.status(403).json({
      ok: false,
      error: 'Telecom BU Admin privileges required (Saurabh Jasuja / Nilay Kumar).'
    });
  }
  return next();
}

function requireAopAccess(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }
  if (!req.user.hasAopAccess && !req.user.isAdmin) {
    return res.status(403).json({
      ok: false,
      error: 'Restricted: Your account has Basic Access and cannot access AOP & Revenue data.'
    });
  }
  return next();
}

module.exports = {
  attachUser,
  requireAuth,
  requireAdmin,
  requireAopAccess
};
