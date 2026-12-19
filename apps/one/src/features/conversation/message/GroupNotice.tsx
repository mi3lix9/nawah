// A Group notice (someone joined, left, was removed, got a role; the Group was renamed): a centered pill with a
// colored icon per kind, names that open the profile, and the time on hover. Never a bubble, no actions.
import { directory, flowPinsOf, type Store, timeLabel, whoOf, type Who } from "@nawah/client"
import { GroupEvent, type Message } from "@nawah/contracts"
import { Option, Schema } from "effect"
import { Fragment, type ReactNode } from "react"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { jumpToMessage } from "../pins/actions.ts"
import { Icon, type IconName, Tooltip } from "../../../ui/index.ts"
import type { MessageActions } from "./actions.ts"
import { SenderButton } from "./parts.tsx"

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(GroupEvent))

/** The event in a notice's body, or none for a kind this app doesn't know yet (it shows nothing then). */
export const groupEventOf = (m: Message): GroupEvent | null => Option.getOrNull(decode(m.body))

type Tone = "in" | "out" | "removed" | "role" | "bot" | "group"

/** Icon color and its soft circle, by what happened. */
const TONES: Record<Tone, string> = {
  in: "text-[var(--ok)] bg-[color-mix(in_srgb,var(--ok)_18%,transparent)]",
  out: "text-[var(--muted)] bg-[var(--surface-2)]",
  removed: "text-[var(--danger)] bg-[var(--danger-soft)]",
  role: "text-[var(--warn)] bg-[var(--warn-soft)]",
  bot: "text-[var(--bot)] bg-[var(--bot-soft)]",
  group: "text-[var(--accent)] bg-[var(--accent-soft)]",
}

const look = (e: GroupEvent): { icon: IconName; tone: Tone } => {
  switch (e.type) {
    case "joined":
      return { icon: "login", tone: "in" }
    case "added":
      return { icon: e.member.startsWith("b_") ? "bot" : "userPlus", tone: e.member.startsWith("b_") ? "bot" : "in" }
    case "left":
      return { icon: "logout", tone: "out" }
    case "removed":
      return { icon: e.banned ? "ban" : "userMinus", tone: "removed" }
    case "role":
      return { icon: "shield", tone: "role" }
    case "renamed":
      return { icon: "edit", tone: "group" }
    case "photo":
      return { icon: "image", tone: "group" }
    case "pinned":
      return { icon: "pin", tone: "group" }
  }
}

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

/** A long excerpt is cut short in the pill (the whole text is the message itself). */
const EXCERPT = 60

/** Splits a translated sentence on `{actor}`, `{member}` and `{excerpt}`, putting the given nodes there. */
const fill = (text: string, slots: Record<string, ReactNode>): ReactNode =>
  text.split(/(\{actor\}|\{member\}|\{excerpt\})/).map((part, i) => {
    const slot = /^\{(actor|member|excerpt)\}$/.exec(part)?.[1]
    return <Fragment key={i}>{slot ? slots[slot] : part}</Fragment>
  })

export const GroupNotice = ({
  message: m,
  event,
  act,
}: {
  message: Message
  event: GroupEvent
  act: MessageActions
}) => {
  const { store } = useSessionState()
  const session = useSession()
  const dir = directory(store)
  const name = (id: string): ReactNode => {
    const who: Who = whoOf(dir, id)
    return (
      <SenderButton who={who} act={act} dir="auto" className="font-semibold text-[var(--ink)] hover:underline">
        {who.name}
      </SenderButton>
    )
  }
  const { icon, tone } = look(event)
  const { key, words } = sentence(event)
  // The names go in after translating, so a name with "{" in it stays text.
  const text = t(key, { ...words, actor: "{actor}", member: "{member}", excerpt: "{excerpt}" })
  // A pin notice: the excerpt jumps to the pinned message.
  const excerpt =
    event.type === "pinned"
      ? (() => {
          const short = event.excerpt.length > EXCERPT ? `${event.excerpt.slice(0, EXCERPT).trimEnd()}…` : event.excerpt
          const target = pinnedMessage(store, m, event.message)
          const go = () => target && jumpToMessage(session, target)
          // Inline (not a <button>, which wraps as one box), so a long pill truncates inside the quote.
          return target ? (
            <span
              role="button"
              tabIndex={0}
              dir="auto"
              className="cursor-pointer font-medium text-[var(--ink)] hover:underline"
              onClick={go}
              onKeyDown={(k) => (k.key === "Enter" || k.key === " ") && (k.preventDefault(), go())}
            >
              {short || t("pins.empty")}
            </span>
          ) : (
            <span dir="auto" className="font-medium text-[var(--ink)]">
              {short || t("pins.empty")}
            </span>
          )
        })()
      : null
  return (
    <li data-notice={event.type} className="flex justify-center px-4 py-1">
      <Tooltip label={timeLabel(m.createdAt)}>
        <p
          role="status"
          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--rule)] bg-[var(--bg)] py-1 ps-1 pe-3 text-xs leading-4 text-[var(--ink-2)]"
        >
          <span className={`grid size-[18px] shrink-0 place-items-center rounded-full ${TONES[tone]}`}>
            <Icon name={icon} size={11} />
          </span>
          <span dir="auto" className="min-w-0 truncate">
            {fill(text, {
              actor: "actor" in event && event.actor ? name(event.actor) : null,
              member: "member" in event ? name(event.member) : null,
              excerpt,
            })}
          </span>
        </p>
      </Tooltip>
    </li>
  )
}
