CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    content_type TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
);

ALTER TABLE attachments ADD COLUMN telegram_file_id TEXT;
ALTER TABLE attachments ADD COLUMN telegram_file_unique_id TEXT;
ALTER TABLE attachments ADD COLUMN file_size INTEGER;
ALTER TABLE attachments ADD COLUMN ticket_message_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_attachments_ticket_created
ON attachments(ticket_id, created_at, id);

CREATE INDEX IF NOT EXISTS idx_attachments_ticket_message
ON attachments(ticket_message_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_attachments_telegram_message_unique
ON attachments(ticket_message_id)
WHERE ticket_message_id IS NOT NULL;
