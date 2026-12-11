import { HelpdeskApiClient } from "../api-client";
import { getChoiceKeyboard, getConfirmKeyboard, getMainKeyboard } from "../keyboards/main.keyboard";
import { getTelegramAttachment, sendTelegramMessage, type TelegramAttachment, type TelegramMessage } from "../telegram-client";
import { sendToSupportChat } from "../support-chat";

type BotEnv = { DB: D1Database; API_URL: string; BOT_TOKEN: string; BOT_API_TOKEN?: string; SUPPORT_CHAT_ID?: string };
type IdeaSessionState = "city" | "department" | "system" | "idea" | "expectedResult" | "priority" | "attachments" | "confirmation";
type IdeaSessionData = {
    flow?: "ticket" | "idea";
    employee?: string;
    employeeTelegramId?: string;
    telegramUserId?: string;
    city?: string;
    department?: string;
    system?: string;
    idea?: string;
    expectedResult?: string;
    priority?: "Low" | "Medium" | "High";
    attachments?: TelegramAttachment[];
};
type IdeaSession = { state: IdeaSessionState; data: IdeaSessionData };

async function getSession(env: BotEnv, chatId: number): Promise<IdeaSession | null> {
    const row = await env.DB.prepare("SELECT state, payload FROM bot_sessions WHERE chat_id = ?")
        .bind(String(chatId)).first<{ state: string; payload: string }>();
    if (!row) return null;
    const data = JSON.parse(row.payload) as IdeaSessionData & { telegramId?: unknown };
    if (data.flow === "ticket" || (!data.flow && (data.telegramId || data.telegramUserId))) return null;
    if (!Array.isArray(data.attachments)) data.attachments = [];
    const state = row.state as IdeaSessionState;
    const session = { state, data };
    return session;
}

async function saveSession(env: BotEnv, chatId: number, session: IdeaSession) {
    await env.DB.prepare(`INSERT INTO bot_sessions (chat_id, state, payload, updated_at)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(chat_id) DO UPDATE SET state=excluded.state, payload=excluded.payload, updated_at=CURRENT_TIMESTAMP`)
        .bind(String(chatId), session.state, JSON.stringify(session.data)).run();
}

async function deleteSession(env: BotEnv, chatId: number) {
    await env.DB.prepare("DELETE FROM bot_sessions WHERE chat_id = ?").bind(String(chatId)).run();
}

function priorityLabel(priority: IdeaSessionData["priority"]) {
    return { Low: "Низкий", Medium: "Средний", High: "Высокий" }[priority || "Medium"];
}

function prompt(state: IdeaSessionState) {
    const prompts: Record<IdeaSessionState, string> = {
        city: "Выберите ваш город:",
        department: "Выберите подразделение:",
        system: "Укажите систему или процесс:",
        idea: "Опишите вашу идею:",
        expectedResult: "Какого результата вы ожидаете?",
        priority: "Выберите приоритет идеи:",
        attachments: "Пришлите скриншоты или файлы к идее. Когда закончите, нажмите «Готово»; если вложений нет — «Пропустить».",
        confirmation: "Проверьте идею и подтвердите создание:",
    };
    return prompts[state];
}

function keyboard(state: IdeaSessionState) {
    if (state === "city") return getChoiceKeyboard(["Новосибирск", "Красноярск", "Томск", "Кемерово", "Барнаул"]);
    if (state === "department") return getChoiceKeyboard(["Офис", "Склад", "Логистика", "Закупки", "Другое"]);
    if (state === "priority") return getChoiceKeyboard(["Низкий", "Средний", "Высокий"]);
    if (state === "attachments") return getChoiceKeyboard(["Готово", "Пропустить"]);
    if (state === "confirmation") return getConfirmKeyboard();
    return undefined;
}

function formatPreview(data: IdeaSessionData) {
    return [
        "Проверьте идею:", "",
        `Сотрудник: ${data.employee}`, `Город: ${data.city}`, `Подразделение: ${data.department}`,
        `Система: ${data.system}`, `Идея: ${data.idea}`, `Ожидаемый результат: ${data.expectedResult || "не указан"}`,
        `Приоритет: ${priorityLabel(data.priority)}`,
        `Вложения: ${data.attachments?.length ? data.attachments.map((file) => file.fileName).join(", ") : "нет"}`,
        "", "Создать идею?",
    ].join("\n");
}

function normalizePriority(value: string): "Low" | "Medium" | "High" {
    const normalized = value.toLocaleLowerCase("ru");
    if (normalized === "low" || normalized === "низкий") return "Low";
    if (normalized === "high" || normalized === "высокий") return "High";
    return "Medium";
}

export async function handleCreateIdeaFlow(env: BotEnv, message: TelegramMessage) {
    const chatId = message.chat.id;
    const text = message.text?.trim() ?? "";
    const normalized = text.toLocaleLowerCase("ru");
    let session = await getSession(env, chatId);

    if (["💡 Предложить идею", "Предложить идею", "Create Idea"].includes(text)) {
        const from = message.from;
        const employee = [from?.first_name, from?.last_name].filter(Boolean).join(" ").trim()
            || (from?.username ? `@${from.username}` : "Пользователь Telegram");
        session = {
            state: "city",
            data: {
                flow: "idea",
                employee,
                employeeTelegramId: from?.username ? `@${from.username} (идентификатор: ${from.id})` : `Идентификатор: ${from?.id ?? chatId}`,
                telegramUserId: from?.id === undefined ? undefined : String(from.id),
            },
        };
        await saveSession(env, chatId, session);
        await sendTelegramMessage(env.BOT_TOKEN, chatId, prompt(session.state), keyboard(session.state));
        return true;
    }
    if (!session) return false;
    const attachment = getTelegramAttachment(message);
    if (attachment) {
        const supportedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
        if (attachment.fileSize && attachment.fileSize > 20 * 1024 * 1024) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "Файл больше 20 МБ. Пришлите изображение или PDF меньшего размера.");
            return true;
        }
        if (!supportedTypes.includes(attachment.contentType)) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "К идее можно приложить JPG, PNG, WebP, GIF или PDF.");
            return true;
        }
        const attachments = session.data.attachments ?? [];
        if (attachments.length >= 5) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "К одной идее можно приложить не больше пяти файлов.");
            return true;
        }
        if (!attachments.some((item) => item.fileUniqueId && item.fileUniqueId === attachment.fileUniqueId)) {
            attachments.push(attachment);
            session.data.attachments = attachments;
            await saveSession(env, chatId, session);
        }
        await sendTelegramMessage(env.BOT_TOKEN, chatId,
            `Файл добавлен (${attachments.length}/5). Можно отправить ещё или продолжить кнопкой «Готово».`,
            session.state === "attachments" ? keyboard("attachments") : undefined);
        return true;
    }

    if (text && ["cancel", "отмена", "✖ отмена", "/cancel"].includes(normalized)) {
        await deleteSession(env, chatId);
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "Создание идеи отменено.", getMainKeyboard());
        return true;
    }
    if (!text) return false;
    if (session.state === "confirmation") {
        if (!["yes", "да", "создать", "✅ да, создать"].includes(normalized)) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "Нажмите «✅ Да, создать» или «✖ Отмена».", getConfirmKeyboard());
            return true;
        }
        const result = await new HelpdeskApiClient({ apiUrl: env.API_URL, apiToken: env.BOT_API_TOKEN || env.BOT_TOKEN }).createIdea({
            employee: session.data.employee!, city: session.data.city, department: session.data.department,
            system: session.data.system, idea: session.data.idea!, expectedResult: session.data.expectedResult,
            priority: session.data.priority,
            employeeTelegramId: session.data.employeeTelegramId,
            telegramUserId: session.data.telegramUserId,
        }) as { ok: boolean; id?: number; publicId?: string; error?: string };
        if (!result.ok) {
            await deleteSession(env, chatId);
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "Не удалось создать идею. Попробуйте ещё раз позже.", getMainKeyboard());
            return true;
        }
        let attachmentSaveFailed = false;
        if (result.id && session.data.attachments?.length) {
            try {
                for (const file of session.data.attachments) {
                    await env.DB.prepare(`INSERT INTO idea_attachments (
                        idea_id, file_name, storage_key, content_type, telegram_file_id, telegram_file_unique_id, file_size
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(
                        result.id,
                        file.fileName.slice(0, 255),
                        `telegram:${file.fileId}`,
                        file.contentType,
                        file.fileId,
                        file.fileUniqueId ?? null,
                        file.fileSize ?? null,
                    ).run();
                }
                await env.DB.prepare(`UPDATE ideas SET
                    photo_count = (SELECT COUNT(*) FROM idea_attachments WHERE idea_id = ? AND content_type LIKE 'image/%'),
                    file_count = (SELECT COUNT(*) FROM idea_attachments WHERE idea_id = ? AND content_type NOT LIKE 'image/%')
                    WHERE id = ?`).bind(result.id, result.id, result.id).run();
            } catch (error) {
                attachmentSaveFailed = true;
                console.error("Idea attachments could not be saved", { ideaId: result.id, error: error instanceof Error ? error.message : "unknown error" });
            }
        }
        await deleteSession(env, chatId);
        const publicId = result.publicId || "создана";
        const summary = [
            `Новое предложение ${publicId}`, `Сотрудник: ${session.data.employee}`,
            `Город: ${session.data.city}`, `Подразделение: ${session.data.department}`,
            `Система: ${session.data.system}`, `Идея: ${session.data.idea}`,
            `Ожидаемый результат: ${session.data.expectedResult || "не указан"}`,
            `Приоритет: ${priorityLabel(session.data.priority)}`,
        ].join("\n");
        const delivery = await sendToSupportChat(env.BOT_TOKEN, env.SUPPORT_CHAT_ID, publicId, summary, session.data.attachments ?? []);
        let note = !delivery.configured
            ? "\nКопия в рабочую группу не отправлена: не задан её идентификатор."
            : !delivery.summarySent
                ? "\nНе удалось отправить копию в группу. Проверьте её идентификатор и права бота."
                : "";
        if (attachmentSaveFailed) note += "\nИдея создана, но файлы не привязались к ней в HelpDesk. Сообщите специалисту.";
        await sendTelegramMessage(env.BOT_TOKEN, chatId, `✅ Идея создана!\nНомер: ${publicId}${note}`, getMainKeyboard());
        return true;
    }

    if (session.state === "attachments") {
        if (!["готово", "пропустить", "без скрина", "дальше"].includes(normalized)) {
            await sendTelegramMessage(env.BOT_TOKEN, chatId, "Пришлите файл или нажмите «Готово» / «Пропустить».", keyboard("attachments"));
            return true;
        }
        session.state = "confirmation";
        await saveSession(env, chatId, session);
        await sendTelegramMessage(env.BOT_TOKEN, chatId, formatPreview(session.data), keyboard("confirmation"));
        return true;
    }
    const order: IdeaSessionState[] = ["city", "department", "system", "idea", "expectedResult", "priority", "attachments", "confirmation"];
    const currentIndex = order.indexOf(session.state);
    if (currentIndex < 0 || session.state === "confirmation") {
        await deleteSession(env, chatId);
        return false;
    }
    if (session.state === "city" && !["Новосибирск", "Красноярск", "Томск", "Кемерово", "Барнаул"].includes(text)) {
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "Выберите город кнопкой ниже.", keyboard("city"));
        return true;
    }
    if (session.state === "department" && !["Офис", "Склад", "Логистика", "Закупки", "Другое"].includes(text)) {
        await sendTelegramMessage(env.BOT_TOKEN, chatId, "Выберите подразделение кнопкой ниже.", keyboard("department"));
        return true;
    }
    if (session.state === "priority") session.data.priority = normalizePriority(text);
    else session.data[session.state] = text;

    session.state = order[currentIndex + 1];
    await saveSession(env, chatId, session);
    await sendTelegramMessage(env.BOT_TOKEN, chatId,
        session.state === "confirmation" ? formatPreview(session.data) : prompt(session.state), keyboard(session.state));
    return true;
}
