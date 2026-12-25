-- Idempotent seed for all 10 Dellivery pilot D2C brands
INSERT OR IGNORE INTO brand_configs (brand, tone, allowed_actions, languages, ops_contact, reminder_delay_minutes, updated_at) VALUES
  ('Wakefit', 'warm', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@wakefit-desk.dellivery.in / +91-124-400-0101', 30, '2026-12-22T00:00:00.000Z'),
  ('Plum', 'warm', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@plum-desk.dellivery.in / +91-124-400-0102', 30, '2026-12-22T00:00:00.000Z'),
  ('boAt', 'concise', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@boat-desk.dellivery.in / +91-124-400-0103', 20, '2026-12-22T00:00:00.000Z'),
  ('Sugar Cosmetics', 'warm', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@sugar-desk.dellivery.in / +91-124-400-0104', 30, '2026-12-22T00:00:00.000Z'),
  ('Mamaearth', 'warm', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@mamaearth-desk.dellivery.in / +91-124-400-0105', 30, '2026-12-22T00:00:00.000Z'),
  ('Bewakoof', 'concise', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@bewakoof-desk.dellivery.in / +91-124-400-0106', 25, '2026-12-22T00:00:00.000Z'),
  ('Lenskart Lite', 'formal', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@lenskart-desk.dellivery.in / +91-124-400-0107', 30, '2026-12-22T00:00:00.000Z'),
  ('Bombay Shaving Co', 'concise', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@bsc-desk.dellivery.in / +91-124-400-0108', 30, '2026-12-22T00:00:00.000Z'),
  ('Snitch', 'concise', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@snitch-desk.dellivery.in / +91-124-400-0109', 20, '2026-12-22T00:00:00.000Z'),
  ('The Souled Store', 'warm', '["reattempt","address_update","prepaid","rto"]', '["en","hinglish","hi","ta"]', 'support@tss-desk.dellivery.in / +91-124-400-0110', 25, '2026-12-22T00:00:00.000Z');

