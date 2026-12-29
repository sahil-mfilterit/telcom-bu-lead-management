'use strict';

require('dotenv').config();
const excelStore = require('./config/excelStore');
const { seedWorkspace } = require('./scripts/seed');
const app = require('./app');

const PORT = Number(process.env.PORT) || 3000;

async function start() {
  // Load or create Microsoft Excel (.xlsx) workbook — ZERO database used!
  await excelStore.init();
  const seedRes = await seedWorkspace(false);
  if (seedRes.seeded) {
    console.log('[Excel] Created starter Microsoft Excel workbook:', excelStore.EXCEL_FILE_PATH);
  } else {
    console.log('[Excel] Loaded existing Microsoft Excel workbook:', excelStore.EXCEL_FILE_PATH);
  }

  app.listen(PORT, () => {
    console.log(`\n  mFilterIt Telecom BU — Lead & Client Ops Tracker (MVC · Excel-Backed)`);
    console.log(`  Excel File: ${excelStore.EXCEL_FILE_PATH}`);
    console.log(`  Running at: http://localhost:${PORT}`);
    console.log(`  Sign-in:    http://localhost:${PORT}/login\n`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
