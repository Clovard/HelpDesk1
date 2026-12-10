import { getMainKeyboard } from "../keyboards/main.keyboard";
import { sendTelegramMessage } from "../telegram-client";

type BotEnv = { DB: D1Database; BOT_TOKEN: string; SUPPORT_CHAT_ID?: string };

export async function handleIdeaChatMessage(env: BotEnv, message: {
    message_id: number;
    chat: { id: number; type?: string };
    from?: { id: number; first_name?: string; last_name?: string; username?: string };
    text?: string;
}) {
    const text = message.text?.trim();
    if (message.chat.type !== "private" || !message.from || !text) return false;
    const normalized = text.toLocaleLowerCase("ru");
    if (["📋 мои заявки", "мои заявки", "/start", "/ticket", "создать заявку", "🛠 создать заявку", "💡 предложить идею", "предложить идею"].includes(normalized)) return false;

    const active = await env.DB.prepare(`
        SELECT c.idea_id, i.public_id
        FROM bot_idea_chats c JOIN ideas i ON i.id = c.idea_id
        WHERE c.chat_id = ? AND i.telegram_user_id = ?
    `).bind(String(message.chat.id), String(message.from.id)).first<{ idea_id: number; public_id: string }>();
    if (!active) return false;

    if (["завершить переписку", "/stop", "/закрыть_чат"].includes(normalized)) {
        await env.DB.prepare("DELETE FROM bot_idea_chats WHERE chat_id = ?").bind(String(message.chat.id)).run();
        await sendTelegramMessage(env.BOT_TOKEN, message.chat.id, "Переписка по идее завершена. Чтобы написать снова, откройте идею и дождитесь ответа специалиста.", getMainKeyboard());
        return true;
    }

    if (text.length > 4000) {
        await sendTelegramMessage(env.BOT_TOKEN, message.chat.id, "Сообщение слишком длинное. Отправьте текст до 4000 символов.");
        return true;
    }

    const senderName = [message.from.first_name, message.from.last_name].filter(Boolean).join(" ").trim()
        || (message.from.username ? `@${message.from.username}` : "Сотрудник");
    await env.DB.prepare(`
        INSERT OR IGNORE INTO idea_messages (idea_id, sender_type, sender_telegram_id, telegram_message_id, sender_name, body)
        VALUES (?, 'employee', ?, ?, ?, ?)
    `).bind(active.idea_id, String(message.from.id), message.message_id, senderName, text.slice(0, 4000)).run();

    if (env.SUPPORT_CHAT_ID) {
        await sendTelegramMessage(env.BOT_TOKEN, env.SUPPORT_CHAT_ID,
            `Сообщение по идее ${active.public_id}\nСотрудник: ${senderName}\n\n${text.slice(0, 3000)}`);
    }
    await sendTelegramMessage(env.BOT_TOKEN, message.chat.id, `Ответ по идее ${active.public_id} передан специалисту.`);
    return true;
}
