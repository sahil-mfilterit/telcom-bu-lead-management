'use strict';

// Kept in server memory per user email (never written to the shared Excel spreadsheet for security)
const tokenStore = new Map();

const M365Model = {
  getByEmail(email) {
    const em = String(email || '').trim().toLowerCase();
    if (!em) return null;
    return tokenStore.get(em) || null;
  },

  save(payload) {
    const em = String(payload.userEmail || '').trim().toLowerCase();
    if (!em) throw new Error('User email required for M365 token storage.');
    const prev = tokenStore.get(em) || {};
    const next = {
      userEmail: em,
      mode: payload.mode || prev.mode || 'token',
      accessToken: payload.accessToken || '',
      refreshToken: payload.refreshToken || prev.refreshToken || '',
      expiresAt: payload.expiresAt || Date.now() + 3600000,
      clientId: payload.clientId || prev.clientId || '',
      tenantId: payload.tenantId || prev.tenantId || 'organizations',
      displayName: payload.displayName || prev.displayName || '',
      updatedAt: Date.now()
    };
    tokenStore.set(em, next);
    return next;
  },

  delete(email) {
    const em = String(email || '').trim().toLowerCase();
    if (em) tokenStore.delete(em);
  }
};

module.exports = M365Model;
