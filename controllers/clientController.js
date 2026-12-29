'use strict';

const ClientModel = require('../models/ClientModel');
const csvService = require('../services/csvService');

const clientController = {
  list(req, res) {
    return res.json({ ok: true, clients: ClientModel.list() });
  },

  create(req, res, next) {
    try {
      const client = ClientModel.create(req.body || {});
      return res.status(201).json({ ok: true, client });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  update(req, res, next) {
    try {
      const client = ClientModel.update(req.params.id, req.body || {});
      if (!client) {
        return res.status(404).json({ ok: false, error: 'Client not found.' });
      }
      return res.json({ ok: true, client });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  remove(req, res) {
    const ok = ClientModel.delete(req.params.id);
    if (!ok) {
      return res.status(404).json({ ok: false, error: 'Client not found.' });
    }
    return res.json({ ok: true });
  },

  bulkImport(req, res, next) {
    try {
      const result = csvService.importClientRows(req.body?.text || '');
      return res.json({
        ok: true,
        ...result,
        clients: ClientModel.list()
      });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  }
};

module.exports = clientController;
