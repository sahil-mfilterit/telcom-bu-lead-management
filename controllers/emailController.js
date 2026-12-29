'use strict';

const EmailModel = require('../models/EmailModel');
const TaskModel = require('../models/TaskModel');
const ClientModel = require('../models/ClientModel');
const UserModel = require('../models/UserModel');
const m365Service = require('../services/m365Service');
const aiService = require('../services/aiService');

const emailController = {
  list(req, res) {
    const tasksAll = TaskModel.listAll();
    const emails = EmailModel.listVisibleForUser(req.user, tasksAll);
    return res.json({ ok: true, emails });
  },

  async getBody(req, res, next) {
    try {
      const email = EmailModel.findById(req.params.id, true);
      if (!email) {
        return res.status(404).json({ ok: false, error: 'Email not found.' });
      }
      const tasksAll = TaskModel.listAll();
      if (!EmailModel.canUserSeeEmail(email, req.user, tasksAll)) {
        return res.status(403).json({ ok: false, error: 'You do not have access to this email.' });
      }
      let body = email.body;
      if (!body) {
        try {
          body = await m365Service.fetchFullMessageBody(req.user, email);
        } catch {
          body = email.preview || '';
        }
      }
      return res.json({ ok: true, body: body || email.preview || '' });
    } catch (err) {
      return next(err);
    }
  },

  updateShare(req, res) {
    const email = EmailModel.findById(req.params.id, false);
    if (!email) {
      return res.status(404).json({ ok: false, error: 'Email not found.' });
    }
    const tasksAll = TaskModel.listAll();
    if (!EmailModel.canUserSeeEmail(email, req.user, tasksAll)) {
      return res.status(403).json({ ok: false, error: 'Not authorized to share this email.' });
    }
    const sharedWith = Array.isArray(req.body?.sharedWith) ? req.body.sharedWith : [];
    const updated = EmailModel.updateSharedWith(email.id, sharedWith);
    return res.json({ ok: true, email: updated });
  },

  async uploadEml(req, res, next) {
    try {
      const files = req.files || [];
      const rawInputs = files.length
        ? files.map((f) => f.buffer.toString('utf8'))
        : req.body?.raw
        ? [String(req.body.raw)]
        : [];

      if (!rawInputs.length) {
        return res.status(400).json({ ok: false, error: 'Upload at least one .eml file.' });
      }

      let imported = 0;
      let tasksMade = 0;

      for (const raw of rawInputs) {
        const parsedMsg = m365Service.parseEml(raw);
        const eid = m365Service.hashKey(parsedMsg.internetMessageId || parsedMsg.id);
        const addrs = [parsedMsg.sender, ...(parsedMsg.recipients || [])].filter(Boolean);

        const extracted = await aiService.extractFromEmailText(
          `From: ${parsedMsg.senderName} <${parsedMsg.sender}>\nTo: ${(parsedMsg.recipients || []).join(', ')}\nSubject: ${parsedMsg.subject}\n\n${parsedMsg.body || parsedMsg.summary}`
        );

        const clientMatch =
          extracted.matchedClient ||
          ClientModel.matchClient(addrs, extracted.clientGuess, parsedMsg.sender);
        const clientId = clientMatch?.id || clientMatch?.client?.id || '';

        const createdTasks = [];
        for (const t of extracted.tasks || []) {
          if (!t.title) continue;
          const task = TaskModel.create(
            {
              title: t.title,
              clientId,
              ownerId: t.ownerId || req.user.id,
              track: t.track || 'Operations',
              priority: t.priority || 'Medium',
              due: t.due || '',
              status: t.status || 'Open',
              direct: true,
              source: {
                from: parsedMsg.senderName || parsedMsg.sender,
                subject: parsedMsg.subject,
                date: String(parsedMsg.receivedDateTime || '').slice(0, 10),
                eid
              }
            },
            req.user
          );
          createdTasks.push(task);
          tasksMade++;
        }

        const ownerIds = [
          ...new Set(
            [req.user.id, ...addrs.map((a) => UserModel.findByEmail(a)?.id)].filter(Boolean)
          )
        ];

        EmailModel.upsert({
          id: eid,
          scope: clientId ? 'common' : 'restricted',
          owners: ownerIds,
          clientId,
          direct: true,
          noise: false,
          needsReply: false,
          thread: m365Service.threadKey(parsedMsg.subject),
          from: parsedMsg.senderName || parsedMsg.sender,
          fromAddr: parsedMsg.sender,
          to: parsedMsg.recipients || [],
          subject: parsedMsg.subject,
          at: Date.parse(parsedMsg.receivedDateTime) || Date.now(),
          preview: parsedMsg.summary,
          body: parsedMsg.body,
          uri: 'mail:///messages/' + eid,
          hasAtt: parsedMsg.hasAttachments,
          tasks: createdTasks.length
        });
        EmailModel.markSeen(eid);
        imported++;
      }

      return res.json({ ok: true, imported, tasksMade });
    } catch (err) {
      return next(err);
    }
  }
};

module.exports = emailController;
