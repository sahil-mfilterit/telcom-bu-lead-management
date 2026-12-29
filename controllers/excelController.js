'use strict';

const excelStore = require('../config/excelStore');
const UserModel = require('../models/UserModel');
const m365Service = require('../services/m365Service');

const excelController = {
  async status(_req, res) {
    await excelStore.reloadIfChanged(false);
    const cfg = UserModel.getAuthConfig();
    return res.json({
      ok: true,
      excel: {
        ...excelStore.getStats(),
        oneDrivePath: cfg.oneDrivePath || '',
        oneDriveOwner: cfg.oneDriveOwner || ''
      }
    });
  },

  async download(_req, res, next) {
    try {
      const buf = await excelStore.exportBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="telecom-bu-data.xlsx"'
      );
      return res.send(Buffer.from(buf));
    } catch (err) {
      return next(err);
    }
  },

  async upload(req, res, next) {
    try {
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({
          ok: false,
          error: 'Please select a Microsoft Excel (.xlsx) file to upload.'
        });
      }
      const mode = req.body?.mode === 'merge' ? 'merge' : 'replace';
      const result = await excelStore.importFromBuffer(req.file.buffer, mode);
      return res.json({
        ok: true,
        ...result,
        excel: excelStore.getStats()
      });
    } catch (err) {
      err.status = 400;
      return next(err);
    }
  },

  async reload(_req, res, next) {
    try {
      await excelStore.reloadIfChanged(true);
      return res.json({
        ok: true,
        excel: excelStore.getStats()
      });
    } catch (err) {
      return next(err);
    }
  },

  async listOneDriveExcelFiles(req, res, next) {
    try {
      const ownerEmail = String(req.query.ownerEmail || req.user.email).trim().toLowerCase();
      const { accessToken, userPrefix, mode } = await m365Service.getGraphAuth(
        req.user.email,
        ownerEmail !== req.user.email ? ownerEmail : ''
      );
      const files = [];

      // 1. Walk OneDrive root & top-level folders (works with App-Only Files.Read.All — /search is blocked for app-only tokens)
      const collectFromFolder = async (folderGraphPath, prefixPath) => {
        const res = await m365Service.graphFetch(
          accessToken,
          'GET',
          `${folderGraphPath}?$top=50&$select=id,name,webUrl,lastModifiedDateTime,folder,file`
        );
        const folders = [];
        for (const it of res.value || []) {
          const relPath = prefixPath ? `${prefixPath}/${it.name}` : it.name;
          if (it.folder) {
            folders.push({ id: it.id, relPath });
          } else if (/\.xlsx$/i.test(it.name || '')) {
            files.push({
              id: it.id,
              name: it.name,
              ownerEmail,
              source: `OneDrive (${ownerEmail.split('@')[0]})`,
              pathOrUrl: relPath,
              webUrl: it.webUrl || '',
              modified: it.lastModifiedDateTime || ''
            });
          }
        }
        return folders;
      };

      try {
        const topFolders = await collectFromFolder(`${userPrefix}/drive/root/children`, '');
        for (const f of topFolders.slice(0, 10)) {
          try {
            await collectFromFolder(`${userPrefix}/drive/items/${encodeURIComponent(f.id)}/children`, f.relPath);
          } catch {}
        }
      } catch (e) {
        console.warn('[OneDrive browse]', e.message);
      }

      // 2. Shared with me (works for delegated tokens; safe fallback for app_credentials)
      if (mode !== 'app_credentials') {
        try {
          const shared = await m365Service.graphFetch(
            accessToken,
            'GET',
            `${userPrefix}/drive/sharedWithMe?$top=30`
          );
          for (const it of shared.value || []) {
            if (!/\.xlsx$/i.test(it.name || '')) continue;
            files.push({
              id: it.id,
              name: it.name,
              ownerEmail,
              source: 'Shared with me',
              pathOrUrl: it.webUrl || '',
              webUrl: it.webUrl || '',
              modified: it.lastModifiedDateTime || ''
            });
          }
        } catch {}
      }

      return res.json({ ok: true, ownerEmail, files });
    } catch (err) {
      if (err.code === 'server_not_connected') {
        return res.status(400).json({ ok: false, code: 'server_not_connected', error: err.message });
      }
      return next(err);
    }
  },

  async pullLiveWorkbookValues(accessToken, baseItemUrl, mode = 'smart') {
    const wsResp = await fetch(
      `${baseItemUrl}/workbook/worksheets?$select=id,name`,
      {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Cache-Control': 'no-cache'
        }
      }
    );
    if (!wsResp.ok) {
      throw new Error(`Workbook API unavailable (HTTP ${wsResp.status})`);
    }
    const wsJson = await wsResp.json();
    const sheets = wsJson.value || [];
    if (!sheets.length) {
      throw new Error('Workbook has no worksheets');
    }

    // Fetch live cell values directly from Excel Online in parallel (zero OneDrive save delay!)
    const sheetValuesByName = {};
    await Promise.all(
      sheets.map(async (ws) => {
        if (String(ws.name || '').toLowerCase() === 'config') return;
        const safeName = encodeURIComponent(String(ws.name).replace(/'/g, "''"));
        const rngResp = await fetch(
          `${baseItemUrl}/workbook/worksheets('${safeName}')/usedRange(valuesOnly=true)?$select=values`,
          {
            cache: 'no-store',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Cache-Control': 'no-cache'
            }
          }
        );
        if (rngResp.ok) {
          const rngJson = await rngResp.json();
          if (Array.isArray(rngJson.values)) {
            sheetValuesByName[ws.name] = rngJson.values;
          }
        }
      })
    );

    return excelStore.importFromSheetValues(sheetValuesByName, mode);
  },

  async pullOneDriveWorkbook(user, { pathOrUrl, ownerEmail, mode = 'smart' } = {}) {
    const cfg = UserModel.getAuthConfig();
    const rawTarget = String(pathOrUrl || cfg.oneDrivePath || '').trim();
    const cleanOwner = String(ownerEmail || cfg.oneDriveOwner || user.email).trim().toLowerCase();

    if (!rawTarget) {
      throw new Error(
        'Enter a OneDrive file path (e.g. Documents/telecom-bu-data.xlsx) or a SharePoint/OneDrive sharing link.'
      );
    }

    const { accessToken, userPrefix } = await m365Service.getGraphAuth(
      user.email,
      cleanOwner !== user.email ? cleanOwner : ''
    );

    let baseItemUrl = '';
    if (/^https?:\/\//i.test(rawTarget)) {
      const b64 = Buffer.from(rawTarget, 'utf8').toString('base64url');
      baseItemUrl = `https://graph.microsoft.com/v1.0/shares/u!${b64}/driveItem`;
    } else {
      const cleanPath = rawTarget.replace(/^\/+/, '');
      const encoded = cleanPath.split('/').map(encodeURIComponent).join('/');
      baseItemUrl = `https://graph.microsoft.com/v1.0${userPrefix}/drive/root:/${encoded}:`;
    }

    const resolvedMode = ['smart', 'merge', 'replace'].includes(mode) ? mode : 'smart';
    let result = null;
    let source = 'workbook_live';

    // 1. Try Microsoft Graph Live Excel Workbook API first (instant real-time edits from Excel Online!)
    try {
      result = await excelController.pullLiveWorkbookValues(
        accessToken,
        baseItemUrl,
        resolvedMode
      );
    } catch (liveErr) {
      console.warn('[OneDrive Live Workbook fallback to /content]', liveErr.message);
      source = 'file_content';
      const resp = await fetch(`${baseItemUrl}/content`, {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Cache-Control': 'no-cache'
        }
      });
      if (!resp.ok) {
        const errTxt = await resp.text().catch(() => '');
        throw new Error(
          resp.status === 401
            ? 'Microsoft 365 token expired or missing Files.Read.All permission.'
            : `Could not fetch OneDrive Excel file (HTTP ${resp.status}). ${errTxt.slice(0, 140)}`
        );
      }

      const arrBuf = await resp.arrayBuffer();
      result = await excelStore.importFromBuffer(Buffer.from(arrBuf), resolvedMode);
    }

    UserModel.updateAuthConfig({
      oneDrivePath: rawTarget,
      oneDriveOwner: cleanOwner,
      lastSyncAt: Date.now()
    });

    return {
      ...result,
      source,
      oneDrivePath: rawTarget,
      oneDriveOwner: cleanOwner,
      excel: excelStore.getStats()
    };
  },

  async syncFromOneDrive(req, res, next) {
    try {
      const result = await excelController.pullOneDriveWorkbook(req.user, {
        pathOrUrl: req.body?.pathOrUrl,
        ownerEmail: req.body?.ownerEmail,
        mode: req.body?.mode || 'smart'
      });
      return res.json({ ok: true, ...result });
    } catch (err) {
      err.status = err.status || 400;
      return next(err);
    }
  }
};

module.exports = excelController;
