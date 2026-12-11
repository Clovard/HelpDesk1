import { Hono } from "hono";
import type { AppEnv } from "../db/client";

const integration = new Hono<AppEnv>();

integration.use("*", async (context, next) => {
    const expectedToken = context.env.INTEGRATION_API_TOKEN;
    if (!expectedToken) {
        return context.json({ ok: false, error: "Integration API is not configured." }, 503);
    }

    const authorization = context.req.header("Authorization") ?? "";
    const suppliedToken = /^Bearer\s+(.+)$/i.exec(authorization)?.[1] ?? "";
    if (!constantTimeEqual(suppliedToken, expectedToken)) {
        return context.json({ ok: false, error: "Unauthorized." }, 401);
    }

    context.header("Cache-Control", "no-store");
    await next();
});

/**
 * Read-only operational snapshot for an external system to import.
 * Internal credentials and Telegram account identifiers are intentionally omitted.
 */
integration.get("/v1/snapshot", async (context) => {
    const db = context.env.DB;
    const [generated, tickets, ideas, comments, messages, events, attachments, ideaMessages, ideaEvents, ideaAttachments] = await Promise.all([
        db.prepare("SELECT CURRENT_TIMESTAMP AS generated_at").first<{ generated_at: string }>(),
        db.prepare(`
            SELECT id, public_id, date, time, employee, city, department, system, type,
                   problem, status, it_comment, support_level, assignee, scale,
                   initiator_acceptance, photo_count, file_count, created_at, updated_at, closed_at
            FROM tickets
            ORDER BY id
        `).all(),
        db.prepare(`
            SELECT id, public_id, date, time, employee, city, department, system,
                   idea, expected_result, priority, status, assignee, comment,
                   linked_ticket_id, photo_count, file_count, created_at, updated_at
            FROM ideas
            ORDER BY id
        `).all(),
        db.prepare(`
            SELECT id, ticket_id, author_name, body, created_at
            FROM comments
            ORDER BY id
        `).all(),
        db.prepare(`
            SELECT id, ticket_id, sender_type, sender_name, body, telegram_status, created_at
            FROM ticket_messages
            ORDER BY id
        `).all(),
        db.prepare(`
            SELECT id, ticket_id, event_type, old_value, new_value, author_name, created_at
            FROM ticket_events
            ORDER BY id
        `).all(),
        db.prepare(`
            SELECT id, ticket_id, file_name, content_type, created_at
            FROM attachments
            ORDER BY id
        `).all(),
        db.prepare(`
            SELECT id, idea_id, sender_type, sender_name, body, telegram_status, created_at
            FROM idea_messages
            ORDER BY id
        `).all(),
        db.prepare(`
            SELECT id, idea_id, event_type, old_value, new_value, author_name, created_at
            FROM idea_events
            ORDER BY id
        `).all(),
        db.prepare(`
            SELECT id, idea_id, idea_message_id, file_name, content_type, file_size, created_at
            FROM idea_attachments
            ORDER BY id
        `).all(),
    ]);

    return context.json({
        ok: true,
        generated_at: generated?.generated_at ?? null,
        tickets: tickets.results,
        ideas: ideas.results,
        comments: comments.results,
        ticket_messages: messages.results,
        ticket_events: events.results,
        attachments: attachments.results,
        idea_messages: ideaMessages.results,
        idea_events: ideaEvents.results,
        idea_attachments: ideaAttachments.results,
    });
});

function constantTimeEqual(left: string, right: string) {
    const maxLength = Math.max(left.length, right.length);
    let difference = left.length ^ right.length;
    for (let index = 0; index < maxLength; index += 1) {
        difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
    }
    return difference === 0;
}

export default integration;
