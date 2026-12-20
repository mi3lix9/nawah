import type { ConnectionId } from "@nawah/contracts"
import { Effect } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { InboundEmail, parseFrom, threadKeysOf } from "./email.ts"
import { fail, hookConnection, jsonBody } from "./http.ts"
import { OutsideInbox } from "./OutsideInbox.ts"

/**
 * `POST /api/hooks/connections/:id/:key/email`: an email the provider received, as plain JSON. A reply to an email of
 * the Thread (by In-Reply-To) lands in it; otherwise the sender and subject pick the Thread.
 */
const receive = Effect.gen(function* () {
  const c = yield* hookConnection("email")
  if (!c) return HttpServerResponse.empty({ status: 404 })
  const email = yield* jsonBody(InboundEmail)
  if (!email) return fail(400, "Invalid", "Send JSON: { from, text, fromName?, subject?, messageId?, inReplyTo? }")
  const { address, name } = parseFrom(email.from, email.fromName)
  const keys = threadKeysOf(email, address)
  const received = yield* (yield* OutsideInbox)
    .receive(c.id as ConnectionId, {
      externalId: address,
      address,
      name,
      subject: email.subject ?? null,
      text: email.text,
      threadKey: keys.threadKey,
      replyToKeys: keys.replyToKeys,
      aliasKeys: keys.aliasKeys,
      externalMessageId: email.messageId ? `mid:${email.messageId}` : null,
    })
    .pipe(Effect.option)
  if (received._tag === "None") return fail(409, "Invalid", "This Connection is off or the email is empty")
  return HttpServerResponse.jsonUnsafe(
    { messageId: received.value.message.id, threadId: received.value.rootMessageId },
    { status: 202 },
  )
})

export const EmailRoutes = HttpRouter.add("POST", "/api/hooks/connections/:id/:key/email", receive)
