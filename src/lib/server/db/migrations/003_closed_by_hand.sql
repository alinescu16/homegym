-- 1 when the user ended the entry, 0 while it is open or when it ended by itself.
ALTER TABLE entries ADD COLUMN closed_by_hand INTEGER NOT NULL DEFAULT 0;
