'use strict';

const UserModel = require('../models/UserModel');
const ClientModel = require('../models/ClientModel');
const TaskModel = require('../models/TaskModel');
const AopModel = require('../models/AopModel');
const BdModel = require('../models/BdModel');
const EmailModel = require('../models/EmailModel');
const MeetingModel = require('../models/MeetingModel');
const M365Model = require('../models/M365Model');
const m365Service = require('../services/m365Service');
const excelStore = require('../config/excelStore');
const constants = require('../config/constants');
const { seedWorkspace } = require('../scripts/seed');

function buildBootstrapPayload(user) {
  const team = UserModel.listTeam();
  const clients = ClientModel.list();
  const emailsAll = EmailModel.listAll(false);
  const tasksAll = TaskModel.listAll();
  const tasks = TaskModel.listVisibleForUser(user, emailsAll);
  const emails = EmailModel.listVisibleForUser(user, tasksAll);
  const meetings = MeetingModel.list();
  const bdProspects = BdModel.list();
  const canSeeAop = Boolean(user.isAdmin || user.hasAopAccess);
  const aopAccounts = canSeeAop ? AopModel.list() : [];
  const cfg = UserModel.getAuthConfig();
  const m365Tok = M365Model.getByEmail(user.email);

  return {
    user,
    permissions: {
      isAdmin: Boolean(user.isAdmin),
      hasAopAccess: canSeeAop,
      fullAccess: Boolean(user.fullAccess)
    },
    meta: {
      currency: cfg.currency,
      sheetUrl: cfg.sheetUrl,
      oneDrivePath: cfg.oneDrivePath || '',
      oneDriveOwner: cfg.oneDriveOwner || '',
      lastSyncAt: cfg.lastSyncAt,
      excel: excelStore.getStats(),
      strictListOnly: user.isAdmin ? cfg.strictListOnly : undefined,
      blockedEmails: user.isAdmin ? cfg.blockedEmails : undefined,
      aopAuthorizedCount: team.filter((m) => m.hasAopAccess || m.isAdmin).length
    },
    m365: {
      connected: Boolean(m365Tok?.accessToken || m365Service.hasAppCredentials()),
      mode: m365Tok?.accessToken ? m365Tok.mode || 'token' : m365Service.hasAppCredentials() ? 'app_credentials' : 'clean',
      appCredentialsReady: m365Service.hasAppCredentials(),
      user: m365Tok?.accessToken
        ? { email: m365Tok.userEmail, name: m365Tok.displayName || user.name }
        : m365Service.hasAppCredentials()
        ? { email: user.email, name: user.name }
        : null,
      clientId: m365Tok?.clientId || process.env.MICROSOFT_CLIENT_ID || process.env.M365_CLIENT_ID || '',
      tenantId: m365Tok?.tenantId || process.env.MICROSOFT_TENANT_ID || process.env.M365_TENANT_ID || 'organizations',
      redirectUri: process.env.M365_REDIRECT_URI || ''
    },
    constants: {
      BD_STAGES: constants.BD_STAGES,
      TECH_STAGES: constants.TECH_STAGES,
      TASK_TRACKS: constants.TASK_TRACKS,
      TASK_STATUSES: constants.TASK_STATUSES,
      TASK_PRIORITIES: constants.TASK_PRIORITIES,
      DEPARTMENTS: constants.DEPARTMENTS,
      PARTNER_SEGMENTS: constants.PARTNER_SEGMENTS,
      BILLING_CYCLES: constants.BILLING_CYCLES,
      COLLECTION_STATUSES: constants.COLLECTION_STATUSES,
      PRIMARY_ADMIN_EMAILS: constants.PRIMARY_ADMIN_EMAILS
    },
    team,
    clients,
    tasks,
    emails,
    meetings,
    bdProspects,
    aopAccounts
  };
}

const dashboardController = {
  renderLogin(req, res) {
    if (req.user) {
      return res.redirect('/');
    }
    const clientsCount = ClientModel.list().length;
    const openTasksCount = TaskModel.listAll().filter((t) => t.status !== 'Done').length;
    const teamCount = UserModel.listTeam().length;

    return res.render('pages/login', {
      title: 'Telecom BU Sign In · mFilterIt',
      appCredentialsReady: m365Service.hasAppCredentials(),
      stats: {
        clients: clientsCount,
        openTasks: openTasksCount,
        team: teamCount
      },
      errorMessage: req.query.err || ''
    });
  },

  renderDashboard(req, res) {
    const initialState = buildBootstrapPayload(req.user);
    return res.render('pages/dashboard', {
      title: 'mFilterIt · Telecom BU Lead & Ops Tracker',
      user: req.user,
      canSeeAop: initialState.permissions.hasAopAccess,
      isAdmin: initialState.permissions.isAdmin,
      initialStateJson: JSON.stringify(initialState).replace(/</g, '\\u003c')
    });
  },

  getBootstrap(req, res) {
    return res.json({ ok: true, data: buildBootstrapPayload(req.user) });
  },

  resetDemoData(req, res) {
    const mode = req.body?.mode || 'clear';
    if (mode === 'seed') {
      const result = seedWorkspace(true);
      return res.json({ ok: true, result, data: buildBootstrapPayload(req.user) });
    }
    EmailModel.clearSynced();
    MeetingModel.clearAll();
    UserModel.updateAuthConfig({ lastSyncAt: 0, syncVersion: 0 });
    return res.json({ ok: true, data: buildBootstrapPayload(req.user) });
  }
};

module.exports = dashboardController;
