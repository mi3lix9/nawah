// The message box while I ask a Bot privately. It takes the Composer's place rather than being a mode of it, so there
// is nothing here that could post to the chat: no files, voice, reply or thread, and a draft of its own. It looks
// different too: dashed like the private messages, in the Bot's color, with its name, a lock and Cancel.
import {
  askDraft,
  type AskedBot,
  type AskProblem,
  closeAskBox,
  dismissAskClosed,
  seenByOwner,
  withAskDraft,
} from "@nawah/client"
import { MAX_ASK_LENGTH } from "@nawah/contracts"
import { One } from "one"
import { useEffect, useRef, useState } from "react"
import { useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Icon, IconButton, useToast } from "../../ui/index.ts"
import { scrollToId } from "../conversation/reveal.ts"
import { askProblemWords, OwnerNote } from "./PrivateMessages.tsx"

export const AskComposer = ({ bot }: { bot: AskedBot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const { conversationId } = bot
  // Typed here, and kept in the session when the box closes, whatever closed it.
  const [text, setText] = useState(() => askDraft(store, conversationId))
  const typed = useRef(text)
  const change = (next: string) => {
    typed.current = next
    setText(next)
  }
  useEffect(
    () => () => session.update((s) => withAskDraft(s, conversationId, typed.current)),
    [session, conversationId],
  )
  const stop = () => session.update(closeAskBox)
  const field = useRef<{ focus?: () => void } | null>(null)
  useEffect(() => field.current?.focus?.(), [])
  // Reply or Mention asked for the message box: this one gives way.
  const wanted = useUi((u) => (u.composerFocus?.key === conversationId ? u.composerFocus.n : 0))
  const opened = useRef(wanted)
  useEffect(() => {
    if (wanted !== opened.current) session.update(closeAskBox)
  }, [session, wanted])
  const tooLong = text.trim().length > MAX_ASK_LENGTH
  const ready = text.trim() !== "" && !tooLong
  const send = () => {
    if (!ready) return
    const key = session.followUps.ask(bot, text.trim())
    change("")
    // Under the last message, wherever I was reading.
    requestAnimationFrame(() => scrollToId(key))
  }
  const label = t("sum.askPlaceholder", { bot: iso(bot.botName) })
  return (
    <div className="relative shrink-0 px-3 pb-3">
      <section
        aria-label={label}
        data-ask-private=""
        className="flex flex-col gap-2 rounded-3xl border-[1.5px] border-dashed border-[var(--bot)] bg-[var(--bg)] p-2 focus-within:border-solid"
      >
        <div className="flex items-center gap-2 ps-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bot-soft)] text-[var(--bot)]">
            <Icon name="lock" size={15} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col text-[13px] leading-snug">
            <span className="truncate font-semibold text-[var(--bot)]">
              {t("sum.asking", { bot: iso(bot.botName) })}
            </span>
            <span className="truncate text-[var(--ink-2)]">{t("sum.askingHint")}</span>
          </span>
          <Button
            variant="ghost"
            aria-label={t("sum.stopAsking")}
            className="h-9 shrink-0 rounded-full px-3 text-[13px] max-md:h-11"
            onClick={stop}
          >
            {t("common.cancel")}
          </Button>
        </div>
        {session.followUps.first(bot.botId) === null && seenByOwner(store, bot) ? (
          <OwnerNote name={bot.ownerName} />
        ) : null}
        {tooLong ? (
          <p role="alert" className="px-2 text-sm text-[var(--danger)]">
            {t("compose.tooLong", { length: text.trim().length, max: MAX_ASK_LENGTH })}
          </p>
        ) : null}
        <div className="flex items-end gap-2">
          <textarea
            ref={(el) => {
              field.current = el as unknown as { focus?: () => void } | null
            }}
            value={text}
            rows={Math.min(6, text.split("\n").length)}
            aria-label={label}
            placeholder={label}
            dir={text === "" ? undefined : "auto"}
            className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2.5 text-[15px] leading-6 text-[var(--ink)] outline-none placeholder:text-[var(--muted)] max-md:text-[17px]"
            onChange={(e) => change((e.target as unknown as { value: string }).value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault()
                stop()
                return
              }
              // As in the message box: Enter sends on the web, and is a new line on a phone's own keyboard.
              const composing = (e as { nativeEvent?: { isComposing?: boolean } }).nativeEvent?.isComposing === true
              const sends = process.env.ONE_PLATFORM === "web" ? !e.shiftKey : e.metaKey || e.ctrlKey
              if (e.key !== "Enter" || composing || !sends) return
              e.preventDefault()
              send()
            }}
          />
          <button
            type="button"
            aria-label={t("sum.send", { bot: iso(bot.botName) })}
            disabled={!ready}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--bot)] text-[var(--bg)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--bot)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] disabled:opacity-40"
            onClick={send}
          >
            <Icon name="send" size={17} />
          </button>
        </div>
      </section>
    </div>
  )
}

/** Over the message box, after the private one closed by itself: why, and my words, which nobody got. */
export const AskClosed = ({ bot, why }: { bot: AskedBot; why: AskProblem }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const draft = askDraft(store, bot.conversationId).trim()
  const copy = () =>
    void One.Clipboard.setString(draft).then((ok) => toast(ok === false ? t("copyFailed") : t("common.copied")))
  return (
    <div className="relative shrink-0 px-3 pb-2">
      <div
        role="status"
        data-ask-closed=""
        className="flex items-center gap-2 rounded-2xl border-[1.5px] border-dashed border-[color-mix(in_srgb,var(--bot)_50%,var(--bg))] bg-[var(--bg)] py-1.5 ps-3.5 pe-1.5 text-[13px] leading-snug"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span>{askProblemWords(why, bot.botName)}</span>
          {draft ? (
            <span dir="auto" className="truncate text-[var(--muted)]">
              {t("sum.notSent", { text: iso(draft) })}
            </span>
          ) : null}
        </span>
        {draft ? (
          <Button variant="ghost" className="h-9 shrink-0 rounded-full px-3 text-[13px] max-md:h-11" onClick={copy}>
            {t("ctx.copyText")}
          </Button>
        ) : null}
        <IconButton
          icon="close"
          size={16}
          label={t("common.close")}
          className="h-9 w-9 shrink-0 rounded-full max-md:h-11 max-md:w-11"
          onClick={() => session.update(dismissAskClosed)}
        />
      </div>
    </div>
  )
}
