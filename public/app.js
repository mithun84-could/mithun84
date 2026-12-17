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
  let turnstileToken = '';
  let turnstileWidget;
  let turnstileVerified = false;
  let accessBlocked = false;

  const log = $('log');
  const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

  function updateStartButton() {
    $('start').disabled = accessBlocked || !$('agree').checked || !(turnstileVerified || turnstileToken);
  }

  function resetTurnstile(message) {
    turnstileToken = '';
    if (message) $('turnstileStatus').textContent = message;
    if (window.turnstile && turnstileWidget !== undefined) window.turnstile.reset(turnstileWidget);
    updateStartButton();
  }

  function initializeTurnstile() {
    const element = $('turnstile');
    const sitekey = element.dataset.sitekey;
    if (!sitekey || sitekey.startsWith('REPLACE_')) {
      $('turnstileStatus').textContent = 'Security verification is not configured. Please contact the site owner.';
      updateStartButton();
      return;
    }

    window.mithun84TurnstileLoaded = () => {
      try {
        turnstileWidget = window.turnstile.render(element, {
          sitekey,
          action: 'chat_start',
          size: 'flexible',
          callback(token) {
            turnstileToken = token;
            $('turnstileStatus').textContent = 'Verification complete. You can start chatting.';
            updateStartButton();
          },
          'expired-callback'() {
            resetTurnstile('Security check expired. Please complete it again.');
          },
          'error-callback'() {
            resetTurnstile('Security check failed. Please try again.');
          }
        });
      } catch {
        $('turnstileStatus').textContent = 'Could not initialize the security check. Please refresh the page.';
      }
    };

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=mithun84TurnstileLoaded&render=explicit';
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      $('turnstileStatus').textContent = 'Could not load the security check. Please refresh the page.';
    };
    document.head.append(script);
  }

  function connect(then) {
    if (ws && ws.readyState === 1) return then && then();
    if (ws && ws.readyState === 0) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?d=${deviceId}`);
    ws.onopen = () => then && then();
    ws.onmessage = (e) => e.data !== 'pong' && handle(JSON.parse(e.data));
    ws.onclose = () => {
      ws = null;
      turnstileVerified = false;
      resetTurnstile('Please complete the security check before your next chat.');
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
    $('next').textContent = state === 'waiting' ? 'Cancel' : 'Next / Skip';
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
    if (accessBlocked) return;
    if (!turnstileVerified && !turnstileToken) {
      setState('home');
      $('turnstileStatus').textContent = 'Complete the security check before starting.';
      return;
    }
    connect(() => {
      log.textContent = '';
      setState('waiting', 'Finding someone…');
      send({ t: 'start', agree: true, turnstile: turnstileToken });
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
      case 'verified':
        turnstileVerified = true;
        turnstileToken = '';
        $('turnstileStatus').textContent = 'Verification complete. You can start chatting.';
        if (window.turnstile && turnstileWidget !== undefined) window.turnstile.reset(turnstileWidget);
        updateStartButton();
        break;
      case 'waiting':
        setState('waiting', 'Finding someone… hang tight');
        break;
      case 'matched':
        log.textContent = '';
        setState('chat', 'You’re connected');
        add('note', 'Text only: links, photos, and videos are not allowed. Never share personal details or money.');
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
        add('note', m.reason === 'link'
          ? 'Links are not allowed. Please send text only.'
          : 'Your message could not be sent because it contains inappropriate language.');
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
        accessBlocked = true;
        updateStartButton();
        setState('ended', 'Chat closed');
        add('note', 'Mithun84 is for adults 18 and older. This device has been banned for 1 year.');
        $('next').disabled = true;
        $('report').disabled = $('block').disabled = true;
        break;
      case 'banned':
        accessBlocked = true;
        updateStartButton();
        setState('ended', 'Chat temporarily unavailable');
        add('note', 'This device or network has been temporarily banned following reports of rule violations.');
        $('next').disabled = true;
        break;
      case 'turnstile_error': {
        setState('home');
        const messages = {
          unconfigured: 'Security verification is not configured. Please contact the site owner.',
          unavailable: 'Security verification is temporarily unavailable. Please try again shortly.',
          invalid: 'Security verification failed. Please complete it again.',
          expired: 'Security check expired. Please complete it again.'
        };
        resetTurnstile(messages[m.reason] || messages.invalid);
        break;
      }
    }
  }

  $('agree').onchange = updateStartButton;
  $('start').onclick = start;

  $('next').onclick = () => {
    if (accessBlocked) return;
    if (state === 'waiting') {
      send({ t: 'stop' });
      return setState('home');
    }
    if (state === 'chat') {
      setState('waiting', 'Finding someone…');
      send({ t: 'next' });
      return;
    }
    start();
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

  initializeTurnstile();
  connect();
}
