'use strict';

function notFoundHandler(req, res) {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: `Endpoint not found: ${req.method} ${req.path}` });
  }
  return res.status(404).redirect('/');
}

function errorHandler(err, req, res, _next) {
  console.error('[Error]', err.message || err);
  const status = err.status || (err.code === 'unauthorized' ? 401 : 500);
  if (req.path.startsWith('/api/') || req.headers.accept?.includes('application/json')) {
    return res.status(status).json({
      ok: false,
      error: err.message || 'Internal server error',
      code: err.code || undefined
    });
  }
  return res.status(status).send(`<h1>Error ${status}</h1><p>${err.message || 'Something went wrong.'}</p>`);
}

module.exports = {
  notFoundHandler,
  errorHandler
};
