-- The site owner's link key (owner, 2026-12-19: "Build a key into Lootsplitter. This should only be
-- used for my account and not available for public use."). One row at most: the key's hash, never
-- the key. It lets the owner's own separate tool read the NPC list of campaigns the owner runs.
CREATE TABLE owner_link_key (
 id INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
 user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 key_hash TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 last_used_at INTEGER
);
