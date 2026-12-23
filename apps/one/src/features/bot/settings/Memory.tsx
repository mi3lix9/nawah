// Bot settings › Memory: what the Bot keeps in mind (`agents.notes`, one Markdown text) as separate items to add, edit
// and delete, or all of it as text. The Bot writes there too, so every save starts from the newest text and makes only
// its own change to it (packages/client/src/botMemory.ts). A Bot has one memory for its Bot Chat and one for each Group
// (`groupId`), never mixed.
import {
  applyMemoryChange,
  type MemoryChange,
  type MemoryItem,
  notesKey,
  notesOf,
  parseMemory,
  saveNotes,
  withNotes,
} from "@nawah/client"
import { type Bot, type GroupId, MAX_NOTES_LENGTH } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { useEffect, useRef, useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { Button, Icon, IconButton, Textarea, useToast } from "../../../ui/index.ts"
import type { useLoad } from "../../agents/data.ts"
import { NoRows, Note, Page, PageHead, type PageProps, rowClass, SmallButton } from "./parts.tsx"
import { draftText, dropDraft, setDraftText, trackSave, useSavedText } from "./save.ts"

/** The newest text can't take this change: the item is gone from it, or (as text) the Bot wrote meanwhile. */
class Changed extends Error {}

/** Whose memory, and where. */
interface Home {
  readonly botId: Bot["id"]
  readonly groupId: GroupId | null
}

/** The write each memory's next one waits for. */
const writing = new Map<string, Promise<unknown>>()

/** One write at a time: reads the memory as it is now, makes the change, saves. */
const write = (session: Session, { botId, groupId }: Home, make: (now: string) => string | null): Promise<void> => {
  const key = notesKey(botId, groupId)
  const run = async () => {
    const now = await session.call("agents.notes", { botId, ...(groupId === null ? {} : { groupId }) })
    session.update((s) => withNotes(s, key, now))
    const notes = make(now)
    if (notes === null) throw new Changed(t("bs.memoryChanged"))
    if (notes.length > MAX_NOTES_LENGTH) throw new Error(t("bs.memoryFull", { max: formatNumber(MAX_NOTES_LENGTH) }))
    if (notes === now) return
    session.update(await session.run((call) => saveNotes(call, botId, groupId, notes)))
  }
  const done = (writing.get(key) ?? Promise.resolve()).then(run)
  writing.set(
    key,
    done.catch(() => {}),
  )
  return trackSave(botId, done)
}

/** An item's words while they are written: saved when left, Escape puts them back. */
const ItemField = ({
  draftKey,
  text,
  save,
  close,
}: {
  draftKey: string
  text: string
  save: (text: string) => Promise<boolean>
  close: () => void
}) => {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const field = useSavedText({
    key: draftKey,
    saved: text,
    save,
    resend: true,
    clean: (s) => s.trim() || null,
  })
  const leave = () => void field.commit().then((ok) => ok && close())
  useEffect(() => ref.current?.focus?.(), [])
  return (
    <div className="flex flex-1 items-end gap-2 py-1">
      <Textarea
        ref={ref}
        aria-label={t("bs.memoryItem")}
        placeholder={t("bs.memoryPlaceholder")}
        dir="auto"
        rows={2}
        maxLength={MAX_NOTES_LENGTH}
        value={field.value}
        onChange={(e) => field.set(e.currentTarget.value)}
        onBlur={leave}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault()
            leave()
          } else if (e.key === "Escape") {
            // Only this field: the pop-up stays open.
            e.preventDefault()
            e.stopPropagation()
            field.drop()
            close()
          }
        }}
      />
      {/* Pressing it leaves the field, which saves. */}
      <Button variant="secondary" className="h-9 px-3 max-md:h-11" onClick={leave}>
        {t("bs.done")}
      </Button>
    </div>
  )
}

const itemKey = (home: string, i: Pick<MemoryItem, "line" | "nth">) => `${home}:memory:${i.nth}:${i.line}`

export const Memory = ({
  bot,
  titleRef,
  load,
  groupId = null,
}: PageProps & {
  load: ReturnType<typeof useLoad>
  /** Its memory in this Group; null: in its Bot Chat. */
  groupId?: GroupId | null
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const home: Home = { botId: bot.id, groupId }
  const key = notesKey(bot.id, groupId)
  const notes = notesOf(store, bot.id, groupId)
  const addKey = `${key}:memory-add`
  const lostKey = `${key}:memory-lost`
  const textKey = `${key}:memory-text`
  const [editing, setEditing] = useState<string | null>(draftText(addKey) === undefined ? null : addKey)
  const [asText, setAsText] = useState(draftText(textKey) !== undefined)
  // What I typed for an item the Bot took away; kept outside too, for when this closes.
  const [lost, setLost] = useState(draftText(lostKey))

  const change = (c: MemoryChange): Promise<boolean> =>
    write(session, home, (now) => applyMemoryChange(now, c)).then(
      () => true,
      (e: Error) => {
        toast(e.message)
        if (!(e instanceof Changed) || c._tag !== "edit") return false
        // The Bot rewrote or removed the item meanwhile: keep what was typed, apart from the list.
        setDraftText(lostKey, c.text)
        dropDraft(itemKey(key, c))
        setLost(c.text)
        return true
      },
    )

  if (asText && notes !== undefined)
    return <AsText home={home} name={bot.displayName} titleRef={titleRef} notes={notes} back={() => setAsText(false)} />

  const blocks = parseMemory(notes ?? "")
  const forget = () => {
    dropDraft(lostKey)
    setLost(undefined)
  }
  return (
    <Page>
      <PageHead
        titleRef={titleRef}
        title={t("bs.memory")}
        lead={t(groupId === null ? "bs.memoryLead" : "bs.memoryLeadGroup", { name: iso(bot.displayName) })}
        action={
          <Button
            variant="secondary"
            className="max-md:h-11"
            disabled={notes === undefined}
            onClick={() => setEditing(addKey)}
          >
            <Icon name="plus" size={15} />
            {t("common.add")}
          </Button>
        }
      />
      {lost !== undefined ? (
        <div className="mb-3">
          <Note
            action={
              <span className="flex gap-2">
                <SmallButton onClick={() => void change({ _tag: "add", text: lost }).then((ok) => ok && forget())}>
                  {t("bs.memoryAddMine")}
                </SmallButton>
                <SmallButton onClick={forget}>{t("bs.discard")}</SmallButton>
              </span>
            }
          >
            {t("bs.memoryLost")}{" "}
            <span dir="auto" className="block font-semibold">
              {lost}
            </span>
          </Note>
        </div>
      ) : null}
      {editing === addKey ? (
        <div className="mb-3 rounded-xl border border-[var(--rule)] px-3.5 py-1.5">
          <ItemField
            draftKey={addKey}
            text=""
            save={(text) => change({ _tag: "add", text })}
            close={() => setEditing(null)}
          />
        </div>
      ) : null}
      {notes === undefined || blocks.length === 0 ? (
        <NoRows load={notes === undefined ? load : null} empty={t("bs.memoryEmpty", { name: iso(bot.displayName) })} />
      ) : (
        <ul
          aria-label={t("bs.memory")}
          className="flex flex-col divide-y divide-[var(--rule)] overflow-hidden rounded-xl border border-[var(--rule)]"
        >
          {blocks.map((b) =>
            b._tag === "heading" ? (
              <li key={b.start} className="bg-[var(--surface-2)] px-3.5 py-1.5">
                <h4 dir="auto" className="text-[13px] font-semibold text-[var(--ink-2)]">
                  {b.text}
                </h4>
              </li>
            ) : b._tag === "raw" ? (
              <li key={b.start} className="px-3.5 py-2.5">
                <pre
                  dir="auto"
                  className="font-mono text-xs leading-relaxed whitespace-pre-wrap text-[var(--ink-2)] [overflow-wrap:anywhere]"
                >
                  {b.text}
                </pre>
              </li>
            ) : (
              <li key={itemKey(key, b)} className={rowClass}>
                {editing === itemKey(key, b) ? (
                  <ItemField
                    draftKey={itemKey(key, b)}
                    text={b.text}
                    save={(text) => change({ _tag: "edit", line: b.line, nth: b.nth, text })}
                    close={() => setEditing((e) => (e === itemKey(key, b) ? null : e))}
                  />
                ) : (
                  <>
                    <span dir="auto" className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      {b.text}
                    </span>
                    <span className="flex shrink-0">
                      <IconButton
                        icon="edit"
                        size={16}
                        className="h-8 w-8 max-md:h-11 max-md:w-11"
                        label={t("bs.memoryEdit", { text: b.text })}
                        onClick={() => setEditing(itemKey(key, b))}
                      />
                      <IconButton
                        icon="trash"
                        size={16}
                        className="h-8 w-8 max-md:h-11 max-md:w-11"
                        label={t("bs.memoryDelete", { text: b.text })}
                        onClick={() => void change({ _tag: "delete", line: b.line, nth: b.nth })}
                      />
                    </span>
                  </>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      {notes !== undefined ? (
        <button
          type="button"
          className="mt-3 self-start rounded-md py-1 text-[13px] text-[var(--accent)] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[var(--accent)] max-md:min-h-11"
          onClick={() => setAsText(true)}
        >
          {t("bs.memoryAsText")}
        </button>
      ) : null}
    </Page>
  )
}

/** The whole memory as one text. If the Bot wrote meanwhile, you say whose version stays. */
const AsText = ({
  home,
  name,
  titleRef,
  notes,
  back,
}: Pick<PageProps, "titleRef"> & { home: Home; name: string; notes: string; back: () => void }) => {
  const session = useSession()
  const toast = useToast()
  const key = `${notesKey(home.botId, home.groupId)}:memory-text`
  const baseKey = `${notesKey(home.botId, home.groupId)}:memory-base`
  // The text mine was started from, while there is a change to save (one kept from before still knows its own).
  const [base, showBase] = useState(draftText(baseKey))
  const baseNow = useRef(base)
  const sending = useRef(0)
  const setBase = (text: string | undefined) => {
    if (text === undefined) dropDraft(baseKey)
    else setDraftText(baseKey, text)
    baseNow.current = text
    showBase(text)
  }
  const forget = () => {
    setBase(undefined)
    setClash(false)
  }
  const [clash, setClash] = useState(false)
  const save = (text: string, force: boolean) => {
    sending.current++
    // Read when its turn comes: a save of mine before it moves the base.
    return write(session, home, (now) => (force || now === (baseNow.current ?? notes) ? text : null)).then(
      () => {
        sending.current--
        // Typed on since: that starts from what was just saved.
        if (draftText(key) === undefined || draftText(key) === text) forget()
        else setBase(text)
        return true
      },
      (e: Error) => {
        sending.current--
        if (e instanceof Changed) setClash(true)
        toast(e.message)
        return false
      },
    )
  }
  const field = useSavedText({ key, saved: base ?? notes, save: (text) => save(text, false), resend: true })
  const near = field.value.length > MAX_NOTES_LENGTH * 0.9
  return (
    <Page>
      <PageHead
        titleRef={titleRef}
        title={t("bs.memory")}
        lead={t("bs.memoryTextLead")}
        action={
          <Button
            variant="secondary"
            className="max-md:h-11"
            onClick={() => void field.commit().then((ok) => ok && back())}
          >
            {t("bs.memoryAsItems")}
          </Button>
        }
      />
      {clash ? (
        <div className="mb-3">
          <Note
            action={
              <span className="flex gap-2">
                <SmallButton
                  onClick={() => {
                    const text = field.value
                    void save(text, true).then((ok) => {
                      if (ok) field.drop()
                    })
                  }}
                >
                  {t("bs.memoryKeepMine")}
                </SmallButton>
                <SmallButton
                  onClick={() => {
                    field.drop()
                    forget()
                  }}
                >
                  {t("bs.memoryTakeTheirs")}
                </SmallButton>
              </span>
            }
          >
            {t("bs.memoryClash", { name: iso(name) })}
          </Note>
        </div>
      ) : null}
      <Textarea
        dir="auto"
        aria-label={t("bs.memory")}
        maxLength={MAX_NOTES_LENGTH}
        className="min-h-64 flex-1 resize-none font-mono text-[13px] leading-relaxed"
        value={field.value}
        onChange={(e) => {
          const text = e.currentTarget.value
          // Back to where it started: nothing to save, and what the Bot writes shows again.
          if (text === base && sending.current === 0) {
            field.drop()
            return forget()
          }
          if (base === undefined) setBase(notes)
          field.set(text)
        }}
        onBlur={() => void field.commit()}
      />
      {near ? (
        <p className="mt-1 text-end text-xs text-[var(--muted)] tabular-nums">
          {t("recipe.chars", { count: formatNumber(field.value.length), max: formatNumber(MAX_NOTES_LENGTH) })}
        </p>
      ) : null}
    </Page>
  )
}
