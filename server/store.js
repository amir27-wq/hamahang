'use strict';

// ---------------------------------------------------------------------------
// هم‌آهنگ — SQLite data layer (better-sqlite3)
// ---------------------------------------------------------------------------
const Database = require('better-sqlite3');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const sqlite = new Database(path.join(DATA_DIR, 'hamahang.db'));
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

sqlite.exec(`
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  avatar_emoji TEXT NOT NULL DEFAULT '🎧',
  avatar_url TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#5865F2',
  bio TEXT NOT NULL DEFAULT '',
  birth_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'online',
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🎵',
  color TEXT NOT NULL DEFAULT '#5865F2',
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'public',
  owner_id TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  topic TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  author_id TEXT,
  content TEXT NOT NULL DEFAULT '',
  system INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  reply_to TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  attachment TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, created_at);

CREATE TABLE IF NOT EXISTS reactions (
  message_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (message_id, emoji, user_id)
);

CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT 'هنرمند ناشناس',
  url TEXT NOT NULL DEFAULT '',
  blob_key TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  duration REAL NOT NULL DEFAULT 0,
  cover INTEGER,
  emoji TEXT NOT NULL DEFAULT '🎵',
  added_by TEXT NOT NULL,
  added_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS playlists (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  name TEXT NOT NULL,
  cover INTEGER NOT NULL DEFAULT 0,
  emoji TEXT NOT NULL DEFAULT '🎵',
  created_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_tracks (
  playlist_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (playlist_id, track_id)
);

CREATE TABLE IF NOT EXISTS reads (
  user_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  last_read_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, channel_id)
);

CREATE TABLE IF NOT EXISTS favs (
  user_id TEXT NOT NULL,
  track_id TEXT NOT NULL,
  PRIMARY KEY (user_id, track_id)
);

CREATE TABLE IF NOT EXISTS lives (
  stage_id TEXT PRIMARY KEY,
  session TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS blobs (
  key TEXT PRIMARY KEY,
  user_id TEXT,
  name TEXT,
  mime TEXT,
  size INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dms (
  id TEXT PRIMARY KEY,
  user1 TEXT NOT NULL,
  user2 TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user1, user2)
);
`);

// ستون‌های تازهٔ پروفایل برای دیتابیس‌های قبلی (اگر از قبل ساخته شده باشند)
function ensureColumn(table, column, definition) {
  try { sqlite.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + definition); } catch (e) { /* ignore */ }
}
ensureColumn('users', 'avatar_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'birth_date', "TEXT NOT NULL DEFAULT ''");

const bus = new EventEmitter();
bus.setMaxListeners(100);

const LIVE_STALE = 20000;
const COLORS = ['#5865F2', '#7C3AED', '#EB459E', '#ED4245', '#F59E0B', '#23A55A', '#0EA5E9', '#14B8A6', '#F97316', '#EC4899', '#8B5CF6', '#64748B'];

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function err(message, status) {
  const e = new Error(message);
  e.status = status || 400;
  return e;
}

function uid(prefix) {
  return (prefix || 'id') + '_' + crypto.randomBytes(6).toString('hex');
}

function safeId(candidate, prefix) {
  const c = String(candidate || '');
  if (/^[A-Za-z0-9_\-]{3,80}$/.test(c)) return c;
  return uid(prefix);
}

function safeColor(c, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c) : (fallback || '#5865F2');
}

function hashStr(str) {
  let h = 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function now() { return Date.now(); }

// ---------------------------------------------------------------------------
// passwords / sessions
// ---------------------------------------------------------------------------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, hash) {
  try {
    const got = crypto.scryptSync(String(password), salt, 32);
    const want = Buffer.from(String(hash), 'hex');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch (e) { return false; }
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  sqlite.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, now());
  return token;
}

function deleteSession(token) {
  if (!token) return;
  sqlite.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function userBySession(token) {
  if (!token) return null;
  const row = sqlite.prepare(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?'
  ).get(String(token));
  return row ? mapUser(row) : null;
}

// ---------------------------------------------------------------------------
// serializers
// ---------------------------------------------------------------------------
function mapUser(r) {
  if (!r) return null;
  return {
    id: r.id, username: r.username, displayName: r.display_name,
    avatarEmoji: r.avatar_emoji, avatarUrl: r.avatar_url || '', color: r.color, bio: r.bio || '',
    birthDate: r.birth_date || '',
    status: r.status || 'online', createdAt: r.created_at
  };
}

function mapChannel(r) {
  return { id: r.id, name: r.name, type: r.type, topic: r.topic || '', createdAt: r.created_at };
}

function mapTrack(r) {
  return {
    id: r.id, groupId: r.group_id, title: r.title, artist: r.artist,
    url: r.url || '', blobKey: r.blob_key || '', fileName: r.file_name || '',
    duration: Number(r.duration) || 0,
    cover: r.cover == null ? undefined : Number(r.cover),
    emoji: r.emoji || '🎵', addedBy: r.added_by, addedAt: r.added_at
  };
}

function mapMessage(r, reactions) {
  const m = {
    id: r.id, channelId: r.channel_id, groupId: r.group_id,
    authorId: r.author_id || null, content: r.content || '',
    createdAt: r.created_at, reactions: reactions || {}
  };
  if (r.system) m.system = true;
  if (r.edited_at) m.editedAt = r.edited_at;
  if (r.reply_to) m.replyTo = r.reply_to;
  if (r.pinned) m.pinned = true;
  if (r.attachment) {
    try { m.attachment = JSON.parse(r.attachment); } catch (e) { /* ignore */ }
  }
  return m;
}

function reactionsForChannel(channelId) {
  const rows = sqlite.prepare(
    'SELECT r.message_id, r.emoji, r.user_id FROM reactions r JOIN messages m ON m.id = r.message_id WHERE m.channel_id = ?'
  ).all(channelId);
  const map = {};
  rows.forEach((r) => {
    map[r.message_id] = map[r.message_id] || {};
    (map[r.message_id][r.emoji] = map[r.message_id][r.emoji] || []).push(r.user_id);
  });
  return map;
}

function reactionsForMessage(messageId) {
  const rows = sqlite.prepare('SELECT emoji, user_id FROM reactions WHERE message_id = ?').all(messageId);
  const map = {};
  rows.forEach((r) => { (map[r.emoji] = map[r.emoji] || []).push(r.user_id); });
  return map;
}

function serializeGroup(gid) {
  const g = sqlite.prepare('SELECT * FROM groups WHERE id = ?').get(gid);
  if (!g) return null;
  const members = {};
  sqlite.prepare('SELECT * FROM group_members WHERE group_id = ?').all(gid).forEach((m) => {
    members[m.user_id] = { role: m.role, joinedAt: m.joined_at };
  });
  const channels = {};
  sqlite.prepare('SELECT * FROM channels WHERE group_id = ? ORDER BY created_at ASC').all(gid).forEach((c) => {
    channels[c.id] = mapChannel(c);
  });
  return {
    id: g.id, name: g.name, icon: g.icon, color: g.color,
    description: g.description || '', visibility: g.visibility,
    ownerId: g.owner_id, inviteCode: g.invite_code, createdAt: g.created_at,
    members, channels
  };
}

function groupMessages(gid) {
  const out = {};
  const chs = sqlite.prepare('SELECT id FROM channels WHERE group_id = ?').all(gid);
  chs.forEach((c) => { out[c.id] = []; });
  const rows = sqlite.prepare('SELECT * FROM messages WHERE group_id = ? ORDER BY created_at ASC').all(gid);
  const byChannel = {};
  rows.forEach((r) => {
    const rx = reactionsForChannel(r.channel_id);
    (byChannel[r.channel_id] = byChannel[r.channel_id] || []).push(mapMessage(r, rx[r.id]));
  });
  Object.keys(byChannel).forEach((cid) => { out[cid] = byChannel[cid]; });
  return out;
}

function tracksForGroup(gid) {
  return sqlite.prepare('SELECT * FROM tracks WHERE group_id = ? ORDER BY added_at DESC').all(gid).map(mapTrack);
}

function allUsers() {
  const out = {};
  sqlite.prepare('SELECT * FROM users').all().forEach((u) => { out[u.id] = mapUser(u); });
  return out;
}

// ---------------------------------------------------------------------------
// auth / users
// ---------------------------------------------------------------------------
function validateUsername(name) {
  if (!/^[\p{L}\p{N}_\.]{3,24}$/u.test(name)) return 'نام کاربری باید ۳ تا ۲۴ نویسه باشد و فقط شامل حروف، عدد، _ یا . باشد.';
  return '';
}

function register(data) {
  const username = String(data.username || '').trim();
  const displayName = String(data.displayName || '').trim();
  const password = String(data.password || '');
  const uerr = validateUsername(username);
  if (uerr) throw err(uerr);
  if (displayName.length < 2 || displayName.length > 24) throw err('نام نمایشی باید بین ۲ تا ۲۴ نویسه باشد.');
  if (password.length < 6) throw err('رمز عبور باید حداقل ۶ نویسه باشد.');
  const exists = sqlite.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username);
  if (exists) throw err('این نام کاربری قبلاً گرفته شده است.');
  const id = uid('u');
  const pw = hashPassword(password);
  const color = COLORS[hashStr(username) % COLORS.length];
  sqlite.prepare(
    'INSERT INTO users (id, username, display_name, avatar_emoji, color, bio, status, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, username, displayName, (data.avatarEmoji || '🎧'), color, '', 'online', pw.salt, pw.hash, now());
  return mapUser(sqlite.prepare('SELECT * FROM users WHERE id = ?').get(id));
}

function login(username, password) {
  const uname = String(username || '').trim();
  const row = sqlite.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(uname);
  if (!row) throw err('کاربری با این نام کاربری پیدا نشد.', 401);
  if (!verifyPassword(password, row.salt, row.password_hash)) throw err('رمز عبور درست نیست.', 401);
  const token = createSession(row.id);
  return { user: mapUser(row), token };
}

function changePassword(userId, currentPw, newPw) {
  if (String(newPw || '').length < 6) throw err('رمز عبور جدید باید حداقل ۶ نویسه باشد.');
  const row = sqlite.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) throw err('کاربر پیدا نشد.', 404);
  if (!verifyPassword(currentPw, row.salt, row.password_hash)) throw err('رمز عبور فعلی درست نیست.');
  const pw = hashPassword(String(newPw));
  sqlite.prepare('UPDATE users SET salt = ?, password_hash = ? WHERE id = ?').run(pw.salt, pw.hash, userId);
  return true;
}

function updateProfile(userId, patch) {
  const row = sqlite.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) throw err('کاربر پیدا نشد.', 404);
  let displayName = row.display_name;
  let bio = row.bio;
  let avatarEmoji = row.avatar_emoji;
  let avatarUrl = row.avatar_url || '';
  let birthDate = row.birth_date || '';
  let color = row.color;
  let status = row.status;
  if (patch.displayName != null) {
    const dn = String(patch.displayName).trim();
    if (dn.length < 2 || dn.length > 24) throw err('نام نمایشی باید بین ۲ تا ۲۴ نویسه باشد.');
    displayName = dn;
  }
  if (patch.bio != null) bio = String(patch.bio).trim().slice(0, 160);
  if (patch.avatarEmoji) avatarEmoji = String(patch.avatarEmoji).slice(0, 8);
  if (patch.avatarUrl != null) {
    const v = String(patch.avatarUrl).trim();
    if (v && !/^https?:\/\/[^\s]+$/i.test(v)) throw err('لینک عکس پروفایل باید با http یا https شروع شود.');
    if (v.length > 600) throw err('لینک عکس پروفایل خیلی طولانی است.');
    avatarUrl = v;
  }
  if (patch.birthDate != null) {
    const v = String(patch.birthDate).trim();
    if (v) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw err('تاریخ تولد باید به شکل سال-ماه-روز باشد.');
      const d = new Date(v + 'T00:00:00');
      if (isNaN(d.getTime()) || d.getFullYear() < 1900 || d.getTime() > now()) throw err('تاریخ تولد معتبر نیست.');
    }
    birthDate = v;
  }
  if (patch.color) color = safeColor(patch.color, color);
  if (patch.status && ['online', 'idle', 'dnd', 'invisible'].includes(patch.status)) status = patch.status;
  sqlite.prepare('UPDATE users SET display_name = ?, bio = ?, avatar_emoji = ?, avatar_url = ?, birth_date = ?, color = ?, status = ? WHERE id = ?')
    .run(displayName, bio, avatarEmoji, avatarUrl, birthDate, color, status, userId);
  const user = mapUser(sqlite.prepare('SELECT * FROM users WHERE id = ?').get(userId));
  bus.emit('event', { scope: 'users', user });
  return user;
}

// ---------------------------------------------------------------------------
// groups / membership
// ---------------------------------------------------------------------------
function getGroupRow(gid) {
  return sqlite.prepare('SELECT * FROM groups WHERE id = ?').get(gid);
}

function memberRole(gid, userId) {
  const r = sqlite.prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?').get(gid, userId);
  return r ? r.role : null;
}

function isMember(gid, userId) { return !!memberRole(gid, userId); }

function isAdmin(gid, userId) {
  const r = memberRole(gid, userId);
  return r === 'owner' || r === 'admin';
}

function requireMember(gid, userId) {
  if (!getGroupRow(gid)) throw err('گروه پیدا نشد.', 404);
  if (!isMember(gid, userId)) throw err('تو عضو این گروه نیستی.', 403);
}

function memberIds(gid) {
  return sqlite.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(gid).map((r) => r.user_id);
}

function makeInviteCode(name) {
  let prefix = String(name || 'ROOM').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
  if (prefix.length < 2) prefix = 'ROOM';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let tail = '';
  for (let i = 0; i < 4; i++) tail += chars.charAt(crypto.randomInt(0, chars.length));
  return prefix + '-' + tail;
}

function uniqueInviteCode(name) {
  let code = makeInviteCode(name);
  let guard = 0;
  while (sqlite.prepare('SELECT id FROM groups WHERE invite_code = ?').get(code) && guard++ < 20) {
    code = makeInviteCode(name);
  }
  return code;
}

function addSystemMessage(channelId, gid, content) {
  const id = uid('m');
  sqlite.prepare(
    'INSERT INTO messages (id, channel_id, group_id, author_id, content, system, created_at) VALUES (?, ?, ?, NULL, ?, 1, ?)'
  ).run(id, channelId, gid, content, now());
  return id;
}

function createGroup(userId, data) {
  const name = String(data.name || '').trim();
  if (name.length < 2 || name.length > 36) throw err('نام گروه باید بین ۲ تا ۳۶ نویسه باشد.');
  if (!sqlite.prepare('SELECT id FROM users WHERE id = ?').get(userId)) throw err('کاربر پیدا نشد.', 404);
  const gid = safeId(data.id, 'g');
  const existingGroup = getGroupRow(gid);
  if (existingGroup && existingGroup.owner_id === userId) {
    return { group: serializeGroup(gid), messages: groupMessages(gid), tracks: tracksForGroup(gid), playlists: playlistsForGroup(gid) };
  }
  const t = now();
  const c1 = uid('ch');
  const c2 = uid('ch');
  const code = uniqueInviteCode(name);
  sqlite.prepare(
    'INSERT INTO groups (id, name, icon, color, description, visibility, owner_id, invite_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(gid, name, String(data.icon || '🎵').slice(0, 8) || '🎵', safeColor(data.color), String(data.description || '').trim().slice(0, 180),
    data.visibility === 'private' ? 'private' : 'public', userId, code, t);
  sqlite.prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(gid, userId, 'owner', t);
  sqlite.prepare('INSERT INTO channels (id, group_id, name, type, topic, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(c1, gid, 'گفتگوی-عمومی', 'text', 'اولین کانال گروه', t);
  sqlite.prepare('INSERT INTO channels (id, group_id, name, type, topic, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(c2, gid, 'استیج-زنده', 'stage', 'پخش زنده موسیقی گروه', t);
  addSystemMessage(c1, gid, 'گروه «' + name + '» ساخته شد. خوش آمدید! 🎉');
  addSystemMessage(c2, gid, 'این استیج زنده است. هر عضو گروه می‌تواند پخش موسیقی را شروع کند.');
  const group = serializeGroup(gid);
  bus.emit('event', { scope: 'public' });
  return { group, messages: groupMessages(gid), tracks: [] };
}

function updateGroup(gid, actorId, patch) {
  const g = getGroupRow(gid);
  if (!g) throw err('گروه پیدا نشد.', 404);
  if (!isAdmin(gid, actorId)) throw err('فقط مالک یا مدیر گروه می‌تواند تنظیمات را عوض کند.', 403);
  let name = g.name, icon = g.icon, color = g.color, description = g.description, visibility = g.visibility;
  if (patch.name != null) {
    const n = String(patch.name).trim();
    if (n.length < 2 || n.length > 36) throw err('نام گروه باید بین ۲ تا ۳۶ نویسه باشد.');
    name = n;
  }
  if (patch.icon) icon = String(patch.icon).slice(0, 8);
  if (patch.color) color = safeColor(patch.color, color);
  if (patch.description != null) description = String(patch.description).trim().slice(0, 180);
  if (patch.visibility === 'public' || patch.visibility === 'private') visibility = patch.visibility;
  sqlite.prepare('UPDATE groups SET name = ?, icon = ?, color = ?, description = ?, visibility = ? WHERE id = ?')
    .run(name, icon, color, description, visibility, gid);
  const group = serializeGroup(gid);
  bus.emit('event', { scope: 'group', groupId: gid, group });
  if (visibility !== g.visibility) bus.emit('event', { scope: 'public' });
  return group;
}

function joinGroup(gid, userId) {
  const g = getGroupRow(gid);
  if (!g) throw err('گروه پیدا نشد.', 404);
  if (isMember(gid, userId)) return { group: serializeGroup(gid), already: true };
  if (g.visibility !== 'public') throw err('این گروه خصوصی است؛ برای عضویت به کد دعوت نیاز داری.', 403);
  const u = sqlite.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!u) throw err('کاربر پیدا نشد.', 404);
  sqlite.prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(gid, userId, 'member', now());
  const firstText = sqlite.prepare("SELECT id FROM channels WHERE group_id = ? AND type = 'text' ORDER BY created_at ASC").get(gid);
  if (firstText) {
    const mid = addSystemMessage(firstText.id, gid, u.display_name + ' به گروه پیوست. 👋');
    publishMessage(firstText.id, gid, mid);
  }
  const group = serializeGroup(gid);
  bus.emit('event', { scope: 'group', groupId: gid, group });
  bus.emit('event', { scope: 'public' });
  return { group, messages: groupMessages(gid), tracks: tracksForGroup(gid), playlists: playlistsForGroup(gid), already: false };
}

function joinByInvite(code, userId) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) throw err('کد دعوت معتبر نیست یا منقضی شده است.');
  const g = sqlite.prepare('SELECT * FROM groups WHERE invite_code = ? COLLATE NOCASE').get(c);
  if (!g) throw err('کد دعوت معتبر نیست یا منقضی شده است.', 404);
  if (isMember(g.id, userId)) {
    return { group: serializeGroup(g.id), already: true, messages: groupMessages(g.id), tracks: tracksForGroup(g.id), playlists: playlistsForGroup(g.id) };
  }
  const u = sqlite.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  sqlite.prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(g.id, userId, 'member', now());
  const firstText = sqlite.prepare("SELECT id FROM channels WHERE group_id = ? AND type = 'text' ORDER BY created_at ASC").get(g.id);
  if (firstText) {
    const mid = addSystemMessage(firstText.id, g.id, (u ? u.display_name : 'یک کاربر') + ' با دعوت به گروه پیوست. 🎉');
    publishMessage(firstText.id, g.id, mid);
  }
  const group = serializeGroup(g.id);
  bus.emit('event', { scope: 'group', groupId: g.id, group });
  bus.emit('event', { scope: 'public' });
  return { group, messages: groupMessages(g.id), tracks: tracksForGroup(g.id), playlists: playlistsForGroup(g.id), already: false };
}

function regenerateInvite(gid, actorId) {
  const g = getGroupRow(gid);
  if (!g) throw err('گروه پیدا نشد.', 404);
  if (!isAdmin(gid, actorId)) throw err('فقط مدیران می‌توانند لینک دعوت بسازند.', 403);
  const code = uniqueInviteCode(g.name);
  sqlite.prepare('UPDATE groups SET invite_code = ? WHERE id = ?').run(code, gid);
  const group = serializeGroup(gid);
  bus.emit('event', { scope: 'group', groupId: gid, group });
  return code;
}

function leaveGroup(gid, userId) {
  const g = getGroupRow(gid);
  if (!g) throw err('گروه پیدا نشد.', 404);
  const role = memberRole(gid, userId);
  if (!role) return true;
  if (role === 'owner') throw err('مالک گروه نمی‌تواند گروه را ترک کند؛ گروه را حذف کن یا مالکیت را منتقل کن.');
  sqlite.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(gid, userId);
  bus.emit('event', { scope: 'public' });
  bus.emit('event', { scope: 'group', groupId: gid, group: serializeGroup(gid) });
  return true;
}

function deleteGroup(gid, actorId) {
  const g = getGroupRow(gid);
  if (!g) return true;
  if (g.owner_id !== actorId) throw err('فقط مالک گروه می‌تواند آن را حذف کند.', 403);
  sqlite.prepare('DELETE FROM lives WHERE stage_id IN (SELECT id FROM channels WHERE group_id = ?)').run(gid);
  sqlite.prepare('DELETE FROM playlist_tracks WHERE playlist_id IN (SELECT id FROM playlists WHERE group_id = ?)').run(gid);
  sqlite.prepare('DELETE FROM playlists WHERE group_id = ?').run(gid);
  sqlite.prepare('DELETE FROM reactions WHERE message_id IN (SELECT id FROM messages WHERE group_id = ?)').run(gid);
  sqlite.prepare('DELETE FROM messages WHERE group_id = ?').run(gid);
  sqlite.prepare('DELETE FROM channels WHERE group_id = ?').run(gid);
  sqlite.prepare('DELETE FROM tracks WHERE group_id = ?').run(gid);
  sqlite.prepare('DELETE FROM group_members WHERE group_id = ?').run(gid);
  sqlite.prepare('DELETE FROM groups WHERE id = ?').run(gid);
  bus.emit('event', { scope: 'group-deleted', groupId: gid });
  bus.emit('event', { scope: 'public' });
  return true;
}

function firstTextChannel(gid) {
  return sqlite.prepare("SELECT id FROM channels WHERE group_id = ? AND type = 'text' ORDER BY created_at ASC").get(gid);
}

function systemNote(gid, content) {
  const ch = firstTextChannel(gid);
  if (!ch) return;
  const mid = addSystemMessage(ch.id, gid, content);
  publishMessage(ch.id, gid, mid);
}

function displayNameOf(userId) {
  const u = sqlite.prepare('SELECT display_name FROM users WHERE id = ?').get(userId);
  return u ? u.display_name : 'یک کاربر';
}

function setMemberRole(gid, actorId, targetId, role) {
  if (role !== 'admin' && role !== 'member') throw err('نقش نامعتبر است.');
  const g = getGroupRow(gid);
  if (!g) throw err('گروه پیدا نشد.', 404);
  if (!isAdmin(gid, actorId)) throw err('فقط مالک یا مدیر گروه می‌تواند نقش‌ها را تغییر دهد.', 403);
  if (targetId === actorId) throw err('نمی‌توانی نقش خودت را تغییر دهی.');
  const targetRole = memberRole(gid, targetId);
  if (!targetRole || targetRole === 'owner') throw err('این عضو قابل تغییر نیست.');
  if (targetRole === role) return true;
  sqlite.prepare('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?').run(role, gid, targetId);
  bus.emit('event', { scope: 'group', groupId: gid, group: serializeGroup(gid) });
  const name = displayNameOf(targetId);
  systemNote(gid, role === 'admin' ? name + ' به مدیر گروه ارتقا یافت. 🛡️' : name + ' به عضو عادی تبدیل شد.');
  return true;
}

function kickMember(gid, actorId, targetId) {
  const g = getGroupRow(gid);
  if (!g) throw err('گروه پیدا نشد.', 404);
  const actorRole = memberRole(gid, actorId);
  const targetRole = memberRole(gid, targetId);
  if (actorRole !== 'owner' && actorRole !== 'admin') throw err('اجازه این کار را نداری.', 403);
  if (!targetRole) return true;
  if (targetRole === 'owner') throw err('مالک گروه را نمی‌توان اخراج کرد.');
  if (actorRole === 'admin' && targetRole === 'admin') throw err('مدیر نمی‌تواند مدیر دیگری را اخراج کند.');
  if (targetId === actorId) throw err('نمی‌توانی خودت را اخراج کنی.');
  sqlite.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(gid, targetId);
  bus.emit('event', { scope: 'public' });
  bus.emit('event', { scope: 'group', groupId: gid, group: serializeGroup(gid) });
  systemNote(gid, displayNameOf(targetId) + ' توسط ' + displayNameOf(actorId) + ' از گروه اخراج شد.');
  return true;
}

function transferOwnership(gid, actorId, targetId) {
  const g = getGroupRow(gid);
  if (!g) throw err('گروه پیدا نشد.', 404);
  if (g.owner_id === targetId && memberRole(gid, targetId) === 'owner') return true;
  if (g.owner_id !== actorId) throw err('فقط مالک گروه می‌تواند مالکیت را منتقل کند.', 403);
  if (targetId === actorId) throw err('مالکیت را به خودت نمی‌توانی منتقل کنی.');
  const targetRole = memberRole(gid, targetId);
  if (!targetRole) throw err('این کاربر عضو گروه نیست.', 404);
  sqlite.prepare('UPDATE groups SET owner_id = ? WHERE id = ?').run(targetId, gid);
  sqlite.prepare("UPDATE group_members SET role = 'owner' WHERE group_id = ? AND user_id = ?").run(gid, targetId);
  sqlite.prepare("UPDATE group_members SET role = 'admin' WHERE group_id = ? AND user_id = ?").run(gid, actorId);
  bus.emit('event', { scope: 'group', groupId: gid, group: serializeGroup(gid) });
  systemNote(gid, displayNameOf(actorId) + ' مالکیت گروه را به ' + displayNameOf(targetId) + ' سپرد. 👑');
  return true;
}

// ---------------------------------------------------------------------------
// channels
// ---------------------------------------------------------------------------
function channelRow(cid) {
  return sqlite.prepare('SELECT * FROM channels WHERE id = ?').get(cid);
}

function createChannel(gid, actorId, data) {
  if (!getGroupRow(gid)) throw err('گروه پیدا نشد.', 404);
  if (!isAdmin(gid, actorId)) throw err('فقط مدیران می‌توانند کانال بسازند.', 403);
  const name = String(data.name || '').trim().replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28);
  if (name.length < 1) throw err('نام کانال را وارد کن.');
  const type = data.type === 'stage' ? 'stage' : 'text';
  const dup = sqlite.prepare('SELECT id FROM channels WHERE group_id = ? AND lower(name) = lower(?)').get(gid, name);
  if (dup) throw err('کانالی با این نام در گروه وجود دارد.');
  const id = safeId(data.id, 'ch');
  const existing = sqlite.prepare('SELECT * FROM channels WHERE id = ?').get(id);
  if (existing && existing.group_id === gid) {
    return { channel: mapChannel(existing), group: serializeGroup(gid), messages: groupMessages(gid) };
  }
  const t = now();
  sqlite.prepare('INSERT INTO channels (id, group_id, name, type, topic, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, gid, name, type, String(data.topic || '').trim().slice(0, 120), t);
  if (type === 'stage') {
    addSystemMessage(id, gid, 'این استیج زنده است. هر عضو گروه می‌تواند پخش موسیقی را شروع کند.');
  }
  const group = serializeGroup(gid);
  bus.emit('event', { scope: 'group', groupId: gid, group });
  return { channel: mapChannel(channelRow(id)), group, messages: groupMessages(gid) };
}

function updateChannel(gid, cid, actorId, patch) {
  if (!getGroupRow(gid)) throw err('گروه پیدا نشد.', 404);
  if (!isAdmin(gid, actorId)) throw err('فقط مدیران می‌توانند کانال را ویرایش کنند.', 403);
  const c = channelRow(cid);
  if (!c || c.group_id !== gid) throw err('کانال پیدا نشد.', 404);
  let name = c.name, topic = c.topic;
  if (patch.name != null) {
    const n = String(patch.name).trim().replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28);
    if (!n) throw err('نام کانال را وارد کن.');
    const dup = sqlite.prepare('SELECT id FROM channels WHERE group_id = ? AND id != ? AND lower(name) = lower(?)').get(gid, cid, n);
    if (dup) throw err('کانالی با این نام در گروه وجود دارد.');
    name = n;
  }
  if (patch.topic != null) topic = String(patch.topic).trim().slice(0, 120);
  sqlite.prepare('UPDATE channels SET name = ?, topic = ? WHERE id = ?').run(name, topic, cid);
  const group = serializeGroup(gid);
  bus.emit('event', { scope: 'group', groupId: gid, group });
  return mapChannel(channelRow(cid));
}

function deleteChannel(gid, cid, actorId) {
  if (!getGroupRow(gid)) throw err('گروه پیدا نشد.', 404);
  if (!isAdmin(gid, actorId)) throw err('فقط مدیران می‌توانند کانال را حذف کنند.', 403);
  const c = channelRow(cid);
  if (!c) return true;
  if (c.group_id !== gid) throw err('کانال پیدا نشد.', 404);
  const sameType = sqlite.prepare('SELECT COUNT(*) c FROM channels WHERE group_id = ? AND type = ?').get(gid, c.type).c;
  if (sameType <= 1) throw err('گروه باید حداقل یک کانال از این نوع داشته باشد.');
  sqlite.prepare('DELETE FROM reactions WHERE message_id IN (SELECT id FROM messages WHERE channel_id = ?)').run(cid);
  sqlite.prepare('DELETE FROM messages WHERE channel_id = ?').run(cid);
  sqlite.prepare('DELETE FROM lives WHERE stage_id = ?').run(cid);
  sqlite.prepare('DELETE FROM channels WHERE id = ?').run(cid);
  const group = serializeGroup(gid);
  bus.emit('event', { scope: 'group', groupId: gid, group });
  return true;
}

// ---------------------------------------------------------------------------
// messages
// ---------------------------------------------------------------------------
function publishMessage(channelId, gid, msgId) {
  const row = sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
  if (!row) return null;
  const message = mapMessage(row, reactionsForMessage(row.id));
  bus.emit('event', { scope: 'messages', kind: 'new', groupId: gid, channelId, message });
  return message;
}

function channelMessagesFor(channelId) {
  const rows = sqlite.prepare('SELECT * FROM messages WHERE channel_id = ? ORDER BY created_at ASC').all(channelId);
  const rx = reactionsForChannel(channelId);
  return rows.map((r) => mapMessage(r, rx[r.id]));
}

function requireChannelMember(channelId, userId) {
  const c = channelRow(channelId);
  if (!c) throw err('کانال پیدا نشد.', 404);
  if (!isMember(c.group_id, userId)) throw err('تو عضو این گروه نیستی.', 403);
  return c;
}

function sendMessage(channelId, userId, data) {
  const c = requireChannelMember(channelId, userId);
  data = data || {};
  const content = String(data.content || '').trim();
  if (!content && !data.attachment) throw err('پیام خالی است.');
  if (content.length > 2000) throw err('پیام خیلی طولانی است (حداکثر ۲۰۰۰ نویسه).');
  let replyTo = null;
  if (data.replyTo) {
    const target = sqlite.prepare('SELECT id FROM messages WHERE id = ? AND channel_id = ?').get(String(data.replyTo), channelId);
    if (target) replyTo = target.id;
  }
  let attachment = null;
  if (data.attachment && typeof data.attachment === 'object') {
    const a = data.attachment;
    const att = {
      name: String(a.name || 'file').slice(0, 120),
      type: String(a.type || '').slice(0, 80),
      size: Number(a.size) || 0,
      url: String(a.url || a.dataUrl || '').slice(0, 2000000)
    };
    if (att.url) attachment = att;
  }
  const id = safeId(data.id, 'm');
  const existing = sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  if (existing) {
    if (existing.channel_id === channelId) return mapMessage(existing, reactionsForMessage(id));
    throw err('شناسه پیام تکراری است.');
  }
  sqlite.prepare(
    'INSERT INTO messages (id, channel_id, group_id, author_id, content, system, created_at, reply_to, attachment) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)'
  ).run(id, channelId, c.group_id, userId, content, now(), replyTo, attachment ? JSON.stringify(attachment) : null);
  return publishMessage(channelId, c.group_id, id);
}

function editMessage(channelId, msgId, userId, content) {
  content = String(content || '').trim();
  if (!content) throw err('متن پیام نمی‌تواند خالی باشد.');
  if (content.length > 2000) throw err('پیام خیلی طولانی است (حداکثر ۲۰۰۰ نویسه).');
  const m = sqlite.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(msgId, channelId);
  if (!m) throw err('پیام پیدا نشد.', 404);
  requireChannelMember(channelId, userId);
  if (m.author_id !== userId) throw err('فقط نویسنده می‌تواند پیام را ویرایش کند.', 403);
  sqlite.prepare('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?').run(content, now(), msgId);
  const row = sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
  const message = mapMessage(row, reactionsForMessage(msgId));
  bus.emit('event', { scope: 'messages', kind: 'update', groupId: m.group_id, channelId, message });
  return message;
}

function deleteMessage(channelId, msgId, userId) {
  const m = sqlite.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(msgId, channelId);
  if (!m) return true;
  requireChannelMember(channelId, userId);
  if (m.author_id !== userId && !isAdmin(m.group_id, userId)) throw err('اجازه حذف این پیام را نداری.', 403);
  sqlite.prepare('DELETE FROM reactions WHERE message_id = ?').run(msgId);
  sqlite.prepare('DELETE FROM messages WHERE id = ?').run(msgId);
  bus.emit('event', { scope: 'messages', kind: 'delete', groupId: m.group_id, channelId, messageId: msgId });
  return true;
}

function toggleReaction(channelId, msgId, userId, emoji, active) {
  const m = sqlite.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(msgId, channelId);
  if (!m) throw err('پیام پیدا نشد.', 404);
  requireChannelMember(channelId, userId);
  const e = String(emoji || '').slice(0, 8);
  if (!e) throw err('واکنش نامعتبر است.');
  const has = !!sqlite.prepare('SELECT 1 x FROM reactions WHERE message_id = ? AND emoji = ? AND user_id = ?').get(msgId, e, userId);
  const want = typeof active === 'boolean' ? active : !has;
  if (want && !has) {
    sqlite.prepare('INSERT OR IGNORE INTO reactions (message_id, emoji, user_id) VALUES (?, ?, ?)').run(msgId, e, userId);
  } else if (!want && has) {
    sqlite.prepare('DELETE FROM reactions WHERE message_id = ? AND emoji = ? AND user_id = ?').run(msgId, e, userId);
  }
  const row = sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
  const message = mapMessage(row, reactionsForMessage(msgId));
  bus.emit('event', { scope: 'messages', kind: 'update', groupId: m.group_id, channelId, message });
  return message;
}

function togglePin(channelId, msgId, userId, pinned) {
  const m = sqlite.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(msgId, channelId);
  if (!m) throw err('پیام پیدا نشد.', 404);
  requireChannelMember(channelId, userId);
  if (m.author_id !== userId && !isAdmin(m.group_id, userId)) throw err('اجازه سنجاق کردن این پیام را نداری.', 403);
  const next = typeof pinned === 'boolean' ? (pinned ? 1 : 0) : (m.pinned ? 0 : 1);
  if (!!m.pinned !== !!next) {
    sqlite.prepare('UPDATE messages SET pinned = ? WHERE id = ?').run(next, msgId);
    const row = sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
    const message = mapMessage(row, reactionsForMessage(msgId));
    bus.emit('event', { scope: 'messages', kind: 'update', groupId: m.group_id, channelId, message });
  }
  return !!next;
}

// ---------------------------------------------------------------------------
// direct messages (پیام مستقیم دو نفره)
// ---------------------------------------------------------------------------
function dmRow(id) {
  return sqlite.prepare('SELECT * FROM dms WHERE id = ?').get(String(id || ''));
}

function dmPair(a, b) {
  return String(a) < String(b) ? [String(a), String(b)] : [String(b), String(a)];
}

function dmForPair(a, b) {
  const p = dmPair(a, b);
  return sqlite.prepare('SELECT * FROM dms WHERE user1 = ? AND user2 = ?').get(p[0], p[1]);
}

function requireDm(dmId, userId) {
  const row = dmRow(dmId);
  if (!row || (row.user1 !== userId && row.user2 !== userId)) throw err('گفتگو پیدا نشد.', 404);
  return row;
}

function mapDm(row, userId) {
  const otherId = row.user1 === userId ? row.user2 : row.user1;
  const lastRow = sqlite.prepare('SELECT * FROM messages WHERE channel_id = ? ORDER BY created_at DESC LIMIT 1').get(row.id);
  const lastRead = sqlite.prepare('SELECT last_read_at FROM reads WHERE user_id = ? AND channel_id = ?').get(userId, row.id);
  const since = lastRead ? lastRead.last_read_at : 0;
  const unread = sqlite.prepare('SELECT COUNT(*) c FROM messages WHERE channel_id = ? AND author_id != ? AND created_at > ?').get(row.id, userId, since).c;
  let lastMessage = null;
  if (lastRow) {
    const m = mapMessage(lastRow, null);
    lastMessage = { id: m.id, authorId: m.authorId, content: m.content, createdAt: m.createdAt };
    if (m.attachment) lastMessage.attachment = { name: m.attachment.name || 'file', type: m.attachment.type || '' };
  }
  return {
    id: row.id, otherId,
    createdAt: row.created_at, updatedAt: row.updated_at,
    lastMessage, unread: Number(unread) || 0
  };
}

function dmsFor(userId) {
  const rows = sqlite.prepare('SELECT * FROM dms WHERE user1 = ? OR user2 = ? ORDER BY updated_at DESC').all(userId, userId);
  return rows.map((r) => mapDm(r, userId));
}

// جستجوی کاربران با نام، نام کاربری یا شناسه (ID)
function searchUsers(query) {
  const q = String(query || '').trim().replace(/^[@#]/, '').slice(0, 40).toLowerCase();
  const rows = sqlite.prepare('SELECT * FROM users ORDER BY display_name COLLATE NOCASE ASC').all();
  const list = rows.filter((u) => !q ||
    String(u.username || '').toLowerCase().indexOf(q) !== -1 ||
    String(u.display_name || '').toLowerCase().indexOf(q) !== -1 ||
    String(u.id || '').toLowerCase().indexOf(q) !== -1);
  return list.slice(0, 30).map(mapUser);
}

function dmFor(dmId, userId) {
  return mapDm(requireDm(dmId, userId), userId);
}

function dmEnsure(userId, otherId) {
  otherId = String(otherId || '');
  if (!otherId) throw err('کاربر پیدا نشد.', 404);
  if (otherId === userId) throw err('نمی‌توانی با خودت پیام مستقیم بفرستی.');
  if (!sqlite.prepare('SELECT id FROM users WHERE id = ?').get(otherId)) throw err('کاربر پیدا نشد.', 404);
  let row = dmForPair(userId, otherId);
  if (!row) {
    const p = dmPair(userId, otherId);
    const id = uid('dm'), t = now();
    sqlite.prepare('INSERT INTO dms (id, user1, user2, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, p[0], p[1], t, t);
    row = dmRow(id);
  }
  return row;
}

function dmMessages(dmId, userId) {
  const row = requireDm(dmId, userId);
  const rx = reactionsForChannel(row.id);
  return sqlite.prepare('SELECT * FROM messages WHERE channel_id = ? ORDER BY created_at ASC').all(row.id)
    .map((r) => mapMessage(r, rx[r.id]));
}

function emitDm(row, ev) {
  const payload = { scope: 'dm', dmId: row.id, userIds: [row.user1, row.user2] };
  Object.keys(ev || {}).forEach((k) => { payload[k] = ev[k]; });
  bus.emit('event', payload);
}

function dmSend(userId, dmId, data) {
  const row = requireDm(dmId, userId);
  data = data || {};
  const content = String(data.content || '').trim();
  if (!content && !data.attachment) throw err('پیام خالی است.');
  if (content.length > 2000) throw err('پیام خیلی طولانی است (حداکثر ۲۰۰۰ نویسه).');
  let replyTo = null;
  if (data.replyTo) {
    const target = sqlite.prepare('SELECT id FROM messages WHERE id = ? AND channel_id = ?').get(String(data.replyTo), row.id);
    if (target) replyTo = target.id;
  }
  let attachment = null;
  if (data.attachment && typeof data.attachment === 'object') {
    const a = data.attachment;
    const att = {
      name: String(a.name || 'file').slice(0, 120),
      type: String(a.type || '').slice(0, 80),
      size: Number(a.size) || 0,
      url: String(a.url || a.dataUrl || '').slice(0, 2000000)
    };
    if (att.url) attachment = att;
  }
  const id = safeId(data.id, 'm');
  const existing = sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  if (existing) {
    if (existing.channel_id === row.id) return mapMessage(existing, reactionsForMessage(id));
    throw err('شناسه پیام تکراری است.');
  }
  sqlite.prepare(
    'INSERT INTO messages (id, channel_id, group_id, author_id, content, system, created_at, reply_to, attachment) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)'
  ).run(id, row.id, 'dm', userId, content, now(), replyTo, attachment ? JSON.stringify(attachment) : null);
  sqlite.prepare('UPDATE dms SET updated_at = ? WHERE id = ?').run(now(), row.id);
  const mrow = sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  const message = mapMessage(mrow, {});
  emitDm(row, { kind: 'new', message });
  return message;
}

function dmEdit(userId, dmId, msgId, content) {
  content = String(content || '').trim();
  if (!content) throw err('متن پیام نمی‌تواند خالی باشد.');
  if (content.length > 2000) throw err('پیام خیلی طولانی است (حداکثر ۲۰۰۰ نویسه).');
  const row = requireDm(dmId, userId);
  const m = sqlite.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(msgId, row.id);
  if (!m) throw err('پیام پیدا نشد.', 404);
  if (m.author_id !== userId) throw err('فقط نویسنده می‌تواند پیام را ویرایش کند.', 403);
  sqlite.prepare('UPDATE messages SET content = ?, edited_at = ? WHERE id = ?').run(content, now(), msgId);
  const message = mapMessage(sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(msgId), reactionsForMessage(msgId));
  emitDm(row, { kind: 'update', message });
  return message;
}

function dmDelete(userId, dmId, msgId) {
  const row = requireDm(dmId, userId);
  const m = sqlite.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(msgId, row.id);
  if (!m) return true;
  if (m.author_id !== userId) throw err('اجازه حذف این پیام را نداری.', 403);
  sqlite.prepare('DELETE FROM reactions WHERE message_id = ?').run(msgId);
  sqlite.prepare('DELETE FROM messages WHERE id = ?').run(msgId);
  emitDm(row, { kind: 'delete', messageId: msgId });
  return true;
}

function dmReact(userId, dmId, msgId, emoji, active) {
  const row = requireDm(dmId, userId);
  const m = sqlite.prepare('SELECT * FROM messages WHERE id = ? AND channel_id = ?').get(msgId, row.id);
  if (!m) throw err('پیام پیدا نشد.', 404);
  const e = String(emoji || '').slice(0, 8);
  if (!e) throw err('واکنش نامعتبر است.');
  const has = !!sqlite.prepare('SELECT 1 x FROM reactions WHERE message_id = ? AND emoji = ? AND user_id = ?').get(msgId, e, userId);
  const want = typeof active === 'boolean' ? active : !has;
  if (want && !has) {
    sqlite.prepare('INSERT OR IGNORE INTO reactions (message_id, emoji, user_id) VALUES (?, ?, ?)').run(msgId, e, userId);
  } else if (!want && has) {
    sqlite.prepare('DELETE FROM reactions WHERE message_id = ? AND emoji = ? AND user_id = ?').run(msgId, e, userId);
  }
  const message = mapMessage(sqlite.prepare('SELECT * FROM messages WHERE id = ?').get(msgId), reactionsForMessage(msgId));
  emitDm(row, { kind: 'update', message });
  return message;
}

// ---------------------------------------------------------------------------
// tracks
// ---------------------------------------------------------------------------
function canEditTrack(gid, trackRow, userId) {
  return !!trackRow && (trackRow.added_by === userId || isAdmin(gid, userId));
}

function validSource(url) {
  const u = String(url || '').trim();
  return /^https?:\/\//i.test(u) || u.charAt(0) === '/' || u.indexOf('./') === 0 || u.indexOf('../') === 0;
}

function addTrack(gid, userId, data) {
  requireMember(gid, userId);
  const title = String(data.title || '').trim();
  if (title.length < 1 || title.length > 80) throw err('نام آهنگ را وارد کن (حداکثر ۸۰ نویسه).');
  const url = String(data.url || '').trim();
  const blobKey = String(data.blobKey || '').trim();
  if (!url && !blobKey) throw err('لینک فایل صوتی را وارد کن یا یک فایل آپلود کن.');
  if (url && !validSource(url)) throw err('لینک باید با http یا https شروع بشه (یا یک مسیر نسبی معتبر باشد).');
  const id = safeId(data.id, 't');
  const existing = sqlite.prepare('SELECT * FROM tracks WHERE id = ?').get(id);
  if (existing && existing.group_id === gid) return { track: mapTrack(existing), tracks: tracksForGroup(gid) };
  sqlite.prepare(
    'INSERT INTO tracks (id, group_id, title, artist, url, blob_key, file_name, duration, cover, emoji, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, gid, title, String(data.artist || '').trim().slice(0, 60) || 'هنرمند ناشناس', url, blobKey,
    String(data.fileName || '').slice(0, 120), Number(data.duration) || 0,
    typeof data.cover === 'number' && isFinite(data.cover) ? Math.floor(data.cover) : null,
    String(data.emoji || '🎵').slice(0, 8) || '🎵', userId, now());
  const tracks = tracksForGroup(gid);
  bus.emit('event', { scope: 'tracks', groupId: gid, tracks });
  return { track: mapTrack(sqlite.prepare('SELECT * FROM tracks WHERE id = ?').get(id)), tracks };
}

function updateTrack(gid, tid, userId, patch) {
  requireMember(gid, userId);
  const t = sqlite.prepare('SELECT * FROM tracks WHERE id = ? AND group_id = ?').get(tid, gid);
  if (!t) throw err('آهنگ پیدا نشد.', 404);
  if (!canEditTrack(gid, t, userId)) throw err('فقط اضافه‌کننده آهنگ یا مدیر گروه می‌تواند آن را ویرایش کند.', 403);
  let title = t.title, artist = t.artist, url = t.url, blobKey = t.blob_key, fileName = t.file_name;
  let duration = t.duration, cover = t.cover, emoji = t.emoji;
  if (patch.title != null) {
    const n = String(patch.title).trim();
    if (!n || n.length > 80) throw err('نام آهنگ معتبر نیست.');
    title = n;
  }
  if (patch.artist != null) artist = String(patch.artist).trim().slice(0, 60) || 'هنرمند ناشناس';
  if (patch.url != null) {
    url = String(patch.url).trim();
    if (url && !validSource(url)) throw err('لینک باید با http یا https شروع بشه (یا یک مسیر نسبی معتبر باشد).');
  }
  if (patch.blobKey != null) blobKey = String(patch.blobKey || '').trim();
  if (!url && !blobKey) throw err('آهنگ باید لینک یا فایل صوتی داشته باشد.');
  if (patch.fileName != null) fileName = String(patch.fileName || '').slice(0, 120);
  if (patch.duration != null) duration = Number(patch.duration) || 0;
  if (typeof patch.cover === 'number' && isFinite(patch.cover)) cover = Math.floor(patch.cover);
  if (patch.emoji) emoji = String(patch.emoji).slice(0, 8);
  sqlite.prepare(
    'UPDATE tracks SET title = ?, artist = ?, url = ?, blob_key = ?, file_name = ?, duration = ?, cover = ?, emoji = ? WHERE id = ?'
  ).run(title, artist, url, blobKey, fileName, duration, cover, emoji, tid);
  const tracks = tracksForGroup(gid);
  bus.emit('event', { scope: 'tracks', groupId: gid, tracks });
  return { track: mapTrack(sqlite.prepare('SELECT * FROM tracks WHERE id = ?').get(tid)), tracks };
}

function deleteTrack(gid, tid, userId) {
  requireMember(gid, userId);
  const t = sqlite.prepare('SELECT * FROM tracks WHERE id = ? AND group_id = ?').get(tid, gid);
  if (!t) return { tracks: tracksForGroup(gid) };
  if (!canEditTrack(gid, t, userId)) throw err('فقط اضافه‌کننده آهنگ یا مدیر گروه می‌تواند آن را حذف کند.', 403);
  sqlite.prepare('DELETE FROM tracks WHERE id = ?').run(tid);
  sqlite.prepare('DELETE FROM favs WHERE track_id = ?').run(tid);
  const plChanges = sqlite.prepare('DELETE FROM playlist_tracks WHERE track_id = ?').run(tid).changes;
  const stillUsed = sqlite.prepare('SELECT COUNT(*) c FROM tracks WHERE blob_key = ?').get(t.blob_key).c;
  if (t.blob_key && !stillUsed) removeBlobFile(t.blob_key);
  const tracks = tracksForGroup(gid);
  bus.emit('event', { scope: 'tracks', groupId: gid, tracks });
  if (plChanges) emitPlaylists(gid);
  return { tracks };
}

// ---------------------------------------------------------------------------
// playlists
// ---------------------------------------------------------------------------
function mapPlaylist(row, trackIds) {
  return {
    id: row.id, groupId: row.group_id, name: row.name,
    cover: Number(row.cover) || 0, emoji: row.emoji || '🎵',
    createdBy: row.created_by || null, createdAt: row.created_at,
    trackIds: trackIds || []
  };
}

function playlistsForGroup(gid) {
  const rows = sqlite.prepare('SELECT * FROM playlists WHERE group_id = ? ORDER BY created_at ASC').all(gid);
  const trackExists = sqlite.prepare('SELECT 1 x FROM tracks WHERE id = ? AND group_id = ?');
  return rows.map((r) => {
    const ids = sqlite.prepare('SELECT track_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC, added_at ASC')
      .all(r.id).map((x) => x.track_id).filter((tid) => !!trackExists.get(tid, gid));
    return mapPlaylist(r, ids);
  });
}

function playlistRow(gid, pid) {
  return sqlite.prepare('SELECT * FROM playlists WHERE id = ? AND group_id = ?').get(pid, gid);
}

function emitPlaylists(gid) {
  bus.emit('event', { scope: 'playlists', groupId: gid, playlists: playlistsForGroup(gid) });
}

function createPlaylist(gid, userId, data) {
  requireMember(gid, userId);
  const name = String(data.name || '').trim();
  if (!name || name.length > 60) throw err('نام پلی‌لیست را وارد کن (حداکثر ۶۰ نویسه).');
  const id = safeId(data.id, 'pl');
  const existing = playlistRow(gid, id);
  if (existing) {
    const playlists = playlistsForGroup(gid);
    return { playlist: playlists.find((p) => p.id === id) || mapPlaylist(existing, []), playlists };
  }
  const cover = typeof data.cover === 'number' && isFinite(data.cover) ? Math.max(0, Math.floor(data.cover)) : 0;
  const emoji = String(data.emoji || '🎵').slice(0, 8) || '🎵';
  sqlite.prepare('INSERT INTO playlists (id, group_id, name, cover, emoji, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, gid, name, cover, emoji, userId, now());
  emitPlaylists(gid);
  const playlist = mapPlaylist(playlistRow(gid, id), []);
  return { playlist, playlists: playlistsForGroup(gid) };
}

function updatePlaylist(gid, pid, userId, patch) {
  requireMember(gid, userId);
  const row = playlistRow(gid, pid);
  if (!row) throw err('پلی‌لیست پیدا نشد.', 404);
  let name = row.name, cover = row.cover, emoji = row.emoji;
  if (patch.name != null) {
    const n = String(patch.name).trim();
    if (!n || n.length > 60) throw err('نام پلی‌لیست را وارد کن (حداکثر ۶۰ نویسه).');
    name = n;
  }
  if (patch.cover != null && isFinite(Number(patch.cover))) cover = Math.max(0, Math.floor(Number(patch.cover)));
  if (patch.emoji) emoji = String(patch.emoji).slice(0, 8) || emoji;
  sqlite.prepare('UPDATE playlists SET name = ?, cover = ?, emoji = ? WHERE id = ?').run(name, cover, emoji, pid);
  emitPlaylists(gid);
  const playlists = playlistsForGroup(gid);
  const playlist = playlists.find((p) => p.id === pid) || mapPlaylist(playlistRow(gid, pid), []);
  return { playlist, playlists };
}

function deletePlaylist(gid, pid, userId) {
  requireMember(gid, userId);
  const row = playlistRow(gid, pid);
  if (!row) return { playlists: playlistsForGroup(gid) };
  sqlite.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ?').run(pid);
  sqlite.prepare('DELETE FROM playlists WHERE id = ?').run(pid);
  emitPlaylists(gid);
  return { playlists: playlistsForGroup(gid) };
}

function addPlaylistTrack(gid, pid, userId, trackId) {
  requireMember(gid, userId);
  const row = playlistRow(gid, pid);
  if (!row) throw err('پلی‌لیست پیدا نشد.', 404);
  const track = sqlite.prepare('SELECT * FROM tracks WHERE id = ? AND group_id = ?').get(String(trackId || ''), gid);
  if (!track) throw err('آهنگ پیدا نشد.', 404);
  const exists = sqlite.prepare('SELECT 1 x FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?').get(pid, track.id);
  if (!exists) {
    const maxPos = sqlite.prepare('SELECT COALESCE(MAX(position), -1) m FROM playlist_tracks WHERE playlist_id = ?').get(pid).m;
    sqlite.prepare('INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?, ?, ?, ?)')
      .run(pid, track.id, maxPos + 1, now());
    emitPlaylists(gid);
  }
  const playlists = playlistsForGroup(gid);
  const playlist = playlists.find((p) => p.id === pid) || mapPlaylist(row, []);
  return { playlist, playlists };
}

function removePlaylistTrack(gid, pid, userId, trackId) {
  requireMember(gid, userId);
  const row = playlistRow(gid, pid);
  if (!row) throw err('پلی‌لیست پیدا نشد.', 404);
  sqlite.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?').run(pid, String(trackId || ''));
  emitPlaylists(gid);
  const playlists = playlistsForGroup(gid);
  const playlist = playlists.find((p) => p.id === pid) || mapPlaylist(row, []);
  return { playlist, playlists };
}

// ---------------------------------------------------------------------------
// blobs (uploads on disk)
// ---------------------------------------------------------------------------
function saveBlob(userId, fileName, mime, buffer) {
  const key = uid('blob');
  const safeName = String(fileName || 'file').slice(0, 160) || 'file';
  fs.writeFileSync(path.join(UPLOAD_DIR, key), buffer);
  sqlite.prepare('INSERT INTO blobs (key, user_id, name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(key, userId, safeName, String(mime || 'application/octet-stream').slice(0, 120), buffer.length, now());
  return { blobKey: key, url: '/media/' + key, name: safeName, size: buffer.length };
}

function blobRow(key) {
  if (!/^[A-Za-z0-9_\-]{3,80}$/.test(String(key || ''))) return null;
  return sqlite.prepare('SELECT * FROM blobs WHERE key = ?').get(key);
}

function blobPath(key) {
  return path.join(UPLOAD_DIR, key);
}

function removeBlobFile(key) {
  try { fs.unlinkSync(blobPath(key)); } catch (e) { /* ignore */ }
  try { sqlite.prepare('DELETE FROM blobs WHERE key = ?').run(key); } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------------------
// reads / favorites
// ---------------------------------------------------------------------------
function readsFor(userId) {
  const out = {};
  sqlite.prepare('SELECT channel_id, last_read_at FROM reads WHERE user_id = ?').all(userId).forEach((r) => {
    out[r.channel_id] = r.last_read_at;
  });
  return out;
}

function markRead(userId, channelId) {
  if (!channelId) return false;
  if (!channelRow(channelId) && !dmRow(channelId)) return false;
  const prev = sqlite.prepare('SELECT last_read_at FROM reads WHERE user_id = ? AND channel_id = ?').get(userId, channelId);
  const t = now();
  if (prev && t - prev.last_read_at < 1500) return false;
  sqlite.prepare(
    'INSERT INTO reads (user_id, channel_id, last_read_at) VALUES (?, ?, ?) ON CONFLICT(user_id, channel_id) DO UPDATE SET last_read_at = excluded.last_read_at'
  ).run(userId, channelId, t);
  return true;
}

function favsFor(userId) {
  return sqlite.prepare('SELECT track_id FROM favs WHERE user_id = ?').all(userId).map((r) => r.track_id);
}

function setFav(userId, trackId, value) {
  const has = sqlite.prepare('SELECT 1 x FROM favs WHERE user_id = ? AND track_id = ?').get(userId, trackId);
  if (value && !has) {
    if (!sqlite.prepare('SELECT id FROM tracks WHERE id = ?').get(trackId)) throw err('آهنگ پیدا نشد.', 404);
    sqlite.prepare('INSERT INTO favs (user_id, track_id) VALUES (?, ?)').run(userId, trackId);
  } else if (!value && has) {
    sqlite.prepare('DELETE FROM favs WHERE user_id = ? AND track_id = ?').run(userId, trackId);
  }
  return !!value;
}

function unreadFor(userId, userRow) {
  const out = {};
  const rows = sqlite.prepare(
    `SELECT m.channel_id AS channel_id, m.content AS content, m.author_id AS author_id, m.created_at AS created_at,
            COALESCE((SELECT last_read_at FROM reads r WHERE r.user_id = ? AND r.channel_id = m.channel_id), 0) AS last_read
     FROM messages m
     JOIN channels c ON c.id = m.channel_id
     JOIN group_members gm ON gm.group_id = c.group_id AND gm.user_id = ?
     WHERE m.system = 0 AND m.created_at > COALESCE((SELECT last_read_at FROM reads r2 WHERE r2.user_id = ? AND r2.channel_id = m.channel_id), 0)
       AND (m.author_id IS NULL OR m.author_id != ?)`
  ).all(userId, userId, userId, userId);
  const uname = userRow ? String(userRow.username || '').toLowerCase() : '';
  const dname = userRow ? String(userRow.display_name || '') : '';
  rows.forEach((r) => {
    const entry = (out[r.channel_id] = out[r.channel_id] || { count: 0, mentions: 0 });
    entry.count++;
    const c = String(r.content || '');
    if ((uname && c.toLowerCase().indexOf('@' + uname) !== -1) || (dname && c.indexOf('@' + dname) !== -1)) entry.mentions++;
  });
  return out;
}

// ---------------------------------------------------------------------------
// bootstrap snapshot
// ---------------------------------------------------------------------------
function bootstrap(user) {
  const groups = {};
  const tracks = {};
  const playlists = {};
  const groupRows = sqlite.prepare('SELECT * FROM groups').all();
  groupRows.forEach((g) => {
    const member = isMember(g.id, user.id);
    if (!member && g.visibility !== 'public') return;
    groups[g.id] = serializeGroup(g.id);
    tracks[g.id] = tracksForGroup(g.id);
    playlists[g.id] = playlistsForGroup(g.id);
  });
  const userRow = sqlite.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  return {
    user: mapUser(userRow),
    users: allUsers(),
    groups,
    tracks,
    playlists,
    reads: readsFor(user.id),
    favs: favsFor(user.id),
    unread: unreadFor(user.id, userRow),
    dms: dmsFor(user.id),
    lives: liveMap()
  };
}

function groupData(userId, gid) {
  const g = serializeGroup(gid);
  if (!g) throw err('گروه پیدا نشد.', 404);
  if (!g.members[userId]) throw err('تو عضو این گروه نیستی.', 403);
  return { group: g, messages: groupMessages(gid), tracks: tracksForGroup(gid), playlists: playlistsForGroup(gid) };
}

// ---------------------------------------------------------------------------
// live stages
// ---------------------------------------------------------------------------
function cleanLiveSession(stageId, userId, session) {
  const c = channelRow(stageId);
  if (!c || c.type !== 'stage') throw err('استیج پیدا نشد.', 404);
  if (!isMember(c.group_id, userId)) throw err('تو عضو این گروه نیستی.', 403);
  const u = sqlite.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  const track = session && session.track ? {
    id: String(session.track.id || ''), groupId: String(session.track.groupId || c.group_id),
    title: String(session.track.title || 'بدون نام'), artist: String(session.track.artist || 'هنرمند ناشناس'),
    url: String(session.track.url || ''), blobKey: String(session.track.blobKey || ''),
    fileName: String(session.track.fileName || ''), duration: Number(session.track.duration) || 0,
    cover: typeof session.track.cover === 'number' ? session.track.cover : undefined,
    emoji: String(session.track.emoji || '🎵')
  } : null;
  if (!track || !track.id) throw err('آهنگ در حال پخش مشخص نیست.');
  return {
    id: safeId(session.id, 'live'),
    groupId: c.group_id,
    stageId,
    hostId: userId,
    hostName: u ? u.display_name : (session.hostName || 'میزبان'),
    hostAvatar: { emoji: u ? u.avatar_emoji : '🎧', color: u ? u.color : '#5865F2' },
    controllerId: safeId(session.controllerId || userId, 'u'),
    track,
    queue: Array.isArray(session.queue) ? session.queue.map(String).slice(0, 200) : [track.id],
    index: Number(session.index) || 0,
    isPlaying: !!session.isPlaying,
    position: Number(session.position) || 0,
    updatedAt: now()
  };
}

function setLive(userId, stageId, session) {
  const clean = cleanLiveSession(stageId, userId, session || {});
  const row = sqlite.prepare('SELECT * FROM lives WHERE stage_id = ?').get(stageId);
  let existing = null;
  if (row && now() - row.updated_at <= LIVE_STALE) {
    try { existing = JSON.parse(row.session); } catch (e) { existing = null; }
  }
  if (existing && existing.id !== clean.id) {
    // یک اجرای دیگر هنوز فعال است؛ فقط کنترل‌کنندهٔ آن می‌تواند به‌روزرسانی بفرستد
    const controller = existing.controllerId || existing.hostId;
    if (controller && controller !== userId) {
      const e = err((existing.hostName || 'یک عضو دیگر') + ' همین حالا در حال پخش زنده است.', 409);
      e.quiet = true;
      throw e;
    }
  }
  if (existing && existing.id === clean.id) {
    // به‌روزرسانی همان اجرا: فقط کسی که کنترل پخش را دارد می‌تواند وضعیت را عوض کند
    const controller = existing.controllerId || existing.hostId;
    if (controller && controller !== userId) {
      const e = err('کنترل پخش دست عضو دیگری است.', 409);
      e.quiet = true;
      throw e;
    }
    clean.id = existing.id;
    clean.hostId = existing.hostId;
    clean.hostName = existing.hostName || clean.hostName;
    clean.hostAvatar = existing.hostAvatar || clean.hostAvatar;
    clean.controllerId = existing.controllerId || existing.hostId;
  }
  if (!clean.controllerId) clean.controllerId = clean.hostId;
  sqlite.prepare(
    'INSERT INTO lives (stage_id, session, updated_at) VALUES (?, ?, ?) ON CONFLICT(stage_id) DO UPDATE SET session = excluded.session, updated_at = excluded.updated_at'
  ).run(stageId, JSON.stringify(clean), clean.updatedAt);
  bus.emit('live:update', { stageId, groupId: clean.groupId, session: clean });
  return clean;
}

// واگذاری کنترل پخش به عضو دیگر استیج
function setLiveController(stageId, actorId, targetId) {
  const c = channelRow(stageId);
  if (!c || c.type !== 'stage') throw err('استیج پیدا نشد.', 404);
  if (!isMember(c.group_id, actorId)) throw err('تو عضو این گروه نیستی.', 403);
  const row = sqlite.prepare('SELECT * FROM lives WHERE stage_id = ?').get(stageId);
  if (!row || now() - row.updated_at > LIVE_STALE) throw err('اجرای زنده‌ای در جریان نیست.', 404);
  let session = null;
  try { session = JSON.parse(row.session); } catch (e) { session = null; }
  if (!session) throw err('اجرای زنده‌ای در جریان نیست.', 404);
  const controller = session.controllerId || session.hostId;
  if (actorId !== controller) throw err('فقط کسی که الان کنترل پخش را دارد می‌تواند آن را واگذار کند.', 403);
  if (!isMember(c.group_id, targetId)) throw err('این کاربر عضو گروه نیست.', 404);
  session.controllerId = targetId;
  session.updatedAt = now();
  sqlite.prepare('UPDATE lives SET session = ?, updated_at = ? WHERE stage_id = ?').run(JSON.stringify(session), session.updatedAt, stageId);
  bus.emit('live:update', { stageId, groupId: c.group_id, session });
  return session;
}

function endLive(userId, stageId) {
  const row = sqlite.prepare('SELECT * FROM lives WHERE stage_id = ?').get(stageId);
  const c = channelRow(stageId);
  if (!row) return false;
  let session = null;
  try { session = JSON.parse(row.session); } catch (e) { session = null; }
  if (session && session.hostId !== userId && !(c && isAdmin(c.group_id, userId))) {
    throw err('فقط میزبان اجرا می‌تواند آن را تمام کند.', 403);
  }
  sqlite.prepare('DELETE FROM lives WHERE stage_id = ?').run(stageId);
  bus.emit('live:end', { stageId, groupId: session ? session.groupId : (c ? c.group_id : null) });
  return true;
}

function liveMap() {
  const out = {};
  const cutoff = now() - LIVE_STALE;
  sqlite.prepare('SELECT * FROM lives WHERE updated_at > ?').all(cutoff).forEach((r) => {
    try {
      const s = JSON.parse(r.session);
      if (s && s.stageId) out[r.stage_id] = s;
    } catch (e) { /* ignore */ }
  });
  return out;
}

function pruneLives() {
  const cutoff = now() - LIVE_STALE;
  const stale = sqlite.prepare('SELECT stage_id, session FROM lives WHERE updated_at <= ?').all(cutoff);
  if (!stale.length) return;
  sqlite.prepare('DELETE FROM lives WHERE updated_at <= ?').run(cutoff);
  stale.forEach((r) => {
    let gid = null;
    try { gid = JSON.parse(r.session).groupId; } catch (e) { /* ignore */ }
    bus.emit('live:end', { stageId: r.stage_id, groupId: gid });
  });
}

// ---------------------------------------------------------------------------
// seed (demo data, mirrors the original local demo)
// ---------------------------------------------------------------------------
function seedIfEmpty() {
  const hasUsers = sqlite.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (hasUsers > 0) return;
  const t = now();
  const mkUser = (id, username, displayName, emoji, color, bio, createdAgo) => {
    const pw = hashPassword('demo123');
    sqlite.prepare(
      'INSERT INTO users (id, username, display_name, avatar_emoji, color, bio, status, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, username, displayName, emoji, color, bio, 'online', pw.salt, pw.hash, t - createdAgo);
  };
  mkUser('u_nova', 'nova', 'نوا', '🎧', '#5865F2', 'عاشق سینت‌ویو و موسیقی شبانه 🌃', 86400000 * 12);
  mkUser('u_arman', 'arman', 'آرمان', '🎸', '#EB459E', 'گیتاریست و دنبال‌کننده آهنگ‌های راک', 86400000 * 11);
  mkUser('u_sara', 'sara', 'سارا', '🌸', '#23A55A', 'چای، لوفای و بارون ☕', 86400000 * 10);

  const g1 = 'g_neon', g2 = 'g_lofi';
  sqlite.prepare('INSERT INTO groups (id, name, icon, color, description, visibility, owner_id, invite_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(g1, 'Neon Nights', '🌃', '#7C3AED', 'کامیونیتی موسیقی الکترونیک، سینت‌ویو و پخش زنده شبانه. آهنگ‌هایت را اضافه کن و استیج را روشن کن!', 'public', 'u_nova', 'NEON-7K2P', t - 86400000 * 8);
  sqlite.prepare('INSERT INTO groups (id, name, icon, color, description, visibility, owner_id, invite_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(g2, 'کافه لوفای', '☕', '#D97706', 'یه کافه دنج برای گوش دادن به لوفای، امبینت و موسیقی آروم. فقط با دعوت وارد می‌شوی.', 'private', 'u_sara', 'LOFI-2026', t - 86400000 * 5);

  const addMember = (gid, uidv, role, joinedAt) => sqlite.prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(gid, uidv, role, joinedAt);
  addMember(g1, 'u_nova', 'owner', t - 86400000 * 8);
  addMember(g1, 'u_arman', 'admin', t - 86400000 * 6);
  addMember(g1, 'u_sara', 'member', t - 86400000 * 4);
  addMember(g2, 'u_sara', 'owner', t - 86400000 * 5);
  addMember(g2, 'u_nova', 'member', t - 86400000 * 3);

  const ch = (id, gid, name, type, topic, createdAt) => sqlite.prepare('INSERT INTO channels (id, group_id, name, type, topic, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, gid, name, type, topic, createdAt);
  ch('ch_neon_general', g1, 'گفتگوی-عمومی', 'text', 'درباره موسیقی، کنسرت‌ها و آهنگ‌های امشب حرف بزنیم', t - 86400000 * 8);
  ch('ch_neon_stage', g1, 'استیج-شبانه', 'stage', 'پخش زنده موسیقی گروه', t - 86400000 * 8);
  ch('ch_lofi_chat', g2, 'کافه', 'text', 'گپ آروم زیر نور شمع', t - 86400000 * 5);
  ch('ch_lofi_stage', g2, 'استیج-بارونی', 'stage', 'لوفای و موسیقی آرام', t - 86400000 * 5);

  const msg = (id, channelId, gid, authorId, content, createdAt, system, pinned, replyTo, reactionMap) => {
    sqlite.prepare(
      'INSERT INTO messages (id, channel_id, group_id, author_id, content, system, created_at, reply_to, pinned) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, channelId, gid, authorId, content, system ? 1 : 0, createdAt, replyTo || null, pinned ? 1 : 0);
    Object.keys(reactionMap || {}).forEach((emoji) => {
      reactionMap[emoji].forEach((u) => {
        sqlite.prepare('INSERT INTO reactions (message_id, emoji, user_id) VALUES (?, ?, ?)').run(id, emoji, u);
      });
    });
  };
  msg('m_n1', 'ch_neon_general', g1, 'u_nova',
    'به **Neon Nights** خوش اومدید 🌃\nامشب استیج زنده داریم؛ آهنگ موردعلاقه‌تون رو به کتابخانه اضافه کنید و اولین نفر پخش رو شروع کنه!',
    t - 1000 * 60 * 125, false, true, null, { '🔥': ['u_arman', 'u_sara'], '🎧': ['u_sara'] });
  msg('m_n2', 'ch_neon_general', g1, 'u_arman', 'من هستم! «Midnight Drive» رو گذاشتم تو کتابخانه. کی پایه‌ی استیج امشبه؟ 🎸',
    t - 1000 * 60 * 96, false, false, 'm_n1', { '🎉': ['u_nova'] });
  msg('m_n3', 'ch_neon_general', g1, 'u_sara', 'عاشق این گروه‌ام ✨ آهنگ «Afterglow» رو هم اضافه کردم. @nova بیا استیج رو شروع کنیم!',
    t - 1000 * 60 * 42, false, false, null, { '❤️': ['u_nova', 'u_arman'] });
  msg('m_s1', 'ch_neon_stage', g1, null, 'این استیج زنده است. هر عضو گروه می‌تواند پخش موسیقی را شروع کند و بقیه هم‌زمان گوش می‌دهند.',
    t - 1000 * 60 * 180, true, false, null, null);
  msg('m_l1', 'ch_lofi_chat', g2, 'u_sara', 'سلام به **کافه لوفای** ☕\nاینجا فقط موسیقی آروم، چای گرم و حرف‌های خوب!',
    t - 1000 * 60 * 60 * 20, false, true, null, { '☕': ['u_nova'], '💜': ['u_nova'] });
  msg('m_s2', 'ch_lofi_stage', g2, null, 'استیج بارونی آماده است؛ یک آهنگ آرام پخش کن.',
    t - 1000 * 60 * 60 * 20, true, false, null, null);

  const track = (id, gid, title, artist, url, duration, cover, emoji, addedBy, addedAgo) => sqlite.prepare(
    'INSERT INTO tracks (id, group_id, title, artist, url, blob_key, file_name, duration, cover, emoji, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, gid, title, artist, url, '', '', duration, cover, emoji, addedBy, t - addedAgo);
  track('t_neon_1', g1, 'Midnight Drive', 'Neon Pulse', 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3', 372, 0, '🌃', 'u_nova', 86400000 * 2);
  track('t_neon_2', g1, 'Afterglow', 'Luna Waves', 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3', 425, 1, '🌙', 'u_sara', 86400000);
  track('t_neon_3', g1, 'City Lights', 'Kian', 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3', 315, 4, '🌆', 'u_arman', 3600000 * 5);
  track('t_lofi_1', g2, 'Rainy Window', 'Mellow Room', 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3', 303, 6, '🌧️', 'u_sara', 86400000 * 3);
  track('t_lofi_2', g2, 'Warm Cup', 'Slow Tapes', 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3', 334, 2, '☕', 'u_nova', 86400000);

  sqlite.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('seeded', String(t));
}

seedIfEmpty();

module.exports = {
  sqlite, bus, DATA_DIR, UPLOAD_DIR, LIVE_STALE,
  uid, safeId, safeColor,
  register, login, logout: deleteSession, userBySession, changePassword, updateProfile,
  getGroupRow, memberRole, isMember, isAdmin, memberIds, serializeGroup,
  createGroup, updateGroup, joinGroup, joinByInvite, regenerateInvite, leaveGroup, deleteGroup,
  setMemberRole, kickMember, transferOwnership,
  channelRow, createChannel, updateChannel, deleteChannel, channelMessagesFor,
  sendMessage, editMessage, deleteMessage, toggleReaction, togglePin,
  tracksForGroup, addTrack, updateTrack, deleteTrack, canEditTrack,
  playlistsForGroup, createPlaylist, updatePlaylist, deletePlaylist, addPlaylistTrack, removePlaylistTrack,
  saveBlob, blobRow, blobPath, removeBlobFile,
  readsFor, markRead, favsFor, setFav,
  bootstrap, groupData, unreadFor,
  dmsFor, dmFor, dmEnsure, dmMessages, dmSend, dmEdit, dmDelete, dmReact, searchUsers,
  setLive, endLive, setLiveController, liveMap, pruneLives,
  allUsers
};
