-- An ordinary home gym, for the first day. Every change after that is made in the app.
INSERT INTO equipment (id, owned, use) VALUES
  ('bar', 1, 'use'), ('zbar', 0, 'use'), ('landmine', 0, 'use'), ('vhandle', 0, 'use'),
  ('dumbbells', 1, 'use'), ('bench', 1, 'use'), ('trx', 0, 'use'),
  ('bands', 0, 'use'), ('clamps', 0, 'use'), ('roller', 0, 'use'), ('handles', 0, 'use'), ('rope', 0, 'use'),
  ('rack', 0, 'use'), ('step', 0, 'use'), ('pack', 0, 'use');
INSERT INTO bars (id, weight_g, max_per_end_g) VALUES
  ('olympic', 20000, NULL), ('z', NULL, NULL), ('dumbbell', NULL, NULL);
INSERT INTO plates (weight_g, count) VALUES
  (1250, 4), (2500, 4), (5000, 4), (10000, 4), (20000, 2);
