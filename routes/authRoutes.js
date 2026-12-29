'use strict';

const express = require('express');
const router = express.Router();
const { requireAuth, requireAdmin } = require('../middleware/auth');
const authController = require('../controllers/authController');

router.post('/login', authController.loginWithPasscode);
router.post('/login-m365', authController.loginWithMicrosoftToken);
router.post('/logout', authController.logout);
router.get('/me', requireAuth, authController.me);
router.get('/config', requireAuth, requireAdmin, authController.getAccessConfig);
router.patch('/config', requireAuth, requireAdmin, authController.updateAccessConfig);

module.exports = router;
