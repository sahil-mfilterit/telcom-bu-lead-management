'use strict';

const UserModel = require('../models/UserModel');
const M365Model = require('../models/M365Model');
const m365Service = require('../services/m365Service');
const { sha256Hex } = require('../config/excelStore');

const authController = {
  async loginWithPasscode(req, res) {
    const { email, passcode } = req.body || {};
    const result = UserModel.verifyPasscodeLogin(email, passcode);
    if (!result.ok) {
      return res.status(401).json({ ok: false, error: result.error });
    }
    req.session.userEmail = result.user.email;
    return res.json({ ok: true, user: result.user });
  },

  async loginWithMicrosoftToken(req, res, next) {
    try {
      let tok = String(req.body?.token || req.body?.access_token || '').trim();
      if (tok.toLowerCase().startsWith('bearer ')) tok = tok.slice(7).trim();
      if (!tok) {
        return res.status(400).json({ ok: false, error: 'Paste your Microsoft Graph access token first.' });
      }
      const verified = await m365Service.verifyToken(tok);
      const auth = UserModel.authorizeVerifiedMicrosoftEmail(verified.email, verified.name);
      if (!auth.ok) {
        return res.status(403).json({ ok: false, error: auth.error });
      }

      M365Model.save({
        userEmail: auth.user.email,
        mode: 'token',
        accessToken: tok,
        expiresAt: Date.now() + 3600000,
        displayName: verified.name
      });

      req.session.userEmail = auth.user.email;
      return res.json({ ok: true, user: auth.user, inbox: verified.inbox });
    } catch (err) {
      return next(err);
    }
  },

  logout(req, res) {
    req.session.destroy(() => {
      res.clearCookie('connect.sid');
      if (req.path.startsWith('/api/')) {
        return res.json({ ok: true });
      }
      return res.redirect('/login');
    });
  },

  me(req, res) {
    return res.json({ ok: true, user: req.user });
  },

  getAccessConfig(req, res) {
    const cfg = UserModel.getAuthConfig();
    return res.json({
      ok: true,
      config: {
        strictListOnly: cfg.strictListOnly,
        blockedEmails: cfg.blockedEmails
      }
    });
  },

  updateAccessConfig(req, res) {
    const { strictListOnly, newPasscode, unblockEmail } = req.body || {};
    const patch = {};

    if (strictListOnly !== undefined) {
      patch.strictListOnly = Boolean(strictListOnly);
    }

    if (newPasscode !== undefined) {
      const clean = String(newPasscode).trim();
      if (clean.length < 6) {
        return res.status(400).json({ ok: false, error: 'Passcode must be at least 6 characters.' });
      }
      patch.passcodeHash = sha256Hex(clean);
    }

    if (unblockEmail) {
      const cfg = UserModel.getAuthConfig();
      const target = String(unblockEmail).trim().toLowerCase();
      patch.blockedEmails = cfg.blockedEmails.filter((e) => e !== target);
    }

    const updated = UserModel.updateAuthConfig(patch);
    return res.json({
      ok: true,
      config: {
        strictListOnly: updated.strictListOnly,
        blockedEmails: updated.blockedEmails
      }
    });
  }
};

module.exports = authController;
