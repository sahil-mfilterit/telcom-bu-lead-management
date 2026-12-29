'use strict';

const express = require('express');
const multer = require('multer');
const router = express.Router();

const { requireAuth, requireAdmin, requireAopAccess } = require('../middleware/auth');
const dashboardController = require('../controllers/dashboardController');
const taskController = require('../controllers/taskController');
const clientController = require('../controllers/clientController');
const teamController = require('../controllers/teamController');
const aopController = require('../controllers/aopController');
const bdController = require('../controllers/bdController');
const emailController = require('../controllers/emailController');
const meetingController = require('../controllers/meetingController');
const excelController = require('../controllers/excelController');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 20 }
});

router.use(requireAuth);

// Full workspace state bootstrap
router.get('/bootstrap', dashboardController.getBootstrap);
router.post('/workspace/reset', requireAdmin, dashboardController.resetDemoData);

// Microsoft Excel (.xlsx) Workbook — Single Source of Truth (Download, Upload, Reload, OneDrive Sync)
router.get('/excel/status', excelController.status);
router.get('/excel/download', excelController.download);
router.post('/excel/upload', upload.single('file'), excelController.upload);
router.post('/excel/reload', excelController.reload);
router.get('/excel/onedrive-files', excelController.listOneDriveExcelFiles);
router.post('/excel/sync-onedrive', excelController.syncFromOneDrive);

// Tasks (Operations, Commercial, Technical) + AI Helpers
router.get('/tasks', taskController.list);
router.post('/tasks', taskController.create);
router.post('/tasks/bulk', taskController.bulkCreate);
router.post('/tasks/parse-note', taskController.parseTaskMaker);
router.post('/tasks/extract-email', taskController.extractFromEmail);
router.patch('/tasks/:id', taskController.update);
router.post('/tasks/:id/updates', taskController.addUpdate);
router.delete('/tasks/:id', taskController.remove);

// Clients
router.get('/clients', clientController.list);
router.post('/clients', clientController.create);
router.post('/clients/bulk', clientController.bulkImport);
router.patch('/clients/:id', clientController.update);
router.delete('/clients/:id', clientController.remove);

// Team (read for all authenticated Telecom BU members; write strictly Admin-only)
router.get('/team', teamController.list);
router.post('/team', requireAdmin, teamController.create);
router.patch('/team/:id', requireAdmin, teamController.update);
router.delete('/team/:id', requireAdmin, teamController.remove);

// AOP & Revenue + YTD Collection (server-enforced RBAC!)
router.get('/aop', requireAopAccess, aopController.list);
router.post('/aop', requireAopAccess, aopController.create);
router.patch('/aop/currency', requireAopAccess, aopController.setCurrency);
router.post('/aop/import', requireAopAccess, aopController.importSheetOrCsv);
router.patch('/aop/:id', requireAopAccess, aopController.update);
router.delete('/aop/:id', requireAopAccess, aopController.remove);

// BD Pipeline
router.get('/bd', bdController.list);
router.post('/bd', bdController.create);
router.post('/bd/import', bdController.importSheetOrCsv);
router.patch('/bd/:id', bdController.update);
router.delete('/bd/:id', bdController.remove);

// Emails
router.get('/emails', emailController.list);
router.get('/emails/:id/body', emailController.getBody);
router.patch('/emails/:id/share', emailController.updateShare);
router.post('/emails/upload-eml', upload.array('files', 20), emailController.uploadEml);

// Meetings
router.get('/meetings', meetingController.list);
router.post('/meetings/teams', meetingController.scheduleTeamsMeeting);
router.delete('/meetings/:id', meetingController.remove);

module.exports = router;
