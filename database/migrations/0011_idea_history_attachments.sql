CREATE TABLE IF NOT EXISTS idea_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    idea_id INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT,
    author_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS idea_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    idea_id INTEGER NOT NULL,
    idea_message_id INTEGER,
    file_name TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    content_type TEXT,
    telegram_file_id TEXT,
    telegram_file_unique_id TEXT,
    file_size INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE,
    FOREIGN KEY (idea_message_id) REFERENCES idea_messages(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_idea_events_idea_created
ON idea_events(idea_id, created_at, id);

CREATE INDEX IF NOT EXISTS idx_idea_attachments_idea_created
ON idea_attachments(idea_id, created_at, id);

CREATE INDEX IF NOT EXISTS idx_idea_attachments_message
ON idea_attachments(idea_message_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_idea_attachments_telegram_message_unique
ON idea_attachments(idea_message_id)
WHERE idea_message_id IS NOT NULL;

INSERT INTO idea_events (idea_id, event_type, author_name, created_at)
SELECT id, 'idea_created', employee, created_at FROM ideas;
