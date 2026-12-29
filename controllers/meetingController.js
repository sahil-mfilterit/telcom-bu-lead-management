'use strict';

const MeetingModel = require('../models/MeetingModel');
const m365Service = require('../services/m365Service');

const meetingController = {
  list(req, res) {
    return res.json({ ok: true, meetings: MeetingModel.list() });
  },

  async scheduleTeamsMeeting(req, res, next) {
    try {
      const payload = req.body || {};
      if (!payload.subject || !String(payload.subject).trim()) {
        return res.status(400).json({ ok: false, error: 'Meeting title is required.' });
      }
      const result = await m365Service.createTeamsMeeting(req.user, payload);
      return res.status(201).json({ ok: true, ...result });
    } catch (err) {
      return next(err);
    }
  },

  remove(req, res) {
    const ok = MeetingModel.delete(req.params.id);
    if (!ok) {
      return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    }
    return res.json({ ok: true });
  }
};

module.exports = meetingController;
