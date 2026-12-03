# API для выгрузки данных HelpDesk

## Назначение

Внешняя программа может периодически получать read-only снимок рабочих данных HelpDesk. Запрос не позволяет создавать, изменять или удалять записи.

## Endpoint

```text
GET https://helpdesk-api.andrejsarafonov.workers.dev/integration/v1/snapshot
```

В ответе JSON находятся заявки, идеи, комментарии, переписки, история событий и метаданные вложений. Идентификаторы Telegram, ключи подтверждения, учётные записи и другие внутренние секреты не передаются.

Чтобы поддерживать копию актуальной, внешняя программа должна повторять запрос, например, раз в 60 секунд и обновлять свои записи по `id` / `public_id`. Поле `generated_at` показывает время формирования снимка.

## Авторизация

Worker API должен иметь секрет `INTEGRATION_API_TOKEN`. Задать его можно из корня проекта:

```powershell
npx wrangler secret put INTEGRATION_API_TOKEN --config apps/api/wrangler.toml
```

Затем введите длинный случайный токен. Не используйте пароль сотрудника или `BOT_TOKEN`. Передавайте значение токена программе-получателю как секрет, а не в URL.

Запрос должен передавать заголовок:

```text
Authorization: Bearer <INTEGRATION_API_TOKEN>
```

Пример PowerShell:

```powershell
$headers = @{ Authorization = "Bearer $env:HELPDESK_INTEGRATION_API_TOKEN" }
Invoke-RestMethod `
  -Uri "https://helpdesk-api.andrejsarafonov.workers.dev/integration/v1/snapshot" `
  -Headers $headers
```

Если секрет в Worker не задан, маршрут отвечает `503`. При неверном токене — `401`.
