PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  phone TEXT,
  location TEXT,
  work_auth TEXT,
  years_experience INTEGER DEFAULT 0,
  skills TEXT,
  chrome_profile TEXT,
  data_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner',
  status TEXT NOT NULL DEFAULT 'active',
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  session_token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS resumes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER,
  email TEXT UNIQUE,
  resume_folder TEXT,
  default_resume TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(profile_id),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS service_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  service_name TEXT NOT NULL,
  status TEXT NOT NULL,
  pid INTEGER,
  command TEXT,
  trigger_source TEXT,
  input_json TEXT NOT NULL DEFAULT '{}',
  output_json TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feature TEXT NOT NULL,
  profile_id INTEGER,
  profile_email TEXT,
  pid INTEGER,
  status TEXT NOT NULL,
  command TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS service_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER,
  profile_id INTEGER NOT NULL,
  service_name TEXT NOT NULL,
  event_type TEXT NOT NULL,
  message TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  service_name TEXT,
  run_id INTEGER,
  file_type TEXT NOT NULL,
  path TEXT NOT NULL,
  filename TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER,
  profile_email TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  run_id INTEGER,
  timestamp TEXT,
  job_title TEXT,
  company TEXT,
  location TEXT,
  job_url TEXT,
  status TEXT,
  ats TEXT,
  reason TEXT,
  extra_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS recruiters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER,
  email TEXT NOT NULL,
  name TEXT,
  company TEXT,
  title TEXT,
  location TEXT,
  source TEXT,
  last_status TEXT,
  last_seen TEXT,
  times_contacted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(profile_id, email),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS gmail_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  run_id INTEGER,
  thread_id TEXT,
  message_id TEXT,
  from_email TEXT,
  to_email TEXT,
  subject TEXT,
  snippet TEXT,
  status TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS gmail_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  thread_id INTEGER,
  action_type TEXT NOT NULL,
  body TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (thread_id) REFERENCES gmail_threads(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS linkedin_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  run_id INTEGER,
  post_url TEXT,
  author_name TEXT,
  company TEXT,
  job_title TEXT,
  text TEXT,
  detected_emails TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS linkedin_outreach_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  run_id INTEGER,
  post_id INTEGER,
  recipient_email TEXT,
  subject TEXT,
  status TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL,
  FOREIGN KEY (post_id) REFERENCES linkedin_posts(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS linkedin_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  run_id INTEGER,
  job_url TEXT,
  job_title TEXT,
  company TEXT,
  location TEXT,
  status TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS dice_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  run_id INTEGER,
  job_url TEXT,
  job_title TEXT,
  company TEXT,
  location TEXT,
  easy_apply INTEGER,
  posted_date TEXT,
  status TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS handshake_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  run_id INTEGER,
  job_url TEXT,
  job_title TEXT,
  company TEXT,
  location TEXT,
  status TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS company_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  company_name TEXT NOT NULL,
  session_state TEXT,
  session_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(profile_id, company_name),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS company_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  run_id INTEGER,
  company_name TEXT,
  ats TEXT,
  job_url TEXT,
  job_title TEXT,
  location TEXT,
  status TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS resume_tailor_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  run_id INTEGER,
  target_company TEXT NOT NULL,
  job_title TEXT,
  client_name TEXT,
  summary TEXT,
  skills_ai TEXT,
  skills_cloud TEXT,
  skills_engineering TEXT,
  docx_path TEXT,
  pdf_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (run_id) REFERENCES service_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS resume_tailor_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  history_id INTEGER NOT NULL,
  field_name TEXT NOT NULL,
  field_value TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (history_id) REFERENCES resume_tailor_history(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS connection_states (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  service_name TEXT NOT NULL,
  state TEXT NOT NULL,
  last_checked_at TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(profile_id, service_name),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  service_name TEXT NOT NULL,
  credential_type TEXT NOT NULL,
  path TEXT NOT NULL,
  status TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(profile_id, service_name, credential_type),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS company_form_families (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_name TEXT NOT NULL,
  label TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  playbook_path TEXT,
  steps_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(company_name, fingerprint),
  UNIQUE(company_name, label)
);

CREATE TABLE IF NOT EXISTS application_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL,
  question_key TEXT NOT NULL,
  question_label TEXT NOT NULL,
  value TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'human',
  confidence REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(profile_id, question_key),
  FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS job_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL UNIQUE,
  title TEXT,
  company TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_link_picks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_url TEXT NOT NULL,
  profile_email TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(job_url, profile_email),
  FOREIGN KEY (job_url) REFERENCES job_links(url) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS job_link_fields (
  job_url TEXT PRIMARY KEY,
  questions_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (job_url) REFERENCES job_links(url) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS job_descriptions (
  job_url TEXT PRIMARY KEY,
  title TEXT,
  description TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (job_url) REFERENCES job_links(url) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS job_resume_preps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_url TEXT NOT NULL,
  job_title TEXT,
  company TEXT,
  customer_email TEXT NOT NULL,
  customer_name TEXT,
  resume_path TEXT NOT NULL,
  ats_before INTEGER,
  ats_after INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (job_url) REFERENCES job_links(url) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS company_apply_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL UNIQUE,
  company_name TEXT NOT NULL,
  job_id INTEGER,
  profile_id INTEGER,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  error_text TEXT,
  screenshot_path TEXT,
  playbook_path TEXT,
  playbook_text TEXT,
  family_label TEXT,
  job_title TEXT,
  job_url TEXT,
  current_step TEXT,
  questions_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_link_assessments (
  job_url        TEXT NOT NULL,
  profile_email  TEXT NOT NULL,
  relevance_score INTEGER NOT NULL DEFAULT 50,
  job_category   TEXT,
  resume_category TEXT,
  rejection_reason TEXT,
  rejected       INTEGER NOT NULL DEFAULT 0,
  background_mismatch INTEGER NOT NULL DEFAULT 0,
  mismatch_reason TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (job_url, profile_email),
  FOREIGN KEY (job_url) REFERENCES job_links(url) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS apply_runs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  job_url       TEXT    NOT NULL,
  job_title     TEXT,
  company       TEXT,
  email         TEXT    NOT NULL,
  name          TEXT,
  status        TEXT    NOT NULL DEFAULT 'opening',
  error         TEXT,
  session_id    TEXT    UNIQUE,
  batch_session TEXT,
  tab_index     INTEGER,
  fill_passes   INTEGER NOT NULL DEFAULT 0,
  leftover_fields TEXT,
  page_url      TEXT,
  page_attempts INTEGER NOT NULL DEFAULT 0,
  started_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE INDEX IF NOT EXISTS apply_runs_job ON apply_runs (job_url);
CREATE INDEX IF NOT EXISTS apply_runs_date ON apply_runs (started_at);

CREATE TABLE IF NOT EXISTS application_submission_proofs (
  run_id INTEGER PRIMARY KEY REFERENCES apply_runs(id) ON DELETE CASCADE,
  screenshot_path TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile_embeddings (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id  INTEGER NOT NULL,
  chunk_key    TEXT    NOT NULL,
  chunk_text   TEXT    NOT NULL,
  embedding    TEXT    NOT NULL,
  profile_hash TEXT    NOT NULL,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
  UNIQUE (customer_id, chunk_key)
);

CREATE TABLE IF NOT EXISTS customer_credentials (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id    INTEGER NOT NULL,
  company_domain TEXT    NOT NULL,
  login_email    TEXT    NOT NULL,
  password       TEXT    NOT NULL,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  last_used_at   TEXT,
  UNIQUE(customer_id, company_domain)
);

INSERT OR IGNORE INTO services (name, description) VALUES
  ('gmail_monitor', 'Monitor inbox and handle replies'),
  ('linkedin_outreach', 'Find recruiter posts and send outreach'),
  ('linkedin_apply', 'Apply to LinkedIn jobs'),
  ('dice_apply', 'Apply to Dice jobs'),
  ('handshake_apply', 'Apply to Handshake jobs'),
  ('companies_apply', 'Apply to company career sites'),
  ('resume_tailor', 'Generate tailored resumes'),
  ('profile_setup', 'Manage local profile setup');

