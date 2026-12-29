'use strict';

const SAURABH_EMAIL = 'saurabh.jasuja@mfilterit.com';
const SAURABH_ID = 'tm-saurabh';
const NILAY_EMAIL = 'nilay.kumar@mfilterit.com';
const NILAY_ID = 'tm-nilay';

const PRIMARY_ADMIN_EMAILS = [SAURABH_EMAIL, NILAY_EMAIL];
const OWN_DOMAINS = ['mfilterit.com', 'mfilterit.in'];

// Preserves compatibility with the original Telecom BU passcode SHA-256 digest
const LEGACY_PASSCODE_SHA256 =
  '66fac3769ccd0c42c7be34eab855e9609353b7399d0ba61f19218b636ad26bc8';

const TASK_TRACKS = ['Operations', 'Commercial', 'Technical'];
const TASK_STATUSES = ['Open', 'In progress', 'Waiting on client', 'Done'];
const TASK_PRIORITIES = ['High', 'Medium', 'Low'];
const DEPARTMENTS = ['Operations', 'Sales', 'Engineering'];

const BD_STAGES = [
  { id: 'Connected', prob: 0.15, color: '#64748b' },
  { id: 'Under discussion', prob: 0.35, color: '#5b6ee8' },
  { id: 'Commercial stage', prob: 0.6, color: '#e79a4f' },
  { id: 'Integration', prob: 0.85, color: '#9a2fb8' },
  { id: 'Live', prob: 1.0, color: '#3f9e5c' }
];

const TECH_STAGES = [
  { id: 'Scoping', color: '#64748b' },
  { id: 'SDK / Pixel Setup', color: '#5b6ee8' },
  { id: 'API & S2S Integration', color: '#0d9488' },
  { id: 'QA & Traffic Validation', color: '#e79a4f' },
  { id: 'Blocked', color: '#e53b2e' },
  { id: 'Live in Prod', color: '#3f9e5c' }
];

const PARTNER_SEGMENTS = ['Telco', 'CP', 'Aggregator'];
const BILLING_CYCLES = ['Monthly paid', 'Yearly paid'];
const COLLECTION_STATUSES = ['Cleared / Current', 'Follow-up Sent', 'Overdue > 30d'];

module.exports = {
  SAURABH_EMAIL,
  SAURABH_ID,
  NILAY_EMAIL,
  NILAY_ID,
  PRIMARY_ADMIN_EMAILS,
  OWN_DOMAINS,
  LEGACY_PASSCODE_SHA256,
  TASK_TRACKS,
  TASK_STATUSES,
  TASK_PRIORITIES,
  DEPARTMENTS,
  BD_STAGES,
  TECH_STAGES,
  PARTNER_SEGMENTS,
  BILLING_CYCLES,
  COLLECTION_STATUSES
};
