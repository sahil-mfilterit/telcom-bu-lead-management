'use strict';

const { TASK_TRACKS, TASK_PRIORITIES, TASK_STATUSES } = require('../config/constants');
const UserModel = require('../models/UserModel');
const ClientModel = require('../models/ClientModel');

function ymdOffset(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

function detectTrack(text) {
  if (
    /\b(sdk|api|s2s|webhook|pixel|firewall|whitelist|staging|production|endpoint|latency|dcb|integration|shadow traffic|qa)\b/i.test(
      text
    )
  ) {
    return 'Technical';
  }
  if (
    /\b(commercial|commercials|proposal|quote|pricing|rate card|contract|po|invoice|renewal|msa|addendum|fee|margin|collection|payment)\b/i.test(
      text
    )
  ) {
    return 'Commercial';
  }
  return 'Operations';
}

function detectPriority(text) {
  if (/\b(urgent|asap|today|tonight|critical|immediately|spike|high|blocker|blocked)\b/i.test(text)) {
    return 'High';
  }
  if (/\b(low|whenever|fyi)\b/i.test(text)) {
    return 'Low';
  }
  return 'Medium';
}

function detectDue(text) {
  if (/\b(today|tonight|eod)\b/i.test(text)) return ymdOffset(0);
  if (/\b(tomorrow)\b/i.test(text)) return ymdOffset(1);
  if (/\b(friday)\b/i.test(text)) return ymdOffset(2);
  if (/\b(monday)\b/i.test(text)) return ymdOffset(3);
  if (/\b(next week)\b/i.test(text)) return ymdOffset(7);
  return ymdOffset(2);
}

function matchTeamFromText(text) {
  const members = UserModel.listTeam();
  const low = String(text || '').toLowerCase();
  for (const m of members) {
    if (m.email && low.includes(m.email)) return m;
    const first = String(m.name || '').split(/\s+/)[0].toLowerCase();
    if (first.length >= 3 && new RegExp('\\b' + first + '\\b', 'i').test(low)) {
      return m;
    }
  }
  return null;
}

function matchClientFromText(text) {
  const clients = ClientModel.list();
  const low = String(text || '').toLowerCase();
  for (const c of clients) {
    const nm = c.name.toLowerCase();
    if (low.includes(nm)) return c;
    const first = nm.split(/\s+/)[0];
    if (first.length >= 4 && low.includes(first)) return c;
  }
  return null;
}

async function callAnthropicJson(systemPrompt, userPrompt) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  const model = process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest';

  try {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model,
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const text = (json.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    const match = text.match(/\{[\s\S]*\}/);
    return match ? JSON.parse(match[0]) : null;
  } catch {
    return null;
  }
}

const aiService = {
  async parseTaskNote(noteText, actorUser) {
    const note = String(noteText || '').trim();
    const team = UserModel.listTeam();
    const clients = ClientModel.list();

    const aiResult = await callAnthropicJson(
      'You convert natural-language task notes for mFilterIt Telecom BU into structured JSON only.',
      `Today is ${ymdOffset(0)}. Writer: ${actorUser?.name || ''} (${actorUser?.email || ''}).
Team: ${JSON.stringify(team.map((m) => ({ email: m.email, name: m.name, dept: m.dept })))}
Clients: ${JSON.stringify(clients.map((c) => c.name))}
Return JSON only: {"title": string, "ownerEmail": string, "clientName": string, "due": "YYYY-MM-DD" or "", "track": "Operations"|"Commercial"|"Technical", "priority": "High"|"Medium"|"Low", "note": string}
Note: <<<${note.slice(0, 2000)}>>>`
    );

    if (aiResult && aiResult.title) {
      const owner = UserModel.findByEmail(aiResult.ownerEmail);
      const client = ClientModel.findByName(aiResult.clientName);
      return {
        title: String(aiResult.title).slice(0, 200),
        ownerId: owner?.id || actorUser?.id || '',
        clientId: client?.id || '',
        due: /^\d{4}-\d{2}-\d{2}$/.test(aiResult.due || '') ? aiResult.due : '',
        track: TASK_TRACKS.includes(aiResult.track) ? aiResult.track : detectTrack(note),
        priority: TASK_PRIORITIES.includes(aiResult.priority)
          ? aiResult.priority
          : detectPriority(note),
        note: String(aiResult.note || '').slice(0, 300)
      };
    }

    const owner = matchTeamFromText(note);
    const client = matchClientFromText(note);
    const cleanTitle = note
      .replace(/,\s*[A-Z][a-z]+\s+to\s+handle.*$/i, '')
      .replace(/\s+by\s+(today|tomorrow|friday|monday|eod|next week).*$/i, '')
      .trim();

    return {
      title: cleanTitle
        ? cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1)
        : note.slice(0, 200),
      ownerId: owner?.id || actorUser?.id || '',
      clientId: client?.id || '',
      due: detectDue(note),
      track: detectTrack(note),
      priority: detectPriority(note),
      note: 'Parsed automatically by Task Maker'
    };
  },

  async extractFromEmailText(rawText) {
    const raw = String(rawText || '').trim();
    const fromHeader = ((raw.match(/^\s*from:\s*(.*)$/im) || [])[1] || '').trim();
    const subject = ((raw.match(/^\s*subject:\s*(.*)$/im) || [])[1] || '').trim();
    const addrs = (raw.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).map((a) =>
      a.toLowerCase()
    );
    const fromAddr =
      (fromHeader.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i) || [])[0]?.toLowerCase() || '';

    const matched0 = ClientModel.matchClient(addrs, '', fromAddr);
    const team = UserModel.listTeam();
    const clients = ClientModel.list();

    const aiResult = await callAnthropicJson(
      'You extract actionable tasks from emails for mFilterIt Telecom BU. Return JSON only.',
      `Today is ${ymdOffset(0)}.
Known clients: ${JSON.stringify(clients.map((c) => c.name))}
Team: ${JSON.stringify(team.map((m) => ({ email: m.email, name: m.name, dept: m.dept })))}
Return JSON: {"client": string, "summary": string, "tasks": [{"title": string, "track": "Operations"|"Commercial"|"Technical", "owner": email or "", "priority": "High"|"Medium"|"Low", "due": "YYYY-MM-DD" or "", "status": "Open"|"Waiting on client"}]}
EMAIL:\n"""${raw.slice(0, 12000)}"""`
    );

    const resolveOwner = (client, track, emailHint) => {
      const m = UserModel.findByEmail(emailHint);
      if (m) return m.id;
      if (!client) return '';
      return track === 'Commercial'
        ? client.salesId || client.ownerId || ''
        : client.ownerId || client.salesId || '';
    };

    if (aiResult && Array.isArray(aiResult.tasks)) {
      const matched = matched0 || ClientModel.matchClient(addrs, aiResult.client, fromAddr);
      return {
        source: { from: fromHeader.slice(0, 120), subject: subject.slice(0, 200), date: ymdOffset(0) },
        matchedClient: matched
          ? { id: matched.client.id, name: matched.client.name, why: matched.why }
          : null,
        clientGuess: aiResult.client || '',
        summary: aiResult.summary || '',
        tasks: aiResult.tasks
          .filter((t) => t?.title)
          .map((t) => {
            const track = TASK_TRACKS.includes(t.track) ? t.track : 'Operations';
            return {
              title: String(t.title).slice(0, 200),
              track,
              priority: TASK_PRIORITIES.includes(t.priority) ? t.priority : 'Medium',
              due: /^\d{4}-\d{2}-\d{2}$/.test(t.due || '') ? t.due : '',
              status: TASK_STATUSES.includes(t.status) ? t.status : 'Open',
              clientId: matched?.client?.id || '',
              ownerId: resolveOwner(matched?.client, track, t.owner)
            };
          })
      };
    }

    const body = raw.replace(/^\s*(from|to|cc|subject|date):.*$/gim, '').trim();
    const matched = matched0 || (matchClientFromText(raw) ? { client: matchClientFromText(raw), why: 'name' } : null);
    const sentences = body
      .split(/[\n.!?]+/)
      .map((s) => s.trim())
      .filter((s) =>
        /\b(please|share|send|check|verify|enable|prepare|confirm|update|need|review|schedule|deploy|whitelist)\b/i.test(
          s
        )
      );
    const actions = (sentences.length ? sentences : [subject || body.slice(0, 90)])
      .filter(Boolean)
      .slice(0, 4);

    return {
      source: { from: fromHeader.slice(0, 120), subject: subject.slice(0, 200), date: ymdOffset(0) },
      matchedClient: matched
        ? { id: matched.client.id, name: matched.client.name, why: matched.why }
        : null,
      clientGuess: matched?.client?.name || '',
      summary: `Extracted ${actions.length} action item${actions.length === 1 ? '' : 's'} from email${subject ? ` “${subject}”` : ''}.`,
      tasks: actions.map((a) => {
        const track = detectTrack(a + ' ' + subject);
        const ownerHint = matchTeamFromText(a) || matchTeamFromText(raw);
        return {
          title: a
            .replace(/^hi\s+[^,]+,\s*/i, '')
            .replace(/^please\s+/i, '')
            .trim()
            .slice(0, 140),
          track,
          priority: detectPriority(a + ' ' + subject),
          due: detectDue(a),
          status: 'Open',
          clientId: matched?.client?.id || '',
          ownerId: resolveOwner(matched?.client, track, ownerHint?.email || '')
        };
      })
    };
  },

  extractFromMessageBatch(messages) {
    return messages.map((em) => {
      const textBlob = `${em.subject || ''} ${em.summary || ''}`;
      const isAction =
        /\b(please|share|send|review|check|verify|approve|confirm|update|urgent|quote|proposal|report|schedule|call|need|deploy|integration)\b/i.test(
          textBlob
        );
      const track = detectTrack(textBlob);
      const asksQuestion =
        /\?/.test(em.summary || '') ||
        /\b(confirm|let us know|please share|kindly revert)\b/i.test(em.summary || '');
      const ownerHint = matchTeamFromText(`${em.summary || ''} ${(em.recipients || []).join(' ')}`);

      return {
        message: em,
        needsReply: asksQuestion,
        tasks: isAction
          ? [
              {
                title: String(em.subject || 'Follow up on email')
                  .replace(/^(\s*(re|fw|fwd)\s*:\s*)+/i, '')
                  .slice(0, 120),
                track,
                ownerEmail: ownerHint?.email || '',
                priority: detectPriority(textBlob),
                due: detectDue(em.summary || ''),
                status: 'Open'
              }
            ]
          : []
      };
    });
  }
};

module.exports = aiService;
