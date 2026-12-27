// How much a chat, a Group or a Room tells me, saved: the only way to change it, from its menu, its page or Settings.
import { type ChatRef, chatRefKey, type NotifyLevel } from "@nawah/contracts"
import { inStore, saveInTurn } from "../../session/saveInTurn.ts"
import type { Session } from "../../session/session.ts"
import { isRow, levelOf, withLevel } from "./levels.ts"

/** null: a Room follows its Group again; a chat tells me all. Shows at once; rejects when it didn't save. */
export const saveLevel = (session: Session, chat: ChatRef, to: NotifyLevel | null) => {
  // A chat without an answer of its own is on "all"; a Room without one follows its Group.
  const row = isRow(session.getState().store, chat)
  const level = row ? (to ?? "all") : to
  return saveInTurn(
    inStore<{ readonly level: NotifyLevel | null }>(
      session,
      `level:${chatRefKey(chat)}`,
      (s) => ({ level: levelOf(s, chat) }),
      (s, next) => withLevel(s, chat, next.level),
    ),
    () => ({ level }),
    (next) =>
      session.call("chats.setLevel", { chat, level: row && next.level === "all" ? null : next.level }).then(() => next),
  )
}
