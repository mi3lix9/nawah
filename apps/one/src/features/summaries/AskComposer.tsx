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
import { askProblemWords } from "./PrivateMessages.tsx"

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
        className="flex flex-col overflow-hidden rounded-card border-2 border-dashed border-bot bg-bg focus-within:border-solid"
      >
        <div className="flex items-center gap-3 bg-bot-soft ps-4 pe-1">
          <Icon name="lock" size={20} className="text-bot" />
          <span className="flex min-w-0 flex-1 flex-col py-2">
            <b className="text-sub font-semibold">{t("sum.asking", { bot: iso(bot.botName) })}</b>
            <span className="text-meta text-ink-2">
              {t("sum.askingHint")}
              {seenByOwner(store, bot) ? ` ${t("sum.ownerSees", { owner: iso(bot.ownerName) })}` : null}
            </span>
          </span>
          <IconButton icon="close" label={t("sum.stopAsking")} onClick={stop} />
        </div>
        {tooLong ? (
          <p role="alert" className="m-0 px-4 pt-2 text-sub text-danger">
            {t("compose.tooLong", { length: text.trim().length, max: MAX_ASK_LENGTH })}
          </p>
        ) : null}
        <div className="flex items-end gap-2 p-2">
          <textarea
            ref={(el) => {
              field.current = el as unknown as { focus?: () => void } | null
            }}
            value={text}
            rows={Math.min(6, text.split("\n").length)}
            aria-label={label}
            placeholder={label}
            dir={text === "" ? undefined : "auto"}
            className="field-sizing-content max-h-40 min-h-hit min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2.5 text-body text-ink outline-none placeholder:text-muted"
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
            className="inline-flex h-hit w-hit shrink-0 items-center justify-center rounded-pill bg-bot text-bg disabled:opacity-40"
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
        role="alert"
        data-ask-closed=""
        className="flex flex-wrap items-center gap-x-3 rounded-card bg-bot-soft ps-4 pe-1 text-ink"
      >
        <Icon name="info" size={20} className="text-warn" />
        <span className="flex min-w-40 flex-1 flex-col py-2">
          <b className="text-sub font-semibold">{askProblemWords(why, bot.botName)}</b>
          {draft ? (
            <span dir="auto" className="line-clamp-2 text-meta text-ink-2">
              {t("sum.notSent", { text: iso(draft) })}
            </span>
          ) : null}
        </span>
        <span className="ms-auto flex items-center">
          {draft ? (
            <Button className="bg-transparent px-3" onClick={copy}>
              <Icon name="copy" size={18} />
              {t("ctx.copyText")}
            </Button>
          ) : null}
          <IconButton icon="close" label={t("common.close")} onClick={() => session.update(dismissAskClosed)} />
        </span>
      </div>
    </div>
  )
}
