'use strict';

const crypto = require('node:crypto');
const M365Model = require('../models/M365Model');
const EmailModel = require('../models/EmailModel');
const MeetingModel = require('../models/MeetingModel');
const UserModel = require('../models/UserModel');
const m365Service = require('../services/m365Service');
const excelController = require('./excelController');

const DEFAULT_SCOPES =
  process.env.M365_SCOPES ||
  'openid profile email offline_access User.Read Mail.Read Calendars.ReadWrite Files.Read';

function getEnvM365Config() {
  return {
    clientId: (process.env.MICROSOFT_CLIENT_ID || process.env.M365_CLIENT_ID || '').trim(),
    tenantId: (process.env.MICROSOFT_TENANT_ID || process.env.M365_TENANT_ID || 'organizations').trim(),
    clientSecret: (process.env.MICROSOFT_CLIENT_SECRET || process.env.M365_CLIENT_SECRET || '').trim(),
    redirectUri: (process.env.M365_REDIRECT_URI || '').trim()
  };
}

const m365Controller = {
  getEnvM365Config,

  status(req, res) {
    const tok = M365Model.getByEmail(req.user.email);
    const envCfg = getEnvM365Config();
    const appReady = m365Service.hasAppCredentials();
    const redirectUri =
      envCfg.redirectUri || `${req.protocol}://${req.get('host')}/api/auth/callback/azure-ad`;

    return res.json({
      ok: true,
      connected: Boolean(tok?.accessToken || appReady),
      mode: tok?.accessToken ? tok.mode || 'token' : appReady ? 'app_credentials' : 'clean',
      appCredentialsReady: appReady,
      user: tok?.accessToken
        ? { email: tok.userEmail, name: tok.displayName || req.user.name }
        : appReady
        ? { email: req.user.email, name: req.user.name }
        : null,
      clientId: tok?.clientId || envCfg.clientId,
      tenantId: tok?.tenantId || envCfg.tenantId,
      targetEmail: req.user.email,
      redirectUri
    });
  },

  async saveToken(req, res, next) {
    try {
      let tok = String(req.body?.access_token || req.body?.token || '').trim();
      if (tok.toLowerCase().startsWith('bearer ')) tok = tok.slice(7).trim();
      if (!tok) {
        return res.status(400).json({ ok: false, error: 'Paste your Microsoft Graph access token first.' });
      }

      const verified = await m365Service.verifyToken(tok);
      if (!verified.inbox) {
        return res.status(400).json({
          ok: false,
          error: `Signed in as ${verified.email}, but Mail.Read is not consented on this token yet. Consent to Mail.Read, Calendars.ReadWrite & Files.Read in Graph Explorer and copy a fresh token.`
        });
      }

      M365Model.save({
        userEmail: req.user.email,
        mode: 'token',
        accessToken: tok,
        expiresAt: Date.now() + 3600000,
        displayName: verified.name
      });

      if (req.body?.replaceDemo) {
        EmailModel.clearSynced();
        MeetingModel.clearAll();
      }
      UserModel.updateAuthConfig({ lastSyncAt: 0, syncVersion: 0 });

      return res.json({
        ok: true,
        user: { email: verified.email, name: verified.name },
        inbox: verified.inbox
      });
    } catch (err) {
      return next(err);
    }
  },

  disconnect(req, res) {
    M365Model.delete(req.user.email);
    return res.json({ ok: true });
  },

  startOAuth(req, res) {
    const envCfg = getEnvM365Config();
    const clientId = String(req.query.client_id || envCfg.clientId || '').trim();
    const tenantId = String(req.query.tenant_id || envCfg.tenantId || 'organizations').trim();
    if (!clientId) {
      const target = req.user ? '/' : '/login';
      return res.redirect(`${target}?err=${encodeURIComponent('Microsoft Entra Client ID is not configured.')}`);
    }

    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const state = crypto.randomBytes(16).toString('base64url');
    const redirectUri =
      envCfg.redirectUri || `${req.protocol}://${req.get('host')}/auth/m365/callback`;

    req.session.m365Pkce = { verifier, state, clientId, tenantId, redirectUri };

    const qs = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: DEFAULT_SCOPES,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account'
    });
    if (req.user?.email) {
      qs.set('login_hint', req.user.email);
    }

    return res.redirect(
      `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize?${qs.toString()}`
    );
  },

  async handleOAuthCallback(req, res) {
    try {
      const { code, state, error, error_description } = req.query;
      if (error) {
        return res.redirect('/login?err=' + encodeURIComponent(error_description || error));
      }
      const pkce = req.session.m365Pkce;
      req.session.m365Pkce = null;
      if (!pkce || !code || (pkce.state && pkce.state !== state)) {
        return res.redirect('/login?err=' + encodeURIComponent('OAuth session expired or state mismatch. Please try again.'));
      }

      const envCfg = getEnvM365Config();
      const body = new URLSearchParams({
        client_id: pkce.clientId,
        grant_type: 'authorization_code',
        code: String(code),
        redirect_uri: pkce.redirectUri,
        code_verifier: pkce.verifier,
        scope: DEFAULT_SCOPES
      });
      if (envCfg.clientSecret) {
        body.set('client_secret', envCfg.clientSecret);
      }

      const tokResp = await fetch(
        `https://login.microsoftonline.com/${encodeURIComponent(pkce.tenantId)}/oauth2/v2.0/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body
        }
      );
      const tokJson = await tokResp.json();
      if (!tokResp.ok || !tokJson.access_token) {
        throw new Error(tokJson.error_description || tokJson.error || 'Microsoft token exchange failed');
      }

      const verified = await m365Service.verifyToken(tokJson.access_token);
      const auth = UserModel.authorizeVerifiedMicrosoftEmail(verified.email, verified.name);
      if (!auth.ok) {
        return res.redirect('/login?err=' + encodeURIComponent(auth.error));
      }

      M365Model.save({
        userEmail: auth.user.email,
        mode: 'oauth',
        accessToken: tokJson.access_token,
        refreshToken: tokJson.refresh_token || '',
        expiresAt: Date.now() + (tokJson.expires_in || 3600) * 1000,
        clientId: pkce.clientId,
        tenantId: pkce.tenantId,
        displayName: verified.name
      });

      req.session.userEmail = auth.user.email;
      return res.redirect('/?m365=connected');
    } catch (err) {
      return res.redirect('/login?err=' + encodeURIComponent(err.message || 'Microsoft OAuth sign-in failed'));
    }
  },

  async syncNow(req, res, next) {
    try {
      let excelSynced = null;
      const cfg = UserModel.getAuthConfig();

      // 1. Sync OneDrive Excel sheet first (Smart Sync: updates AOP/BD/Clients/Team/Tasks while preserving Outlook mail/meetings)
      if (cfg.oneDrivePath) {
        try {
          excelSynced = await excelController.pullOneDriveWorkbook(req.user, {
            pathOrUrl: cfg.oneDrivePath,
            ownerEmail: cfg.oneDriveOwner || req.user.email,
            mode: 'smart'
          });
        } catch (exErr) {
          console.warn('[Sync All -> OneDrive Excel warning]', exErr.message);
        }
      }

      // 2. Sync live Outlook Mail & Calendar
      const mailRes = await m365Service.syncLiveMailbox(req.user);

      return res.json({
        ok: true,
        result: {
          ...mailRes,
          excelSynced: Boolean(excelSynced),
          excelSheets: excelSynced?.matchedSheets || 0,
          oneDrivePath: cfg.oneDrivePath || ''
        }
      });
    } catch (err) {
      if (err.code === 'server_not_connected') {
        return res.status(400).json({ ok: false, code: 'server_not_connected', error: err.message });
      }
      if (err.code === 'unauthorized') {
        M365Model.delete(req.user.email);
        return res.status(401).json({ ok: false, code: 'needs_reauth', error: err.message });
      }
      return next(err);
    }
  },

  async discoverClients(req, res, next) {
    try {
      const suggestions = await m365Service.discoverClientsFromMailbox(req.user);
      return res.json({ ok: true, suggestions });
    } catch (err) {
      if (err.code === 'server_not_connected') {
        return res.status(400).json({ ok: false, code: 'server_not_connected', error: err.message });
      }
      return next(err);
    }
  }
};

module.exports = m365Controller;
