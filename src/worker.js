import { DurableObject } from 'cloudflare:workers';
import { hideContacts, hasBlockedWord, seemsUnderage } from './filter.js';
import { createVapidKeys, validEndpoint, pushRequest } from './push.js';

const MAX_TEXT = 500;
const KEEP_AFTER_END = 2 * 60 * 1000; // চ্যাট শেষে রিপোর্টের জন্য ২ মিনিট
const DAY = 24 * 60 * 60 * 1000;
const REPORT_KEEP = 90 * DAY;
const MAX_SOCKETS_PER_IP = 30; // মোবাইল নেটওয়ার্কে অনেকের IP এক হতে পারে
const FRIEND_KEEP = 180 * DAY; // এতদিন ব্যবহার না হলে বন্ধুত্ব মুছে যায়
const MAX_FRIENDS = 50;
const REASONS = ['abuse', 'sexual', 'spam', 'under18', 'other'];
const EMOJIS = ['❤️', '😂', '😮', '😢', '👍'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws' || url.pathname.startsWith('/api/admin/')) {
      // অন্য সাইট থেকে সংযোগ বন্ধ
      const origin = request.headers.get('Origin');
      if (origin && new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });
      return env.LOBBY.get(env.LOBBY.idFromName('main')).fetch(request);
    }
    return new Response('Not found', { status: 404 });
  }
};

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.failedLogins = new Map();
    this.lastPush = new Map();
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, a_dev TEXT, a_ip TEXT, b_dev TEXT, b_ip TEXT, ended INTEGER);
      CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT, sender TEXT, text TEXT, at INTEGER);
      CREATE INDEX IF NOT EXISTS messages_chat ON messages (chat);
      CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT, at INTEGER, reason TEXT,
        by_dev TEXT, by_ip TEXT, target_dev TEXT, target_ip TEXT, transcript TEXT);
      CREATE TABLE IF NOT EXISTS bans (key TEXT PRIMARY KEY, until INTEGER, note TEXT);
      CREATE TABLE IF NOT EXISTS friends (id TEXT PRIMARY KEY, a TEXT, b TEXT, at INTEGER, UNIQUE (a, b));
      CREATE TABLE IF NOT EXISTS push (dev TEXT PRIMARY KEY, endpoint TEXT, origin TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS blocks (a TEXT, b TEXT, until INTEGER, PRIMARY KEY (a, b));
    `);
    let salt = this.one('SELECT v FROM meta WHERE k = ?', 'salt')?.v;
    if (!salt) {
      salt = crypto.randomUUID() + crypto.randomUUID();
      this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?)', 'salt', salt);
    }
    this.salt = salt;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  one(query, ...args) {
    return this.sql.exec(query, ...args).toArray()[0];
  }

  all(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }

  async hash(value) {
    const data = new TextEncoder().encode(this.salt + value);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  banned(dev, ip) {
    return !!this.one('SELECT 1 AS x FROM bans WHERE key IN (?, ?) AND until > ?', 'd:' + dev, 'i:' + ip, Date.now());
  }

  async fetch(request) {
    const url = new URL(request.url);
    const ipRaw = request.headers.get('CF-Connecting-IP') || 'local';
    const ip = await this.hash('ip' + ipRaw);
    if (url.pathname.startsWith('/api/admin/')) return this.admin(request, url, ip);

    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const device = url.searchParams.get('d') || '';
    if (!/^[\w-]{16,64}$/.test(device)) return new Response('Bad request', { status: 400 });
    const dev = await this.hash('dev' + device);

    if (this.sockets().filter((w) => w.deserializeAttachment().ip === ip).length >= MAX_SOCKETS_PER_IP) {
      return new Response('Too many connections', { status: 429 });
    }

    const [client, server] = Object.values(new WebSocketPair());
    const sid = crypto.randomUUID();
    this.ctx.acceptWebSocket(server, [sid]);
    server.serializeAttachment({ sid, dev, ip, state: 'idle', times: [], chat: null, partner: null });
    this.send(server, { t: 'hello', online: this.sockets().length, banned: this.banned(dev, ip) });
    if (!this.banned(dev, ip)) {
      for (const other of this.sockets()) {
        const o = other.deserializeAttachment();
        if (o.state === 'calling' && this.friendOf({ dev }, o.call) === o.dev) this.send(server, { t: 'incoming', id: o.call });
      }
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  sockets() {
    return this.ctx.getWebSockets().filter((w) => w.readyState === 1);
  }

  peer(sid) {
    return sid ? this.ctx.getWebSockets(sid).find((w) => w.readyState === 1) : undefined;
  }

  send(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {}
  }

  save(ws, me) {
    ws.serializeAttachment(me);
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 40000) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || (msg.t !== 'rtc' && raw.length > 4000)) return;
    const me = ws.deserializeAttachment();

    // হার সীমা: ১০ সেকেন্ডে সর্বোচ্চ ৪০টি ইভেন্ট
    const now = Date.now();
    me.times = me.times.filter((t) => now - t < 10000);
    if (me.times.length >= 40) return this.send(ws, { t: 'slow' });
    me.times.push(now);
    this.save(ws, me);

    switch (msg.t) {
      case 'start':
        if (msg.agree === true) await this.start(ws, me);
        break;
      case 'stop':
        await this.endChat(ws, me);
        this.send(ws, { t: 'ended', by: 'you' });
        break;
      case 'msg':
        await this.chatMessage(ws, me, msg);
        break;
      case 'typing':
        if (me.state === 'chat') this.relay(me, { t: 'typing' });
        break;
      case 'seen':
        if (me.state === 'chat' && Number.isInteger(msg.id)) this.relay(me, { t: 'seen', id: msg.id });
        break;
      case 'react':
        if (me.state === 'chat' && Number.isInteger(msg.id) && EMOJIS.includes(msg.emoji)) {
          this.relay(me, { t: 'react', id: msg.id, emoji: msg.emoji });
          this.send(ws, { t: 'react', id: msg.id, emoji: msg.emoji });
        }
        break;
      case 'report':
        await this.report(ws, me, msg.reason);
        break;
      case 'block':
        await this.block(ws, me);
        break;
      case 'rtc':
        // ভয়েস কলের সংকেত: শুধু বন্ধুদের চ্যাটে, সার্ভারে কিছু রাখা হয় না
        if (me.state === 'chat' && me.friend && ['offer', 'answer', 'end', 'decline'].includes(msg.kind)) {
          const sdp = typeof msg.sdp === 'string' && msg.sdp.length <= 30000 ? msg.sdp : '';
          this.relay(me, { t: 'rtc', kind: msg.kind, sdp, video: msg.video === true });
        }
        break;
      case 'friend':
        this.friendRequest(ws, me);
        break;
      case 'vapid':
        this.send(ws, { t: 'vapid', key: (await this.vapid()).publicKey });
        break;
      case 'push':
        if (typeof msg.endpoint === 'string' && validEndpoint(msg.endpoint) && msg.origin?.length < 200) {
          this.sql.exec('INSERT OR REPLACE INTO push (dev, endpoint, origin, at) VALUES (?, ?, ?, ?)', me.dev, msg.endpoint, String(msg.origin), Date.now());
          this.send(ws, { t: 'pushok' });
        }
        break;
      case 'friends':
        this.friendList(ws, me, msg.ids);
        break;
      case 'call':
        if (typeof msg.id === 'string') await this.call(ws, me, msg.id);
        break;
      case 'accept':
        if (typeof msg.id === 'string') await this.accept(ws, me, msg.id);
        break;
      case 'decline':
        if (typeof msg.id === 'string') this.decline(me, msg.id);
        break;
      case 'unfriend':
        if (typeof msg.id === 'string' && this.friendOf(me, msg.id)) this.sql.exec('DELETE FROM friends WHERE id = ?', msg.id);
        break;
    }
  }

  relay(me, obj) {
    const p = this.peer(me.partner);
    if (p) this.send(p, obj);
  }

  async start(ws, me) {
    if (this.banned(me.dev, me.ip)) return this.send(ws, { t: 'banned' });
    if (me.state === 'waiting') return;
    if (me.state === 'chat') await this.endChat(ws, me);

    const now = Date.now();
    const other = this.sockets().find((w) => {
      if (w === ws) return false;
      const o = w.deserializeAttachment();
      if (o.state !== 'waiting' || o.dev === me.dev || o.sid === me.sid) return false;
      return !this.one(
        'SELECT 1 AS x FROM blocks WHERE ((a = ? AND b = ?) OR (a = ? AND b = ?)) AND until > ?',
        me.dev, o.dev, o.dev, me.dev, now
      );
    });

    if (!other) {
      me.state = 'waiting';
      me.chat = me.partner = null;
      this.save(ws, me);
      return this.send(ws, { t: 'waiting', online: this.sockets().length });
    }

    this.pair(ws, me, other, {});
  }

  pair(ws, me, other, extra) {
    const o = other.deserializeAttachment();
    const chat = crypto.randomUUID();
    this.sql.exec('INSERT INTO chats (id, a_dev, a_ip, b_dev, b_ip) VALUES (?, ?, ?, ?, ?)', chat, me.dev, me.ip, o.dev, o.ip);
    Object.assign(me, { state: 'chat', chat, partner: o.sid, friend: extra.friend || null });
    Object.assign(o, { state: 'chat', chat, partner: me.sid, friend: extra.friend || null });
    this.save(ws, me);
    this.save(other, o);
    this.send(ws, { t: 'matched', ...extra });
    this.send(other, { t: 'matched', ...extra });
  }

  // বন্ধুত্ব: একই চ্যাটে দুজনই চাইলে তবেই তৈরি হয়
  friendRequest(ws, me) {
    if (me.state !== 'chat') return;
    const p = this.peer(me.partner);
    if (!p) return;
    const o = p.deserializeAttachment();
    me.wants = me.chat;
    this.save(ws, me);
    if (o.wants !== me.chat) {
      this.send(p, { t: 'friendask' });
      return this.send(ws, { t: 'friendwait' });
    }
    const [a, b] = [me.dev, o.dev].sort();
    let id = this.one('SELECT id FROM friends WHERE a = ? AND b = ?', a, b)?.id;
    if (!id) {
      const count = (d) => this.one('SELECT COUNT(*) AS n FROM friends WHERE a = ? OR b = ?', d, d).n;
      if (count(a) >= MAX_FRIENDS || count(b) >= MAX_FRIENDS) {
        this.send(ws, { t: 'friendfull' });
        return this.send(p, { t: 'friendfull' });
      }
      id = crypto.randomUUID();
      this.sql.exec('INSERT INTO friends (id, a, b, at) VALUES (?, ?, ?, ?)', id, a, b, Date.now());
    }
    me.friend = o.friend = id;
    this.save(ws, me);
    this.save(p, o);
    this.send(ws, { t: 'friend', id });
    this.send(p, { t: 'friend', id });
  }

  // নিজের বন্ধুত্ব হলে অন্যজনের হ্যাশ ফেরত দেয়
  friendOf(me, id) {
    const f = this.one('SELECT a, b FROM friends WHERE id = ?', id);
    if (!f || (f.a !== me.dev && f.b !== me.dev)) return null;
    return f.a === me.dev ? f.b : f.a;
  }

  socketsOf(dev) {
    return this.sockets().filter((w) => w.deserializeAttachment().dev === dev);
  }

  friendList(ws, me, ids) {
    if (!Array.isArray(ids)) return;
    const list = ids.slice(0, MAX_FRIENDS).filter((id) => typeof id === 'string').map((id) => {
      const dev = this.friendOf(me, id);
      return { id, exists: !!dev, online: !!dev && this.socketsOf(dev).length > 0, push: !!dev && this.hasPush(dev) };
    });
    this.send(ws, { t: 'friends', list });
  }

  async call(ws, me, id) {
    if (this.banned(me.dev, me.ip)) return this.send(ws, { t: 'banned' });
    if (me.state === 'chat') return;
    await this.endChat(ws, me);
    const dev = this.friendOf(me, id);
    if (!dev) return this.send(ws, { t: 'nofriend', id });
    const all = this.socketsOf(dev);
    const free = all.filter((w) => w.deserializeAttachment().state !== 'chat');
    if (all.length && !free.length) return this.send(ws, { t: 'nocall', why: 'busy' });
    const pushable = this.hasPush(dev);
    if (!all.length && !pushable) return this.send(ws, { t: 'nocall', why: 'offline' });
    me.state = 'calling';
    me.call = id;
    me.chat = me.partner = null;
    this.save(ws, me);
    this.send(ws, { t: 'calling', id, notified: !all.length });
    for (const w of free) this.send(w, { t: 'incoming', id });
    if (pushable) this.ctx.waitUntil(this.notify(dev));
  }

  async vapid() {
    const saved = this.one('SELECT v FROM meta WHERE k = ?', 'vapid');
    if (saved) return JSON.parse(saved.v);
    const keys = await createVapidKeys();
    this.sql.exec('INSERT OR IGNORE INTO meta (k, v) VALUES (?, ?)', 'vapid', JSON.stringify(keys));
    return JSON.parse(this.one('SELECT v FROM meta WHERE k = ?', 'vapid').v);
  }

  hasPush(dev) {
    return !!this.one('SELECT 1 AS x FROM push WHERE dev = ?', dev);
  }

  async notify(dev) {
    const sub = this.one('SELECT endpoint, origin FROM push WHERE dev = ?', dev);
    if (!sub || Date.now() - (this.lastPush.get(dev) || 0) < 30000) return;
    this.lastPush.set(dev, Date.now());
    try {
      const res = await fetch(sub.endpoint, await pushRequest(sub.endpoint, await this.vapid(), sub.origin));
      if (res.status === 404 || res.status === 410) this.sql.exec('DELETE FROM push WHERE dev = ?', dev);
      else if (!res.ok) console.log('push failed', res.status);
    } catch (e) {
      console.log('push error', e.message);
    }
  }

  caller(me, id) {
    const dev = this.friendOf(me, id);
    return dev && this.socketsOf(dev).find((w) => {
      const o = w.deserializeAttachment();
      return o.state === 'calling' && o.call === id;
    });
  }

  async accept(ws, me, id) {
    if (this.banned(me.dev, me.ip)) return this.send(ws, { t: 'banned' });
    const other = this.caller(me, id);
    if (!other) return this.send(ws, { t: 'callcancel', id });
    await this.endChat(ws, me);
    this.sql.exec('UPDATE friends SET at = ? WHERE id = ?', Date.now(), id);
    this.pair(ws, me, other, { friend: id });
  }

  decline(me, id) {
    const other = this.caller(me, id);
    if (!other) return;
    const o = other.deserializeAttachment();
    o.state = 'idle';
    o.call = null;
    this.save(other, o);
    this.send(other, { t: 'nocall', why: 'declined' });
  }

  // চ্যাট শেষ: দুজনের অবস্থা বদলায়; chat id থেকে যায় যাতে পরে রিপোর্ট করা যায়
  async endChat(ws, me) {
    if (me.state === 'calling') {
      const dev = this.friendOf(me, me.call);
      if (dev) for (const w of this.socketsOf(dev)) this.send(w, { t: 'callcancel', id: me.call });
      me.call = null;
    }
    if (me.state === 'chat') {
      const p = this.peer(me.partner);
      if (p) {
        const o = p.deserializeAttachment();
        if (o.chat === me.chat) {
          o.state = 'idle';
          o.partner = null;
          this.save(p, o);
          this.send(p, { t: 'ended', by: 'partner' });
        }
      }
      this.sql.exec('UPDATE chats SET ended = ? WHERE id = ?', Date.now(), me.chat);
      await this.schedule(KEEP_AFTER_END);
    }
    me.state = 'idle';
    me.partner = null;
    this.save(ws, me);
  }

  async chatMessage(ws, me, msg) {
    if (me.state !== 'chat' || typeof msg.text !== 'string') return;
    const text = msg.text.trim().slice(0, MAX_TEXT);
    if (!text) return;

    const recent = this.one('SELECT COUNT(*) AS n FROM messages WHERE chat = ? AND sender = ? AND at > ?', me.chat, me.dev, Date.now() - 10000);
    if (recent.n >= 8) return this.send(ws, { t: 'slow', ref: msg.ref });

    if (seemsUnderage(text)) {
      this.addReport(me.chat, 'under18', 'auto', 'auto', me.dev, me.ip, [{ who: 'target', text: hideContacts(text) }]);
      await this.endChat(ws, me);
      return this.send(ws, { t: 'underage' });
    }
    if (hasBlockedWord(text)) return this.send(ws, { t: 'rejected', ref: msg.ref });

    const clean = hideContacts(text);
    const { id } = this.one('INSERT INTO messages (chat, sender, text, at) VALUES (?, ?, ?, ?) RETURNING id', me.chat, me.dev, clean, Date.now());
    this.send(ws, { t: 'sent', ref: msg.ref, id, text: clean });
    this.relay(me, { t: 'msg', id, text: clean });
  }

  addReport(chat, reason, byDev, byIp, targetDev, targetIp, transcript) {
    this.sql.exec(
      'INSERT INTO reports (chat, at, reason, by_dev, by_ip, target_dev, target_ip, transcript) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      chat, Date.now(), reason, byDev, byIp, targetDev, targetIp, JSON.stringify(transcript)
    );
  }

  otherSide(me) {
    const c = me.chat && this.one('SELECT * FROM chats WHERE id = ?', me.chat);
    if (!c) return null;
    return c.a_dev === me.dev ? { dev: c.b_dev, ip: c.b_ip } : { dev: c.a_dev, ip: c.a_ip };
  }

  async block(ws, me) {
    const other = this.otherSide(me);
    if (!other) return this.send(ws, { t: 'toolate' });
    this.sql.exec('INSERT OR REPLACE INTO blocks (a, b, until) VALUES (?, ?, ?)', me.dev, other.dev, Date.now() + 30 * DAY);
    this.sql.exec('DELETE FROM friends WHERE a = ? AND b = ?', ...[me.dev, other.dev].sort());
    await this.endChat(ws, me);
    this.send(ws, { t: 'blocked' });
  }

  async report(ws, me, reason) {
    const other = this.otherSide(me);
    if (!other) return this.send(ws, { t: 'toolate' });
    if (!REASONS.includes(reason)) reason = 'other';
    if (!this.one('SELECT 1 AS x FROM reports WHERE chat = ? AND by_dev = ?', me.chat, me.dev)) {
      const rows = this.all('SELECT sender, text FROM messages WHERE chat = ? ORDER BY id DESC LIMIT 50', me.chat).reverse();
      const transcript = rows.map((r) => ({ who: r.sender === me.dev ? 'reporter' : 'target', text: r.text }));
      this.addReport(me.chat, reason, me.dev, me.ip, other.dev, other.ip, transcript);

      // ২৪ ঘণ্টায় ৩টি আলাদা IP থেকে রিপোর্ট হলে ২৪ ঘণ্টার স্বয়ংক্রিয় ব্যান
      const { n } = this.one(
        "SELECT COUNT(DISTINCT by_ip) AS n FROM reports WHERE target_dev = ? AND by_ip != 'auto' AND at > ?",
        other.dev, Date.now() - DAY
      );
      if (n >= 3) this.ban('d:' + other.dev, DAY, 'auto: 3 reports');
    }
    await this.block(ws, me);
    this.send(ws, { t: 'reported' });
  }

  ban(key, duration, note) {
    this.sql.exec('INSERT OR REPLACE INTO bans (key, until, note) VALUES (?, ?, ?)', key, Date.now() + duration, note);
    const [kind, value] = key.split(':');
    for (const w of this.sockets()) {
      const a = w.deserializeAttachment();
      if ((kind === 'd' ? a.dev : a.ip) !== value) continue;
      this.send(w, { t: 'banned' });
      this.endChat(w, a);
    }
  }

  async webSocketClose(ws) {
    await this.endChat(ws, ws.deserializeAttachment());
    try {
      ws.close(1000);
    } catch {}
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }

  async schedule(delay) {
    const at = Date.now() + delay;
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    const now = Date.now();
    const cutoff = now - KEEP_AFTER_END;
    this.sql.exec('DELETE FROM messages WHERE chat IN (SELECT id FROM chats WHERE ended <= ?)', cutoff);
    this.sql.exec('DELETE FROM chats WHERE ended <= ?', cutoff);
    this.sql.exec('DELETE FROM reports WHERE at < ?', now - REPORT_KEEP);
    this.sql.exec('DELETE FROM friends WHERE at < ?', now - FRIEND_KEEP);
    this.sql.exec('DELETE FROM push WHERE at < ?', now - FRIEND_KEEP);
    this.sql.exec('DELETE FROM bans WHERE until < ?', now);
    this.sql.exec('DELETE FROM blocks WHERE until < ?', now);
    if (this.one('SELECT 1 AS x FROM chats WHERE ended IS NOT NULL LIMIT 1')) await this.schedule(KEEP_AFTER_END);
    else if (this.one('SELECT 1 AS x FROM reports LIMIT 1')) await this.schedule(DAY);
  }

  async admin(request, url, ip) {
    const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
    const key = this.env.ADMIN_KEY;
    if (!key || key.length < 12) return json({ error: 'ADMIN_KEY is not configured (must be at least 12 characters)' }, 503);

    const fail = this.failedLogins.get(ip) || { n: 0, at: 0 };
    if (fail.n >= 5 && Date.now() - fail.at < 10 * 60 * 1000) return json({ error: 'Too many failed attempts. Try again in 10 minutes.' }, 429);
    const given = request.headers.get('Authorization') || '';
    if ((await this.hash(given)) !== (await this.hash('Bearer ' + key))) {
      this.failedLogins.set(ip, { n: fail.n + 1, at: Date.now() });
      return json({ error: 'Incorrect password' }, 401);
    }
    this.failedLogins.delete(ip);

    const action = url.pathname.slice('/api/admin/'.length);
    if (request.method === 'GET' && action === 'overview') {
      return json({
        online: this.sockets().length,
        reports: this.all('SELECT id, at, reason, target_dev, transcript FROM reports ORDER BY id DESC LIMIT 100'),
        bans: this.all('SELECT key, until, note FROM bans WHERE until > ?', Date.now())
      });
    }
    if (request.method !== 'POST') return json({ error: 'Not found' }, 404);
    const body = await request.json().catch(() => ({}));
    if (action === 'ban') {
      const r = this.one('SELECT * FROM reports WHERE id = ?', body.id);
      if (!r) return json({ error: 'Report not found' }, 404);
      const days = Math.min(Math.max(Number(body.days) || 7, 1), 365);
      this.ban('d:' + r.target_dev, days * DAY, 'admin: ' + r.reason);
      this.sql.exec('DELETE FROM reports WHERE id = ?', r.id);
    } else if (action === 'dismiss') {
      this.sql.exec('DELETE FROM reports WHERE id = ?', body.id);
    } else if (action === 'unban') {
      this.sql.exec('DELETE FROM bans WHERE key = ?', String(body.key));
    } else {
      return json({ error: 'Not found' }, 404);
    }
    return json({ ok: true });
  }
}
