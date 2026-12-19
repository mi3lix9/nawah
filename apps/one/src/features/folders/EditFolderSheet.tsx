// New folder / Edit folder (Telegram's): name with an emoji icon, included chats (types and single chats), excluded
// chats (Read and Muted rules and single chats), the folder's pins, Delete. "Add chats" and "Remove chats" open the
// chat picker in the same sheet. SheetHost frames it.
import {
  draftOf,
  draftProblem,
  emptyDraft,
  folderById,
  homeRowRef,
  homeRowTitle,
  moveItem,
  pushRecent,
  toggleRef,
} from "@nawah/client"
import {
  type ChatRef,
  chatRefKey,
  FOLDER_NAME_MAX,
  type FolderDraft,
  type FolderTypes,
  type HomeRow,
  sameChat,
} from "@nawah/contracts"
import { useState } from "react"
import { openSheet, type Sheet, setUi, useUi } from "../../app/ui.ts"
import { type AllKey, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { AlertDialog, Button, cn, Icon, type IconName, Popover, SearchField } from "../../ui/index.ts"
import { EmojiPicker } from "../conversation/composer/EmojiPicker.tsx"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { useFolderActions } from "./actions.ts"
import { ChatAvatar, DragRow } from "./parts.tsx"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>
const close = () => openSheet(null)

const TYPES: ReadonlyArray<readonly [keyof FolderTypes, AllKey, IconName]> = [
  ["contacts", "folders.type.contacts", "user"],
  ["nonContacts", "folders.type.nonContacts", "userPlus"],
  ["groups", "folders.type.groups", "users"],
  ["bots", "folders.type.bots", "bot"],
]
const RULES: ReadonlyArray<readonly ["excludeRead" | "excludeMuted", AllKey, IconName]> = [
  ["excludeRead", "folders.rule.read", "checkCheck"],
  ["excludeMuted", "folders.rule.muted", "bellOff"],
]

export const editFolderTitle = (s: Of<"EditFolder">) => t(s.folderId === null ? "folders.new" : "folders.editOne")

const rowOf = (home: ReadonlyArray<HomeRow>, ref: ChatRef) => home.find((r) => sameChat(homeRowRef(r), ref))

const Remove = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button
    type="button"
    aria-label={t("folders.remove", { name })}
    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
    onClick={onClick}
  >
    <Icon name="close" size={15} />
  </button>
)

const TypeLead = ({ icon }: { icon: IconName }) => (
  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)]">
    <Icon name={icon} size={16} />
  </span>
)

export const EditFolderSheet = ({ s }: { s: Of<"EditFolder"> }) => {
  const { store } = useSessionState()
  const act = useFolderActions()
  const existing = folderById(store, s.folderId)
  const [draft, setDraft] = useState<FolderDraft>(() => (existing ? draftOf(existing) : (s.preset ?? emptyDraft())))
  const [picking, setPicking] = useState<"include" | "exclude" | null>(s.pick ?? null)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const recent = useUi((u) => u.recentEmoji)
  const set = (patch: Partial<FolderDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const problem = draftProblem(draft)
  const length = [...draft.name].length

  if (picking)
    return <ChatPicker target={picking} draft={draft} set={set} done={() => setPicking(null)} home={store.home} />

  const save = () => {
    setTried(true)
    if (problem || busy) return
    setBusy(true)
    void act.save(existing?.id ?? null, draft).then((f) => {
      setBusy(false)
      if (f) {
        close()
        if (!existing) setUi({ folderId: f.id })
      }
    })
  }
  const chatRows = (list: ReadonlyArray<ChatRef>, key: "include" | "exclude") =>
    list.map((ref) => {
      const row = rowOf(store.home, ref)
      if (!row) return null
      const name = homeRowTitle(row)
      return (
        <SettingsRow
          key={chatRefKey(ref)}
          lead={<ChatAvatar row={row} size={28} />}
          label={<span dir="auto">{name}</span>}
          trailing={<Remove name={name} onClick={() => set({ [key]: toggleRef(draft[key], ref) })} />}
        />
      )
    })
  const pinned = draft.pinned.flatMap((ref) => {
    const row = rowOf(store.home, ref)
    return row ? [{ ref, row }] : []
  })
  return (
    <form
      className="flex flex-col gap-5 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <section className="flex flex-col gap-1.5">
        <label htmlFor="folder-name" className="px-1 text-[13px] font-medium text-[var(--muted)]">
          {t("folders.name")}
        </label>
        <div
          className={cn(
            "flex h-11 items-center gap-1 rounded-lg border bg-[var(--bg)] ps-1.5 pe-3 shadow-xs focus-within:ring-3 focus-within:ring-[var(--accent-soft)]",
            tried && problem?.startsWith("folders.name")
              ? "border-[var(--danger)]"
              : "border-[var(--rule-strong)] focus-within:border-[var(--accent)]",
          )}
        >
          <Popover
            label={t("chooseEmoji")}
            open={emojiOpen}
            onOpenChange={setEmojiOpen}
            align="start"
            // No display class here: a closed popover hides by the browser's display:none.
            className="h-80 w-[min(100vw-24px,340px)] overflow-hidden p-0"
            trigger={
              <button
                type="button"
                aria-label={t("chooseEmoji")}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--surface-2)] text-lg text-[var(--muted)] hover:bg-[var(--hover)]"
              >
                {draft.emoji ?? <Icon name="folder" size={17} />}
              </button>
            }
          >
            <div className="flex h-full flex-col">
              <EmojiPicker
                recent={recent}
                onPick={(emoji) => {
                  set({ emoji })
                  setUi((u) => ({ recentEmoji: pushRecent(u.recentEmoji, emoji) }))
                  setEmojiOpen(false)
                }}
              />
              {draft.emoji ? (
                <button
                  type="button"
                  className="shrink-0 border-t border-[var(--rule)] py-2 text-sm text-[var(--muted)] hover:bg-[var(--hover)]"
                  onClick={() => {
                    set({ emoji: null })
                    setEmojiOpen(false)
                  }}
                >
                  {t("folders.noEmoji")}
                </button>
              ) : null}
            </div>
          </Popover>
          <input
            id="folder-name"
            dir="auto"
            autoFocus={existing === null && !s.preset}
            placeholder={t("folders.namePlaceholder")}
            className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-[15px] outline-none placeholder:text-[var(--muted)]"
            value={draft.name}
            onChange={(e) => set({ name: e.currentTarget.value })}
          />
          <span
            aria-live="polite"
            className={cn(
              "shrink-0 text-xs tabular-nums",
              length > FOLDER_NAME_MAX ? "text-[var(--danger)]" : "text-[var(--muted)]",
            )}
          >
            {`${length}/${FOLDER_NAME_MAX}`}
          </span>
        </div>
        {tried && problem ? (
          <p role="alert" className="px-1 text-xs text-[var(--danger)]">
            {t(problem)}
          </p>
        ) : (
          <p className="px-1 text-xs text-[var(--muted)]">{t("folders.emojiHint")}</p>
        )}
      </section>

      <SettingsGroup title={t("folders.included")} hint={t("folders.includedHint")}>
        <SettingsRow icon="plus" tone="accent" label={t("folders.addChats")} onClick={() => setPicking("include")} />
        {TYPES.filter(([k]) => draft.types[k]).map(([k, label, icon]) => (
          <SettingsRow
            key={k}
            lead={<TypeLead icon={icon} />}
            label={t(label)}
            trailing={<Remove name={t(label)} onClick={() => set({ types: { ...draft.types, [k]: false } })} />}
          />
        ))}
        {chatRows(draft.include, "include")}
      </SettingsGroup>

      <SettingsGroup title={t("folders.excluded")} hint={t("folders.excludedHint")}>
        <SettingsRow
          icon="minus"
          tone="accent"
          label={t("folders.removeChats")}
          onClick={() => setPicking("exclude")}
        />
        {RULES.filter(([k]) => draft[k]).map(([k, label, icon]) => (
          <SettingsRow
            key={k}
            lead={<TypeLead icon={icon} />}
            label={t(label)}
            trailing={<Remove name={t(label)} onClick={() => set({ [k]: false })} />}
          />
        ))}
        {chatRows(draft.exclude, "exclude")}
      </SettingsGroup>

      {pinned.length > 0 ? (
        <SettingsGroup title={t("folders.pinnedHere")} hint={t("folders.pinnedHint", { max: 5, perFolder: 100 })}>
          {pinned.map(({ ref, row }, i) => (
            <DragRow
              key={chatRefKey(ref)}
              index={i}
              count={pinned.length}
              height={52}
              label={t("folders.drag", { name: homeRowTitle(row) })}
              onMove={(to) => set({ pinned: moveItem(pinned, i, to).map((p) => p.ref) })}
            >
              <span className="flex min-w-0 flex-1 items-center gap-3 pe-2 text-sm">
                <ChatAvatar row={row} size={28} />
                <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
                  {homeRowTitle(row)}
                </span>
                <Remove name={homeRowTitle(row)} onClick={() => set({ pinned: toggleRef(draft.pinned, ref) })} />
              </span>
            </DragRow>
          ))}
        </SettingsGroup>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        {existing ? (
          <Button
            variant="ghost"
            className="me-auto text-[var(--danger)]! hover:text-[var(--danger)]!"
            onClick={() => setConfirm(true)}
          >
            {t("folders.delete")}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={busy}>
          {existing ? t("common.save") : t("folders.create")}
        </Button>
      </div>
      {existing ? (
        <AlertDialog
          open={confirm}
          onOpenChange={setConfirm}
          title={t("folders.deleteName", { name: existing.name })}
          description={t("folders.deleteBody")}
          confirmLabel={t("folders.delete")}
          cancelLabel={t("common.cancel")}
          danger
          onConfirm={() => void act.remove(existing.id).then(close)}
        />
      ) : null}
    </form>
  )
}

/** Add chats (include) or Remove chats (exclude): chat types or rules, then every chat, multi-select. */
const ChatPicker = ({
  target,
  draft,
  set,
  done,
  home,
}: {
  target: "include" | "exclude"
  draft: FolderDraft
  set: (patch: Partial<FolderDraft>) => void
  done: () => void
  home: ReadonlyArray<HomeRow>
}) => {
  const [query, setQuery] = useState("")
  const q = query.trim().toLowerCase()
  const other = target === "include" ? "exclude" : "include"
  const rows = home.filter((r) => q === "" || homeRowTitle(r).toLowerCase().includes(q))
  const toggle = (ref: ChatRef) => {
    const on = draft[target].some((c) => sameChat(c, ref))
    // A chat is in one list at most.
    set({
      [target]: toggleRef(draft[target], ref),
      ...(on ? {} : { [other]: draft[other].filter((c) => !sameChat(c, ref)) }),
    })
  }
  const option = (key: string, on: boolean, lead: React.ReactNode, label: string, onClick: () => void) => (
    <li key={key}>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start text-[15px] transition-colors hover:bg-[var(--hover)]"
        onClick={onClick}
      >
        {lead}
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {label}
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
            on ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "border border-[var(--rule-strong)]",
          )}
        >
          {on ? <Icon name="check" size={13} /> : null}
        </span>
      </button>
    </li>
  )
  return (
    <div className="flex min-h-0 flex-col gap-3 p-5 pt-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={t("common.back")}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--ink-2)] hover:bg-[var(--hover)]"
          onClick={done}
        >
          <Icon name="back" size={20} className="rtl:-scale-x-100" />
        </button>
        <h3 className="min-w-0 flex-1 truncate text-base font-semibold">
          {t(target === "include" ? "folders.addChats" : "folders.removeChats")}
        </h3>
      </div>
      <SearchField label={t("folders.findChat")} value={query} onChange={setQuery} className="h-10" />
      <ul className="-mx-2 flex max-h-[min(55vh,460px)] flex-col overflow-y-auto">
        {q === "" ? (
          <>
            <li className="px-2 pt-1 pb-1 text-xs font-medium text-[var(--muted)]">
              {t(target === "include" ? "folders.chatTypes" : "folders.rules")}
            </li>
            {target === "include"
              ? TYPES.map(([k, label, icon]) =>
                  option(k, draft.types[k], <TypeLead icon={icon} />, t(label), () =>
                    set({ types: { ...draft.types, [k]: !draft.types[k] } }),
                  ),
                )
              : RULES.map(([k, label, icon]) =>
                  option(k, draft[k], <TypeLead icon={icon} />, t(label), () => set({ [k]: !draft[k] })),
                )}
          </>
        ) : null}
        <li className="px-2 pt-3 pb-1 text-xs font-medium text-[var(--muted)]">{t("folders.pickChats")}</li>
        {rows.map((row) => {
          const ref = homeRowRef(row)
          return option(
            chatRefKey(ref),
            draft[target].some((c) => sameChat(c, ref)),
            <ChatAvatar row={row} size={32} />,
            homeRowTitle(row),
            () => toggle(ref),
          )
        })}
      </ul>
      <p className="text-xs text-[var(--muted)]">{t("folders.groupHint")}</p>
      <Button variant="primary" onClick={done}>
        {t("folders.done")}
      </Button>
    </div>
  )
}
