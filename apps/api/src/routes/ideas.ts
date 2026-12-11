import { Hono } from "hono";

import type { AppEnv } from "../db/client";

import {
createIdea,
deleteIdea,
getIdeaById,
listIdeaEvents,
listIdeas,
updateIdea,
} from "../services/idea.service";

const ideas = new Hono<AppEnv>();

ideas.get("/:id/events", async (context) => {
    const id = Number(context.req.param("id"));
    if (!Number.isInteger(id) || id < 1) return context.json({ ok: false, error: "Некорректный номер идеи." }, 400);
    const idea = await context.env.DB.prepare("SELECT id FROM ideas WHERE id = ?").bind(id).first();
    if (!idea) return context.json({ ok: false, error: "Идея не найдена." }, 404);
    return context.json({ ok: true, events: await listIdeaEvents(context.env, id) });
});

ideas.get("/:id/attachments", async (context) => {
    const ideaId = Number(context.req.param("id"));
    if (!Number.isInteger(ideaId) || ideaId < 1) return context.json({ ok: false, error: "Некорректный номер идеи." }, 400);
    const rows = await context.env.DB.prepare(`
        SELECT id, idea_id, idea_message_id, file_name, content_type, file_size, created_at
        FROM idea_attachments WHERE idea_id = ? ORDER BY created_at, id
    `).bind(ideaId).all();
    return context.json({ ok: true, attachments: rows.results });
});

ideas.get("/:id/attachments/:attachmentId/file", async (context) => {
    const ideaId = Number(context.req.param("id"));
    const attachmentId = Number(context.req.param("attachmentId"));
    if (!Number.isInteger(ideaId) || ideaId < 1 || !Number.isInteger(attachmentId) || attachmentId < 1) {
        return context.json({ ok: false, error: "Некорректный идентификатор вложения." }, 400);
    }
    if (!context.env.BOT_TOKEN) return context.json({ ok: false, error: "Не настроен доступ к Telegram-файлам." }, 503);
    const attachment = await context.env.DB.prepare(`
        SELECT telegram_file_id, file_name, content_type
        FROM idea_attachments WHERE id = ? AND idea_id = ?
    `).bind(attachmentId, ideaId).first<{ telegram_file_id: string | null; file_name: string; content_type: string | null }>();
    if (!attachment?.telegram_file_id) return context.json({ ok: false, error: "Вложение не найдено." }, 404);
    try {
        const infoResponse = await fetch(`https://api.telegram.org/bot${context.env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(attachment.telegram_file_id)}`);
        const info = await infoResponse.json() as { ok?: boolean; result?: { file_path?: string }; description?: string };
        if (!infoResponse.ok || !info.ok || !info.result?.file_path) return context.json({ ok: false, error: "Telegram не смог открыть вложение." }, 502);
        const fileResponse = await fetch(`https://api.telegram.org/file/bot${context.env.BOT_TOKEN}/${info.result.file_path}`);
        if (!fileResponse.ok || !fileResponse.body) return context.json({ ok: false, error: "Не удалось скачать вложение из Telegram." }, 502);
        const safeTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"]);
        const contentType = attachment.content_type && safeTypes.has(attachment.content_type) ? attachment.content_type : "application/octet-stream";
        return new Response(fileResponse.body, { headers: {
            "Content-Type": contentType,
            "Content-Disposition": `${contentType.startsWith("image/") || contentType === "application/pdf" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(attachment.file_name)}`,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        } });
    } catch (error) {
        console.error("Telegram idea attachment download failed", { ideaId, attachmentId, error: error instanceof Error ? error.message : "unknown error" });
        return context.json({ ok: false, error: "Не удалось получить вложение из Telegram." }, 502);
    }
});

ideas.get("/", async (context) => {
    const result = await listIdeas(context.env);

    return context.json({
        ok: true,
        ideas: result,
    });
});

ideas.get("/:id", async (context) => {
    const id = Number(context.req.param("id"));

    if (!Number.isInteger(id)) {
        return context.json(
        {
            ok: false,
            error: "Invalid idea ID",
        },
        400,
        );
    }

    const idea = await getIdeaById(
    context.env,
    id,
    );

    if (!idea) {
        return context.json(
        {
            ok: false,
            error: "Idea not found",
        },
        404,
        );
    }

    return context.json({
        ok: true,
        idea,
    });
});

ideas.post("/", async (context) => {
    const body = await context.req.json();

    if (!body.employee || !body.idea) {
        return context.json(
        {
            ok: false,
            error: "employee and idea are required",
        },
        400,
        );
    }

    const result = await createIdea(
    context.env,
    body,
    );

    return context.json(
    {
        ok: true,
        ...result,
    },
    201,
    );
});

ideas.patch("/:id", async (context) => {
    const id = Number(context.req.param("id"));
    if (!Number.isInteger(id)) return context.json({ ok: false, error: "Invalid idea ID" }, 400);
    const body = await context.req.json();
    const idea = await updateIdea(context.env, id, { ...body, authorName: context.get("staff").display_name });
    if (!idea) return context.json({ ok: false, error: "Idea not found" }, 404);
    return context.json({ ok: true, idea });
});

ideas.delete("/:id", async (context) => {
    const id = Number(context.req.param("id"));
    if (!Number.isInteger(id)) return context.json({ ok: false, error: "Invalid idea ID" }, 400);
    const deleted = await deleteIdea(context.env, id);
    if (!deleted) return context.json({ ok: false, error: "Idea not found" }, 404);
    return context.json({ ok: true, deleted, id });
});

export default ideas;
