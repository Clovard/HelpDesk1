import { HelpdeskApiClient } from "../api-client";
import { getChoiceKeyboard, getConfirmKeyboard, getMainKeyboard, MAIN_ACTIONS } from "../keyboards/main.keyboard";
import { getTelegramAttachment, sendTelegramMessage, type TelegramAttachment, type TelegramMessage } from "../telegram-client";
import { sendToSupportChat } from "../support-chat";
import { startTicketChat } from "../handlers/my-tickets.handler";

type BotEnv = { DB: D1Database; API_URL: string; BOT_TOKEN: string; BOT_API_TOKEN?: string; SUPPORT_CHAT_ID?: string };
type TicketSessionState = "city" | "department" | "system" | "type" | "problem" | "attachments" | "confirmation";
type TicketSessionData = { flow?: "ticket" | "idea"; employee?: string; telegramId?: string; telegramUserId?: string; city?: string; department?: string; system?: string; type?: string; problem?: string; attachments?: TelegramAttachment[] };
type TicketSession = { state: TicketSessionState; data: TicketSessionData };

const cities = ["Новосибирск", "Красноярск", "Томск", "Кемерово", "Барнаул"];
const departments = ["Офис", "Склад", "Логистика", "Закупки", "Другое"];
const types = ["Не работает", "Ошибка", "Доступ", "Настройка", "Оборудование", "Другое"];

async function getSession(env: BotEnv, chatId: number): Promise<TicketSession | null> {
    const row = await env.DB.prepare("SELECT state, payload FROM bot_sessions WHERE chat_id = ?")
        .bind(String(chatId)).first<{ state: string; payload: string }>();
    if (!row) return null;
    const data = JSON.parse(row.payload) as TicketSessionData & { idea?: unknown; expectedResult?: unknown; priority?: unknown; scale?: unknown; attachments?: unknown };
    // Both forms share the same session table and several early states. Identify an idea before
    // this handler can consume its answers as ticket fields.
    if (data.flow === "idea" || "idea" in data || "priority" in data
        || (!data.flow && !data.telegramId && !data.telegramUserId)) return null;
    if ("scale" in data) {
        await deleteSession(env, chatId);
        return null;
    }
    let changed = false;
    if (!Array.isArray(data.attachments)) {
        data.attachments = [];
        changed = true;
    }
    if (!data.flow) {
        data.flow = "ticket";
        changed = true;
    }
    const state: TicketSessionState = row.state === "attachments" || row.state === "confirmation"
        ? row.state
        : row.state as TicketSessionState;
    const session = { state, data };
    if (changed) await saveSession(env, chatId, session);
    return session;
}

async function saveSession(env: BotEnv, chatId: number, session: TicketSession) {
    await env.DB.prepare(`INSERT INTO bot_sessions (chat_id, state, payload, updated_at)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(chat_id) DO UPDATE SET state=excluded.state, payload=excluded.payload, updated_at=CURRENT_TIMESTAMP`)
        .bind(String(chatId), session.state, JSON.stringify(session.data)).run();
}

async function deleteSession(env: BotEnv, chatId: number) {
    await env.DB.prepare("DELETE FROM bot_sessions WHERE chat_id = ?").bind(String(chatId)).run();
}

function promptFor(state: TicketSessionState) {
    const prompts: Record<TicketSessionState, string> = {
        city: "Выберите ваш город:",
        department: "Выберите подразделение:",
        system: "В какой программе или системе возникла проблема? Например: 1С, почта, принтер.",
        type: "Выберите тип проблемы:",
        problem: "Опишите, что случилось и что именно не работает.",
        attachments: "Пришлите скриншоты или файлы к заявке. Когда закончите, нажмите «Готово»; если вложений нет — «Пропустить».",
        confirmation: "Проверьте заявку и подтвердите создание:",
    };
    return prompts[state];
}

function keyboardFor(state: TicketSessionState) {
    if (state === "city") return getChoiceKeyboard(cities);
    if (state === "department") return getChoiceKeyboard(departments);
    if (state === "type") return getChoiceKeyboard(types);
    if (state === "attachments") return getChoiceKeyboard(["Готово", "Пропустить"]);
    if (state === "confirmation") return getConfirmKeyboard();
    return undefined;
}

function preview(data: TicketSessionData) {
    return ["Проверьте заявку:", "", `Сотрудник: ${data.employee || "Пользователь Telegram"}`, `Telegram: ${data.telegramId || "не указан"}`, `Город: ${data.city}`,
        `Подразделение: ${data.department}`, `Система: ${data.system}`, `Тип: ${data.type}`,
        `Проблема: ${data.problem}`,
        `Вложения: ${data.attachments?.length ? data.attachments.map((file) => file.fileName).join(", ") : "нет"}`,
        "", "Создать заявку?"].join("\n");
}

export async function handleCreateTicketFlow(env: BotEnv, message: TelegramMessage) {
    const chatId = message.chat.id;
    const text = message.text?.trim();

    let session = await getSession(env, chatId);
    if (text && [MAIN_ACTIONS.createTicket, "Создать заявку", "🛠 создать заявку", "Create Ticket", "/ticket"].includes(text)) {
        const from = message.from;
        const employee = [from?.first_name, from?.last_name].filter(Boolean).join(" ").trim()
            || (from?.username ? `@${from.username}` : "Пользователь Telegram");
        session = {
            state: "city",
            data: {
                flow: "ticket",
                employee,
                telegramId: from?.username ? `@${from.username} (идентификатор: ${from.id})` : `Идентификатор: ${from?.id ?? chatId}`,
                telegramUserId: from?.id === undefined ? undefined : String(from.id),
            },
        };
        await saveSession(env, chatId, session);
        await sendTelegramMessage(env.BOT_TOKEN, chatId, promptFor(session.state), keyboardFor(session.state));
        return true;
    }
    if (!session) return false;

    const normalized = text?.toLocaleLowerCase("ru") || "";
    if (text && ["отмена", "✖ отмена", "/cancel"].includes(normalized)) {
        await deleteSession(env, chatId);
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "Создание заявки отменено.");
        return true;
    }
    const attachment = getTelegramAttachment(message);
    if (attachment) {
        if (!session) return false;
        const supportedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
        if (attachment.fileSize && attachment.fileSize > 20 * 1024 * 1024) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "Файл больше 20 МБ. Пришлите изображение или PDF меньшего размера.");
            return true;
        }
        if (!supportedTypes.includes(attachment.contentType)) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "Пока принимаются изображения JPG, PNG, WebP, GIF и PDF.");
            return true;
        }
        const attachments = session.data.attachments ?? [];
        if (attachments.length >= 5) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "К одной заявке можно приложить не больше пяти файлов.");
            return true;
        }
        if (!attachments.some((item) => item.fileUniqueId && item.fileUniqueId === attachment.fileUniqueId)) {
            attachments.push(attachment);
            session.data.attachments = attachments;
            await saveSession(env, chatId, session);
        }
        const reply = session.state === "attachments"
            ? `Файл добавлен (${attachments.length}/5). Можно отправить ещё или нажать «Готово».`
            : `Файл сохранён (${attachments.length}/5). Продолжайте заполнять заявку; после описания можно будет приложить ещё.`;
        await sendTelegramMessage(env.BOT_TOKEN, chatId, reply, session.state === "attachments" ? keyboardFor("attachments") : undefined);
        return true;
    }
    if (!text) return false;
    if (session.state === "attachments") {
        if (!["готово", "пропустить", "без скрина", "дальше"].includes(normalized)) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "Пришлите файл или нажмите «Готово» / «Пропустить».", keyboardFor("attachments"));
            return true;
        }
        session.state = "confirmation";
        await saveSession(env, chatId, session);
        await sendTelegramMessage(env.BOT_TOKEN, chatId, preview(session.data), keyboardFor("confirmation"));
        return true;
    }
    if (session.state === "confirmation") {
        if (!["✅ да, создать", "да", "создать"].includes(normalized)) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "Нажмите «✅ Да, создать» или «✖ Отмена».", getConfirmKeyboard());
            return true;
        }
        const result = await new HelpdeskApiClient({ apiUrl: env.API_URL, apiToken: env.BOT_API_TOKEN || env.BOT_TOKEN }).createTicket({
            employee: session.data.employee!, city: session.data.city, department: session.data.department,
            system: session.data.system, type: session.data.type, problem: session.data.problem!,
            employeeTelegramId: session.data.telegramId,
            telegramUserId: session.data.telegramUserId,
        }) as { ok: boolean; publicId?: string; ticket?: { id?: number; public_id?: string }; error?: string };
        if (!result.ok) {
            await deleteSession(env, chatId);
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "Не удалось создать заявку. Попробуйте ещё раз позже.", getMainKeyboard());
            return true;
        }
        let attachmentSaveFailed = false;
        const ticketId = result.ticket?.id;
        if (ticketId && session.data.attachments?.length) {
            try {
                for (const file of session.data.attachments) {
                    await env.DB.prepare(`INSERT INTO attachments (
                        ticket_id, file_name, storage_key, content_type, telegram_file_id, telegram_file_unique_id, file_size
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(
                        ticketId,
                        file.fileName.slice(0, 255),
                        `telegram:${file.fileId}`,
                        file.contentType,
                        file.fileId,
                        file.fileUniqueId ?? null,
                        file.fileSize ?? null,
                    ).run();
                }
                await env.DB.prepare(`UPDATE tickets SET
                    photo_count = (SELECT COUNT(*) FROM attachments WHERE ticket_id = ? AND content_type LIKE 'image/%'),
                    file_count = (SELECT COUNT(*) FROM attachments WHERE ticket_id = ? AND content_type NOT LIKE 'image/%')
                    WHERE id = ?`).bind(ticketId, ticketId, ticketId).run();
            } catch (error) {
                attachmentSaveFailed = true;
                console.error("Ticket attachments could not be saved", { ticketId, error: error instanceof Error ? error.message : "unknown error" });
            }
        }
        await deleteSession(env, chatId);
        const publicId = result.publicId || result.ticket?.public_id || "создана";
        const summary = [
            `Новая заявка ${publicId}`,
            `Сотрудник: ${session.data.employee}`,
            `Telegram: ${session.data.telegramId || "не указан"}`,
            `Город: ${session.data.city}`,
            `Подразделение: ${session.data.department}`,
            `Система: ${session.data.system}`,
            `Тип: ${session.data.type}`,
            `Проблема: ${session.data.problem}`,
            "Уровень: L1",
            "Ответственный: Андрей",
        ].join("\n");
        const supportDelivery = await sendToSupportChat(env.BOT_TOKEN, env.SUPPORT_CHAT_ID, publicId, summary, session.data.attachments ?? []);
        let deliveryNote = "";
        if (!supportDelivery.configured) deliveryNote = "\nУведомление в рабочую группу не отправлено: не задан её идентификатор.";
        else if (!supportDelivery.summarySent) deliveryNote = "\nНе удалось отправить копию в рабочую группу. Проверьте её идентификатор и права бота.";
        if (attachmentSaveFailed) deliveryNote += "\nЗаявка создана, но файлы не привязались к ней в HelpDesk. Сообщите специалисту.";
        await sendTelegramMessage(env.BOT_TOKEN, chatId, `✅ Заявка создана!\nНомер: ${publicId}${deliveryNote}`, getMainKeyboard());
        if (result.ticket?.id) await startTicketChat(env, chatId, result.ticket.id);
        return true;
    }

    const order: TicketSessionState[] = ["city", "department", "system", "type", "problem", "attachments", "confirmation"];
    const currentIndex = order.indexOf(session.state);
    if (currentIndex < 0) { await deleteSession(env, chatId); return false; }
    if (session.state === "city" && !cities.includes(text)) {
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "Выберите город кнопкой ниже.", getChoiceKeyboard(cities)); return true;
    }
    if (session.state === "department" && !departments.includes(text)) {
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "Выберите подразделение кнопкой ниже.", getChoiceKeyboard(departments)); return true;
    }
    if (session.state === "type" && !types.includes(text)) {
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "Выберите тип проблемы кнопкой ниже.", getChoiceKeyboard(types)); return true;
    }
    if (session.state !== "confirmation") session.data[session.state] = text;
    session.state = order[currentIndex + 1];
    await saveSession(env, chatId, session);
    await sendTelegramMessage(env.BOT_TOKEN, chatId,
        session.state === "confirmation" ? preview(session.data) : promptFor(session.state),
        keyboardFor(session.state));
    return true;
}
