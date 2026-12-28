// What happened in the Group (someone joined, left, was removed, got a role; it was renamed; a message was pinned): a
// line between the messages. Names open the profile, a pinned message's words go to it.
import { directory, flowPinsOf, type Store, timeLabel, whoOf } from "@nawah/client"
import { GroupEvent, type Message } from "@nawah/contracts"
import { Option, Schema } from "effect"
import { Fragment, type ReactNode } from "react"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { openSheet } from "../../../app/ui.ts"
import { apart, cn, pressRow } from "../../../ui/index.ts"
import { GlassFill } from "../../../ui/GlassFill"
import { jumpToMessage } from "../jump.ts"
import { Line } from "./lines.tsx"
import { reach } from "./reach.ts"

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(GroupEvent))

/** The event in a notice's body, or none for a kind this app doesn't know yet (it shows nothing then). */
export const groupEventOf = (m: Message): GroupEvent | null => Option.getOrNull(decode(m.body))

/** The sentence's key and its words; `{actor}` and `{member}` become names that open the profile. */
const sentence = (e: GroupEvent): { key: Parameters<typeof t>[0]; words: Record<string, string> } => {
  switch (e.type) {
    case "joined":
      return { key: "notice.joined", words: {} }
    case "added":
      return { key: "notice.added", words: {} }
    case "left":
      return { key: "notice.left", words: {} }
    case "removed":
      return {
        key: e.actor
          ? e.banned
            ? "notice.banned"
            : "notice.removed"
          : e.banned
            ? "notice.bannedBare"
            : "notice.removedBare",
        words: {},
      }
    case "role":
      return { key: e.on ? "notice.roleOn" : "notice.roleOff", words: { role: e.role } }
    case "renamed":
      return { key: "notice.renamed", words: { name: e.name } }
    case "photo":
      return { key: e.removed ? "notice.photoRemoved" : "notice.photo", words: {} }
    case "pinned":
      return { key: "notice.pinned", words: {} }
  }
}

/** The pinned message, from the flow's pins or what's loaded; null when neither has it (unpinned and not loaded). */
const pinnedMessage = (store: Store, notice: Message, messageId: string) =>
  flowPinsOf(store, notice.conversationId, notice.threadRootId)?.find((p) => p.message.id === messageId)?.message ??
  [
    ...(store.messages[notice.conversationId] ?? []),
    ...(notice.threadRootId ? (store.threads[notice.threadRootId] ?? []) : []),
  ].find((m) => m.id === messageId) ??
  null

/** Splits a translated sentence on `{actor}`, `{member}` and `{excerpt}`, putting the given nodes there. */
const fill = (text: string, slots: Record<string, ReactNode>): ReactNode =>
  text.split(/(\{actor\}|\{member\}|\{excerpt\})/).map((part, i) => {
    const slot = /^\{(actor|member|excerpt)\}$/.exec(part)?.[1]
    return <Fragment key={i}>{slot ? slots[slot] : part}</Fragment>
  })

export const GroupNotice = ({ message: m, event }: { message: Message; event: GroupEvent }) => {
  const { store } = useSessionState()
  const session = useSession()
  const dir = directory(store)
  const name = (id: string): ReactNode => (
    <button
      type="button"
      data-sender-open={id}
      className={cn("relative inline rounded-tight font-semibold text-ink hover:underline", reach, pressRow)}
      onClick={() => openSheet({ _tag: "Profile", id })}
    >
      <bdi>{apart(whoOf(dir, id).name)}</bdi>
    </button>
  )
  const { key, words } = sentence(event)
  // The names go in after translating, so a name with "{" in it stays text.
  const text = t(key, { ...words, actor: "{actor}", member: "{member}", excerpt: "{excerpt}" })
  const target = event.type === "pinned" ? pinnedMessage(store, m, event.message) : null
  const excerpt =
    event.type === "pinned" ? (
      target ? (
        // Not a <button>, which stays one box and can't wrap inside the quotes. Its own direction, so a long one is cut at
        // its end.
        <bdi
          role="button"
          tabIndex={0}
          className={cn("cursor-pointer rounded-tight font-semibold text-ink hover:underline", pressRow)}
          onClick={() => jumpToMessage(session, target)}
          onKeyDown={(k) => {
            if (k.key !== "Enter" && k.key !== " ") return
            k.preventDefault()
            jumpToMessage(session, target)
          }}
        >
          {apart(event.excerpt || t("pins.empty"))}
        </bdi>
      ) : (
        <bdi className="font-semibold text-ink">{apart(event.excerpt || t("pins.empty"))}</bdi>
      )
    ) : null
  return (
    <Line>
      <span
        data-notice={event.type}
        data-glass=""
        className="talk-pill relative inline-block max-w-[min(90%,440px)] rounded-control px-3 py-1 text-center text-meta text-ink-2"
      >
        <GlassFill line radius={14} />
        {/* Only what was pinned can be long. Cut short, the line would also cut how far a press reaches the names in it. */}
        <span className={cn("relative wrap-anywhere", event.type === "pinned" && "line-clamp-3")}>
          {fill(text, {
            actor: "actor" in event && event.actor ? name(event.actor) : null,
            member: "member" in event ? name(event.member) : null,
            excerpt,
          })}
          <time className="sr-only">, {timeLabel(m.createdAt)}</time>
        </span>
      </span>
    </Line>
  )
}
