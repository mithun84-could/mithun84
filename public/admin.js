'use strict';
const $ = (id) => document.getElementById(id);
const REASON = { abuse: 'Abuse or harassment', sexual: 'Sexual content', spam: 'Spam', under18: 'Under 18', other: 'Other' };

function el(tag, text, parent) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  parent.append(e);
  return e;
}

async function api(action, body) {
  if (/[^\x20-\x7e]/.test($('key').value)) throw new Error('The password contains non-English characters. Please copy and paste it.');
  const res = await fetch('/api/admin/' + action, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + $('key').value },
    body: body && JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

async function act(action, body) {
  try {
    await api(action, body);
    await load();
  } catch (e) {
    $('msg').textContent = e.message;
  }
}

async function load() {
  const data = await api('overview');
  const out = $('out');
  out.textContent = '';
  $('msg').textContent = `${data.online.toLocaleString('en-US')} online · ${data.reports.length} reports`;
  for (const r of data.reports) {
    const card = el('div', '', out);
    card.className = 'card';
    el('p', `${REASON[r.reason] || r.reason} · ${new Date(r.at).toLocaleString('en-US')}`, card);
    el('p', 'Reported user: ' + r.target_dev, card).className = 'sub';
    for (const m of JSON.parse(r.transcript)) el('p', (m.who === 'target' ? '🔴 Reported user: ' : '⚪ Reporter: ') + m.text, card);
    el('button', 'Ban for 7 days', card).onclick = () => act('ban', { id: r.id, days: 7 });
    el('button', 'Ban for 1 year', card).onclick = () => act('ban', { id: r.id, days: 365 });
    el('button', 'Dismiss report', card).onclick = () => act('dismiss', { id: r.id });
  }
  el('h2', 'Banned users', out);
  if (!data.bans.length) el('p', 'No active bans.', out);
  for (const b of data.bans) {
    const card = el('div', '', out);
    card.className = 'card';
    el('p', `${b.key} · ${b.note} · until ${new Date(b.until).toLocaleString('en-US')}`, card);
    el('button', 'Remove ban', card).onclick = () => act('unban', { key: b.key });
  }
}

$('login').onsubmit = (e) => {
  e.preventDefault();
  load().catch((err) => ($('msg').textContent = err.message));
};
