export const ticketAssigneeByLevel: Record<string, string> = { L1: "Андрей", L2: "Артём", L3: "Пентагон" };

export function normalizeTicketAssignee(value: string | null | undefined) {
  const normalized = value?.trim().toLocaleLowerCase("ru") ?? "";
  if (["тёма", "тема", "артем", "артём", "tema", "artem"].includes(normalized)) return "Артём";
  if (normalized === "пентагон") return "Пентагон";
  if (normalized === "андрей" || !normalized || normalized === "не назначен") return "Андрей";
  return value!.trim();
}

export function ticketLevelForAssignee(value: string | null | undefined) {
  const assignee = normalizeTicketAssignee(value);
  return Object.entries(ticketAssigneeByLevel).find(([, name]) => name === assignee)?.[0];
}

export function ticketAssigneeForLevel(level: string) {
  return ticketAssigneeByLevel[level];
}

const defaultApiUrl = import.meta.env.VITE_API_URL || "https://helpdesk-api.andrejsarafonov.workers.dev";
const apiUrlKey = "ugli-helpdesk-api-url";
const authTokenKey = "ugli-helpdesk-session";
const staffUserKey = "ugli-helpdesk-user";

export type StaffUser = { username: string; displayName: string; role: "Admin" | "Agent"; level: "L1" | "L2" | "L3" };
export const getStaffUser = (): StaffUser | null => {
  try { return JSON.parse(localStorage.getItem(staffUserKey) || "null") as StaffUser | null; } catch { return null; }
};
export const getAuthToken = () => localStorage.getItem(authTokenKey) || "";
export function clearAuthSession() {
  localStorage.removeItem(authTokenKey);
  localStorage.removeItem(staffUserKey);
  window.dispatchEvent(new Event("helpdesk-auth-expired"));
}

export type ApiTicket = {
  id: number;
  public_id: string;
  date: string;
  time: string;
  employee: string;
  city: string | null;
  department: string | null;
  system: string | null;
  type: string | null;
  problem: string;
  status: string;
  it_comment: string | null;
  support_level: string | null;
  assignee: string | null;
  scale: string | null;
  employee_telegram_id: string | null;
  telegram_user_id?: string | null;
  initiator_acceptance: "pending" | "accepted" | "rejected" | null;
  photo_count?: number;
  file_count?: number;
};

export type ApiTicketMessage = {
  id: number;
  ticket_id: number;
  sender_type: "employee" | "support";
  sender_telegram_id: string | null;
  sender_name: string;
  body: string;
  telegram_status: string;
  created_at: string;
};

export type ApiTicketAttachment = {
  id: number;
  ticket_id: number;
  ticket_message_id: number | null;
  file_name: string;
  content_type: string | null;
  file_size: number | null;
  created_at: string;
};

export type ApiTicketEvent = {
  id: number;
  ticket_id: number;
  event_type: string;
  old_value: string | null;
  new_value: string | null;
  author_name: string;
  created_at: string;
};

export type ApiTicketConversation = {
  id: number;
  public_id: string;
  employee: string;
  employee_telegram_id: string | null;
  telegram_user_id: string | null;
  problem: string;
  status: string;
  last_message_id: number | null;
  last_message: string;
  last_sender_type: "employee" | "support" | null;
  last_message_at: string;
};

export type ApiIdeaConversation = {
  id: number;
  public_id: string;
  employee: string;
  employee_telegram_id: string | null;
  telegram_user_id: string | null;
  description: string;
  status: string;
  last_message_id: number | null;
  last_message: string;
  last_sender_type: "employee" | "support" | null;
  last_message_at: string;
};

export type ApiIdeaMessage = {
  id: number;
  idea_id: number;
  sender_type: "employee" | "support";
  sender_telegram_id: string | null;
  sender_name: string;
  body: string;
  telegram_status: string;
  created_at: string;
};

export type ApiIdeaEvent = {
  id: number;
  idea_id: number;
  event_type: string;
  old_value: string | null;
  new_value: string | null;
  author_name: string;
  created_at: string;
};

export type ApiIdeaAttachment = {
  id: number;
  idea_id: number;
  idea_message_id: number | null;
  file_name: string;
  content_type: string | null;
  file_size: number | null;
  created_at: string;
};

export type ApiIdea = {
  id: number;
  public_id: string;
  date: string;
  time: string;
  employee: string;
  employee_telegram_id?: string | null;
  telegram_user_id?: string | null;
  city: string | null;
  department: string | null;
  system: string | null;
  idea: string;
  expected_result: string | null;
  priority: string;
  status: string;
  assignee: string | null;
  comment: string | null;
  photo_count?: number;
  file_count?: number;
};

export function getApiUrl() {
  return (localStorage.getItem(apiUrlKey) || defaultApiUrl).replace(/\/+$/, "");
}

export function saveApiUrl(value: string) {
  const normalized = value.trim().replace(/\/+$/, "");
  localStorage.setItem(apiUrlKey, normalized);
  return normalized;
}

function formatStoredDateTime(date: string, time: string) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(time ?? "");
  if (!dateMatch || !timeMatch) return null;

  const utcDate = new Date(
    `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}T${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3] ?? "00"}Z`,
  );
  if (Number.isNaN(utcDate.getTime())) return null;

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Novosibirsk",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(utcDate);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    date: `${values.day}.${values.month}.${values.year}`,
    time: `${values.hour}:${values.minute}`,
  };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new Error("Не удалось связаться с API. Проверьте адрес и подключение.");
  }

  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`API вернул не JSON (HTTP ${response.status}): ${text.slice(0, 180)}`);
  }
  if (!response.ok || body.ok === false) {
    if (response.status === 401 && path !== "/auth/login") clearAuthSession();
    throw new Error(String(body.error || `Ошибка API (HTTP ${response.status})`));
  }
  return body as T;
}

export const authApi = {
  async login(username: string, password: string) {
    const result = await request<{ token: string; user: StaffUser }>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
    localStorage.setItem(authTokenKey, result.token);
    localStorage.setItem(staffUserKey, JSON.stringify(result.user));
    return result.user;
  },
  async logout() {
    try { await request("/auth/logout", { method: "POST" }); } finally { clearAuthSession(); }
  },
  async me() { return (await request<{ user: StaffUser }>("/auth/me")).user; },
  async staff() { return (await request<{ users: Array<{ username: string; display_name: string; access_role: string; support_level: string; active: number }> }>("/auth/staff")).users; },
  async createStaff(input: { username: string; displayName: string; password: string; level: string }) {
    return request("/auth/staff", { method: "POST", body: JSON.stringify(input) });
  },
  async resetStaffPassword(username: string, password: string) {
    return request(`/auth/staff/${encodeURIComponent(username)}/password`, { method: "PUT", body: JSON.stringify({ password }) });
  },
  async deactivateStaff(username: string) {
    return request(`/auth/staff/${encodeURIComponent(username)}`, { method: "DELETE" });
  },
};

export const helpdeskApi = {
  async health() {
    return request<{ ok: boolean; service: string }>("/");
  },
  async tickets() {
    const result = await request<{ tickets: ApiTicket[] }>("/api/tickets");
    return result.tickets;
  },
  async ideas() {
    const result = await request<{ ideas: ApiIdea[] }>("/api/ideas");
    return result.ideas;
  },
  async createTicket(ticket: Record<string, unknown>) {
    const result = await request<{ ticket: ApiTicket }>("/api/tickets", {
      method: "POST",
      body: JSON.stringify(ticket),
    });
    return result.ticket;
  },
  async createIdea(idea: Record<string, unknown>) {
    return request<{ id: number; publicId: string }>("/api/ideas", {
      method: "POST",
      body: JSON.stringify(idea),
    });
  },
  async updateIdea(id: number, idea: Record<string, unknown>) {
    const result = await request<{ idea: ApiIdea }>(`/api/ideas/${id}`, {
      method: "PATCH",
      body: JSON.stringify(idea),
    });
    return result.idea;
  },
  async deleteIdea(id: number) {
    await request(`/api/ideas/${id}`, { method: "DELETE" });
  },
  async updateTicket(id: number, ticket: Record<string, unknown>) {
    const result = await request<{ ticket: ApiTicket }>(`/api/tickets/${id}`, {
      method: "PATCH",
      body: JSON.stringify(ticket),
    });
    return result.ticket;
  },
  async ticketMessages(id: number) {
    const result = await request<{ messages: ApiTicketMessage[] }>(`/api/tickets/${id}/messages`);
    return result.messages;
  },
  async ticketAttachments(id: number) {
    const result = await request<{ attachments: ApiTicketAttachment[] }>(`/api/tickets/${id}/attachments`);
    return result.attachments;
  },
  async ticketAttachmentBlob(ticketId: number, attachmentId: number) {
    let response: Response;
    try {
      response = await fetch(`${getApiUrl()}/api/tickets/${ticketId}/attachments/${attachmentId}/file`, {
        headers: getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {},
      });
    } catch {
      throw new Error("Не удалось связаться с API для загрузки вложения.");
    }
    if (!response.ok) {
      if (response.status === 401) clearAuthSession();
      let error = "Не удалось загрузить вложение.";
      try { error = String(((await response.json()) as { error?: string }).error || error); } catch { /* ignore non-JSON errors */ }
      throw new Error(error);
    }
    return response.blob();
  },
  async ticketEvents(id: number) {
    const result = await request<{ events: ApiTicketEvent[] }>(`/api/tickets/${id}/events`);
    return result.events;
  },
  async ticketConversations() {
    const result = await request<{ conversations: ApiTicketConversation[] }>("/api/tickets/conversations");
    return result.conversations;
  },
  async ideaConversations() {
    const result = await request<{ conversations: ApiIdeaConversation[] }>("/api/ideas/conversations");
    return result.conversations;
  },
  async ideaMessages(id: number) {
    const result = await request<{ messages: ApiIdeaMessage[] }>(`/api/ideas/${id}/messages`);
    return result.messages;
  },
  async ideaEvents(id: number) {
    const result = await request<{ events: ApiIdeaEvent[] }>(`/api/ideas/${id}/events`);
    return result.events;
  },
  async ideaAttachments(id: number) {
    const result = await request<{ attachments: ApiIdeaAttachment[] }>(`/api/ideas/${id}/attachments`);
    return result.attachments;
  },
  async ideaAttachmentBlob(ideaId: number, attachmentId: number) {
    let response: Response;
    try {
      response = await fetch(`${getApiUrl()}/api/ideas/${ideaId}/attachments/${attachmentId}/file`, {
        headers: getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {},
      });
    } catch {
      throw new Error("Не удалось связаться с API для загрузки вложения.");
    }
    if (!response.ok) {
      if (response.status === 401) clearAuthSession();
      let error = "Не удалось загрузить вложение.";
      try { error = String(((await response.json()) as { error?: string }).error || error); } catch { /* ignore non-JSON errors */ }
      throw new Error(error);
    }
    return response.blob();
  },
  async sendIdeaMessage(id: number, message: string) {
    return request<{ message: ApiIdeaMessage; delivered: boolean }>(`/api/ideas/${id}/messages`, {
      method: "POST",
      body: JSON.stringify({ message }),
    });
  },
  async sendTicketMessage(id: number, message: string) {
    return request<{ message: ApiTicketMessage; delivered: boolean }>(`/api/tickets/${id}/messages`, {
      method: "POST",
      body: JSON.stringify({ message }),
    });
  },
  async deleteTicket(id: number) {
    await request(`/api/tickets/${id}`, { method: "DELETE" });
  },
};

export function toUiTicket(ticket: ApiTicket) {
  const status: Record<string, "Новая" | "На рассмотрении" | "В работе" | "Закрыта"> = {
    New: "Новая",
    "Under Review": "На рассмотрении",
    "In Progress": "В работе",
    Closed: "Закрыта",
    Новая: "Новая",
    "На рассмотрении": "На рассмотрении",
    "В работе": "В работе",
    Закрыта: "Закрыта",
  };
  const localizedDateTime = formatStoredDateTime(ticket.date, ticket.time);
  const assignee = normalizeTicketAssignee(ticket.assignee);
  const dateParts = ticket.date?.slice(0, 10).split("-") ?? [];
  return {
    id: ticket.id,
    publicId: ticket.public_id,
    date: localizedDateTime?.date ?? (dateParts.length === 3 ? `${dateParts[2]}.${dateParts[1]}.${dateParts[0]}` : ticket.date),
    time: localizedDateTime?.time ?? ticket.time?.slice(0, 5) ?? "",
    employee: ticket.employee || "Не указано",
    telegram: ticket.employee_telegram_id || "—",
    telegramUserId: ticket.telegram_user_id || /(?:ID|идентификатор)\s*:\s*(\d+)/i.exec(ticket.employee_telegram_id || "")?.[1] || "",
    initiatorAcceptance: ticket.initiator_acceptance,
    city: ticket.city || "",
    department: ticket.department || "",
    system: ticket.system || "",
    type: ticket.type || "",
    problem: ticket.problem,
    status: status[ticket.status] || "Новая",
    comment: ticket.it_comment || "",
    level: ticketLevelForAssignee(assignee) || ticket.support_level || "L1",
    assignee,
    scale: ticket.scale || "",
    photoCount: ticket.photo_count ?? 0,
    fileCount: ticket.file_count ?? 0,
  };
}

export function toUiIdea(idea: ApiIdea) {
  const localizedDateTime = formatStoredDateTime(idea.date, idea.time);
  const dateParts = idea.date?.slice(0, 10).split("-") ?? [];
  const priority: Record<string, string> = {
    Low: "Низкий",
    Medium: "Средний",
    High: "Высокий",
  };
  const statuses: Record<string, "Новая" | "На рассмотрении" | "В работе" | "Закрыта"> = {
    New: "Новая", "Under Review": "На рассмотрении", "In Progress": "В работе", Closed: "Закрыта",
    Новая: "Новая", "На рассмотрении": "На рассмотрении", "В работе": "В работе", Закрыта: "Закрыта",
  };
  return {
    id: idea.public_id,
    rowId: idea.id,
    date: localizedDateTime?.date ?? (dateParts.length === 3 ? `${dateParts[2]}.${dateParts[1]}.${dateParts[0]}` : idea.date),
    time: localizedDateTime?.time ?? idea.time?.slice(0, 5) ?? "",
    employee: idea.employee || "Не указано",
    telegram: idea.employee_telegram_id || "—",
    city: idea.city || "",
    department: idea.department || "",
    system: idea.system || "",
    idea: idea.idea,
    expected: idea.expected_result || "",
    priority: priority[idea.priority] || idea.priority,
    status: statuses[idea.status] || "Новая",
    assignee: idea.assignee || "Андрей",
    comment: idea.comment || "",
    photoCount: idea.photo_count ?? 0,
    fileCount: idea.file_count ?? 0,
  };
}

export function toApiStatus(status: string) {
  const values: Record<string, string> = {
    Новая: "New",
    "На рассмотрении": "Under Review",
    "В работе": "In Progress",
    Закрыта: "Closed",
  };
  return values[status] || status;
}
