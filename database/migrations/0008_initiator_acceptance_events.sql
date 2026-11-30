INSERT INTO ticket_events (
    ticket_id,
    event_type,
    old_value,
    new_value,
    author_name,
    created_at
)
SELECT
    message.ticket_id,
    'initiator_acceptance',
    'pending',
    CASE message.body
        WHEN 'Сотрудник подтвердил, что проблема решена.' THEN 'accepted'
        ELSE 'rejected'
    END,
    message.sender_name,
    message.created_at
FROM ticket_messages AS message
WHERE message.sender_type = 'employee'
  AND message.body IN (
      'Сотрудник подтвердил, что проблема решена.',
      'Сотрудник сообщил, что проблема осталась.'
  )
  AND NOT EXISTS (
      SELECT 1
      FROM ticket_events AS event
      WHERE event.ticket_id = message.ticket_id
        AND event.event_type = 'initiator_acceptance'
        AND event.author_name = message.sender_name
        AND event.new_value = CASE message.body
            WHEN 'Сотрудник подтвердил, что проблема решена.' THEN 'accepted'
            ELSE 'rejected'
        END
        AND event.created_at = message.created_at
  );
