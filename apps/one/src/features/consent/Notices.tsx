// Where a chat says that a Bot isn't getting what I write: a strip over the composer until I answered for the Group, and a
// line under a message a Bot didn't read.
import { askAgain, askFor, directory, groupAsk, sameId, whoOf } from "@nawah/client"
import { CONSENT_REF, type Message } from "@nawah/contracts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, press } from "../../ui/index.ts"
import { GlassFill } from "../../ui/GlassFill"
import { Line } from "../conversation/message/lines.tsx"
import { openConsent } from "./ask.ts"

/** A Group with Bots I haven't answered for. It stays until I do; nothing else in the chat waits for it. */
export const ConsentStrip = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const ask = groupAsk(store, conversationId)
  if (!ask) return null
  return (
    <div
      role="note"
      data-glass=""
      data-consent-strip=""
      className="glass relative mx-3 mt-0 mb-2 flex items-center gap-2 rounded-card py-1 ps-4 pe-1 text-sub text-ink-2"
    >
      <GlassFill radius={22} strong />
      <Icon name="bot" size={20} className="relative shrink-0" />
      <span className="relative min-w-0 flex-1 wrap-anywhere">
        {t("consent.groupStrip", { count: ask.bots.length })}
      </span>
      <Button className="relative shrink-0 px-4" onClick={() => openConsent(conversationId, ask)}>
        {t("consent.choose")}
      </Button>
    </div>
  )
}

export const isConsentNotice = (m: Message): boolean => m.kind === "system" && m.ref?.startsWith(CONSENT_REF) === true

/** Whoever it is about can choose from here; the others only read it. */
export const ConsentNotice = ({ message: m }: { message: Message }) => {
  const { store } = useSessionState()
  const who = whoOf(directory(store), m.authorId)
  const mine = sameId(m.ref!.slice(CONSENT_REF.length), store.me?.person.id)
  const ask = mine ? (askAgain(store, m.conversationId) ?? askFor(store, m.conversationId, [`@${who.handle}`])) : null
  return (
    <Line>
      <span
        data-glass=""
        data-consent-notice=""
        className="talk-pill relative inline-flex min-w-0 flex-wrap items-center justify-center gap-x-1.5 rounded-card px-3 text-meta text-ink-2"
      >
        <GlassFill line />
        <span className="relative min-w-0 py-1 text-center wrap-anywhere">
          {t("consent.unread", { bot: iso(who.name) })}
        </span>
        {ask ? (
          <button
            type="button"
            className={cn(
              "relative flex min-h-hit items-center justify-center rounded-pill px-2 font-semibold text-accent-text",
              press,
            )}
            onClick={() => openConsent(m.conversationId, ask)}
          >
            {t("consent.unreadMine")}
          </button>
        ) : null}
      </span>
    </Line>
  )
}
