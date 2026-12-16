'use strict';
const $ = (id) => document.getElementById(id);
const EMOJIS = ['❤️', '😂', '😮', '😢', '👍'];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};

// থিম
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
        setState('ended', 'সংযোগ বিচ্ছিন্ন হয়ে গেছে');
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
    $('next').textContent = state === 'ended' ? 'নতুন' : state === 'waiting' ? 'বাতিল' : 'শেষ';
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
      setState('waiting', 'কাউকে খোঁজা হচ্ছে…');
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
    if (!document.hidden) document.title = 'Mithun84 — অচেনা একজনের সাথে আড্ডা';
  });

  function handle(m) {
    switch (m.t) {
      case 'hello':
        $('online').textContent = `এখন অনলাইনে: ${m.online.toLocaleString('bn-BD')} জন`;
        if (m.banned) handle({ t: 'banned' });
        break;
      case 'waiting':
        setState('waiting', 'কাউকে খোঁজা হচ্ছে… একটু অপেক্ষা করুন');
        break;
      case 'matched':
        log.textContent = '';
        setState('chat', 'একজনকে পাওয়া গেছে');
        add('note', 'ব্যক্তিগত তথ্য, ছবি বা টাকা কাউকে দেবেন না। সমস্যা হলে রিপোর্ট করুন।');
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
        if (document.hidden) document.title = '💬 নতুন মেসেজ';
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
        add('note', 'অশালীন শব্দ থাকায় মেসেজটি পাঠানো হয়নি।');
        break;
      case 'slow':
        log.querySelector(`[data-ref="${Number(m.ref)}"]`)?.remove();
        add('note', 'একটু ধীরে লিখুন।');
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
            s.textContent = 'দেখেছে';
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
        setState('ended', 'চ্যাট শেষ');
        add('note', m.by === 'partner' ? 'অন্যজন চ্যাট ছেড়ে গেছেন।' : 'আপনি চ্যাট শেষ করেছেন।');
        break;
      case 'blocked':
        setState('ended', 'চ্যাট শেষ');
        add('note', 'ব্লক করা হয়েছে। ৩০ দিন তার সাথে আর মিলবে না।');
        $('block').disabled = true;
        break;
      case 'reported':
        add('note', 'রিপোর্ট জমা হয়েছে। ধন্যবাদ।');
        $('report').disabled = true;
        break;
      case 'toolate':
        add('note', 'অনেক দেরি হয়ে গেছে, চ্যাটটি মুছে ফেলা হয়েছে।');
        break;
      case 'underage':
        setState('ended', 'চ্যাট বন্ধ করা হয়েছে');
        add('note', 'এই সাইট শুধু ১৮ বা বেশি বয়সীদের জন্য। তোমার বয়স কম হলে সাইটটি ব্যবহার কোরো না।');
        $('next').disabled = true;
        $('report').disabled = $('block').disabled = true;
        break;
      case 'banned':
        setState('ended', 'আপনি আপাতত চ্যাট করতে পারবেন না');
        add('note', 'নিয়ম ভাঙার অভিযোগে আপনাকে সাময়িকভাবে বন্ধ করা হয়েছে।');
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
    // ভুল চাপ এড়াতে দুইবার
    if ($('next').textContent === 'শেষ') {
      $('next').textContent = 'নিশ্চিত?';
      setTimeout(() => state === 'chat' && ($('next').textContent = 'শেষ'), 2500);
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

  // অন্যজনের মেসেজে চাপলে ইমোজি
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
  $('block').onclick = () => confirm('এই ব্যক্তিকে ব্লক করে চ্যাট শেষ করবেন?') && send({ t: 'block' });

  // নতুন চ্যাট শুরু হলে "শেষ/নতুন" বাটন আবার সচল
  new MutationObserver(() => { if ($('status').textContent.includes('খোঁজা')) $('next').disabled = false; })
    .observe($('status'), { childList: true, subtree: true, characterData: true });

  connect();
}
