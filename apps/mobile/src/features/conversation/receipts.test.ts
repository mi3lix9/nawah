import { describe, expect, it } from "@effect/vitest"
import { timeLabel } from "@nawah/client"
import type { MessageReceipt } from "@nawah/contracts"
import { metaChecks, readByLabel, receiptWords } from "./receipts.ts"

const T = new Date(2026, 11, 17, 14, 2).getTime()
const r = (o: { memberId: string; deliveredAt?: number; readAt?: number }): MessageReceipt =>
  ({ deliveredAt: null, readAt: null, ...o }) as MessageReceipt

describe("metaChecks", () => {
  it("is the clock while pending, else the receipt, and nothing for messages without checks", () => {
    expect(metaChecks(null, true)).toBe("pending")
    expect(metaChecks("sent", false)).toBe("sent")
    expect(metaChecks("delivered", false)).toBe("delivered")
    expect(metaChecks("read", false)).toBe("read")
    expect(metaChecks(null, false)).toBeNull()
  })
})

describe("readByLabel", () => {
  it("a chat or Bot chat says when it was read, else Delivered, else Sent", () => {
    expect(readByLabel("chat", [r({ memberId: "p_s", deliveredAt: T, readAt: T })])).toBe(`Read ${timeLabel(T)}`)
    expect(readByLabel("bot-chat", [r({ memberId: "b_a", deliveredAt: T })])).toBe("Delivered")
    expect(readByLabel("chat", [r({ memberId: "p_s" })])).toBe("Sent")
    expect(readByLabel("chat", [])).toBe("Sent")
  })

  it("a room counts its readers", () => {
    const list = [
      r({ memberId: "p_a", deliveredAt: T, readAt: T }),
      r({ memberId: "p_b", deliveredAt: T, readAt: T }),
      r({ memberId: "p_c", deliveredAt: T }),
    ]
    expect(readByLabel("room", list)).toBe("2 read")
    expect(readByLabel("room", [])).toBe("0 read")
  })

  it("is an ellipsis while the list loads", () => {
    expect(readByLabel("room", null)).toBe("…")
    expect(readByLabel("chat", null)).toBe("…")
  })
})

describe("receiptWords", () => {
  it("is the read time, else Delivered, else Not delivered", () => {
    expect(receiptWords(r({ memberId: "p_a", deliveredAt: T, readAt: T }))).toBe(`Read ${timeLabel(T)}`)
    expect(receiptWords(r({ memberId: "p_a", deliveredAt: T }))).toBe("Delivered")
    expect(receiptWords(r({ memberId: "p_a" }))).toBe("Not delivered")
  })
})
