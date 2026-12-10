-- The compass dial's six shortcuts, saved per account and role (owner, 2026-12-09: "Shortcuts
-- should follow your account"). One small row per account and role, replaced in place.
CREATE TABLE account_compass_dial (
 user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('dm','player')),
 body TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY (user_id, role)
);
