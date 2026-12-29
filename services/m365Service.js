'use strict';

const crypto = require('node:crypto');
const { OWN_DOMAINS } = require('../config/constants');
const M365Model = require('../models/M365Model');
const EmailModel = require('../models/EmailModel');
const MeetingModel = require('../models/MeetingModel');
const ClientModel = require('../models/ClientModel');
const TaskModel = require('../models/TaskModel');
const UserModel = require('../models/UserModel');
const aiService = require('./aiService');

const NOISE_RE =
  /(^|[._-])(no-?reply|do-?not-?reply|noreply|notifications?|notify|mailer-daemon|postmaster|newsletter|news|marketing|updates|alerts?|digest|bounce)([._-]|@)/i;

// Cached App-Only (Client Credentials) Microsoft Graph token (zero Redirect URI required!)
let appTokenCache = { accessToken: '', expiresAt: 0, roles: [] };

function getEnvCreds() {
  return {
    clientId: (process.env.MICROSOFT_CLIENT_ID || process.env.M365_CLIENT_ID || '').trim(),
    tenantId: (process.env.MICROSOFT_TENANT_ID || process.env.M365_TENANT_ID || '').trim(),
    clientSecret: (process.env.MICROSOFT_CLIENT_SECRET || process.env.M365_CLIENT_SECRET || '').trim()
  };
}

function hasAppCredentials() {
  const c = getEnvCreds();
  return Boolean(c.clientId && c.tenantId && c.clientSecret);
}

function hashKey(s) {
  return crypto.createHash('sha1').update(String(s || '')).digest('hex').slice(0, 16);
}

function threadKey(subject) {
  return String(subject || '')
    .toLowerCase()
    .replace(/^\s*((re|fw|fwd|aw|sv|wg)\s*(\[\d+\])?\s*:\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

function ymdOffset(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

async function graphFetch(accessToken, method, pathOrUrl, payload, extraHeaders = {}) {
  if (!accessToken) {
    const err = new Error('Microsoft 365 is not connected.');
    err.code = 'server_not_connected';
    throw err;
  }
  const url = pathOrUrl.startsWith('https://')
    ? pathOrUrl
    : `https://graph.microsoft.com/v1.0${pathOrUrl}`;

  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
    ...extraHeaders
  };
  const opts = { method, headers };
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(payload);
  }

  const resp = await fetch(url, opts);
  const txt = await resp.text();
  let data = {};
  try {
    data = txt ? JSON.parse(txt) : {};
  } catch {
    data = { raw: txt };
  }

  if (!resp.ok) {
    if (resp.status === 401) {
      const err = new Error('Microsoft 365 token expired. Please reconnect.');
      err.code = 'unauthorized';
      throw err;
    }
    const err = new Error(data?.error?.message || `Microsoft Graph HTTP ${resp.status}`);
    err.status = resp.status;
    throw err;
  }
  return data;
}

function parseEml(rawText) {
  const raw = String(rawText || '');
  const splitIdx = raw.search(/\r?\n\r?\n/);
  const hdrBlock = splitIdx !== -1 ? raw.slice(0, splitIdx) : raw;
  const bodyBlock = splitIdx !== -1 ? raw.slice(splitIdx).trim() : '';
  const unfolded = hdrBlock.replace(/\r?\n[ \t]+/g, ' ');

  const hdr = (name) => {
    const re = new RegExp(`^${name}:\\s*(.*)$`, 'im');
    return ((unfolded.match(re) || [])[1] || '').trim();
  };

  const extractEmails = (s) =>
    (String(s || '').match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).map((x) =>
      x.toLowerCase()
    );

  const fromH = hdr('From');
  const sender = extractEmails(fromH)[0] || '';
  const senderName = fromH.replace(/<[^>]*>/g, '').replace(/"/g, '').trim() || sender;
  const recipients = [...new Set([...extractEmails(hdr('To')), ...extractEmails(hdr('Cc'))])];

  const cleanBody = bodyBlock
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const dateHeader = hdr('Date');
  const parsedDate =
    dateHeader && !Number.isNaN(Date.parse(dateHeader))
      ? new Date(dateHeader).toISOString()
      : new Date().toISOString();

  const msgId =
    hdr('Message-ID') ||
    `<eml-${Date.now()}-${Math.random().toString(36).slice(2)}@mfilterit.com>`;

  return {
    id: msgId,
    internetMessageId: msgId,
    senderName,
    sender,
    recipients,
    receivedDateTime: parsedDate,
    subject: hdr('Subject') || '(no subject)',
    summary: cleanBody.slice(0, 500),
    body: (cleanBody || bodyBlock).slice(0, 30000),
    hasAttachments: /Content-Disposition:\s*attachment/i.test(raw)
  };
}

const m365Service = {
  hashKey,
  threadKey,
  graphFetch,
  parseEml,
  hasAppCredentials,

  async getAppOnlyAccessToken(forceRefresh = false) {
    const { clientId, tenantId, clientSecret } = getEnvCreds();
    if (!clientId || !tenantId || !clientSecret) {
      const err = new Error('Microsoft Entra Client ID, Tenant ID, and Client Secret are not configured.');
      err.code = 'server_not_connected';
      throw err;
    }

    if (!forceRefresh && appTokenCache.accessToken && Date.now() < appTokenCache.expiresAt - 120000) {
      return appTokenCache.accessToken;
    }

    const resp = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'client_credentials',
          scope: 'https://graph.microsoft.com/.default'
        })
      }
    );
    const j = await resp.json();
    if (!resp.ok || !j.access_token) {
      throw new Error(j.error_description || j.error || 'Failed to obtain Microsoft Graph app token.');
    }

    let roles = [];
    try {
      const payload = JSON.parse(Buffer.from(j.access_token.split('.')[1], 'base64url').toString());
      roles = Array.isArray(payload.roles) ? payload.roles : [];
    } catch {}

    appTokenCache = {
      accessToken: j.access_token,
      expiresAt: Date.now() + (j.expires_in || 3600) * 1000,
      roles
    };
    return appTokenCache.accessToken;
  },

  async getGraphAuth(userEmail, targetUserOverride = '') {
    const cleanEmail = String(targetUserOverride || userEmail || '').trim().toLowerCase();

    // 1. If user explicitly supplied a delegated token and isn't querying another mailbox, use it
    const userTok = M365Model.getByEmail(userEmail);
    if (userTok?.accessToken && !targetUserOverride) {
      return {
        accessToken: userTok.accessToken,
        userPrefix: '/me',
        mode: userTok.mode || 'token'
      };
    }

    // 2. Otherwise automatically use Entra App-Only Client Credentials (NO Redirect URI needed!)
    if (hasAppCredentials()) {
      const accessToken = await this.getAppOnlyAccessToken(false);
      return {
        accessToken,
        userPrefix: `/users/${encodeURIComponent(cleanEmail)}`,
        mode: 'app_credentials'
      };
    }

    const err = new Error('Microsoft 365 is not connected.');
    err.code = 'server_not_connected';
    throw err;
  },

  async verifyToken(accessToken) {
    const me = await graphFetch(
      accessToken,
      'GET',
      '/me?$select=id,displayName,mail,userPrincipalName'
    );
    const email = String(me.mail || me.userPrincipalName || '').trim().toLowerCase();
    const name = me.displayName || UserModel.formatNameFromEmail(email);

    let inbox = null;
    try {
      const ib = await graphFetch(
        accessToken,
        'GET',
        '/me/mailFolders/inbox?$select=id,totalItemCount,unreadItemCount'
      );
      inbox = { total: ib.totalItemCount || 0, unread: ib.unreadItemCount || 0 };
    } catch {
      inbox = null;
    }

    return { email, name, inbox };
  },

  async createTeamsMeeting(user, payload) {
    const attendees = Array.isArray(payload.attendees) ? payload.attendees : [];
    const subject = String(payload.subject || 'mFilterIt Telecom BU Sync').trim();
    const agenda = String(payload.agenda || '').trim();
    const startLocal = payload.startDateTime;
    const endLocal = payload.endDateTime;

    let joinUrl = '';
    let mode = 'tracker';

    const canCallGraph = Boolean(M365Model.getByEmail(user.email)?.accessToken || hasAppCredentials());

    if (canCallGraph && !payload.openDesktopOnly) {
      const { accessToken, userPrefix } = await this.getGraphAuth(user.email);
      const htmlBody = agenda
        ? `<p>${agenda.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`
        : '<p>Scheduled from mFilterIt Telecom BU Tracker.</p>';

      const ev = await graphFetch(accessToken, 'POST', `${userPrefix}/events`, {
        subject,
        body: { contentType: 'HTML', content: htmlBody },
        start: { dateTime: startLocal, timeZone: 'Asia/Kolkata' },
        end: { dateTime: endLocal, timeZone: 'Asia/Kolkata' },
        attendees: attendees.map((addr) => ({
          emailAddress: { address: addr },
          type: 'required'
        })),
        isOnlineMeeting: true,
        onlineMeetingProvider: 'teamsForBusiness'
      });

      joinUrl = ev?.onlineMeeting?.joinUrl || ev?.webLink || '';
      mode = 'graph';
    } else if (payload.openDesktopOnly || payload.generateTeamsLink) {
      const qs = new URLSearchParams({
        subject,
        attendees: attendees.join(','),
        startTime: payload.startIsoUtc || new Date(startLocal).toISOString(),
        endTime: payload.endIsoUtc || new Date(endLocal).toISOString(),
        content: agenda || 'Scheduled from mFilterIt Telecom BU Tracker'
      });
      joinUrl = `https://teams.microsoft.com/l/meeting/new?${qs.toString()}`;
      mode = 'teams_web';
    }

    const teamEmails = attendees.filter((a) => OWN_DOMAINS.some((d) => a.endsWith('@' + d)));
    const extEmails = attendees.filter((a) => !OWN_DOMAINS.some((d) => a.endsWith('@' + d)));

    const saved = MeetingModel.upsert({
      id: 'mt-teams-' + Date.now().toString(36),
      clientId: payload.clientId || '',
      external: extEmails.length > 0 || Boolean(payload.clientId),
      subject,
      start: startLocal,
      organizer: user.name || user.email,
      ours: teamEmails.length ? teamEmails : [user.email],
      link: joinUrl || 'https://teams.microsoft.com/',
      cancelled: false,
      allDay: false
    });

    return { meeting: saved, joinUrl, mode };
  },

  async fetchFullMessageBody(user, emailDoc) {
    if (emailDoc.body) return emailDoc.body;
    if (!emailDoc.uri) return emailDoc.preview || '';

    const { accessToken, userPrefix } = await this.getGraphAuth(user.email);
    const msgId = decodeURIComponent(
      String(emailDoc.uri).replace('mail:///messages/', '')
    ).trim();
    if (!msgId) return emailDoc.preview || '';

    const m = await graphFetch(
      accessToken,
      'GET',
      `${userPrefix}/messages/${encodeURIComponent(msgId)}?$select=id,subject,body,bodyPreview,hasAttachments`
    );
    let content = String(m?.body?.content || m?.bodyPreview || emailDoc.preview || '');
    if (/html/i.test(m?.body?.contentType || '')) {
      content = content
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<(br|\/p|\/div|\/li|\/tr)[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }
    EmailModel.updateBody(emailDoc.id, content);
    return content;
  },

  async syncLiveMailbox(user, targetEmailOverride = '') {
    const syncEmail = String(targetEmailOverride || user.email).trim().toLowerCase();
    const { accessToken, userPrefix } = await this.getGraphAuth(user.email, targetEmailOverride);

    const mFrom = ymdOffset(-7);
    const mTo = ymdOffset(8);
    const clients = ClientModel.list();
    let meetingsCount = 0;
    let emailsRead = 0;
    let tasksCreated = 0;

    // 1. Calendar sync (±7 days)
    const calQs = new URLSearchParams({
      startDateTime: `${mFrom}T00:00:00Z`,
      endDateTime: `${mTo}T23:59:59Z`,
      $top: '80',
      $select: 'id,subject,start,end,organizer,attendees,webLink,onlineMeeting,isCancelled,isAllDay'
    });
    const calRes = await graphFetch(
      accessToken,
      'GET',
      `${userPrefix}/calendarView?${calQs.toString()}`,
      undefined,
      { Prefer: 'outlook.timezone="Asia/Kolkata"' }
    );

    for (const ev of calRes.value || []) {
      if (ev.isAllDay) continue;
      const atts = (ev.attendees || [])
        .map((a) => String(a?.emailAddress?.address || '').toLowerCase())
        .filter(Boolean);
      const matched = ClientModel.matchClient(atts);
      const ext = atts.some((a) => !OWN_DOMAINS.includes(a.split('@')[1]));
      const ours = atts.filter((a) => Boolean(UserModel.findByEmail(a)));
      MeetingModel.upsert({
        id: 'mt-' + hashKey(ev.id),
        clientId: matched?.client?.id || '',
        external: ext,
        subject: ev.subject || '(No title)',
        start: String(ev.start?.dateTime || '').slice(0, 19),
        organizer: ev.organizer?.emailAddress?.name || ev.organizer?.emailAddress?.address || '',
        ours: ours.length ? ours : [syncEmail],
        link: ev.onlineMeeting?.joinUrl || ev.webLink || '',
        cancelled: Boolean(ev.isCancelled),
        allDay: false
      });
      meetingsCount++;
    }

    // 2. Recent emails (last 7 days)
    const after = ymdOffset(-7);
    const msgQs = new URLSearchParams({
      $top: '60',
      $filter: `receivedDateTime ge ${after}T00:00:00Z`,
      $orderby: 'receivedDateTime desc',
      $select:
        'id,internetMessageId,subject,bodyPreview,from,sender,toRecipients,ccRecipients,receivedDateTime,webLink,hasAttachments,isDraft'
    });
    const msgRes = await graphFetch(accessToken, 'GET', `${userPrefix}/messages?${msgQs.toString()}`);

    const freshMessages = [];
    for (const m of msgRes.value || []) {
      if (m.isDraft) continue;
      const eid = hashKey(m.internetMessageId || m.id);
      if (EmailModel.isSeen(eid)) continue;

      const fromObj = (m.from || m.sender || {}).emailAddress || {};
      const sender = String(fromObj.address || '').toLowerCase();
      const recipients = [...(m.toRecipients || []), ...(m.ccRecipients || [])]
        .map((r) => String(r?.emailAddress?.address || '').toLowerCase())
        .filter(Boolean);

      freshMessages.push({
        eid,
        id: m.id,
        internetMessageId: m.internetMessageId || m.id,
        senderName: fromObj.name || sender,
        sender,
        recipients,
        receivedDateTime: m.receivedDateTime || new Date().toISOString(),
        subject: m.subject || '(no subject)',
        summary: m.bodyPreview || '',
        webLink: m.webLink || '',
        uri: 'mail:///messages/' + encodeURIComponent(String(m.id || '')),
        hasAttachments: Boolean(m.hasAttachments)
      });
    }

    const analyzed = aiService.extractFromMessageBatch(freshMessages);
    for (const item of analyzed) {
      const m = item.message;
      const isNoise = NOISE_RE.test(m.sender);
      const addrs = [m.sender, ...m.recipients];
      const matched = ClientModel.matchClient(addrs, m.subject, m.sender);
      const client = matched?.client || null;
      const fromMe = m.sender === syncEmail;

      let madeHere = 0;
      if (!isNoise) {
        for (const t of item.tasks) {
          const ownerMember = UserModel.findByEmail(t.ownerEmail);
          const ownerId =
            ownerMember?.id ||
            (fromMe ? '' : user.id) ||
            (client
              ? t.track === 'Commercial'
                ? client.salesId || client.ownerId
                : client.ownerId || client.salesId
              : user.id);

          TaskModel.create(
            {
              title: t.title,
              clientId: client?.id || '',
              ownerId: ownerId || user.id,
              track: t.track,
              priority: t.priority,
              due: t.due,
              status: t.status,
              direct: true,
              by: fromMe ? syncEmail : '',
              source: {
                from: m.senderName || m.sender,
                subject: m.subject,
                date: String(m.receivedDateTime || '').slice(0, 10),
                link: m.webLink || '',
                eid: m.eid
              }
            },
            user
          );
          madeHere++;
          tasksCreated++;
        }
      }

      const ownerIds = [
        ...new Set([user.id, ...addrs.map((a) => UserModel.findByEmail(a)?.id)].filter(Boolean))
      ];

      EmailModel.upsert({
        id: m.eid,
        scope: client ? 'common' : 'restricted',
        owners: ownerIds,
        clientId: client?.id || '',
        direct: addrs.includes(syncEmail),
        noise: isNoise,
        needsReply: fromMe && item.needsReply,
        thread: threadKey(m.subject),
        from: m.senderName || m.sender,
        fromAddr: m.sender,
        to: m.recipients,
        subject: m.subject,
        at: Date.parse(m.receivedDateTime) || Date.now(),
        preview: m.summary,
        link: m.webLink,
        uri: m.uri,
        hasAtt: m.hasAttachments,
        tasks: madeHere
      });

      EmailModel.markSeen(m.eid);
      if (client) {
        const ts = Date.parse(m.receivedDateTime) || Date.now();
        if (ts > (client.lastEmailAt || 0)) {
          ClientModel.update(client.id, { lastEmailAt: ts });
        }
      }
      emailsRead++;
    }

    EmailModel.pruneOlderThanDays(90);
    const now = Date.now();
    UserModel.updateAuthConfig({ lastSyncAt: now, syncVersion: 2 });

    return {
      mailbox: syncEmail,
      emailsRead,
      tasksCreated,
      meetingsCount,
      lastSyncAt: now,
      clientsChecked: clients.length
    };
  },

  async discoverClientsFromMailbox(user) {
    const { accessToken, userPrefix } = await this.getGraphAuth(user.email);

    const since = ymdOffset(-30);
    const qs = new URLSearchParams({
      $top: '100',
      $filter: `receivedDateTime ge ${since}T00:00:00Z`,
      $orderby: 'receivedDateTime desc',
      $select: 'id,subject,from,sender,toRecipients,ccRecipients'
    });
    const res = await graphFetch(accessToken, 'GET', `${userPrefix}/messages?${qs.toString()}`);

    const genericRe =
      /(^|\.)(gmail|yahoo|outlook|hotmail|live|icloud|linkedin|google|microsoft|office|zoom|teams|slack|notion|atlassian|hubspot|salesforce|mailchimp|sendgrid|amazonses|github|apple|facebookmail|naukri|indeed)\./i;

    const existingClients = ClientModel.list();
    const domainsMap = new Map();

    for (const m of res.value || []) {
      const fromAddr = String((m.from || m.sender)?.emailAddress?.address || '').toLowerCase();
      const recips = [...(m.toRecipients || []), ...(m.ccRecipients || [])]
        .map((r) => String(r?.emailAddress?.address || '').toLowerCase())
        .filter(Boolean);
      const all = [...new Set([fromAddr, ...recips].filter(Boolean))];

      const extDoms = [
        ...new Set(
          all
            .map((a) => a.split('@')[1])
            .filter((d) => d && !OWN_DOMAINS.includes(d) && !genericRe.test(d))
        )
      ];
      const podAddrs = all.filter(
        (a) => OWN_DOMAINS.includes(a.split('@')[1]) && !UserModel.findByEmail(a)
      );

      for (const dom of extDoms) {
        if (!domainsMap.has(dom)) {
          domainsMap.set(dom, { domain: dom, count: 0, pods: new Set() });
        }
        const entry = domainsMap.get(dom);
        entry.count++;
        podAddrs.forEach((p) => entry.pods.add(p));
      }
    }

    const suggestions = [];
    for (const [dom, info] of domainsMap.entries()) {
      if (info.count < 2) continue;
      const alreadyTracked = existingClients.some((c) => (c.domains || []).includes(dom));
      if (alreadyTracked) continue;
      const base = dom.split('.')[0];
      suggestions.push({
        name: base.charAt(0).toUpperCase() + base.slice(1),
        domains: [dom],
        pods: [...info.pods].slice(0, 3),
        count: info.count
      });
    }

    return suggestions.sort((a, b) => b.count - a.count).slice(0, 20);
  }
};

module.exports = m365Service;
