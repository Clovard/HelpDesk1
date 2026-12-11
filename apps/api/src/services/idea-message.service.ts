import type { Env } from "../db/client";

export type IdeaMessage = {
    id: number;
    idea_id: number;
    sender_type: "employee" | "support";
    sender_telegram_id: string | null;
    sender_name: string;
    body: string;
    telegram_status: string;
    created_at: string;
};

export async function listIdeaMessages(env: Env, ideaId: number) {
    const result = await env.DB.prepare(`
        SELECT id, idea_id, sender_type, sender_telegram_id, sender_name, body, telegram_status, created_at
        FROM idea_messages WHERE idea_id = ? ORDER BY created_at, id
    `).bind(ideaId).all<IdeaMessage>();
    return result.results;
}

export async function sendSupportIdeaMessage(env: Env, ideaId: number, body: string, senderName: string) {
    const idea = await env.DB.prepare(`
        SELECT id, public_id, employee, employee_telegram_id, telegram_user_id
        FROM ideas WHERE id = ?
    `).bind(ideaId).first<{
        id: number; public_id: string; employee: string;
        employee_telegram_id: string | null; telegram_user_id: string | null;
    }>();
    if (!idea) return { ok: false as const, status: 404, error: "Идея не найдена." };

    const telegramId = idea.telegram_user_id
        ?? /(?:ID|идентификатор)\s*:\s*(\d+)/i.exec(idea.employee_telegram_id ?? "")?.[1]
        ?? null;
    if (!telegramId) return { ok: false as const, status: 409, error: "Для этой идеи не сохранён Telegram ID автора." };

    const message = body.trim();
    if (!message || message.length > 4000) return { ok: false as const, status: 400, error: "Сообщение должно содержать от 1 до 4000 символов." };

    const insert = await env.DB.prepare(`
        INSERT INTO idea_messages (idea_id, sender_type, sender_name, body, telegram_status)
        VALUES (?, 'support', ?, ?, ?)
    `).bind(ideaId, senderName, message, env.BOT_TOKEN ? "pending" : "not_configured").run();

    let delivered = false;
    if (env.BOT_TOKEN) {
        try {
            const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    chat_id: telegramId,
                    text: `Сообщение по идее ${idea.public_id}\n\n${message}\n\nОтветьте на это сообщение — ответ появится в HelpDesk.`,
                }),
            });
            const result = await response.json() as { ok?: boolean; description?: string };
            delivered = response.ok && result.ok === true;
            if (!delivered) console.error("Telegram idea message delivery failed", { ideaId, description: result.description });
        } catch (error) {
            console.error("Telegram idea message delivery failed", { ideaId, error: error instanceof Error ? error.message : "unknown error" });
        }
    }

    if (delivered) {
        await env.DB.prepare("DELETE FROM bot_sessions WHERE chat_id = ?").bind(telegramId).run();
        await env.DB.prepare("DELETE FROM bot_ticket_chats WHERE chat_id = ?").bind(telegramId).run();
        await env.DB.prepare(`INSERT INTO bot_idea_chats (chat_id, idea_id, updated_at)
            VALUES (?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(chat_id) DO UPDATE SET idea_id = excluded.idea_id, updated_at = CURRENT_TIMESTAMP`)
            .bind(telegramId, ideaId).run();
    }

    const telegramStatus = delivered ? "sent" : env.BOT_TOKEN ? "failed" : "not_configured";
    await env.DB.prepare("UPDATE idea_messages SET telegram_status = ? WHERE id = ?")
        .bind(telegramStatus, insert.meta.last_row_id).run();
    const saved = await env.DB.prepare(`
        SELECT id, idea_id, sender_type, sender_telegram_id, sender_name, body, telegram_status, created_at
        FROM idea_messages WHERE id = ?
    `).bind(insert.meta.last_row_id).first<IdeaMessage>();
    if (!saved) return { ok: false as const, status: 500, error: "Сообщение не удалось сохранить." };
    return { ok: true as const, message: saved, delivered };
}
