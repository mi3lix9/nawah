import type { ConnectionKind } from "@nawah/contracts"

/** A Connection's kind inside a line of text. */
export const connectionEmoji = (k: ConnectionKind) =>
  ({ email: "✉️", "web-chat": "💬", telegram: "✈️", webhook: "🔗" })[k]
