'use strict';

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const m365Controller = require('../controllers/m365Controller');

router.use(requireAuth);

router.get('/status', m365Controller.status);
router.post('/token', m365Controller.saveToken);
router.post('/disconnect', m365Controller.disconnect);
router.post('/sync', m365Controller.syncNow);
router.post('/discover-clients', m365Controller.discoverClients);

module.exports = router;
