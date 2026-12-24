import type { Pool, PoolClient } from 'pg'

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS task_groups (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  color TEXT,
  default_task_kind TEXT,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS task_projects (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  group_id TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  exclude_from_unplanned INTEGER NOT NULL DEFAULT 0,
  default_task_kind TEXT,
  icon TEXT,
  color TEXT,
  archived_at BIGINT,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, group_id) REFERENCES task_groups(user_id, id) ON DELETE SET NULL
);

ALTER TABLE task_projects ADD COLUMN IF NOT EXISTS exclude_from_unplanned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_projects ADD COLUMN IF NOT EXISTS default_task_kind TEXT;
ALTER TABLE task_projects ADD COLUMN IF NOT EXISTS icon TEXT;
ALTER TABLE task_projects ADD COLUMN IF NOT EXISTS color TEXT;
ALTER TABLE task_groups ADD COLUMN IF NOT EXISTS default_task_kind TEXT;
ALTER TABLE task_groups ADD COLUMN IF NOT EXISTS icon TEXT;
ALTER TABLE task_groups ADD COLUMN IF NOT EXISTS color TEXT;

CREATE TABLE IF NOT EXISTS task_fields (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '[]',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS task_views (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  group_id TEXT,
  project_ids TEXT NOT NULL DEFAULT '[]',
  priorities TEXT NOT NULL DEFAULT '[]',
  due_range TEXT NOT NULL DEFAULT 'any',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, group_id) REFERENCES task_groups(user_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT,
  title TEXT NOT NULL,
  note TEXT,
  project_id TEXT,
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'open',
  start_at BIGINT,
  due_at BIGINT,
  remind_at BIGINT,
  remind_fired_at BIGINT,
  next_remind_at BIGINT,
  recurrence TEXT NOT NULL DEFAULT 'none',
  repeat_rule TEXT,
  recurrence_series_id TEXT,
  recurrence_index INTEGER NOT NULL DEFAULT 1,
  recurrence_anchor_at BIGINT,
  recurrence_generated_at BIGINT,
  reminders TEXT NOT NULL DEFAULT '[]',
  checklist TEXT NOT NULL DEFAULT '[]',
  source TEXT,
  custom_fields TEXT NOT NULL DEFAULT '{}',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  completed_at BIGINT,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, project_id) REFERENCES task_projects(user_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_user_next_remind ON tasks(user_id, status, next_remind_at) WHERE next_remind_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_due_reminders ON tasks(next_remind_at) WHERE status = 'open' AND next_remind_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_due_reminders_active ON tasks(next_remind_at) WHERE status IN ('open', 'in_progress', 'waiting') AND next_remind_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_user_series ON tasks(user_id, recurrence_series_id) WHERE recurrence_series_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_user_completed ON tasks(user_id, completed_at DESC) WHERE status = 'done';
CREATE INDEX IF NOT EXISTS idx_tasks_user_closed ON tasks(user_id, completed_at DESC) WHERE status IN ('done', 'abandoned', 'cancelled');
CREATE INDEX IF NOT EXISTS idx_tasks_recurrence_heads ON tasks(user_id) WHERE recurrence <> 'none' AND recurrence_generated_at IS NULL;

CREATE TABLE IF NOT EXISTS task_trash (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  deleted_at BIGINT NOT NULL,
  task_count INTEGER NOT NULL DEFAULT 0,
  payload TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE IF NOT EXISTS persistent_reminders (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  checklist_item_id TEXT,
  title TEXT NOT NULL,
  subtitle TEXT,
  priority TEXT NOT NULL DEFAULT 'medium',
  due_at BIGINT,
  reminder_at BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  interval_minutes INTEGER NOT NULL DEFAULT 5,
  next_notify_at BIGINT NOT NULL,
  last_notified_at BIGINT,
  notify_count INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  resolved_at BIGINT,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_pr_user_status_next ON persistent_reminders(user_id, status, next_notify_at);
CREATE INDEX IF NOT EXISTS idx_pr_due_notify ON persistent_reminders(next_notify_at) WHERE status IN ('pending', 'snoozed');
CREATE INDEX IF NOT EXISTS idx_pr_user_task ON persistent_reminders(user_id, task_id);

CREATE TABLE IF NOT EXISTS push_devices (
  user_id TEXT NOT NULL,
  token TEXT NOT NULL,
  platform TEXT NOT NULL,
  device_name TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, token)
);

CREATE TABLE IF NOT EXISTS device_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT,
  name TEXT,
  preferred_username TEXT,
  device_name TEXT,
  created_at BIGINT NOT NULL,
  last_used_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens(user_id);

CREATE TABLE IF NOT EXISTS auth_exchange_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT,
  name TEXT,
  preferred_username TEXT,
  expires_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_ui_settings (
  user_id TEXT PRIMARY KEY,
  settings_json TEXT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_onboarding (
  user_id TEXT PRIMARY KEY,
  seeded_at BIGINT NOT NULL
);

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS kind TEXT;
`

export async function initializeSchema(pool: Pool | PoolClient): Promise<void> {
  await pool.query(SCHEMA_SQL)
}
