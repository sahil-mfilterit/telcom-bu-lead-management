'use strict';

const BdModel = require('../models/BdModel');
const UserModel = require('../models/UserModel');
const csvService = require('../services/csvService');

const bdController = {
  list(req, res) {
    return res.json({ ok: true, prospects: BdModel.list() });
  },

  create(req, res, next) {
    try {
      const prospect = BdModel.create(req.body || {}, req.user);
      return res.status(201).json({ ok: true, prospect });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  update(req, res, next) {
    try {
      const prospect = BdModel.update(req.params.id, req.body || {});
      if (!prospect) {
        return res.status(404).json({ ok: false, error: 'Prospect not found.' });
      }
      return res.json({ ok: true, prospect });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  remove(req, res) {
    const ok = BdModel.delete(req.params.id);
    if (!ok) {
      return res.status(404).json({ ok: false, error: 'Prospect not found.' });
    }
    return res.json({ ok: true });
  },

  async importSheetOrCsv(req, res, next) {
    try {
      const { url, csv } = req.body || {};
      if (url) {
        UserModel.updateAuthConfig({ sheetUrl: String(url).trim() });
      }
      let rawCsv = String(csv || '').trim();
      if (!rawCsv && url) {
        rawCsv = await csvService.fetchCsvFromUrl(url);
      }
      if (!rawCsv) {
        return res.status(400).json({
          ok: false,
          error: 'Paste rows or provide a published Google Sheets CSV URL.'
        });
      }
      const count = csvService.importBdRows(rawCsv, req.user);
      return res.json({
        ok: true,
        count,
        prospects: BdModel.list()
      });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  }
};

module.exports = bdController;
