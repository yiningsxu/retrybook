PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA journal_mode = WAL;
PRAGMA secure_delete = ON;

-- 每库仅一条存储模式记录。key_check 是固定校验内容的密文，密钥另存于服务器。
CREATE TABLE IF NOT EXISTS family_storage (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  mode TEXT NOT NULL CHECK (mode IN ('plain','aes-256-gcm-v1')),
  key_check TEXT,
  CHECK ((mode='plain' AND key_check IS NULL) OR
         (mode='aes-256-gcm-v1' AND key_check IS NOT NULL AND json_valid(key_check)))
) STRICT;

-- student_id 为空的账号是家长。每个档案最多绑定一个独立学生账号。
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  student_id TEXT UNIQUE REFERENCES students(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
) STRICT;

-- 每个档案是一个同步单元。state 保留题图、题目、每次复习、试卷及设置。
CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 32),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  state TEXT NOT NULL CHECK (json_valid(state) AND json_type(state) = 'object'),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS students_by_owner ON students(owner_id, created_at);

CREATE TRIGGER IF NOT EXISTS only_parents_can_create_profiles
BEFORE INSERT ON students
WHEN (SELECT student_id FROM users WHERE id = NEW.owner_id) IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'owner required');
END;

-- 删除账号时，同时删除所有设备对应的会话。
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions(expires_at);
PRAGMA user_version = 1;
