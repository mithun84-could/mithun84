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
  let friendId = null; // friend in the current chat or outgoing request
  let incoming = null;
  const online = new Set();
  let pc = null;
  let mic = null;
  let offer = null;
  let callSeq = 0;
  let ringTimer;
  let callVideo = false;
  let waitTimer;
  let subscribed = false;

  // Friend nicknames are kept only in this browser.
  let friends = [];
  try { friends = JSON.parse(store.get('friends')) || []; } catch {}
  const saveFriends = () => store.set('friends', JSON.stringify(friends));
  const nick = (id) => friends.find((f) => f.id === id)?.nick || 'Friend';
  const askFriends = () => friends.length && send({ t: 'friends', ids: friends.map((f) => f.id) });

  function drawFriends() {
    $('friendBox').hidden = !friends.length;
    const list = $('friendList');
    list.textContent = '';
    for (const f of friends) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = (online.has(f.id) ? '🟢 ' : '⚪ ') + f.nick;
      const chat = document.createElement('button');
      chat.type = 'button';
      chat.className = 'primary';
      chat.textContent = !online.has(f.id) && f.push ? 'Notify' : 'Chat';
      chat.disabled = !online.has(f.id) && !f.push;
      chat.onclick = () => connect(() => {
        friendId = f.id;
        log.textContent = '';
        send({ t: 'call', id: f.id });
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = 'Remove';
      del.onclick = () => {
        if (!confirm('Remove ' + f.nick + ' from your friends?')) return;
        connect(() => send({ t: 'unfriend', id: f.id }));
        dropFriend(f.id);
      };
      li.append(name, chat, del);
      list.append(li);
    }
    drawNotify();
  }

  // ---- Notifications ----
  const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

  function drawNotify() {
    $('notify').hidden = !canPush || subscribed || Notification.permission === 'denied';
    const hint = !canPush ? 'To get notifications on iPhone, add this site to your Home Screen and open it from there.'
      : Notification.permission === 'denied' ? 'Notifications are blocked. Allow them in your browser’s site settings.'
      : subscribed ? 'Notifications are on.' : '';
    $('notifyHint').textContent = hint;
    $('notifyHint').hidden = !hint;
  }

  async function subscribe(key) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
      const sub = (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) }));
      send({ t: 'push', endpoint: sub.endpoint, origin: location.origin });
    } catch {
      $('notifyHint').textContent = 'Could not turn on notifications in this browser.';
      $('notifyHint').hidden = false;
    }
  }
  function dropFriend(id) {
    friends = friends.filter((f) => f.id !== id);
    saveFriends();
    drawFriends();
  }

  // ---- Voice call (friends only) ----
  function voiceLabel() {
    $('voice').classList.toggle('hang', !!pc);
    $('voice').title = pc ? 'Hang up' : 'Voice call';
    $('voice').setAttribute('aria-label', $('voice').title);
    $('video').hidden = !!pc || state !== 'chat' || !friendId;
    $('videoBox').hidden = !(pc && callVideo);
  }

  function hangup(notify) {
    if (notify && (pc || offer)) send({ t: 'rtc', kind: 'end' });
    callSeq++;
    clearTimeout(ringTimer);
    pc?.close();
    mic?.getTracks().forEach((t) => t.stop());
    pc = mic = offer = null;
    $('remoteAudio').srcObject = $('remoteVideo').srcObject = $('localVideo').srcObject = null;
    if ($('voiceBox').open) $('voiceBox').close('');
    voiceLabel();
  }

  async function openPeer() {
    const seq = ++callSeq;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: callVideo && { facingMode: 'user', width: { ideal: 640 } } });
    if (seq !== callSeq) {
      stream.getTracks().forEach((t) => t.stop());
      return null;
    }
    mic = stream;
    pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] });
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.ontrack = (e) => {
      $('remoteAudio').srcObject = e.streams[0];
      $('remoteAudio').play().catch(() => {});
      if (callVideo) $('remoteVideo').srcObject = e.streams[0];
    };
    pc.onconnectionstatechange = () => {
      if (pc?.connectionState === 'connected') {
        clearTimeout(ringTimer);
        add('note', 'Call connected.');
      } else if (pc?.connectionState === 'failed') {
        hangup(true);
        add('note', 'The call could not connect on this network. Try Wi-Fi.');
      }
    };
    if (callVideo) $('localVideo').srcObject = stream;
    voiceLabel();
    return pc;
  }

  // Wait for network candidates so one message carries the whole offer or answer.
  const gathered = (peer) => new Promise((done) => {
    if (peer.iceGatheringState === 'complete') return done();
    peer.addEventListener('icegatheringstatechange', () => peer.iceGatheringState === 'complete' && done());
    setTimeout(done, 3000);
  });

  async function negotiate(remote) {
    try {
      const peer = await openPeer();
      if (!peer) return;
      if (remote) await peer.setRemoteDescription({ type: 'offer', sdp: remote });
      await peer.setLocalDescription(remote ? await peer.createAnswer() : await peer.createOffer());
      await gathered(peer);
      if (peer !== pc) return;
      send({ t: 'rtc', kind: remote ? 'answer' : 'offer', sdp: peer.localDescription.sdp, video: callVideo });
      if (!remote) {
        add('note', 'Calling ' + nick(friendId) + '…');
        ringTimer = setTimeout(() => {
          hangup(true);
          add('note', 'No answer.');
        }, 30000);
      }
    } catch {
      send({ t: 'rtc', kind: remote ? 'decline' : 'end' });
      hangup(false);
      add('note', 'Could not start the call. Allow microphone and camera access and try again.');
    }
  }

  async function onRtc(m) {
    if (state !== 'chat') return;
    if (m.kind === 'offer') {
      if (pc) hangup(false);
      offer = m.sdp;
      callVideo = m.video;
      $('voiceKind').textContent = m.video ? 'is video calling you.' : 'is calling you.';
      $('voiceName').textContent = nick(friendId);
      $('voiceBox').returnValue = '';
      if (!$('voiceBox').open) $('voiceBox').showModal();
    } else if (m.kind === 'answer') {
      if (pc?.signalingState === 'have-local-offer') await pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }).catch(() => hangup(true));
    } else if (pc || offer) {
      hangup(false);
      add('note', m.kind === 'decline' ? 'Call declined.' : 'Call ended.');
    }
  }
  const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

  function connect(then) {
    if (ws && ws.readyState === 1) return then && then();
    if (ws && ws.readyState === 0) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?d=${deviceId}`);
    ws.onopen = () => {
      askFriends();
      if (canPush && friends.length && Notification.permission === 'granted') send({ t: 'vapid' });
      then && then();
    };
    ws.onmessage = (e) => e.data !== 'pong' && handle(JSON.parse(e.data));
    ws.onclose = () => {
      ws = null;
      if (state === 'chat' || state === 'waiting') {
        setState('ended', 'Connection lost');
      }
      online.clear();
      drawFriends();
      if ($('callBox').open) $('callBox').close('');
      if (friends.length) setTimeout(() => connect(), 5000);
    };
  }
  setInterval(() => ws && ws.readyState === 1 && ws.send('ping'), 30000);
  setInterval(() => state === 'home' && !document.hidden && askFriends(), 30000);

  function setState(next, status) {
    state = next;
    $('home').hidden = state !== 'home';
    $('chat').hidden = state === 'home';
    if (status) $('status').textContent = status;
    const live = state === 'chat';
    $('text').disabled = !live;
    $('form').querySelector('[type=submit]').disabled = !live;
    $('report').disabled = $('block').disabled = !(state === 'chat' || state === 'ended');
    $('next').textContent = state === 'ended' ? 'Next' : state === 'waiting' ? 'Cancel' : 'End chat';
    if (!live) {
      hangup(false);
      $('addFriend').hidden = $('voice').hidden = $('video').hidden = true;
    }
    $('goHome').hidden = state !== 'ended';
    if (state === 'home') {
      drawFriends();
      askFriends();
    }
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
      friendId = null;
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
        friendId = m.friend || null;
        unseen = 0;
        hangup(false);
        if ($('callBox').open) $('callBox').close('');
        setState('chat', friendId ? 'Chat: ' + nick(friendId) : 'You’re connected');
        $('next').disabled = false;
        $('addFriend').hidden = !!friendId;
        $('addFriend').disabled = false;
        clearTimeout(waitTimer);
        $('voice').hidden = !friendId;
        voiceLabel();
        add('note', 'Never share personal details, photos, or money. Report anything that feels wrong.');
        $('text').focus();
        break;
      case 'friendwait':
        $('addFriend').disabled = true;
        add('note', 'Friend request sent. You become friends if they accept.');
        break;
      case 'friendask':
        add('note', 'Your partner wants to be friends. Tap the red add-friend button above to accept.');
        break;
      case 'friendfull':
        add('note', 'A friend list is full, so you could not be added.');
        break;
      case 'friend': {
        friendId = m.id;
        $('addFriend').hidden = true;
        $('voice').hidden = false;
        voiceLabel();
        if (!friends.some((f) => f.id === m.id)) {
          const fallback = 'Friend ' + (friends.length + 1);
          friends.push({ id: m.id, nick: fallback });
          saveFriends();
          const given = (prompt('You are now friends! Give a nickname:', fallback) || '').trim().slice(0, 30);
          const added = friends.find((f) => f.id === m.id);
          if (added && given) added.nick = given;
          saveFriends();
        }
        add('note', nick(m.id) + ' is in your friend list.');
        $('status').textContent = 'Chat: ' + nick(m.id);
        break;
      }
      case 'friends':
        online.clear();
        for (const f of m.list) {
          if (!f.exists) friends = friends.filter((x) => x.id !== f.id);
          else {
            if (f.online) online.add(f.id);
            const known = friends.find((x) => x.id === f.id);
            if (known) known.push = f.push;
          }
        }
        saveFriends();
        drawFriends();
        break;
      case 'calling':
        setState('waiting', m.notified ? 'Notification sent to ' + nick(m.id) + '…' : 'Asking ' + nick(m.id) + ' to chat…');
        clearTimeout(waitTimer);
        waitTimer = setTimeout(() => {
          if (state !== 'waiting') return;
          send({ t: 'stop' });
          setState('ended', 'No answer');
          add('note', 'Your friend did not answer.');
        }, 60000);
        break;
      case 'incoming':
        if (state === 'chat' || $('callBox').open || !friends.some((f) => f.id === m.id)) break;
        incoming = m.id;
        $('callName').textContent = nick(m.id);
        $('callBox').returnValue = '';
        $('callBox').showModal();
        break;
      case 'callcancel':
        if (incoming === m.id && $('callBox').open) {
          incoming = null;
          $('callBox').close('');
        }
        break;
      case 'nofriend':
        dropFriend(m.id);
        setState('home');
        break;
      case 'nocall': {
        const why = { offline: 'Your friend is not online right now.', busy: 'Your friend is in another chat.', declined: 'Your friend can’t chat right now.' }[m.why];
        setState('ended', 'Chat not started');
        add('note', why);
        break;
      }
      case 'vapid':
        subscribe(m.key);
        break;
      case 'pushok':
        subscribed = true;
        drawNotify();
        break;
      case 'rtc':
        onRtc(m);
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
        if (friendId) dropFriend(friendId);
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

  $('addFriend').onclick = () => send({ t: 'friend' });
  $('goHome').onclick = () => setState('home');
  $('callBox').onclose = () => {
    const answer = $('callBox').returnValue;
    if (answer && incoming) send({ t: answer === 'yes' ? 'accept' : 'decline', id: incoming });
    incoming = null;
  };
  $('notify').onclick = async () => {
    if ((await Notification.requestPermission()) === 'granted') connect(() => send({ t: 'vapid' }));
    else drawNotify();
  };
  $('video').onclick = () => {
    callVideo = true;
    negotiate();
  };
  $('voice').onclick = () => {
    if (!pc) {
      callVideo = false;
      return negotiate();
    }
    hangup(true);
    add('note', 'Call ended.');
  };
  $('voiceBox').onclose = () => {
    const answer = $('voiceBox').returnValue;
    if (!offer || !answer) return;
    const sdp = offer;
    offer = null;
    if (answer === 'yes') negotiate(sdp);
    else send({ t: 'rtc', kind: 'decline' });
  };

  $('next').onclick = () => {
    if (state === 'ended') return start();
    if (state === 'waiting') {
      clearTimeout(waitTimer);
      send({ t: 'stop' });
      return setState('home');
    }
    // Require confirmation before ending an active chat.
    if ($('next').textContent === 'End chat') {
      $('next').textContent = 'Tap to confirm';
      styleNext();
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

  // Style the next button according to what it currently does.
  const kinds = { 'End chat': 'end', End: 'end', 'Tap to confirm': 'confirm', Next: 'next', Cancel: 'cancel' };
  const styleNext = () => ($('next').dataset.kind = kinds[$('next').textContent] || 'end');
  new MutationObserver(styleNext).observe($('next'), { childList: true });
  styleNext();

  drawFriends();
  connect();
}
