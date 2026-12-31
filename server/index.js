'use strict';

// ---------------------------------------------------------------------------
// هم‌آهنگ — HTTP API + WebSocket + static files + uploads
// ---------------------------------------------------------------------------
const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const store = require('./store');
const { buildZip } = require('./zip');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';
const COOKIE = 'hh_session';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i === -1) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) { try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; } }
  });
  return out;
}

function sessionToken(req) {
  return parseCookies(req.headers.cookie)[COOKIE] || null;
}

function authUser(req) {
  if (req._user !== undefined) return req._user;
  req._user = store.userBySession(sessionToken(req));
  return req._user;
}

function requireAuth(req, res, next) {
  const u = authUser(req);
  if (!u) { res.status(401).json({ error: 'ابتدا وارد حساب خودت شو.' }); return; }
  next();
}

function setSessionCookie(req, res, token) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    COOKIE + '=' + encodeURIComponent(token),
    'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + COOKIE_MAX_AGE
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [COOKIE + '=', 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function h(fn) {
  return (req, res) => {
    try {
      const out = fn(req, res);
      if (out !== undefined && !res.headersSent) res.json(out);
    } catch (e) {
      const status = e && e.status ? e.status : 400;
      if (!res.headersSent) res.status(status).json({ error: (e && e.message) || 'خطایی رخ داد.' });
    }
  };
}

function userId(req) {
  return authUser(req).id;
}

// ---------------------------------------------------------------------------
// auth routes
// ---------------------------------------------------------------------------
app.post('/api/auth/register', h((req, res) => {
  const body = req.body || {};
  const user = store.register({
    username: body.username,
    displayName: body.displayName,
    password: body.password,
    avatarEmoji: body.avatarEmoji
  });
  const token = store.login(user.username, body.password).token;
  setSessionCookie(req, res, token);
  return { user, bootstrap: store.bootstrap(user) };
}));

app.post('/api/auth/login', h((req, res) => {
  const body = req.body || {};
  const { user, token } = store.login(body.username, body.password);
  setSessionCookie(req, res, token);
  return { user, bootstrap: store.bootstrap(user) };
}));

app.post('/api/auth/logout', h((req, res) => {
  const token = sessionToken(req);
  if (token) store.logout(token);
  clearSessionCookie(req, res);
  return { ok: true };
}));

app.get('/api/me', requireAuth, h((req) => ({ user: authUser(req) })));

app.patch('/api/me', requireAuth, h((req) => ({ user: store.updateProfile(userId(req), req.body || {}) })));

app.post('/api/me/password', requireAuth, h((req) => {
  const body = req.body || {};
  store.changePassword(userId(req), body.current, body.next);
  return { ok: true };
}));

// ---------------------------------------------------------------------------
// bootstrap + groups
// ---------------------------------------------------------------------------
app.get('/api/bootstrap', requireAuth, h((req) => store.bootstrap(authUser(req))));

const api = express.Router();
api.use(requireAuth);

api.get('/groups/:gid/data', h((req) => store.groupData(userId(req), req.params.gid)));

api.post('/groups', h((req) => {
  const r = store.createGroup(userId(req), req.body || {});
  return { ...r, bootstrap: store.bootstrap(authUser(req)) };
}));

api.patch('/groups/:gid', h((req) => ({ group: store.updateGroup(req.params.gid, userId(req), req.body || {}) })));

api.delete('/groups/:gid', h((req) => {
  store.deleteGroup(req.params.gid, userId(req));
  return { ok: true };
}));

api.post('/groups/:gid/join', h((req) => store.joinGroup(req.params.gid, userId(req))));

api.post('/groups/join', h((req) => store.joinByInvite((req.body || {}).code, userId(req))));

api.post('/groups/:gid/invite/regenerate', h((req) => ({
  code: store.regenerateInvite(req.params.gid, userId(req)),
  group: store.serializeGroup(req.params.gid)
})));

api.post('/groups/:gid/leave', h((req) => {
  store.leaveGroup(req.params.gid, userId(req));
  return { ok: true };
}));

api.post('/groups/:gid/members/:uid/role', h((req) => {
  store.setMemberRole(req.params.gid, userId(req), req.params.uid, (req.body || {}).role);
  return { group: store.serializeGroup(req.params.gid) };
}));

api.delete('/groups/:gid/members/:uid', h((req) => {
  store.kickMember(req.params.gid, userId(req), req.params.uid);
  return { group: store.serializeGroup(req.params.gid) };
}));

api.post('/groups/:gid/members/:uid/owner', h((req) => {
  store.transferOwnership(req.params.gid, userId(req), req.params.uid);
  return { group: store.serializeGroup(req.params.gid) };
}));

api.post('/groups/:gid/channels', h((req) => {
  const r = store.createChannel(req.params.gid, userId(req), req.body || {});
  return r;
}));

api.patch('/groups/:gid/channels/:cid', h((req) => ({
  channel: store.updateChannel(req.params.gid, req.params.cid, userId(req), req.body || {}),
  group: store.serializeGroup(req.params.gid)
})));

api.delete('/groups/:gid/channels/:cid', h((req) => {
  store.deleteChannel(req.params.gid, req.params.cid, userId(req));
  return { ok: true, group: store.serializeGroup(req.params.gid) };
}));

// ---------------------------------------------------------------------------
// messages
// ---------------------------------------------------------------------------
api.get('/channels/:cid/messages', h((req) => {
  const c = store.channelRow(req.params.cid);
  if (!c) { const e = new Error('کانال پیدا نشد.'); e.status = 404; throw e; }
  store.groupData(userId(req), c.group_id);
  return { channelId: c.id, messages: store.channelMessagesFor(c.id) };
}));

api.post('/channels/:cid/messages', h((req) => ({
  message: store.sendMessage(req.params.cid, userId(req), req.body || {})
})));

api.patch('/channels/:cid/messages/:mid', h((req) => ({
  message: store.editMessage(req.params.cid, req.params.mid, userId(req), (req.body || {}).content)
})));

api.delete('/channels/:cid/messages/:mid', h((req) => {
  store.deleteMessage(req.params.cid, req.params.mid, userId(req));
  return { ok: true };
}));

api.post('/channels/:cid/messages/:mid/reactions', h((req) => {
  const body = req.body || {};
  return { message: store.toggleReaction(req.params.cid, req.params.mid, userId(req), body.emoji, body.active) };
}));

api.post('/channels/:cid/messages/:mid/pin', h((req) => {
  const body = req.body || {};
  return { pinned: store.togglePin(req.params.cid, req.params.mid, userId(req), body.pinned) };
}));

// ---------------------------------------------------------------------------
// direct messages (پیام مستقیم دو نفره)
// ---------------------------------------------------------------------------
api.get('/dms', h((req) => ({ dms: store.dmsFor(userId(req)) })));

api.get('/users/search', h((req) => ({ users: store.searchUsers(String((req.query || {}).q || '')) })));

api.post('/dms', h((req) => {
  const other = String((req.body || {}).userId || '');
  const row = store.dmEnsure(userId(req), other);
  return { dm: store.dmFor(row.id, userId(req)), messages: store.dmMessages(row.id, userId(req)) };
}));

api.get('/dms/:did/messages', h((req) => ({
  dm: store.dmFor(req.params.did, userId(req)),
  messages: store.dmMessages(req.params.did, userId(req))
})));

api.post('/dms/:did/messages', h((req) => ({
  message: store.dmSend(userId(req), req.params.did, req.body || {})
})));

api.patch('/dms/:did/messages/:mid', h((req) => ({
  message: store.dmEdit(userId(req), req.params.did, req.params.mid, (req.body || {}).content)
})));

api.delete('/dms/:did/messages/:mid', h((req) => {
  store.dmDelete(userId(req), req.params.did, req.params.mid);
  return { ok: true };
}));

api.post('/dms/:did/messages/:mid/reactions', h((req) => {
  const body = req.body || {};
  return { message: store.dmReact(userId(req), req.params.did, req.params.mid, body.emoji, body.active) };
}));

api.post('/dms/:did/read', h((req) => {
  const changed = store.markRead(userId(req), req.params.did);
  return { ok: true, changed };
}));

// ---------------------------------------------------------------------------
// tracks
// ---------------------------------------------------------------------------
api.post('/groups/:gid/tracks', h((req) => store.addTrack(req.params.gid, userId(req), req.body || {})));

api.patch('/groups/:gid/tracks/:tid', h((req) => store.updateTrack(req.params.gid, req.params.tid, userId(req), req.body || {})));

api.delete('/groups/:gid/tracks/:tid', h((req) => store.deleteTrack(req.params.gid, req.params.tid, userId(req))));

// ---------------------------------------------------------------------------
// playlists
// ---------------------------------------------------------------------------
api.post('/groups/:gid/playlists', h((req) => store.createPlaylist(req.params.gid, userId(req), req.body || {})));

api.patch('/groups/:gid/playlists/:pid', h((req) => store.updatePlaylist(req.params.gid, req.params.pid, userId(req), req.body || {})));

api.delete('/groups/:gid/playlists/:pid', h((req) => store.deletePlaylist(req.params.gid, req.params.pid, userId(req))));

api.post('/groups/:gid/playlists/:pid/tracks', h((req) => store.addPlaylistTrack(req.params.gid, req.params.pid, userId(req), (req.body || {}).trackId)));

api.delete('/groups/:gid/playlists/:pid/tracks/:tid', h((req) => store.removePlaylistTrack(req.params.gid, req.params.pid, userId(req), req.params.tid)));

// ---------------------------------------------------------------------------
// reads / favorites
// ---------------------------------------------------------------------------
api.post('/reads', h((req) => {
  const changed = store.markRead(userId(req), String((req.body || {}).channelId || ''));
  return { ok: true, changed };
}));

api.post('/favs', h((req) => {
  const body = req.body || {};
  const value = store.setFav(userId(req), String(body.trackId || ''), !!body.value);
  return { ok: true, value };
}));

// ---------------------------------------------------------------------------
// live stages (REST claim/heartbeat/end; ws is used for fast updates)
// ---------------------------------------------------------------------------
api.post('/stages/:sid/live', h((req) => {
  const body = req.body || {};
  const session = store.setLive(userId(req), req.params.sid, body.session || body);
  return { session };
}));

api.delete('/stages/:sid/live', h((req) => {
  store.endLive(userId(req), req.params.sid);
  return { ok: true };
}));

api.post('/stages/:sid/controller', h((req) => ({
  session: store.setLiveController(req.params.sid, userId(req), String((req.body || {}).userId || ''))
})));

api.get('/health', h(() => ({ ok: true, time: Date.now() })));

// پخش لینک‌های صوتی بیرونی از طریق خود سرور تا Sound Boost (WebAudio) روی همهٔ لینک‌ها کار کند
api.get('/audio-stream', async (req, res) => {
  let target;
  try { target = new URL(String(req.query.url || '')); } catch (e) { res.status(400).send('bad url'); return; }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') { res.status(400).send('bad url'); return; }
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableEnded) { try { ac.abort(); } catch (e) { /* ignore */ } } });
  try {
    const headers = {
      'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      'accept': '*/*'
    };
    if (req.headers.range) headers.range = req.headers.range;
    const upstream = await fetch(target.toString(), { method: 'GET', headers, redirect: 'follow', signal: ac.signal });
    if (!upstream.ok && upstream.status !== 206) { res.status(upstream.status === 404 ? 404 : 502).end(); return; }
    const ct = upstream.headers.get('content-type') || 'audio/mpeg';
    res.setHeader('Content-Type', /audio|mpeg|mp4|ogg|webm|octet-stream/i.test(ct) ? ct : 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=1800');
    const cr = upstream.headers.get('content-range');
    if (cr) res.setHeader('Content-Range', cr);
    const cl = upstream.headers.get('content-length');
    if (cl) res.setHeader('Content-Length', cl);
    res.status(upstream.status === 206 ? 206 : 200);
    const reader = upstream.body.getReader();
    while (true) {
      const r = await reader.read();
      if (r.done) break;
      if (ac.signal.aborted) { try { reader.cancel(); } catch (e) { /* ignore */ } break; }
      const ok = res.write(Buffer.from(r.value));
      if (!ok) await new Promise(function (resolve) { res.once('drain', resolve); });
    }
    try { res.end(); } catch (e) { /* ignore */ }
  } catch (e) {
    if (!res.headersSent) res.status(502).end();
    else { try { res.end(); } catch (err) { /* ignore */ } }
  }
});

api.post('/upload', (req, res, next) => {
  express.raw({ type: () => true, limit: '30mb' })(req, res, (e) => {
    if (e) { res.status(413).json({ error: 'حجم فایل بیشتر از حد مجاز است.' }); return; }
    try {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!buf.length) { res.status(400).json({ error: 'فایل خالی است.' }); return; }
      let name = 'file';
      try { name = decodeURIComponent(String(req.headers['x-file-name'] || 'file')); } catch (err) { name = 'file'; }
      const mime = String(req.headers['content-type'] || 'application/octet-stream');
      res.json(store.saveBlob(userId(req), name, mime, buf));
    } catch (err) {
      res.status(400).json({ error: (err && err.message) || 'ذخیره فایل ممکن نشد.' });
    }
  });
});

// ---------------------------------------------------------------------------
// public endpoints (registered before the authenticated /api router)
// ---------------------------------------------------------------------------
app.get('/api/health', (req, res) => res.json({ ok: true, time: Date.now() }));

// Service worker برای اعلان‌های مرورگر (کلیک روی اعلان صفحه را فوکوس می‌کند و به پیام می‌رود)
const SW_SOURCE = [
  "self.addEventListener('install', function () { self.skipWaiting(); });",
  "self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });",
  "self.addEventListener('notificationclick', function (e) {",
  "  try { e.notification.close(); } catch (err) {}",
  "  var data = (e.notification && e.notification.data) || {};",
  "  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {",
  "    for (var i = 0; i < list.length; i++) {",
  "      var c = list[i];",
  "      try { c.postMessage({ type: 'notify-click', data: data }); } catch (err) {}",
  "      if (c && typeof c.focus === 'function') return c.focus();",
  "    }",
  "    if (self.clients.openWindow) return self.clients.openWindow('/');",
  "  }));",
  "});"
].join('\n');
app.get('/sw.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/');
  res.send(SW_SOURCE);
});

// source zip (the whole project, for download)
app.get('/api/source.zip', (req, res) => {
  try {
    const files = [];
    const add = (rel) => {
      const abs = path.join(ROOT, rel);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return;
      files.push({ path: rel.split(path.sep).join('/'), data: fs.readFileSync(abs) });
    };
    const addDir = (rel) => {
      const abs = path.join(ROOT, rel);
      if (!fs.existsSync(abs)) return;
      fs.readdirSync(abs).sort().forEach((name) => {
        const childRel = path.join(rel, name);
        const st = fs.statSync(path.join(ROOT, childRel));
        if (st.isDirectory()) addDir(childRel);
        else if (st.isFile() && !name.startsWith('.')) add(childRel);
      });
    };
    add('index.html');
    add('package.json');
    add('Dockerfile');
    add('.dockerignore');
    add('README.md');
    addDir('css');
    addDir('js');
    addDir('server');
    const zip = buildZip(files);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="hamahang-fullstack.zip"');
    res.setHeader('Content-Length', String(zip.length));
    res.end(zip);
  } catch (e) {
    res.status(500).json({ error: 'ساخت فایل zip ممکن نشد.' });
  }
});

app.use('/api', api);

// ---------------------------------------------------------------------------
// media files (with Range support for audio streaming / seeking)
// ---------------------------------------------------------------------------
app.get('/media/:key', (req, res) => {
  const row = store.blobRow(req.params.key);
  if (!row) { res.status(404).send('Not found'); return; }
  const file = store.blobPath(row.key);
  if (!fs.existsSync(file)) { res.status(404).send('Not found'); return; }
  const stat = fs.statSync(file);
  const mime = row.mime || 'application/octet-stream';
  res.setHeader('Content-Type', mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (!m) { res.status(416).end(); return; }
    let start = m[1] === '' ? null : parseInt(m[1], 10);
    let end = m[2] === '' ? null : parseInt(m[2], 10);
    if (start === null && end === null) { res.status(416).end(); return; }
    if (start === null) { start = Math.max(0, stat.size - end); end = stat.size - 1; }
    else if (end === null || end >= stat.size) end = stat.size - 1;
    if (start > end || start >= stat.size) {
      res.status(416).setHeader('Content-Range', 'bytes */' + stat.size);
      res.end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + stat.size);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.setHeader('Content-Length', String(stat.size));
  fs.createReadStream(file).pipe(res);
});

// ---------------------------------------------------------------------------
// static frontend
// ---------------------------------------------------------------------------
app.use('/css', express.static(path.join(ROOT, 'css')));
app.use('/js', express.static(path.join(ROOT, 'js')));
app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(ROOT, 'index.html')));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) { res.status(404).json({ error: 'مسیر پیدا نشد.' }); return; }
  res.status(404).send('Not found');
});

// ---------------------------------------------------------------------------
// HTTP server + WebSocket hub
// ---------------------------------------------------------------------------
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
const conns = new Map(); // ws -> { userId, status, stageId }

function send(ws, payload) {
  if (ws.readyState === 1) {
    try { ws.send(JSON.stringify(payload)); } catch (e) { /* ignore */ }
  }
}

function sendToGroup(groupId, payload) {
  const members = new Set(store.memberIds(groupId));
  conns.forEach((c, ws) => {
    if (members.has(c.userId)) send(ws, payload);
  });
}

function broadcastAll(payload) {
  conns.forEach((c, ws) => send(ws, payload));
}

let presenceQueued = false;
function broadcastPresence() {
  if (presenceQueued) return;
  presenceQueued = true;
  setImmediate(() => {
    presenceQueued = false;
    const users = {};
    const stages = {};
    conns.forEach((c) => {
      const entry = users[c.userId] = users[c.userId] || { statuses: [] };
      entry.statuses.push(c.status || 'online');
      if (c.stageId) {
        (stages[c.stageId] = stages[c.stageId] || new Set()).add(c.userId);
      }
    });
    const outUsers = {};
    Object.keys(users).forEach((uidv) => {
      const visible = users[uidv].statuses.filter((s) => s !== 'invisible');
      if (!visible.length) { outUsers[uidv] = 'offline'; return; }
      outUsers[uidv] = visible.includes('online') ? 'online' : (visible.includes('idle') ? 'idle' : visible[0]);
    });
    const outStages = {};
    Object.keys(stages).forEach((sid) => { outStages[sid] = Array.from(stages[sid]); });
    broadcastAll({ t: 'presence', users: outUsers, stages: outStages });
  });
}

// store -> sockets
store.bus.on('event', (ev) => {
  if (!ev) return;
  if (ev.scope === 'public') { broadcastAll({ t: 'event', scope: 'public' }); return; }
  if (ev.scope === 'group-deleted') { broadcastAll({ t: 'event', scope: 'group-deleted', groupId: ev.groupId }); return; }
  if (ev.scope === 'dm') {
    const ids = new Set(ev.userIds || []);
    const payload = { t: 'event', scope: 'dm', dmId: ev.dmId, kind: ev.kind };
    if (ev.message) payload.message = ev.message;
    if (ev.messageId) payload.messageId = ev.messageId;
    conns.forEach((c, ws) => { if (ids.has(c.userId)) send(ws, payload); });
    return;
  }
  if (ev.scope === 'users') {
    conns.forEach((c) => { if (ev.user && c.userId === ev.user.id) c.status = ev.user.status || c.status; });
    broadcastAll({ t: 'event', scope: 'users', user: ev.user });
    broadcastPresence();
    return;
  }
  if (ev.groupId) sendToGroup(ev.groupId, { t: 'event', ...ev });
});

store.bus.on('live:update', (ev) => {
  if (ev && ev.groupId) sendToGroup(ev.groupId, { t: 'live:update', stageId: ev.stageId, session: ev.session });
});

store.bus.on('live:end', (ev) => {
  if (!ev) return;
  if (ev.groupId) sendToGroup(ev.groupId, { t: 'live:end', stageId: ev.stageId });
  else broadcastAll({ t: 'live:end', stageId: ev.stageId });
});

// ---------------------------------------------------------------------------
// دیدار (Meet) — in-memory meeting rooms; every record auto-expires after 5s
// ---------------------------------------------------------------------------
const MEET_TTL = 5 * 60 * 1000;
const meetRooms = new Map();

function meetUserInfo(userId) {
  const u = store.sqlite.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  return u ? { name: u.display_name, avatar: u.avatar_emoji, color: u.color } : { name: 'کاربر', avatar: '🎧', color: '#5865F2' };
}

function meetPublic(room) {
  const participants = [];
  room.participants.forEach((p) => {
    participants.push({
      userId: p.userId, name: p.name, avatar: p.avatar, color: p.color,
      host: p.userId === room.hostId, mic: !!p.mic, cam: !!p.cam, screen: !!p.screen,
      hand: !!p.hand, micAllowed: !!p.micAllowed, joinedAt: p.joinedAt,
      quality: p.quality || 'good'
    });
  });
  return {
    id: room.id, title: room.title, hostId: room.hostId, createdAt: room.createdAt,
    micMode: room.micMode, participants, chat: room.chat.slice(-20)
  };
}

function meetSendRoom(room) {
  const payload = { t: 'meet:room', room: meetPublic(room) };
  const ids = new Set(room.participants.keys());
  conns.forEach((c, cws) => { if (ids.has(c.userId)) send(cws, payload); });
}

function meetSendToUser(userId, payload) {
  conns.forEach((c, cws) => { if (c.userId === userId) send(cws, payload); });
}

function meetLeave(userId) {
  for (const [rid, room] of Array.from(meetRooms)) {
    if (!room.participants.has(userId)) continue;
    room.participants.delete(userId);
    conns.forEach((c) => { if (c.userId === userId && c.meet === rid) c.meet = null; });
    if (!room.participants.size) { meetRooms.delete(rid); continue; }
    if (room.hostId === userId) {
      const next = room.participants.values().next().value;
      room.hostId = next.userId;
      next.micAllowed = true;
      room.chat.push({ id: store.uid('mc'), userId: null, name: 'سیستم', text: 'میزبان جلسه خارج شد؛ ' + next.name + ' میزبان جدید شد.', at: Date.now(), system: true });
    }
    meetSendRoom(room);
  }
}

function meetCreateRoom(userId, title) {
  meetLeave(userId);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  do {
    id = '';
    for (let i = 0; i < 6; i++) id += chars.charAt(Math.floor(Math.random() * chars.length));
  } while (meetRooms.has(id));
  const info = meetUserInfo(userId);
  const room = {
    id, title: String(title || '').trim().slice(0, 60) || ('جلسهٔ ' + info.name),
    hostId: userId, createdAt: Date.now(), micMode: 'open', participants: new Map(), chat: []
  };
  room.participants.set(userId, {
    userId, name: info.name, avatar: info.avatar, color: info.color,
    joinedAt: Date.now(), lastSeen: Date.now(),
    mic: false, cam: false, screen: false, hand: false, micAllowed: true
  });
  meetRooms.set(id, room);
  return room;
}

function meetJoinRoom(roomId, userId) {
  const room = meetRooms.get(String(roomId || '').toUpperCase());
  if (!room) return null;
  const prev = room.participants.get(userId);
  if (!prev && room.participants.size >= 12) return { full: true };
  const info = meetUserInfo(userId);
  room.participants.set(userId, {
    userId, name: info.name, avatar: info.avatar, color: info.color,
    joinedAt: prev ? prev.joinedAt : Date.now(), lastSeen: Date.now(),
    mic: prev ? prev.mic : false, cam: prev ? prev.cam : false,
    screen: prev ? prev.screen : false, hand: prev ? prev.hand : false,
    micAllowed: prev ? prev.micAllowed : (room.micMode === 'open')
  });
  return room;
}

// پاک‌سازی خودکار: هر عضو/پیام/جلسه‌ای که ۵ دقیقه فعالیت نداشته باشد حذف می‌شود
function meetPrune() {
  const cutoff = Date.now() - MEET_TTL;
  for (const [rid, room] of Array.from(meetRooms)) {
    let changed = false;
    room.chat = room.chat.filter((m) => m.at >= cutoff);
    for (const [uid, p] of Array.from(room.participants)) {
      if (p.lastSeen < cutoff) {
        room.participants.delete(uid);
        changed = true;
        conns.forEach((c) => { if (c.userId === uid && c.meet === rid) c.meet = null; });
      }
    }
    if (!room.participants.size) { meetRooms.delete(rid); continue; }
    if (!room.participants.has(room.hostId)) {
      const next = room.participants.values().next().value;
      room.hostId = next.userId;
      next.micAllowed = true;
      changed = true;
    }
    if (changed) meetSendRoom(room);
  }
}

function handleMeetMessage(ws, conn, m) {
  if (m.t === 'meet:list') {
    const rooms = Array.from(meetRooms.values()).map((r) => ({
      id: r.id, title: r.title, hostId: r.hostId,
      hostName: (r.participants.get(r.hostId) || {}).name || '',
      count: r.participants.size, createdAt: r.createdAt
    }));
    send(ws, { t: 'meet:rooms', rooms });
    return;
  }
  if (m.t === 'meet:create') {
    const room = meetCreateRoom(conn.userId, m.title);
    conn.meet = room.id;
    send(ws, { t: 'meet:joined', room: meetPublic(room), selfId: conn.userId });
    return;
  }
  if (m.t === 'meet:join') {
    meetLeave(conn.userId);
    const r = meetJoinRoom(m.roomId, conn.userId);
    if (!r) { send(ws, { t: 'meet:error', error: 'جلسه پیدا نشد یا تمام شده است.' }); return; }
    if (r.full) { send(ws, { t: 'meet:error', error: 'ظرفیت جلسه پر است.' }); return; }
    conn.meet = r.id;
    send(ws, { t: 'meet:joined', room: meetPublic(r), selfId: conn.userId });
    meetSendRoom(r);
    return;
  }
  if (m.t === 'meet:heartbeat') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    if (room) { const p = room.participants.get(conn.userId); if (p) p.lastSeen = Date.now(); }
    return;
  }
  if (m.t === 'meet:update') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    if (!room) return;
    const p = room.participants.get(conn.userId);
    if (!p) return;
    p.lastSeen = Date.now();
    if (typeof m.mic === 'boolean') p.mic = m.mic && p.micAllowed;
    if (typeof m.cam === 'boolean') p.cam = m.cam;
    if (typeof m.screen === 'boolean') p.screen = m.screen;
    if (typeof m.hand === 'boolean') p.hand = m.hand;
    if (m.quality === 'good' || m.quality === 'fair' || m.quality === 'poor') p.quality = m.quality;
    meetSendRoom(room);
    return;
  }
  if (m.t === 'meet:leave') {
    meetLeave(conn.userId);
    conn.meet = null;
    send(ws, { t: 'meet:left' });
    return;
  }
  if (m.t === 'meet:settings') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    if (!room || room.hostId !== conn.userId) return;
    if (m.micMode === 'open' || m.micMode === 'approval') {
      room.micMode = m.micMode;
      if (m.micMode === 'open') room.participants.forEach((p) => { p.micAllowed = true; });
    }
    meetSendRoom(room);
    return;
  }
  if (m.t === 'meet:mic-request') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    if (!room) return;
    const p = room.participants.get(conn.userId);
    if (!p || p.micAllowed) return;
    p.lastSeen = Date.now();
    if (room.participants.has(room.hostId)) {
      meetSendToUser(room.hostId, { t: 'meet:mic-request', roomId: room.id, userId: conn.userId, name: p.name });
    }
    return;
  }
  if (m.t === 'meet:mic-grant') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    if (!room || room.hostId !== conn.userId) return;
    const p = room.participants.get(String(m.userId || ''));
    if (!p) return;
    p.micAllowed = !!m.allow;
    if (!p.micAllowed) p.mic = false;
    meetSendRoom(room);
    return;
  }
  if (m.t === 'meet:force-mute') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    if (!room || room.hostId !== conn.userId) return;
    const p = room.participants.get(String(m.userId || ''));
    if (!p || p.userId === room.hostId) return;
    p.mic = false;
    p.lastSeen = Date.now();
    meetSendToUser(p.userId, { t: 'meet:force', action: 'mic-off' });
    meetSendRoom(room);
    return;
  }
  if (m.t === 'meet:mute-all') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    if (!room || room.hostId !== conn.userId) return;
    room.participants.forEach(function (p) {
      if (p.userId === room.hostId) return;
      if (p.mic) {
        p.mic = false;
        meetSendToUser(p.userId, { t: 'meet:force', action: 'mic-off' });
      }
    });
    room.chat.push({ id: store.uid('mc'), userId: null, name: 'سیستم', text: 'میزبان میکروفون همه را بست.', at: Date.now(), system: true });
    meetSendRoom(room);
    return;
  }
  if (m.t === 'meet:kick') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    if (!room || room.hostId !== conn.userId) return;
    const target = String(m.userId || '');
    if (!room.participants.has(target) || target === conn.userId) return;
    const name = room.participants.get(target).name;
    room.participants.delete(target);
    conns.forEach((c, ows) => {
      if (c.userId === target) {
        if (c.meet === room.id) c.meet = null;
        send(ows, { t: 'meet:kicked', roomId: room.id, by: (room.participants.get(room.hostId) || {}).name || 'میزبان' });
      }
    });
    room.chat.push({ id: store.uid('mc'), userId: null, name: 'سیستم', text: name + ' از جلسه اخراج شد.', at: Date.now(), system: true });
    if (!room.participants.size) meetRooms.delete(room.id); else meetSendRoom(room);
    return;
  }
  if (m.t === 'meet:chat') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    if (!room) return;
    const p = room.participants.get(conn.userId);
    if (!p) return;
    const text = String(m.text || '').trim().slice(0, 500);
    if (!text) return;
    p.lastSeen = Date.now();
    const msg = { id: store.uid('mc'), userId: conn.userId, name: p.name, text, at: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 60) room.chat = room.chat.slice(-60);
    conns.forEach((c, ows) => { if (room.participants.has(c.userId)) send(ows, { t: 'meet:chat', msg }); });
    return;
  }
  if (m.t === 'rtc:signal') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    const to = String(m.to || '');
    if (!room || !to || to === conn.userId || !room.participants.has(to)) return;
    conns.forEach((c, ows) => { if (c.userId === to) send(ows, { t: 'rtc:signal', from: conn.userId, data: m.data || {} }); });
    return;
  }
  // رلهٔ صدای جایگزین وقتی اتصال مستقیم WebRTC بین دو شبکه برقرار نمی‌شود (از همان WebSocket عبور می‌کند)
  if (m.t === 'meet:relay') {
    const room = conn.meet ? meetRooms.get(conn.meet) : null;
    const to = String(m.to || '');
    const data = typeof m.data === 'string' ? m.data : '';
    if (!room || !to || to === conn.userId || !room.participants.has(to) || !data || data.length > 24000) return;
    conns.forEach((c, ows) => {
      if (c.userId === to && c.meet === room.id) send(ows, { t: 'meet:relay', from: conn.userId, data });
    });
    return;
  }
}

server.on('upgrade', (req, socket, head) => {
  let pathname = '/';
  try { pathname = new URL(req.url, 'http://localhost').pathname; } catch (e) { pathname = '/'; }
  if (pathname !== '/ws') { socket.destroy(); return; }
  const user = store.userBySession(parseCookies(req.headers.cookie)[COOKIE]);
  if (!user) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => {
    conns.set(ws, { userId: user.id, status: user.status || 'online', stageId: null, meet: null });
    send(ws, { t: 'ready', userId: user.id });
    broadcastPresence();

    ws.on('message', (raw) => {
      let m = null;
      try { m = JSON.parse(String(raw)); } catch (e) { return; }
      if (!m || typeof m !== 'object') return;
      const conn = conns.get(ws);
      if (!conn) return;
      if (m.t === 'ping') { send(ws, { t: 'pong', at: Date.now(), ts: m.ts || null }); return; }
      if (m.t === 'presence') {
        if (typeof m.status === 'string' && ['online', 'idle', 'dnd', 'invisible'].includes(m.status)) conn.status = m.status;
        conn.stageId = m.stageId ? String(m.stageId).slice(0, 80) : null;
        broadcastPresence();
        return;
      }
      if (m.t === 'typing') {
        const cid = String(m.channelId || '');
        const ch = store.channelRow(cid);
        if (!ch || !store.isMember(ch.group_id, conn.userId)) return;
        const u = store.sqlite.prepare('SELECT * FROM users WHERE id = ?').get(conn.userId);
        if (!u) return;
        const payload = {
          t: 'typing', channelId: cid, groupId: ch.group_id, userId: conn.userId,
          userName: u.display_name, at: Date.now()
        };
        const members = new Set(store.memberIds(ch.group_id));
        conns.forEach((other, ows) => {
          if (ows !== ws && members.has(other.userId)) send(ows, payload);
        });
        return;
      }
      if (m.t === 'live:update') {
        try {
          store.setLive(conn.userId, String(m.stageId || ''), m.session || {});
        } catch (e) {
          if (!(e && e.quiet)) send(ws, { t: 'live:rejected', stageId: m.stageId, error: (e && e.message) || 'پخش زنده ممکن نشد.' });
        }
        return;
      }
      if (m.t === 'live:end') {
        try { store.endLive(conn.userId, String(m.stageId || '')); } catch (e) { /* ignore */ }
        return;
      }
      if (m.t === 'live:reaction') {
        const ch = store.channelRow(String(m.stageId || ''));
        if (!ch || !store.isMember(ch.group_id, conn.userId)) return;
        const u = store.sqlite.prepare('SELECT * FROM users WHERE id = ?').get(conn.userId);
        const payload = {
          t: 'live:reaction', stageId: ch.id, groupId: ch.group_id,
          userId: conn.userId, userName: u ? u.display_name : 'یک عضو',
          emoji: String(m.emoji || '🔥').slice(0, 8), id: store.uid('r'), at: Date.now()
        };
        const members = new Set(store.memberIds(ch.group_id));
        conns.forEach((other, ows) => {
          if (ows !== ws && members.has(other.userId)) send(ows, payload);
        });
        return;
      }
      handleMeetMessage(ws, conn, m);
    });

    ws.on('close', () => {
      const conn0 = conns.get(ws);
      conns.delete(ws);
      if (conn0 && conn0.meet) {
        const still = Array.from(conns.values()).some((c) => c.userId === conn0.userId && c.meet === conn0.meet);
        if (!still) meetLeave(conn0.userId);
      }
      broadcastPresence();
    });
    ws.on('error', () => {
      const conn0 = conns.get(ws);
      conns.delete(ws);
      if (conn0 && conn0.meet) meetLeave(conn0.userId);
      broadcastPresence();
    });
  });
});

// periodic cleanup of stale live sessions + دیدار rooms
setInterval(() => {
  try { store.pruneLives(); } catch (e) { /* ignore */ }
  try { meetPrune(); } catch (e) { /* ignore */ }
}, 1000);

server.listen(PORT, HOST, () => {
  console.log('[hamahang] server listening on http://' + HOST + ':' + PORT);
  console.log('[hamahang] data dir: ' + store.DATA_DIR);
});
