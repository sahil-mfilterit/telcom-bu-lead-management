'use strict';

const TaskModel = require('../models/TaskModel');
const EmailModel = require('../models/EmailModel');
const aiService = require('../services/aiService');

const taskController = {
  list(req, res) {
    const emailsAll = EmailModel.listAll(false);
    const tasks = TaskModel.listVisibleForUser(req.user, emailsAll);
    return res.json({ ok: true, tasks });
  },

  create(req, res, next) {
    try {
      const task = TaskModel.create(req.body || {}, req.user);
      return res.status(201).json({ ok: true, task });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  bulkCreate(req, res, next) {
    try {
      const list = Array.isArray(req.body?.tasks) ? req.body.tasks : [];
      const source = req.body?.source || null;
      const created = [];
      for (const item of list) {
        if (!item?.title || !String(item.title).trim()) continue;
        created.push(TaskModel.create({ ...item, source }, req.user));
      }
      return res.status(201).json({ ok: true, tasks: created });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  update(req, res, next) {
    try {
      const id = req.params.id;
      const patch = req.body || {};

      // Server-side enforcement: closing a non-technical task manually requires a closeNote
      const existing = TaskModel.findById(id);
      if (!existing) {
        return res.status(404).json({ ok: false, error: 'Task not found.' });
      }
      if (
        patch.status === 'Done' &&
        existing.status !== 'Done' &&
        existing.track !== 'Technical' &&
        (!patch.closeNote || String(patch.closeNote).trim().length < 3)
      ) {
        return res.status(400).json({
          ok: false,
          error: 'Closing a task requires a short comment (at least 3 characters).'
        });
      }

      const task = TaskModel.update(id, patch, req.user);
      return res.json({ ok: true, task });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  addUpdate(req, res, next) {
    try {
      const task = TaskModel.addUpdate(req.params.id, req.body || {}, req.user);
      if (!task) {
        return res.status(404).json({ ok: false, error: 'Task not found.' });
      }
      return res.status(201).json({ ok: true, task });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  remove(req, res) {
    const deleted = TaskModel.delete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Task not found.' });
    }
    return res.json({ ok: true });
  },

  async parseTaskMaker(req, res, next) {
    try {
      const text = String(req.body?.text || '').trim();
      if (!text) {
        return res.status(400).json({ ok: false, error: 'Enter a task note first.' });
      }
      const parsed = await aiService.parseTaskNote(text, req.user);
      return res.json({ ok: true, parsed });
    } catch (err) {
      return next(err);
    }
  },

  async extractFromEmail(req, res, next) {
    try {
      const text = String(req.body?.text || '').trim();
      if (!text) {
        return res.status(400).json({ ok: false, error: 'Paste an email first.' });
      }
      const result = await aiService.extractFromEmailText(text);
      return res.json({ ok: true, result });
    } catch (err) {
      return next(err);
    }
  }
};

module.exports = taskController;
