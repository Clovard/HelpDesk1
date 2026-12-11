PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
id INTEGER PRIMARY KEY AUTOINCREMENT,
telegram_id TEXT UNIQUE,
name TEXT NOT NULL,
role TEXT NOT NULL DEFAULT 'Employee',
city TEXT,
department TEXT,
created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tickets (
id INTEGER PRIMARY KEY AUTOINCREMENT,

public_id TEXT NOT NULL UNIQUE,

date TEXT NOT NULL,
time TEXT NOT NULL,

employee TEXT NOT NULL,
city TEXT,
department TEXT,
system TEXT,
type TEXT,

problem TEXT NOT NULL,
expected_result TEXT,

status TEXT NOT NULL DEFAULT 'New',
it_comment TEXT,

support_level TEXT,
assignee TEXT,
scale TEXT,

employee_telegram_id TEXT,
telegram_user_id TEXT,
initiator_acceptance TEXT CHECK (initiator_acceptance IS NULL OR initiator_acceptance IN ('pending', 'accepted', 'rejected')),
closure_confirmation_token TEXT,
photo_count INTEGER NOT NULL DEFAULT 0,
file_count INTEGER NOT NULL DEFAULT 0,

created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
closed_at TEXT
);

CREATE TABLE IF NOT EXISTS ideas (
id INTEGER PRIMARY KEY AUTOINCREMENT,

public_id TEXT NOT NULL UNIQUE,

date TEXT NOT NULL,
time TEXT NOT NULL,

employee TEXT NOT NULL,
city TEXT,
department TEXT,
system TEXT,

idea TEXT NOT NULL,
expected_result TEXT,

priority TEXT NOT NULL DEFAULT 'Medium',
status TEXT NOT NULL DEFAULT 'New',

assignee TEXT,
comment TEXT,
linked_ticket_id INTEGER,

employee_telegram_id TEXT,
telegram_user_id TEXT,
photo_count INTEGER NOT NULL DEFAULT 0,
file_count INTEGER NOT NULL DEFAULT 0,

created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

FOREIGN KEY (linked_ticket_id)
REFERENCES tickets(id)
ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS comments (
id INTEGER PRIMARY KEY AUTOINCREMENT,

ticket_id INTEGER NOT NULL,
author_name TEXT NOT NULL,
body TEXT NOT NULL,

created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

FOREIGN KEY (ticket_id)
REFERENCES tickets(id)
ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ticket_messages (
id INTEGER PRIMARY KEY AUTOINCREMENT,
ticket_id INTEGER NOT NULL,
sender_type TEXT NOT NULL CHECK (sender_type IN ('employee', 'support')),
sender_telegram_id TEXT,
telegram_message_id INTEGER,
sender_name TEXT NOT NULL,
body TEXT NOT NULL,
telegram_status TEXT NOT NULL DEFAULT 'not_required',
created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bot_ticket_chats (
chat_id TEXT PRIMARY KEY,
ticket_id INTEGER NOT NULL,
updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
);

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

CREATE INDEX IF NOT EXISTS idx_idea_messages_idea_created
ON idea_messages(idea_id, created_at, id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_idea_messages_telegram_update
ON idea_messages(sender_telegram_id, telegram_message_id);

CREATE INDEX IF NOT EXISTS idx_idea_events_idea_created
ON idea_events(idea_id, created_at, id);

CREATE INDEX IF NOT EXISTS idx_idea_attachments_idea_created
ON idea_attachments(idea_id, created_at, id);

CREATE INDEX IF NOT EXISTS idx_idea_attachments_message
ON idea_attachments(idea_message_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_idea_attachments_telegram_message_unique
ON idea_attachments(idea_message_id)
WHERE idea_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ticket_events (
id INTEGER PRIMARY KEY AUTOINCREMENT,

ticket_id INTEGER NOT NULL,
event_type TEXT NOT NULL,
old_value TEXT,
new_value TEXT,
author_name TEXT NOT NULL,

created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

FOREIGN KEY (ticket_id)
REFERENCES tickets(id)
ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS attachments (
id INTEGER PRIMARY KEY AUTOINCREMENT,

ticket_id INTEGER NOT NULL,
file_name TEXT NOT NULL,
storage_key TEXT NOT NULL,
content_type TEXT,
telegram_file_id TEXT,
telegram_file_unique_id TEXT,
file_size INTEGER,
ticket_message_id INTEGER,

created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

FOREIGN KEY (ticket_id)
REFERENCES tickets(id)
ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_attachments_ticket_created
ON attachments(ticket_id, created_at, id);

CREATE INDEX IF NOT EXISTS idx_attachments_ticket_message
ON attachments(ticket_message_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_attachments_telegram_message_unique
ON attachments(ticket_message_id)
WHERE ticket_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_status
ON tickets(status);

CREATE INDEX IF NOT EXISTS idx_tickets_assignee
ON tickets(assignee);

CREATE INDEX IF NOT EXISTS idx_tickets_employee
ON tickets(employee);

CREATE INDEX IF NOT EXISTS idx_tickets_created_at
ON tickets(created_at);

CREATE INDEX IF NOT EXISTS idx_ideas_status
ON ideas(status);

CREATE INDEX IF NOT EXISTS idx_comments_ticket_id
ON comments(ticket_id);

CREATE INDEX IF NOT EXISTS idx_tickets_telegram_user
ON tickets(telegram_user_id);

CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket_created
ON ticket_messages(ticket_id, created_at, id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ticket_messages_telegram_update
ON ticket_messages(sender_telegram_id, telegram_message_id)
WHERE telegram_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ticket_events_ticket_id
ON ticket_events(ticket_id);
