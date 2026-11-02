-- Create admin_users table and add assigned_admin_id to dyads
CREATE TABLE admin_users (
  user_id              INTEGER PRIMARY KEY AUTOINCREMENT,
  username             TEXT NOT NULL UNIQUE,
  display_name         TEXT NOT NULL,
  password_hash        TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
  created_at           TEXT NOT NULL
);

INSERT INTO admin_users (user_id, username, display_name, password_hash, must_change_password, created_at) VALUES
  (1, 'iman', 'Iman', 'salt_iman:/7qBT+I0txtWRtoWVeIvufCvvAYOu4WliT3JKN3jVrY=', 1, datetime('now')),
  (2, 'fatemeh', 'Fatemeh', 'salt_fatemeh:nVKDlDZSAHFPYQ6bntuRA8WXwUaaTTZBHYenmrL48JQ=', 1, datetime('now')),
  (3, 'mohammad', 'Mohammad', 'salt_mohammad:0cAWwbM+7qMtmwq8E8QpUxfd84xZ7nyI83Hco6mKhy0=', 1, datetime('now'));

ALTER TABLE dyads ADD COLUMN assigned_admin_id INTEGER REFERENCES admin_users(user_id) ON DELETE SET NULL;
