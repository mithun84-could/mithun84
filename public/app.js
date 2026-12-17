'use strict';
const $ = (id) => document.getElementById(id);
const EMOJIS = ['❤️', '😂', '😮', '😢', '👍'];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};

// Theme
const saved = store.get('theme');
if (saved) document.documentElement.dataset.theme = saved;
$('theme').onclick = () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  store.set('theme', root.dataset.theme);
};

if ($('start')) {
  let deviceId = store.get('device');
  if (!deviceId) {
    deviceId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('device', deviceId);
  }

  let ws = null;
  let state = 'home'; // home | waiting | chat | ended
  let ref = 0;
  let lastTyping = 0;
  let typingTimer;
  let unseen = 0;

  const log = $('log');
  const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

  function connect(then) {
    if (ws && ws.readyState === 1) return then && then();
    if (ws && ws.readyState === 0) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?d=${deviceId}`);
    ws.onopen = () => then && then();
    ws.onmessage = (e) => e.data !== 'pong' && handle(JSON.parse(e.data));
    ws.onclose = () => {
      ws = null;
      if (state === 'chat' || state === 'waiting') {
        setState('ended', 'Connection lost');
      }
    };
  }
  setInterval(() => ws && ws.readyState === 1 && ws.send('ping'), 30000);

  function setState(next, status) {
    state = next;
    $('home').hidden = state !== 'home';
    $('chat').hidden = state === 'home';
    if (status) $('status').textContent = status;
    const live = state === 'chat';
    $('text').disabled = !live;
    $('form').querySelector('[type=submit]').disabled = !live;
    $('report').disabled = $('block').disabled = !(state === 'chat' || state === 'ended');
    $('next').textContent = state === 'ended' ? 'New chat' : state === 'waiting' ? 'Cancel' : 'End chat';
    if (!live) $('typing').hidden = true;
  }

  function add(cls, text) {
    const li = document.createElement('li');
    li.className = cls;
    li.textContent = text;
    log.append(li);
    log.scrollTop = log.scrollHeight;
    return li;
  }

  function start() {
    connect(() => {
      log.textContent = '';
      setState('waiting', 'Finding someone…');
      send({ t: 'start', agree: true });
    });
  }

  function markSeen() {
    if (unseen && !document.hidden) {
      send({ t: 'seen', id: unseen });
      unseen = 0;
    }
  }
  document.addEventListener('visibilitychange', () => {
    markSeen();
    if (!document.hidden) document.title = 'Mithun84 — Meet someone new';
  });

  function handle(m) {
    switch (m.t) {
      case 'hello':
        $('online').textContent = `Online now: ${m.online.toLocaleString('en-US')}`;
        if (m.banned) handle({ t: 'banned' });
        break;
      case 'waiting':
        setState('waiting', 'Finding someone… hang tight');
        break;
      case 'matched':
        log.textContent = '';
        setState('chat', 'You’re connected');
        add('note', 'Never share personal details, photos, or money. Report anything that feels wrong.');
        $('text').focus();
        break;
      case 'msg':
        $('typing').hidden = true;
        {
          const li = add('theirs', m.text);
          li.dataset.id = m.id;
          li.tabIndex = 0;
        }
        unseen = m.id;
        if (document.hidden) document.title = '💬 New message';
        markSeen();
        break;
      case 'sent': {
        const li = log.querySelector(`[data-ref="${Number(m.ref)}"]`);
        if (li) {
          li.textContent = m.text;
          li.classList.remove('pending');
          li.dataset.id = m.id;
        }
        break;
      }
      case 'rejected':
        log.querySelector(`[data-ref="${Number(m.ref)}"]`)?.remove();
        add('note', 'Your message could not be sent because it contains inappropriate language.');
        break;
      case 'slow':
        log.querySelector(`[data-ref="${Number(m.ref)}"]`)?.remove();
        add('note', 'You’re sending messages too quickly. Please slow down.');
        break;
      case 'typing':
        $('typing').hidden = false;
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => ($('typing').hidden = true), 2500);
        break;
      case 'seen':
        log.querySelector('.meta')?.remove();
        {
          const li = log.querySelector(`.mine[data-id="${Number(m.id)}"]`);
          if (li) {
            const s = document.createElement('span');
            s.className = 'meta';
            s.textContent = 'Seen';
            li.append(s);
            log.scrollTop = log.scrollHeight;
          }
        }
        break;
      case 'react': {
        const li = log.querySelector(`[data-id="${Number(m.id)}"]`);
        if (li && EMOJIS.includes(m.emoji)) {
          li.querySelector('.reaction')?.remove();
          const s = document.createElement('span');
          s.className = 'reaction';
          s.textContent = m.emoji;
          li.append(s);
        }
        break;
      }
      case 'ended':
        if (state === 'home') break;
        setState('ended', 'Chat ended');
        add('note', m.by === 'partner' ? 'Your chat partner left the conversation.' : 'You ended the conversation.');
        break;
      case 'blocked':
        setState('ended', 'Chat ended');
        add('note', 'This person is blocked. You will not be matched with them for 30 days.');
        $('block').disabled = true;
        break;
      case 'reported':
        add('note', 'Report submitted. Thank you for helping keep the community safe.');
        $('report').disabled = true;
        break;
      case 'toolate':
        add('note', 'This chat expired and has been deleted.');
        break;
      case 'underage':
        setState('ended', 'Chat closed');
        add('note', 'Mithun84 is for adults 18 and older. Please do not use this site if you are under 18.');
        $('next').disabled = true;
        $('report').disabled = $('block').disabled = true;
        break;
      case 'banned':
        setState('ended', 'Chat temporarily unavailable');
        add('note', 'Your access has been temporarily suspended following a report of rule violations.');
        $('next').disabled = true;
        break;
    }
  }

  $('agree').onchange = () => ($('start').disabled = !$('agree').checked);
  $('start').onclick = start;

  $('next').onclick = () => {
    if (state === 'ended') return start();
    if (state === 'waiting') {
      send({ t: 'stop' });
      return setState('home');
    }
    // Require confirmation before ending an active chat.
    if ($('next').textContent === 'End chat') {
      $('next').textContent = 'Tap to confirm';
      setTimeout(() => state === 'chat' && ($('next').textContent = 'End chat'), 2500);
    } else {
      send({ t: 'stop' });
    }
  };

  $('form').onsubmit = (e) => {
    e.preventDefault();
    const text = $('text').value.trim();
    if (!text || state !== 'chat') return;
    const li = add('mine pending', text);
    li.dataset.ref = ++ref;
    send({ t: 'msg', text, ref });
    $('text').value = '';
    $('text').focus();
  };

  $('text').oninput = () => {
    if (Date.now() - lastTyping > 2000) {
      lastTyping = Date.now();
      send({ t: 'typing' });
    }
  };

  // Show reactions when a partner's message is selected.
  function openPicker(e) {
    const li = e.target.closest('li.theirs');
    log.querySelector('.picker')?.remove();
    if (!li || state !== 'chat') return;
    const picker = document.createElement('li');
    picker.className = 'picker';
    for (const emoji of EMOJIS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = emoji;
      b.onclick = (ev) => {
        ev.stopPropagation();
        send({ t: 'react', id: Number(li.dataset.id), emoji });
        picker.remove();
      };
      picker.append(b);
    }
    li.after(picker);
    picker.scrollIntoView({ block: 'nearest' });
  }
  log.onclick = openPicker;
  log.onkeydown = (e) => e.key === 'Enter' && openPicker(e);

  $('report').onclick = () => {
    $('reportBox').returnValue = '';
    $('reportBox').showModal();
  };
  $('reportBox').onclose = () => $('reportBox').returnValue && send({ t: 'report', reason: $('reportBox').returnValue });
  $('block').onclick = () => confirm('Block this person and end the chat?') && send({ t: 'block' });

  // Re-enable the next-chat button when a new match search begins.
  new MutationObserver(() => { if ($('status').textContent.includes('Finding')) $('next').disabled = false; })
    .observe($('status'), { childList: true, subtree: true, characterData: true });

  connect();
}
