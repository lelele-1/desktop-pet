CREATE TABLE IF NOT EXISTS daily_summaries (
  date TEXT PRIMARY KEY,
  summary_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
