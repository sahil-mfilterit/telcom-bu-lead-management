# mFilterIt Telecom BU — Lead & Client Ops Tracker (Node.js + Express + EJS MVC · Excel-Backed)

A full-stack MVC web application for the **mFilterIt Telecom BU** team. Powered by **Node.js + Express + EJS** with **zero database** — a real **Microsoft Excel workbook (`.xlsx`)** is the single source of truth.

Team members can fill and update data directly in **Microsoft Excel** (local file, OneDrive-synced folder, or uploaded `.xlsx` / SharePoint link), and the dashboard reads and writes directly to the workbook automatically.

## Excel Workbook Structure (`data/telecom-bu-data.xlsx`)

Every module maps cleanly to a styled worksheet inside `telecom-bu-data.xlsx`:

| Worksheet | Purpose |
|---|---|
| `Team` | Telecom BU members (`@mfilterit.com`), reporting line, Admin & AOP access flags |
| `Clients` | Client list, email domains, email pods, Ops owner, Sales owner |
| `AOP_Revenue` | Telco / CP / Aggregator MTD & YTD revenue vs AOP, FY forecast, upsell potential, YTD Collection |
| `BD_Pipeline` | BD prospects across 5 stages (`Connected → Live`), segment, billing cycle, potential ACV |
| `Tasks` | Unified Operations, Commercial & Technical tasks with due dates, status, progress, close notes |
| `Task_Updates` | Timestamped Technical & task progress updates log |
| `Emails` | Synced / imported emails with visibility & sharing rules |
| `Meetings` | Scheduled Microsoft Teams & Outlook calendar meetings |
| `Config` | Workspace currency, passcode hash, strict-list toggle, OneDrive Excel path |

## How Manual Excel Editing Works
1. **Edit Directly on Disk / OneDrive Sync Folder:** Open `data/telecom-bu-data.xlsx` in Microsoft Excel, edit any rows/cells, and save — the Express server checks the file's modified timestamp on every request and reloads automatically without restarting!
2. **Download / Upload `.xlsx` in UI:** Click **📊 Excel Sheet** in the top bar to download the formatted `.xlsx`, edit it manually in Microsoft Excel, and upload it back (`Replace` or `Merge`).
3. **OneDrive / SharePoint Sync:** Connect Microsoft 365 (with `Files.Read`) and pull your shared Excel workbook directly from OneDrive or SharePoint.
4. **Two-Way Sync:** Edits made in the web dashboard (moving Kanban cards, updating progress sliders, adding partners/tasks) are written back atomically to `telecom-bu-data.xlsx`.

## Quick Start

```bash
npm install
cp .env.example .env
npm start
```

Open **http://localhost:3000** in your browser.
- **Admin Sign-In:** `saurabh.jasuja@mfilterit.com`, `nilay.kumar@mfilterit.com`, or `sahil.sharma@mfilterit.com`
- **Basic Sign-In (RBAC test):** `ananya.verma@mfilterit.com`
- **Passcode:** Original Telecom BU passcode or `TELECOM_BU_PASSCODE` in `.env` (local dev default: `TelecomBU@2026`).
