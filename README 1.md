# mFilterIt Client Ops Tracker

An email-driven task tracker for the Media Trust (Traffic Validation) business unit. It reads client emails and meetings from Outlook, turns them into tasks, assigns each one to the right owner, and shows what is pending at the end of the day — per client, per person and for the whole BU.

Owner: Ravi Kiran, BU Head Media Trust
Status: live for testing (private to Ravi); desktop-app install available for demos
Built: 20–22 December 2026

---

## 1. What it does

| Area | What the user gets |
|---|---|
| Sign-in | Separate sign-in screen. Uses the person's mFilterIt account (via claude.ai). Only people on the team list get in. Sign out from the sidebar. |
| Overall summary | KPI cards (open ops / commercial, overdue, due today, closed, new, meetings today, waiting on client, quiet clients) — every number is clickable and opens those tasks. Task-trend and meeting-trend charts, day-wise task table (newest first), pending by person, open tasks by client (clickable donut), today's meetings, copy-able end-of-day summary. |
| My tasks | Personal view: my to-do (overdue / today / upcoming), follow-ups on emails I sent with no reply, tasks I'm waiting on from my team, my meetings. Task maker: type a task in plain words, Claude fills in owner, client, due date, type and priority; assign to self or anyone. |
| Emails | Inbox of synced emails with reading pane (full body loaded from Outlook), filters (client, to/from me, sent by me, awaiting reply, with tasks, newsletters), Copy subject (to find it in the Outlook app), visibility label and "Share with team members" without adding them to the email. |
| Clients | Card per client: ops and sales owner, open ops / commercial / overdue / new today / meetings in 7 days, top open tasks — all clickable. |
| All tasks | Full task table with filters, inline type / owner / status, hover preview of the source email, View email, Open in Outlook. |
| Meetings | Meetings per person per day (client vs internal), meeting list for any day ±7 days. |
| Sync & add | Sync now, Re-check open tasks, paste-an-email extraction, auto-sync every 15 minutes while open. |
| Team & clients | Client list with domains, email pods, ops owner and sales owner; bulk import; "Find clients & pods from my email" (scans 30 days, skips clients already added). Team list with reporting line ("Reports to") and "All emails" access. |

## 2. How the automation works

**Sync (manual or every 15 min)**
1. Reads calendar events for the past 7 and next 7 days; marks client meetings by attendee domain / pod.
2. For each client, reads emails sent to its pods or from its domains — every folder, paged.
3. Reads emails sent directly to or by the signed-in user.
4. Claude reads each batch and creates tasks: title, Operations or Commercial, owner, priority, due date, Open or Waiting on client. Newsletters and automated mail are filed, not tasked.
5. Owner rule: the person the email names → else client's sales owner (Commercial) or ops owner (Operations).
6. No duplicates: each email is keyed by its internet message ID (same across mailboxes), and Claude is shown the tasks already tracked for the thread.
7. Re-check: each open thread is re-read as one conversation, with the actual reply text, attachment names and client meetings held. Tasks are closed (delivered), moved to Waiting (we asked a question), reopened (client asked something new) or merged as duplicates — with a one-line reason.
8. Follow-ups: emails the user sent that ask for something and get no reply within 1–5 days (user setting) become follow-up tasks, which close themselves when a reply arrives.

**Manual rules**
- Closing a task by hand requires a comment (who closed it and how is shown on the task).
- A task whose status was set by hand is never changed by the automation.

## 3. Visibility rules

- Client emails (from a client domain or to a client pod) — visible to everyone.
- Other emails — visible to the people on them or assigned their tasks, everyone above them in the reporting line, anyone it is shared with, and "All emails" users (Ravi Kiran, Shiraz Noor, Apar Bhatnagar, Bharath B).
- Tasks follow the same rules as their source email.

Important: these rules control what the dashboard shows. They are not a security boundary on the stored data. Before a wide rollout, stop storing preview text of restricted emails, or move to the self-hosted build (section 6).

## 4. Data model (artifact database collections)

| Collection | Key fields |
|---|---|
| team | name, email, role, dept (Operations / Sales), reportsTo, fullAccess, order |
| clients | name, domains[], pods[], ownerId (ops), salesId (sales), lastEmailAt |
| tasks | title, clientId, ownerId, track, priority, due, status, kind (followup), manual, by, note, source {from, subject, date, link, eid}, auto {state, why, at}, pinned, closeNote, closedBy, closedAt, doneAt, created, checkedAt |
| emails | scope (common / restricted), owners[], sharedWith[], clientId, direct, noise, needsReply, thread, from, fromAddr, to[], subject, at, preview, link, uri, hasAtt, tasks |
| meetings | clientId, subject, start, organizer, ours[], link, cancelled, allDay |
| seen | one document per processed email (dedupe) |
| meta | sync {at, v} |

## 5. Platform and dependencies

Runs as a claude.ai artifact (single file: `index.html`). It relies on these claude.ai page capabilities, so the file does not work if opened on its own or hosted elsewhere:

- `db` — shared database above
- `mcp` — Microsoft 365 connector: outlook_email_search, outlook_calendar_search, get_me, read_resource
- `sample` — Claude for reading emails, re-checking threads and the task maker
- `user` — signed-in person's identity (profile, email) for the sign-in screen
- `desktop` — install as a Windows / Mac app

Fonts: Inter (Google Fonts). No other external libraries.

## 6. Hosting options

| Option | Effort | Notes |
|---|---|---|
| A. Current (claude.ai) | Done | Share from the Share button; give interact/edit access. |
| B. Desktop app | Done | Claude desktop app → open tracker → Install app (sidebar). For demos. |
| C. Own address redirect | ~10 min IT | e.g. tracker.yourdomain.com → 302 redirect to the claude.ai link. Address bar then shows claude.ai. |
| D. Self-hosted on own domain | Dev project | Rebuild with Microsoft SSO + Microsoft Graph (Azure app registration), own database with server-side access rules, Anthropic API key, hosting (Azure recommended). This `index.html` is the working UI reference. |

## 7. Known limits

- Sync reads only the mailbox and calendar of the person who presses it; threads that never reach a synced mailbox or pod are invisible.
- Per sync: up to 45 new emails per client and 90 direct emails; the rest continue next sync. Re-check: 30 threads per sync, 60 per manual run.
- Auto-sync runs only while the tracker is open.
- "Open in Outlook" opens Outlook on the web; use Copy subject to find the email in the desktop app.
- Emails older than 90 days are removed from the tracker (they stay in Outlook).
