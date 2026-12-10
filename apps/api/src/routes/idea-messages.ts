import { Hono } from "hono";
import type { AppEnv } from "../db/client";
import { listIdeaMessages, sendSupportIdeaMessage } from "../services/idea-message.service";

const ideaMessages = new Hono<AppEnv>();

ideaMessages.get("/conversations", async (context) => {
    const result = await context.env.DB.prepare(`
        SELECT i.id, i.public_id, i.employee, i.employee_telegram_id, i.telegram_user_id,
            i.idea AS description, i.status,
            (SELECT m.id FROM idea_messages m WHERE m.idea_id = i.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message_id,
            COALESCE((SELECT m.body FROM idea_messages m WHERE m.idea_id = i.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1), '') AS last_message,
            (SELECT m.sender_type FROM idea_messages m WHERE m.idea_id = i.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_sender_type,
            COALESCE((SELECT m.created_at FROM idea_messages m WHERE m.idea_id = i.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1), i.created_at) AS last_message_at
        FROM ideas i
        WHERE i.telegram_user_id IS NOT NULL OR (i.employee_telegram_id IS NOT NULL AND i.employee_telegram_id <> '')
        ORDER BY last_message_at DESC, i.id DESC
    `).all();
    return context.json({ ok: true, conversations: result.results });
});

ideaMessages.get("/:id/messages", async (context) => {
    const ideaId = Number(context.req.param("id"));
    if (!Number.isInteger(ideaId) || ideaId < 1) return context.json({ ok: false, error: "Некорректный номер идеи." }, 400);
    const idea = await context.env.DB.prepare("SELECT id FROM ideas WHERE id = ?").bind(ideaId).first();
    if (!idea) return context.json({ ok: false, error: "Идея не найдена." }, 404);
    return context.json({ ok: true, messages: await listIdeaMessages(context.env, ideaId) });
});

ideaMessages.post("/:id/messages", async (context) => {
    const ideaId = Number(context.req.param("id"));
    if (!Number.isInteger(ideaId) || ideaId < 1) return context.json({ ok: false, error: "Некорректный номер идеи." }, 400);
    const body = await context.req.json<{ message?: string }>();
    if (typeof body.message !== "string") return context.json({ ok: false, error: "Введите текст сообщения." }, 400);
    const result = await sendSupportIdeaMessage(context.env, ideaId, body.message, context.get("staff").display_name);
    if (!result.ok) return context.json({ ok: false, error: result.error }, result.status as 400 | 404 | 409 | 500);
    return context.json({ ok: true, message: result.message, delivered: result.delivered }, result.delivered ? 201 : 202);
});

export default ideaMessages;
