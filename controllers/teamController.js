'use strict';

const UserModel = require('../models/UserModel');

const teamController = {
  list(req, res) {
    return res.json({ ok: true, team: UserModel.listTeam() });
  },

  create(req, res, next) {
    try {
      const member = UserModel.createOrUpdateMember(req.body || {});
      return res.status(201).json({ ok: true, member, team: UserModel.listTeam() });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  update(req, res, next) {
    try {
      const member = UserModel.updateMember(req.params.id, req.body || {});
      if (!member) {
        return res.status(404).json({ ok: false, error: 'Team member not found.' });
      }
      return res.json({ ok: true, member, team: UserModel.listTeam() });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  remove(req, res, next) {
    try {
      const block = Boolean(req.query.block === '1' || req.body?.block);
      const ok = UserModel.deleteMember(req.params.id, block);
      if (!ok) {
        return res.status(404).json({ ok: false, error: 'Team member not found.' });
      }
      return res.json({ ok: true, team: UserModel.listTeam() });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  }
};

module.exports = teamController;
