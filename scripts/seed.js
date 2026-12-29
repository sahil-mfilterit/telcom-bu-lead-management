'use strict';

require('dotenv').config();
const excelStore = require('../config/excelStore');
const UserModel = require('../models/UserModel');
const ClientModel = require('../models/ClientModel');
const TaskModel = require('../models/TaskModel');
const AopModel = require('../models/AopModel');
const BdModel = require('../models/BdModel');
const EmailModel = require('../models/EmailModel');
const MeetingModel = require('../models/MeetingModel');
const { SAURABH_EMAIL, SAURABH_ID, NILAY_EMAIL } = require('../config/constants');

function ymd(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

function isoAt(offsetDays, hour, min = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  d.setHours(hour, min, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:00`;
}

async function seedWorkspace(force = false) {
  await excelStore.init();
  const existingClients = ClientModel.list();
  if (!force && existingClients.length > 0) {
    return { seeded: false, reason: 'Excel workbook already has data' };
  }

  const now = Date.now();
  const DAY = 86400000;
  const HOUR = 3600000;

  // 1. Seed Telecom BU team members (Saurabh & Nilay already exist as primary admins)
  const sahil = UserModel.createOrUpdateMember({
    name: 'Sahil Sharma',
    email: 'sahil.sharma@mfilterit.com',
    role: 'Lead Engineer · Telecom BU',
    dept: 'Engineering',
    reportsTo: SAURABH_ID,
    fullAccess: true,
    isAdmin: true,
    hasAopAccess: true
  });
  const ananya = UserModel.createOrUpdateMember({
    name: 'Ananya Verma',
    email: 'ananya.verma@mfilterit.com',
    role: 'Account Manager · Ops',
    dept: 'Operations',
    reportsTo: SAURABH_ID,
    fullAccess: false,
    isAdmin: false,
    hasAopAccess: false
  });
  const rohan = UserModel.createOrUpdateMember({
    name: 'Rohan Mehta',
    email: 'rohan.mehta@mfilterit.com',
    role: 'BD Manager · Telecom Sales',
    dept: 'Sales',
    reportsTo: SAURABH_ID,
    fullAccess: false,
    isAdmin: false,
    hasAopAccess: true
  });
  const priya = UserModel.createOrUpdateMember({
    name: 'Priya Nair',
    email: 'priya.nair@mfilterit.com',
    role: 'Integration Specialist',
    dept: 'Engineering',
    reportsTo: sahil.id,
    fullAccess: false,
    isAdmin: false,
    hasAopAccess: false
  });

  const saurabh = UserModel.findByEmail(SAURABH_EMAIL);

  // 2. Seed Clients (Telco, CP, Aggregator)
  const cTelco1 = ClientModel.create({
    id: 'cl-telco1',
    name: 'Telco One (MEA)',
    domains: ['telcoone.com'],
    pods: ['telcoone.pod@mfilterit.com'],
    ownerId: ananya.id,
    salesId: rohan.id,
    lastEmailAt: now - 3 * HOUR
  });
  const cTelco2 = ClientModel.create({
    id: 'cl-telco2',
    name: 'Telco Two (APAC)',
    domains: ['telcotwo.net'],
    pods: ['telcotwo.pod@mfilterit.com'],
    ownerId: ananya.id,
    salesId: rohan.id,
    lastEmailAt: now - 1 * DAY
  });
  const cCp1 = ClientModel.create({
    id: 'cl-cp1',
    name: 'StreamBox CP',
    domains: ['streambox.io'],
    pods: ['streambox.pod@mfilterit.com'],
    ownerId: ananya.id,
    salesId: rohan.id,
    lastEmailAt: now - 9 * DAY
  });
  const cAgg1 = ClientModel.create({
    id: 'cl-agg1',
    name: 'DCB Global Aggregator',
    domains: ['dcbglobal.com'],
    pods: ['dcbglobal.pod@mfilterit.com'],
    ownerId: sahil.id,
    salesId: rohan.id,
    lastEmailAt: now - 5 * HOUR
  });

  // 3. Seed AOP & Revenue + Collection (YTD)
  const aopRows = [
    {
      id: 'aop-telco1',
      clientId: cTelco1.id,
      name: 'Telco One (MEA)',
      segment: 'Telco',
      billing: 'Yearly paid',
      ownerEmail: rohan.email,
      aopMtd: 95,
      revMtd: 104,
      aopYtd: 855,
      revYtd: 892,
      colYtd: 845,
      colStatus: 'Cleared / Current',
      aopFy: 1140,
      potential: 280,
      product: 'DCB Shield · Fraud Protection'
    },
    {
      id: 'aop-telco2',
      clientId: cTelco2.id,
      name: 'Telco Two (APAC)',
      segment: 'Telco',
      billing: 'Monthly paid',
      ownerEmail: rohan.email,
      aopMtd: 75,
      revMtd: 72,
      aopYtd: 675,
      revYtd: 660,
      colYtd: 595,
      colStatus: 'Follow-up Sent',
      aopFy: 900,
      potential: 190,
      product: 'Click & Subscription Guard'
    },
    {
      id: 'aop-cp1',
      clientId: cCp1.id,
      name: 'StreamBox CP',
      segment: 'CP',
      billing: 'Monthly paid',
      ownerEmail: SAURABH_EMAIL,
      aopMtd: 45,
      revMtd: 49,
      aopYtd: 405,
      revYtd: 422,
      colYtd: 368,
      colStatus: 'Overdue > 30d',
      aopFy: 540,
      potential: 120,
      product: 'VAS Traffic Validation'
    },
    {
      id: 'aop-agg1',
      clientId: cAgg1.id,
      name: 'DCB Global Aggregator',
      segment: 'Aggregator',
      billing: 'Yearly paid',
      ownerEmail: NILAY_EMAIL,
      aopMtd: 65,
      revMtd: 71,
      aopYtd: 585,
      revYtd: 618,
      colYtd: 590,
      colStatus: 'Cleared / Current',
      aopFy: 780,
      potential: 240,
      product: 'Multi-Op Header Enrichment Shield'
    }
  ];
  for (const row of aopRows) AopModel.create(row, saurabh);

  // 4. Seed BD Pipeline Prospects (across all 5 stages)
  const bdRows = [
    {
      name: 'Gulf Telecom Group',
      segment: 'Telco',
      stage: 'Commercial stage',
      billing: 'Yearly paid',
      potential: 420,
      ownerEmail: rohan.email,
      contact: 'tariq.mansoor@gulftel.com',
      goLive: 'Feb 2027',
      nextStep: 'Finalize MSA redlines & annual volume pricing'
    },
    {
      name: 'NovaPay Aggregator',
      segment: 'Aggregator',
      stage: 'Integration',
      billing: 'Yearly paid',
      potential: 310,
      ownerEmail: sahil.email,
      contact: 'dev.ops@novapay.io',
      goLive: 'Jan 2027',
      nextStep: 'Complete 48h staging shadow-traffic validation'
    },
    {
      name: 'PlayVerse Content Hub',
      segment: 'CP',
      stage: 'Under discussion',
      billing: 'Monthly paid',
      potential: 165,
      ownerEmail: rohan.email,
      contact: 'partnerships@playverse.co',
      goLive: 'Mar 2027',
      nextStep: 'Walk through IVT PoC findings with CTO'
    },
    {
      name: 'Africell Connect',
      segment: 'Telco',
      stage: 'Connected',
      billing: 'Monthly paid',
      potential: 260,
      ownerEmail: SAURABH_EMAIL,
      contact: 'vas.head@africell.example',
      goLive: 'Q2 2027',
      nextStep: 'Schedule initial discovery & architecture demo'
    },
    {
      name: 'Telco One (MEA) — Phase 2',
      segment: 'Telco',
      stage: 'Live',
      billing: 'Yearly paid',
      potential: 220,
      ownerEmail: SAURABH_EMAIL,
      contact: 'ops@telcoone.com',
      goLive: 'Live',
      nextStep: 'Monitor Q1 traffic volume & quarterly QBR'
    }
  ];
  for (const p of bdRows) BdModel.create(p, saurabh);

  // 5. Seed Emails
  EmailModel.upsert({
    id: 'em-telco1-ivt',
    scope: 'common',
    owners: [saurabh.id, ananya.id],
    clientId: cTelco1.id,
    direct: true,
    noise: false,
    needsReply: false,
    thread: 'december dcb ivt spike & whitelist review',
    from: 'Khalid Al-Rashid',
    fromAddr: 'khalid@telcoone.com',
    to: ['telcoone.pod@mfilterit.com', SAURABH_EMAIL, ananya.email],
    subject: 'December DCB IVT Spike & Whitelist Review',
    at: now - 3 * HOUR,
    preview:
      'Hi team, we noticed a 14% spike in automated clicks on Gaming VAS campaigns since Monday. Please share the source-level breakdown and updated publisher blocklist by EOD.',
    body: 'Hi Saurabh & Ananya,\n\nWe noticed a 14% spike in automated clicks on Gaming VAS campaigns since Monday morning.\n\nCould your team please:\n1. Share the source-level IVT breakdown for the last 72 hours.\n2. Confirm the updated publisher blocklist before 6 PM IST today.\n\nRegards,\nKhalid Al-Rashid\nHead of Digital VAS, Telco One',
    hasAtt: true,
    tasks: 1
  });

  EmailModel.upsert({
    id: 'em-dcb-renewal',
    scope: 'common',
    owners: [saurabh.id, rohan.id],
    clientId: cAgg1.id,
    direct: true,
    noise: false,
    needsReply: true,
    thread: 'fy27 annual renewal commercial proposal',
    from: 'Saurabh Jasuja',
    fromAddr: SAURABH_EMAIL,
    to: ['finance@dcbglobal.com', rohan.email],
    subject: 'FY27 Annual Renewal Commercial Proposal',
    at: now - 3 * DAY,
    preview:
      'Hi team, sharing the revised FY27 yearly-paid tier pricing with 3 new operator markets included. Please confirm PO issuance timeline by Friday.',
    body: 'Hi Finance & Commercial Team,\n\nAttached is our revised FY27 yearly-paid tier proposal covering the 3 additional operator markets.\n\nKindly review and confirm the PO issuance timeline so we can lock Q1 onboarding slots.\n\nBest,\nSaurabh Jasuja\nTelecom BU, mFilterIt',
    hasAtt: true,
    tasks: 1
  });

  EmailModel.upsert({
    id: 'em-telco2-s2s',
    scope: 'common',
    owners: [sahil.id, priya.id],
    clientId: cTelco2.id,
    direct: true,
    noise: false,
    needsReply: false,
    thread: 's2s callback latency on staging endpoint',
    from: 'Mei Lin',
    fromAddr: 'mei.lin@telcotwo.net',
    to: ['telcotwo.pod@mfilterit.com', sahil.email, priya.email],
    subject: 'S2S Callback Latency on Staging Endpoint',
    at: now - 1 * DAY,
    preview:
      'Hi engineering team, we have whitelisted the Singapore egress IPs. Ready to run the 10k RPS load test on the S2S verification endpoint.',
    body: 'Hi Sahil & Priya,\n\nOur network security team has completed whitelisting the Singapore egress IPs.\n\nWe are ready to execute the 10k RPS load test on the staging S2S endpoint tomorrow morning.\n\nThanks,\nMei Lin',
    hasAtt: false,
    tasks: 1
  });

  // 6. Seed Tasks (Operations, Commercial, Technical — unified!)
  TaskModel.create(
    {
      id: 'tsk-ops-1',
      title: 'Share 72h source-level IVT breakdown & updated publisher blocklist',
      clientId: cTelco1.id,
      ownerId: ananya.id,
      track: 'Operations',
      priority: 'High',
      due: ymd(0),
      status: 'Open',
      direct: true,
      by: SAURABH_EMAIL,
      source: {
        from: 'Khalid Al-Rashid',
        subject: 'December DCB IVT Spike & Whitelist Review',
        date: ymd(0),
        eid: 'em-telco1-ivt'
      },
      created: now - 3 * HOUR
    },
    saurabh
  );

  TaskModel.create(
    {
      id: 'tsk-com-1',
      title: 'Follow up on FY27 annual renewal PO & revised volume slab sign-off',
      clientId: cAgg1.id,
      ownerId: rohan.id,
      track: 'Commercial',
      priority: 'High',
      due: ymd(-1),
      status: 'Waiting on client',
      direct: true,
      by: SAURABH_EMAIL,
      source: {
        from: 'Saurabh Jasuja',
        subject: 'FY27 Annual Renewal Commercial Proposal',
        date: ymd(-3),
        eid: 'em-dcb-renewal'
      },
      created: now - 3 * DAY
    },
    saurabh
  );

  TaskModel.create(
    {
      id: 'tsk-com-2',
      title: 'Collect overdue YTD invoice ($54K) from StreamBox CP finance',
      clientId: cCp1.id,
      ownerId: rohan.id,
      track: 'Commercial',
      priority: 'High',
      due: ymd(1),
      status: 'Open',
      manual: true,
      by: SAURABH_EMAIL,
      note: 'Escalated with account AP contact; awaiting UTR confirmation.',
      created: now - 2 * DAY
    },
    saurabh
  );

  TaskModel.create(
    {
      id: 'tsk-ops-2',
      title: 'Publish weekly Telecom BU fraud-savings executive deck',
      clientId: cTelco1.id,
      ownerId: ananya.id,
      track: 'Operations',
      priority: 'Medium',
      due: ymd(-2),
      status: 'Done',
      manual: true,
      by: SAURABH_EMAIL,
      closeNote: 'Shared deck with Telco One leadership and archived in SharePoint.',
      closedBy: 'Ananya Verma',
      doneAt: now - 1 * DAY,
      created: now - 4 * DAY
    },
    saurabh
  );

  // Technical Tasks (with progress & timestamped updates)
  const tech1 = TaskModel.create(
    {
      id: 'tech-1',
      title: 'S2S Verification API & 10k RPS Load Validation (Singapore Cluster)',
      clientId: cTelco2.id,
      accountName: cTelco2.name,
      ownerId: sahil.id,
      track: 'Technical',
      priority: 'High',
      due: ymd(1),
      status: 'In progress',
      techStage: 'API & S2S Integration',
      env: 'Staging',
      progress: 75,
      note: 'Singapore egress IPs whitelisted by Telco Two NetSec; load test scheduled.',
      created: now - 3 * DAY
    },
    sahil
  );
  TaskModel.addUpdate(
    tech1.id,
    {
      text: 'P99 response latency holding at 24ms under 8k RPS dry run; preparing final 10k RPS sign-off report.',
      progress: 75,
      status: 'In progress',
      stage: 'API & S2S Integration'
    },
    sahil
  );

  const tech2 = TaskModel.create(
    {
      id: 'tech-2',
      title: 'DCB Header Enrichment Webhook & Shadow Traffic QA',
      accountName: 'NovaPay Aggregator',
      ownerId: priya.id,
      track: 'Technical',
      priority: 'High',
      due: ymd(2),
      status: 'In progress',
      techStage: 'QA & Traffic Validation',
      env: 'Staging',
      progress: 60,
      note: '48-hour shadow traffic mirroring started across 2 operator gateways.',
      created: now - 2 * DAY
    },
    priya
  );
  TaskModel.addUpdate(
    tech2.id,
    {
      text: 'Zero dropped callbacks in first 24h; validating MSISDN hash parity with partner logs.',
      progress: 60,
      status: 'In progress',
      stage: 'QA & Traffic Validation'
    },
    priya
  );

  TaskModel.create(
    {
      id: 'tech-3',
      title: 'SDK v4.2 Anti-Spoofing Rollout across Telco One Android Portals',
      clientId: cTelco1.id,
      accountName: cTelco1.name,
      ownerId: sahil.id,
      track: 'Technical',
      priority: 'Medium',
      due: ymd(-1),
      status: 'Done',
      techStage: 'Live in Prod',
      env: 'Production',
      progress: 100,
      note: '100% production traffic migrated with 99.98% uptime.',
      doneAt: now - 12 * HOUR,
      created: now - 5 * DAY
    },
    sahil
  );

  // 7. Seed Meetings (Today + Recent)
  MeetingModel.upsert({
    id: 'mt-today-1',
    clientId: cTelco1.id,
    external: true,
    subject: 'Telco One × mFilterIt — Weekly IVT & Blocklist Review',
    start: isoAt(0, 15, 30),
    organizer: 'Saurabh Jasuja',
    ours: [SAURABH_EMAIL, ananya.email, sahil.email],
    link: 'https://teams.microsoft.com/',
    cancelled: false,
    allDay: false
  });

  MeetingModel.upsert({
    id: 'mt-today-2',
    clientId: '',
    external: false,
    subject: 'Telecom BU Daily Standup — BD & Technical Delivery',
    start: isoAt(0, 11, 0),
    organizer: 'Saurabh Jasuja',
    ours: [SAURABH_EMAIL, NILAY_EMAIL, sahil.email, rohan.email, ananya.email, priya.email],
    link: 'https://teams.microsoft.com/',
    cancelled: false,
    allDay: false
  });

  MeetingModel.upsert({
    id: 'mt-yest-1',
    clientId: cAgg1.id,
    external: true,
    subject: 'DCB Global Aggregator — FY27 Commercial Renewal Call',
    start: isoAt(-1, 16, 0),
    organizer: 'Rohan Mehta',
    ours: [SAURABH_EMAIL, rohan.email],
    link: 'https://teams.microsoft.com/',
    cancelled: false,
    allDay: false
  });

  await excelStore.flush();
  return { seeded: true };
}

if (require.main === module) {
  seedWorkspace(process.argv.includes('--force')).then((res) => {
    console.log('Seed result:', res);
  });
}

module.exports = { seedWorkspace };
