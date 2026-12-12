-- All timestamps ISO-8601 UTC text; dates YYYY-MM-DD.
CREATE TABLE posts (id TEXT PRIMARY KEY, platform TEXT NOT NULL, url TEXT, external_id TEXT, title TEXT, format TEXT, hook TEXT, topic TEXT, sound TEXT, published_at TEXT, status TEXT NOT NULL DEFAULT 'live');
CREATE TABLE post_metrics (post_id TEXT NOT NULL, date TEXT NOT NULL, views INTEGER, likes INTEGER, comments INTEGER, shares INTEGER, saves INTEGER, clicks INTEGER, PRIMARY KEY (post_id, date));
CREATE TABLE account_metrics (platform TEXT NOT NULL, date TEXT NOT NULL, followers INTEGER, views INTEGER, likes INTEGER, PRIMARY KEY (platform, date));
CREATE TABLE installs (date TEXT PRIMARY KEY, total INTEGER, new_installs INTEGER, note TEXT);
CREATE TABLE research (id TEXT PRIMARY KEY, date TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, summary TEXT, body_md TEXT, source_file TEXT);
CREATE TABLE sounds (id TEXT PRIMARY KEY, title TEXT, author TEXT, url TEXT, uses INTEGER, note TEXT, updated_at TEXT);
CREATE TABLE creators (id TEXT PRIMARY KEY, platform TEXT NOT NULL, handle TEXT NOT NULL, url TEXT, followers INTEGER, avg_views INTEGER, score INTEGER, fit TEXT, email TEXT, notes TEXT, draft_subject TEXT, draft_body TEXT, status TEXT NOT NULL DEFAULT 'proposed', added_at TEXT, contacted_at TEXT);
CREATE TABLE emails (id TEXT PRIMARY KEY, creator_id TEXT NOT NULL, to_email TEXT NOT NULL, subject TEXT, body TEXT, status TEXT NOT NULL, provider_id TEXT, error TEXT, sent_at TEXT);
CREATE TABLE briefs (id TEXT PRIMARY KEY, title TEXT NOT NULL, format TEXT, body_md TEXT, updated_at TEXT);
CREATE TABLE agent_runs (id TEXT PRIMARY KEY, agent TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL, summary TEXT, findings TEXT, spend_usd REAL DEFAULT 0, spend_credits INTEGER DEFAULT 0);
CREATE TABLE actions (id TEXT PRIMARY KEY, date TEXT NOT NULL, text TEXT NOT NULL, why TEXT, platform TEXT, status TEXT NOT NULL DEFAULT 'open');
CREATE TABLE docs (id TEXT PRIMARY KEY, title TEXT NOT NULL, body_md TEXT, updated_at TEXT);
