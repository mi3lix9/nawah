import { Context, Effect, Schema } from "effect"
import { OutsideHttp, OutsideHttpError } from "./OutsideHttp.ts"

/** Email for Connections: `RESEND_API_KEY` sends through Resend; without it, replies are only stored in `email_outbox`. */
export const EmailSettings = Context.Reference<{ readonly resendApiKey: string | null }>(
  "@nawah/server/connections/EmailSettings",
  { defaultValue: () => ({ resendApiKey: null }) },
)

/** A provider's inbound-email webhook, parsed into plain JSON (Resend, Postmark, Mailgun all fit with a small mapping). */
export const InboundEmail = Schema.Struct({
  /** "ann@acme.com" or "Ann <ann@acme.com>". */
  from: Schema.String.check(Schema.isMinLength(3), Schema.isMaxLength(320)),
  fromName: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
  subject: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))),
  text: Schema.String.check(Schema.isMaxLength(64_000)),
  messageId: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))),
  inReplyTo: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))),
})
export type InboundEmail = typeof InboundEmail.Type

const ANGLE = /^(.*)<([^<>]+)>\s*$/

/** "Ann <ANN@acme.com>" → { address: "ann@acme.com", name: "Ann" }. */
export const parseFrom = (from: string, fromName?: string): { address: string; name: string } => {
  const m = ANGLE.exec(from.trim())
  const address = (m ? m[2]! : from).trim().toLowerCase()
  const name = (fromName ?? (m ? m[1]!.trim().replace(/^"|"$/g, "") : "")).trim()
  return { address, name: name || address }
}

/** "Re: Fwd: RE: Hello" → "hello": one subject, one Thread. */
export const normalizeSubject = (subject: string): string =>
  subject
    .replace(/^\s*((re|fwd?|aw|sv)\s*(\[\d+\])?\s*:\s*)+/i, "")
    .trim()
    .toLowerCase()

/** Message-IDs are compared without their angle brackets. */
export const bareId = (id: string): string => id.trim().replace(/^<|>$/g, "")

export const threadKeysOf = (email: InboundEmail, address: string) => ({
  replyToKeys: email.inReplyTo ? [`mid:${bareId(email.inReplyTo)}`] : [],
  threadKey: `subject:${address}:${normalizeSubject(email.subject ?? "") || "(none)"}`,
  aliasKeys: email.messageId ? [`mid:${bareId(email.messageId)}`] : [],
})

export interface OutgoingEmail {
  readonly from: string
  readonly to: string
  readonly subject: string
  readonly text: string
  /** Bare ids. */
  readonly messageId: string
  readonly inReplyTo: string | null
  readonly references: ReadonlyArray<string>
}

const ResendAnswer = Schema.Struct({ id: Schema.String })

/** Sends through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email): its email id. */
export const sendWithResend = (apiKey: string, email: OutgoingEmail) =>
  Effect.gen(function* () {
    const http = yield* OutsideHttp
    const headers: Record<string, string> = { "Message-ID": `<${email.messageId}>` }
    if (email.inReplyTo) headers["In-Reply-To"] = `<${email.inReplyTo}>`
    if (email.references.length > 0) headers["References"] = email.references.map((r) => `<${r}>`).join(" ")
    const raw = yield* http.request({
      method: "POST",
      url: "https://api.resend.com/emails",
      headers: { authorization: `Bearer ${apiKey}` },
      json: { from: email.from, to: [email.to], subject: email.subject, text: email.text, headers },
    })
    return yield* Schema.decodeUnknownEffect(ResendAnswer)(raw).pipe(
      Effect.map((a) => a.id),
      Effect.mapError(() => new OutsideHttpError({ reason: "Resend answered something unexpected", status: null })),
    )
  })
