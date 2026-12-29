'use strict';

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const dashboardController = require('../controllers/dashboardController');
const authController = require('../controllers/authController');
const m365Controller = require('../controllers/m365Controller');

router.get('/login', dashboardController.renderLogin);
router.get('/logout', authController.logout);
router.get('/auth/m365/start', m365Controller.startOAuth);
router.get('/auth/m365/callback', m365Controller.handleOAuthCallback);
router.get('/api/auth/callback/azure-ad', m365Controller.handleOAuthCallback);
router.get('/', requireAuth, dashboardController.renderDashboard);

module.exports = router;
