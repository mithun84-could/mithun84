'use strict';
const $ = (id) => document.getElementById(id);
const REASON = { abuse: 'গালি বা হয়রানি', sexual: 'অশ্লীল কথা', spam: 'স্প্যাম', under18: '১৮ বছরের কম', other: 'অন্য কিছু' };

function el(tag, text, parent) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  parent.append(e);
  return e;
}

async function api(action, body) {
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
  $('msg').textContent = `অনলাইনে ${data.online} জন · রিপোর্ট ${data.reports.length}টি`;
  for (const r of data.reports) {
    const card = el('div', '', out);
    card.className = 'card';
    el('p', `${REASON[r.reason] || r.reason} · ${new Date(r.at).toLocaleString('bn-BD')}`, card);
    el('p', 'অভিযুক্ত: ' + r.target_dev, card).className = 'sub';
    for (const m of JSON.parse(r.transcript)) el('p', (m.who === 'target' ? '🔴 অভিযুক্ত: ' : '⚪ রিপোর্টকারী: ') + m.text, card);
    el('button', '৭ দিন ব্যান', card).onclick = () => act('ban', { id: r.id, days: 7 });
    el('button', '১ বছর ব্যান', card).onclick = () => act('ban', { id: r.id, days: 365 });
    el('button', 'বাতিল', card).onclick = () => act('dismiss', { id: r.id });
  }
  el('h2', 'ব্যান তালিকা', out);
  if (!data.bans.length) el('p', 'কেউ ব্যান নেই।', out);
  for (const b of data.bans) {
    const card = el('div', '', out);
    card.className = 'card';
    el('p', `${b.key} · ${b.note} · ${new Date(b.until).toLocaleString('bn-BD')} পর্যন্ত`, card);
    el('button', 'ব্যান তুলুন', card).onclick = () => act('unban', { key: b.key });
  }
}

$('login').onsubmit = (e) => {
  e.preventDefault();
  load().catch((err) => ($('msg').textContent = err.message));
};
