-- 匿名成绩
CREATE TABLE scores (
  id          INTEGER PRIMARY KEY,
  mode        TEXT    NOT NULL,  -- kid | g4
  subject     TEXT    NOT NULL,  -- math | chinese | english | mixed | words
  name        TEXT    NOT NULL,  -- 随机生成的匿名昵称
  score       INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  created_at  INTEGER NOT NULL   -- unix ms
);
CREATE INDEX scores_board ON scores (mode, subject, score DESC);

-- 已使用的开局令牌，防止同一令牌重复提交
CREATE TABLE used_runs (
  nonce      TEXT    PRIMARY KEY,
  created_at INTEGER NOT NULL
);

-- 匿名事件计数（打开、开局、完赛、设备档位）
CREATE TABLE events (
  id         INTEGER PRIMARY KEY,
  kind       TEXT    NOT NULL,
  tier       TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX events_kind_time ON events (kind, created_at);
