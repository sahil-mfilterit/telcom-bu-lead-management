'use strict';

const express = require('express');
const multer = require('multer');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const m365Controller = require('../controllers/m365Controller');
const emailController = require('../controllers/emailController');
const meetingController = require('../controllers/meetingController');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 20 }
});

router.use(requireAuth);

router.get('/status', m365Controller.status);
router.post('/token', m365Controller.saveToken);
router.post('/disconnect', m365Controller.disconnect);
router.post('/sync', m365Controller.syncNow);
router.post('/discover-clients', m365Controller.discoverClients);
router.post('/teams-meeting', meetingController.scheduleTeamsMeeting);
router.post('/parse-eml', upload.array('files', 20), emailController.uploadEml);

module.exports = router;
