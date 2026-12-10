ALTER TABLE ideas ADD COLUMN telegram_user_id TEXT;

CREATE TABLE IF NOT EXISTS idea_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    idea_id INTEGER NOT NULL,
    sender_type TEXT NOT NULL CHECK (sender_type IN ('employee', 'support')),
    sender_telegram_id TEXT,
    telegram_message_id INTEGER,
    sender_name TEXT NOT NULL,
    body TEXT NOT NULL,
    telegram_status TEXT NOT NULL DEFAULT 'not_required',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bot_idea_chats (
    chat_id TEXT PRIMARY KEY,
    idea_id INTEGER NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_idea_messages_idea_created
ON idea_messages(idea_id, created_at, id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_idea_messages_telegram_update
ON idea_messages(sender_telegram_id, telegram_message_id);
