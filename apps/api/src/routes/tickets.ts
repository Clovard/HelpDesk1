import { Hono } from "hono";

import type { AppEnv } from "../db/client";

import {
createTicket,
deleteTicket,
getTicketById,
listTickets,
updateTicket,
} from "../services/ticket.service";

const tickets = new Hono<AppEnv>();

tickets.get("/:id/attachments", async (context) => {
    const ticketId = Number(context.req.param("id"));
    if (!Number.isInteger(ticketId) || ticketId < 1) return context.json({ ok: false, error: "Некорректный номер заявки." }, 400);
    const rows = await context.env.DB.prepare(`
        SELECT id, ticket_id, ticket_message_id, file_name, content_type, file_size, created_at
        FROM attachments WHERE ticket_id = ? ORDER BY created_at, id
    `).bind(ticketId).all();
    return context.json({ ok: true, attachments: rows.results });
});

tickets.get("/:id/attachments/:attachmentId/file", async (context) => {
    const ticketId = Number(context.req.param("id"));
    const attachmentId = Number(context.req.param("attachmentId"));
    if (!Number.isInteger(ticketId) || ticketId < 1 || !Number.isInteger(attachmentId) || attachmentId < 1) {
        return context.json({ ok: false, error: "Некорректный идентификатор вложения." }, 400);
    }
    if (!context.env.BOT_TOKEN) return context.json({ ok: false, error: "Не настроен доступ к Telegram-файлам." }, 503);

    const attachment = await context.env.DB.prepare(`
        SELECT telegram_file_id, file_name, content_type
        FROM attachments WHERE id = ? AND ticket_id = ?
    `).bind(attachmentId, ticketId).first<{ telegram_file_id: string | null; file_name: string; content_type: string | null }>();
    if (!attachment?.telegram_file_id) return context.json({ ok: false, error: "Вложение не найдено." }, 404);

    try {
        const fileInfoResponse = await fetch(`https://api.telegram.org/bot${context.env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(attachment.telegram_file_id)}`);
        const fileInfo = await fileInfoResponse.json() as { ok?: boolean; result?: { file_path?: string }; description?: string };
        if (!fileInfoResponse.ok || !fileInfo.ok || !fileInfo.result?.file_path) {
            console.error("Telegram getFile failed", { ticketId, attachmentId, status: fileInfoResponse.status, description: fileInfo.description });
            return context.json({ ok: false, error: "Telegram не смог открыть вложение." }, 502);
        }

        const fileResponse = await fetch(`https://api.telegram.org/file/bot${context.env.BOT_TOKEN}/${fileInfo.result.file_path}`);
        if (!fileResponse.ok || !fileResponse.body) return context.json({ ok: false, error: "Не удалось скачать вложение из Telegram." }, 502);

        const safeTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"]);
        const contentType = attachment.content_type && safeTypes.has(attachment.content_type)
            ? attachment.content_type
            : "application/octet-stream";
        const disposition = contentType.startsWith("image/") || contentType === "application/pdf" ? "inline" : "attachment";
        const headers = new Headers({
            "Content-Type": contentType,
            "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(attachment.file_name)}`,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        });
        if (fileResponse.headers.has("Content-Length")) headers.set("Content-Length", fileResponse.headers.get("Content-Length")!);
        return new Response(fileResponse.body, { headers });
    } catch (error) {
        console.error("Telegram attachment download failed", { ticketId, attachmentId, error: error instanceof Error ? error.message : "unknown error" });
        return context.json({ ok: false, error: "Не удалось получить вложение из Telegram." }, 502);
    }
});

tickets.get("/", async (context) => {
    const result = await listTickets(context.env);

    return context.json({
        ok: true,
        tickets: result,
    });
});

tickets.get("/:id", async (context) => {
    const id = Number(context.req.param("id"));

    if (!Number.isInteger(id)) {
        return context.json(
        {
            ok: false,
            error: "Invalid ticket ID",
        },
        400,
        );
    }

    const ticket = await getTicketById(
    context.env,
    id,
    );

    if (!ticket) {
        return context.json(
        {
            ok: false,
            error: "Ticket not found",
        },
        404,
        );
    }

    return context.json({
        ok: true,
        ticket,
    });
});

tickets.post("/", async (context) => {
    const body = await context.req.json();

    if (!body.employee || !body.problem) {
        return context.json(
        {
            ok: false,
            error: "employee and problem are required",
        },
        400,
        );
    }

    const result = await createTicket(
    context.env,
    body,
    );

    const ticket = await getTicketById(
    context.env,
    Number(result.id),
    );

    return context.json(
    {
        ok: true,
        ticket,
    },
    201,
    );
});

tickets.patch("/:id", async (context) => {
    const id = Number(context.req.param("id"));

    if (!Number.isInteger(id)) {
        return context.json(
        {
            ok: false,
            error: "Invalid ticket ID",
        },
        400,
        );
    }

    const body = await context.req.json();

    const ticket = await updateTicket(
    context.env,
    id,
    body,
    context.get("staff").display_name,
    );

    if (!ticket) {
        return context.json(
        {
            ok: false,
            error: "Ticket not found",
        },
        404,
        );
    }

    return context.json({
        ok: true,
        ticket,
    });
});

tickets.delete("/:id", async (context) => {
    const id = Number(context.req.param("id"));

    if (!Number.isInteger(id)) {
        return context.json(
        {
            ok: false,
            error: "Invalid ticket ID",
        },
        400,
        );
    }

    const deleted = await deleteTicket(context.env, id);

    if (!deleted) {
        return context.json(
        {
            ok: false,
            error: "Ticket not found",
        },
        404,
        );
    }

    return context.json({
        ok: true,
        deleted: true,
        id,
    });
});

export default tickets;
