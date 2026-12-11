import { getMainKeyboard } from "../keyboards/main.keyboard";
import { getTelegramAttachment, sendTelegramMessage, type TelegramMessage, type TelegramUpdate } from "../telegram-client";
import { sendToSupportChat } from "../support-chat";

type BotEnv = { DB: D1Database; BOT_TOKEN: string; SUPPORT_CHAT_ID?: string };

type EmployeeIdea = { id: number; public_id: string; status: string; idea: string };

const ideaStatusLabels: Record<string, string> = {
    New: "Новая", "Under Review": "На рассмотрении", "In Progress": "В работе", Closed: "Закрыта",
};

async function listEmployeeIdeas(env: BotEnv, telegramUserId: string) {
    const result = await env.DB.prepare(`
        SELECT id, public_id, status, idea FROM ideas
        WHERE telegram_user_id = ? OR (telegram_user_id IS NULL AND (
            employee_telegram_id = ? OR employee_telegram_id = ? OR
            employee_telegram_id LIKE ? OR employee_telegram_id LIKE ?
        ))
        ORDER BY created_at DESC LIMIT 10
    `).bind(telegramUserId, `ID: ${telegramUserId}`, `Идентификатор: ${telegramUserId}`,
        `%ID: ${telegramUserId})%`, `%идентификатор: ${telegramUserId})%`).all<EmployeeIdea>();
    return result.results;
}

export async function handleMyIdeas(env: BotEnv, chatId: number, telegramUserId: string) {
    const ideas = await listEmployeeIdeas(env, telegramUserId);
    if (!ideas.length) {
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "У вас пока нет идей, отправленных через этот Telegram-аккаунт.", getMainKeyboard());
        return;
    }
    const keyboard = ideas.map((idea) => [{
        text: `${idea.public_id} · ${ideaStatusLabels[idea.status] || idea.status}`,
        callback_data: `idea_chat:${idea.id}`,
    }]);
    await sendTelegramMessage(env.BOT_TOKEN, chatId,
        `Ваши идеи · ${ideas.length}${ideas.length === 10 ? " последних" : ""}\n\n${ideas.map((idea) => `${idea.public_id} · ${ideaStatusLabels[idea.status] || idea.status}\n${idea.idea.slice(0, 100)}`).join("\n\n")}\n\nВыберите идею, чтобы открыть переписку.`,
        { inline_keyboard: keyboard });
}

export async function handleIdeaChatCallback(env: BotEnv, callback: NonNullable<TelegramUpdate["callback_query"]>) {
    const chatId = callback.message?.chat.id;
    const data = callback.data ?? "";
    if (chatId === undefined || !callback.message || callback.message.chat.type !== "private") return false;
    if (data === "idea_list") {
        await env.DB.prepare("DELETE FROM bot_idea_chats WHERE chat_id = ?").bind(String(chatId)).run();
        await handleMyIdeas(env, chatId, String(callback.from.id));
        return true;
    }
    if (data === "idea_end") {
        await env.DB.prepare("DELETE FROM bot_idea_chats WHERE chat_id = ?").bind(String(chatId)).run();
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "Переписка завершена. Чтобы вернуться к ней, откройте «Мои идеи».", getMainKeyboard());
        return true;
    }
    if (!/^idea_chat:\d+$/.test(data)) return false;
    const ideaId = Number(data.split(":")[1]);
    const userId = String(callback.from.id);
    const idea = await env.DB.prepare(`
        SELECT id, public_id FROM ideas WHERE id = ? AND (
            telegram_user_id = ? OR (telegram_user_id IS NULL AND (
                employee_telegram_id = ? OR employee_telegram_id = ? OR
                employee_telegram_id LIKE ? OR employee_telegram_id LIKE ?
            ))
        )
    `).bind(ideaId, userId, `ID: ${userId}`, `Идентификатор: ${userId}`,
        `%ID: ${userId})%`, `%идентификатор: ${userId})%`).first<{ id: number; public_id: string }>();
    if (!idea) {
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "Не нашёл эту идею среди отправленных вами. Откройте «Мои идеи» ещё раз.");
        return true;
    }
    await env.DB.prepare("DELETE FROM bot_sessions WHERE chat_id = ?").bind(String(chatId)).run();
    await env.DB.prepare("DELETE FROM bot_ticket_chats WHERE chat_id = ?").bind(String(chatId)).run();
    await env.DB.prepare(`INSERT INTO bot_idea_chats (chat_id, idea_id, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(chat_id) DO UPDATE SET idea_id = excluded.idea_id, updated_at = CURRENT_TIMESTAMP`)
        .bind(String(chatId), idea.id).run();
    await sendTelegramMessage(env.BOT_TOKEN, chatId,
        `Переписка по идее ${idea.public_id} открыта. Напишите сообщение или отправьте скриншот — он появится в HelpDesk.`,
        { inline_keyboard: [[
            { text: "← К списку идей", callback_data: "idea_list" },
            { text: "Завершить переписку", callback_data: "idea_end" },
        ]] });
    return true;
}

export async function handleIdeaChatMessage(env: BotEnv, message: TelegramMessage) {
    const text = message.text?.trim() ?? "";
    const attachment = getTelegramAttachment(message);
    if (message.chat.type !== "private" || !message.from || (!text && !attachment)) return false;
    const normalized = text.toLocaleLowerCase("ru");
    if (["📋 мои заявки", "мои заявки", "💡 мои идеи", "мои идеи", "/start", "/ticket", "создать заявку", "🛠 создать заявку", "💡 предложить идею", "предложить идею"].includes(normalized)) return false;

    const active = await env.DB.prepare(`
        SELECT c.idea_id, i.public_id
        FROM bot_idea_chats c JOIN ideas i ON i.id = c.idea_id
        WHERE c.chat_id = ? AND (
            i.telegram_user_id = ? OR (i.telegram_user_id IS NULL AND (
                i.employee_telegram_id = ? OR i.employee_telegram_id = ? OR
                i.employee_telegram_id LIKE ? OR i.employee_telegram_id LIKE ?
            ))
        )
    `).bind(String(message.chat.id), String(message.from.id), `ID: ${message.from.id}`, `Идентификатор: ${message.from.id}`,
        `%ID: ${message.from.id})%`, `%идентификатор: ${message.from.id})%`).first<{ idea_id: number; public_id: string }>();
    if (!active) return false;

    if (["завершить переписку", "/stop", "/закрыть_чат"].includes(normalized)) {
        await env.DB.prepare("DELETE FROM bot_idea_chats WHERE chat_id = ?").bind(String(message.chat.id)).run();
        await sendTelegramMessage(env.BOT_TOKEN, message.chat.id, "Переписка по идее завершена. Чтобы написать снова, откройте идею и дождитесь ответа специалиста.", getMainKeyboard());
        return true;
    }

    const supportedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
    if (attachment?.fileSize && attachment.fileSize > 20 * 1024 * 1024) {
        await sendTelegramMessage(env.BOT_TOKEN, message.chat.id, "Файл больше 20 МБ. Пришлите изображение или PDF меньшего размера.");
        return true;
    }
    if (attachment && !supportedTypes.includes(attachment.contentType)) {
        await sendTelegramMessage(env.BOT_TOKEN, message.chat.id, "В переписке принимаются JPG, PNG, WebP, GIF и PDF.");
        return true;
    }
    if (!attachment && text.length > 4000) {
        await sendTelegramMessage(env.BOT_TOKEN, message.chat.id, "Сообщение слишком длинное. Отправьте текст до 4000 символов.");
        return true;
    }

    const senderName = [message.from.first_name, message.from.last_name].filter(Boolean).join(" ").trim()
        || (message.from.username ? `@${message.from.username}` : "Сотрудник");
    const body = attachment
        ? [`📎 ${attachment.fileName}`, message.caption?.trim()].filter(Boolean).join("\n")
        : text.slice(0, 4000);
    await env.DB.prepare(`
        INSERT OR IGNORE INTO idea_messages (idea_id, sender_type, sender_telegram_id, telegram_message_id, sender_name, body)
        VALUES (?, 'employee', ?, ?, ?, ?)
    `).bind(active.idea_id, String(message.from.id), message.message_id, senderName, body).run();

    if (attachment) {
        const savedMessage = await env.DB.prepare(`SELECT id FROM idea_messages WHERE sender_telegram_id = ? AND telegram_message_id = ?`)
            .bind(String(message.from.id), message.message_id).first<{ id: number }>();
        if (savedMessage) {
            await env.DB.prepare(`INSERT OR IGNORE INTO idea_attachments (
                idea_id, idea_message_id, file_name, storage_key, content_type,
                telegram_file_id, telegram_file_unique_id, file_size
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(
                active.idea_id, savedMessage.id, attachment.fileName.slice(0, 255), `telegram:${attachment.fileId}`,
                attachment.contentType, attachment.fileId, attachment.fileUniqueId ?? null, attachment.fileSize ?? null,
            ).run();
            await env.DB.prepare(`UPDATE ideas SET
                photo_count = (SELECT COUNT(*) FROM idea_attachments WHERE idea_id = ? AND content_type LIKE 'image/%'),
                file_count = (SELECT COUNT(*) FROM idea_attachments WHERE idea_id = ? AND content_type NOT LIKE 'image/%')
                WHERE id = ?`).bind(active.idea_id, active.idea_id, active.idea_id).run();
        }
        await sendToSupportChat(env.BOT_TOKEN, env.SUPPORT_CHAT_ID, active.public_id,
            `Вложение к идее ${active.public_id}\nСотрудник: ${senderName}${message.caption?.trim() ? `\n${message.caption.trim()}` : ""}`,
            [attachment]);
    } else if (env.SUPPORT_CHAT_ID) {
        await sendTelegramMessage(env.BOT_TOKEN, env.SUPPORT_CHAT_ID,
            `Сообщение по идее ${active.public_id}\nСотрудник: ${senderName}\n\n${text.slice(0, 3000)}`);
    }
    await sendTelegramMessage(env.BOT_TOKEN, message.chat.id, `Ответ по идее ${active.public_id} передан специалисту.`);
    return true;
}
