-- One row per browser push subscription (a device can have more than one, e.g. Safari and the Home Screen app).
CREATE TABLE push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  device_id  TEXT NOT NULL,
  -- Stored for future payload encryption; the first version sends payload-less pushes.
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  timezone   TEXT NOT NULL,          -- IANA name, e.g. Asia/Tehran
  last_sent  TEXT,                   -- slot key of the last reminder sent, e.g. '2026-10-13 10'
  created_at TEXT NOT NULL
);

CREATE INDEX push_subscriptions_device ON push_subscriptions(device_id);
