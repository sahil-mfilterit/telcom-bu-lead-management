'use strict';

const path = require('node:path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');

const { attachUser } = require('./middleware/auth');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const pageRoutes = require('./routes/index');
const authRoutes = require('./routes/authRoutes');
const apiRoutes = require('./routes/apiRoutes');
const m365Routes = require('./routes/m365Routes');

const app = express();

// View engine (EJS)
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);
app.set('etag', false);

// Security & performance middleware
app.use(
  helmet({
    contentSecurityPolicy: false // Allows inline Google Fonts & SVG chart styles cleanly
  })
);
app.use(compression());
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Body parsers
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Static assets (short revalidation so JS/CSS updates apply immediately)
app.use(express.static(path.join(__dirname, 'public'), { etag: true, maxAge: 0 }));

// Never cache dynamic HTML or API JSON responses so live Excel/M365 edits appear immediately
app.use((req, res, next) => {
  if (req.path === '/' || req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

// Server-side HttpOnly session cookie
app.use(
  session({
    name: 'tbu.sid',
    secret: process.env.SESSION_SECRET || 'mfilterit-telecom-bu-dev-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
  })
);

// Attach current user to req.user & res.locals
app.use(attachUser);

// Health check
app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'telcom-bu-lead-management', time: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/m365', m365Routes);
app.use('/api', apiRoutes);
app.use('/', pageRoutes);

// 404 & Error handlers
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
