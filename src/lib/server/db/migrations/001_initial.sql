CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;            -- value is JSON
CREATE TABLE equipment (id TEXT PRIMARY KEY, owned INTEGER NOT NULL, use TEXT NOT NULL DEFAULT 'use') STRICT; -- use | rare | never
CREATE TABLE bars (id TEXT PRIMARY KEY, weight_g INTEGER, max_per_end_g INTEGER) STRICT;  -- ids: olympic, z, dumbbell
CREATE TABLE plates (weight_g INTEGER PRIMARY KEY, count INTEGER NOT NULL) STRICT;
CREATE TABLE exercise_prefs (exercise_id TEXT PRIMARY KEY, hidden INTEGER, rest_s INTEGER) STRICT;  -- null = default
CREATE TABLE entries (
  id TEXT PRIMARY KEY, exercise_id TEXT NOT NULL, exercise_name TEXT NOT NULL, log_type TEXT NOT NULL, load TEXT NOT NULL,
  day TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER,
  plan_item_id TEXT, target_sets INTEGER, target_low INTEGER, target_high INTEGER, bar_counted INTEGER NOT NULL DEFAULT 1, feel TEXT, painful INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER) STRICT;           -- feel: easy | right | hard
CREATE TABLE sets (
  id TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES entries(id),
  started_at INTEGER, stopped_at INTEGER, duration_ms INTEGER,
  reps INTEGER, to_failure INTEGER NOT NULL DEFAULT 0, weight_g INTEGER, pace TEXT,        -- pace: easy | brisk
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER) STRICT;
CREATE TABLE plans (id TEXT PRIMARY KEY, day TEXT, name TEXT, minutes INTEGER, favourite INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER) STRICT;          -- favourites have day NULL and a name
CREATE UNIQUE INDEX plans_one_per_day ON plans(day) WHERE day IS NOT NULL AND deleted_at IS NULL;
CREATE TABLE plan_items (id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id), position INTEGER NOT NULL,
  exercise_id TEXT NOT NULL, sets INTEGER NOT NULL, target_low INTEGER NOT NULL, target_high INTEGER NOT NULL, weight_g INTEGER) STRICT;
CREATE TABLE advice (id TEXT PRIMARY KEY, kind TEXT NOT NULL, day TEXT NOT NULL, created_at INTEGER NOT NULL, finished_at INTEGER,
  status TEXT NOT NULL, source TEXT, minutes INTEGER, verdict TEXT, error TEXT) STRICT;  -- kind review|complete; status pending|ok|failed|cancelled; source claude|rules
CREATE TABLE advice_items (id TEXT PRIMARY KEY, advice_id TEXT NOT NULL REFERENCES advice(id), position INTEGER NOT NULL,
  action TEXT NOT NULL, exercise_id TEXT, with_exercise_id TEXT, sets INTEGER, target_low INTEGER, target_high INTEGER,
  weight_g INTEGER, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open') STRICT;          -- action add|remove|swap|move; status open|accepted|dismissed

CREATE INDEX entries_day ON entries(day);
CREATE INDEX entries_exercise ON entries(exercise_id, started_at);
CREATE INDEX sets_entry ON sets(entry_id);
CREATE INDEX plan_items_plan ON plan_items(plan_id);
