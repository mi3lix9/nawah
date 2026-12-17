// The checks in my bubble and the long-press "Read by" row. Pure; the store side is `@nawah/client`'s receipts.
import { timeLabel, type ReceiptState } from "@nawah/client"
import type { Conversation, MessageReceipt } from "@nawah/contracts"

/** What my bubble's meta slot draws: a clock while sending, else the checks; null for no checks. */
export const metaChecks = (receipt: ReceiptState | null, pending: boolean): ReceiptState | "pending" | null =>
  pending ? "pending" : receipt

/** One member's line in the Read by list. */
export const receiptWords = (r: MessageReceipt) =>
  r.readAt !== null ? `Read ${timeLabel(r.readAt)}` : r.deliveredAt !== null ? "Delivered" : "Not delivered"

/** The first row of my message's menu: "Read 14:02" / "Delivered" in a chat, "N read" in a room. Null: loading. */
export const readByLabel = (kind: Conversation["kind"], list: ReadonlyArray<MessageReceipt> | null) => {
  if (list === null) return "…"
  if (kind === "room") return `${list.filter((r) => r.readAt !== null).length} read`
  const r = list[0]
  return r?.readAt != null ? `Read ${timeLabel(r.readAt)}` : r?.deliveredAt != null ? "Delivered" : "Sent"
}
