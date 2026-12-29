'use strict';

const AopModel = require('../models/AopModel');
const UserModel = require('../models/UserModel');
const csvService = require('../services/csvService');

const aopController = {
  list(req, res) {
    const cfg = UserModel.getAuthConfig();
    return res.json({
      ok: true,
      currency: cfg.currency,
      sheetUrl: cfg.sheetUrl,
      accounts: AopModel.list()
    });
  },

  create(req, res, next) {
    try {
      const account = AopModel.create(req.body || {}, req.user);
      return res.status(201).json({ ok: true, account });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  update(req, res, next) {
    try {
      const account = AopModel.update(req.params.id, req.body || {});
      if (!account) {
        return res.status(404).json({ ok: false, error: 'Partner account not found.' });
      }
      return res.json({ ok: true, account });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  remove(req, res) {
    const ok = AopModel.delete(req.params.id);
    if (!ok) {
      return res.status(404).json({ ok: false, error: 'Partner account not found.' });
    }
    return res.json({ ok: true });
  },

  setCurrency(req, res) {
    const cur = req.body?.currency === 'INR' ? 'INR' : 'USD';
    UserModel.updateAuthConfig({ currency: cur });
    return res.json({ ok: true, currency: cur });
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
      const count = csvService.importAopRows(rawCsv, req.user);
      return res.json({
        ok: true,
        count,
        accounts: AopModel.list()
      });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  }
};

module.exports = aopController;
