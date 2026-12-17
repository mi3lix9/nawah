# Reply to a message (without a thread)

A member replies to one message in place: the reply is a normal message in the same flow (the main flow, or the same thread), with the quoted message shown above its body. Like WhatsApp/Telegram "Reply", not a Slack thread.

## Contract (done, in `packages/contracts`)

- `Message.replyTo: ReplyTo | null`, `ReplyTo = { id, authorId, excerpt, deleted }`. `excerpt` = the quoted body's first `REPLY_EXCERPT` (200) chars, `""` when deleted. It is computed when the message is read (so edits/deletes of the quoted message show).
- `messages.send` takes optional `replyToId: MessageId | null`.

## Rules

| Rule | Error |
|---|---|
| Quoted message must exist and be in the same conversation | `NotFound` |
| Same flow: main-flow send (`threadRootId` null) may quote only a main-flow message (`thread_root_id IS NULL` or `also_sent_to_room`); a thread send may quote the root or a reply of that thread | `Invalid "You can only reply to a message here"` |
| Quoted message not deleted | `Invalid "This message was deleted"` |
| Inbox: a `reply` item to the quoted message's author when a person, not me, and not already mentioned (mention wins; one item per person) | — |
| Quoted message deleted later: reply keeps `replyTo` with `deleted: true`, `excerpt: ""` | — |

## Storage

`messages.reply_to_id text REFERENCES messages (id) ON DELETE SET NULL` (migration `0009_reply_to`).

## UI (web and mobile)

- Message actions: a "Reply" action (beside "Reply in thread") sets the composer's reply target for that draft key.
- Composer: a strip above the input, "Replying to <name>" + one-line excerpt + ✕ to cancel; Esc cancels on web. Sent with the draft, cleared after send.
- Message: a compact quote block above the body (author name, one-line excerpt; "Message deleted" in italics when deleted). Clicking it scrolls to and briefly highlights the quoted message when loaded.
