// Settings › Chat folders (Telegram's): All chats fixed first, my folders (drag to reorder, tap to edit), Create a
// folder, and suggested folders with Add.
import {
  canCreateFolder,
  folderRows,
  moveItem,
  openSuggestions,
  SUGGESTED_FOLDERS,
  type SuggestedFolder,
  suggestedDraft,
} from "@nawah/client"
import { MAX_FOLDERS } from "@nawah/contracts"
import { useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { type AllKey, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon } from "../../ui/index.ts"
import { Chevron, SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { useFolderActions } from "./actions.ts"
import { DragRow, FolderIcon } from "./parts.tsx"

const ROW = 60

const SUGGESTION_WORDS: Record<SuggestedFolder, readonly [AllKey, AllKey]> = {
  unread: ["folders.sugUnread", "folders.sugUnreadSub"],
  people: ["folders.sugPeople", "folders.sugPeopleSub"],
  groups: ["folders.sugGroups", "folders.sugGroupsSub"],
  bots: ["folders.sugBots", "folders.sugBotsSub"],
}

export const chatCount = (n: number) =>
  n === 0 ? t("folders.noChats") : n === 1 ? t("folders.oneChat") : t("folders.chats", { count: n })

export const FoldersPage = () => {
  const { store } = useSessionState()
  const act = useFolderActions()
  const [adding, setAdding] = useState<SuggestedFolder | null>(null)
  const folders = store.folders.folders
  const now = Date.now()
  const canCreate = canCreateFolder(store)
  const suggestions = openSuggestions(
    store,
    SUGGESTED_FOLDERS.map((s) => [s, t(SUGGESTION_WORDS[s][0])] as const),
  )
  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup
        title={t("folders.mine")}
        {...(canCreate ? {} : { hint: t("folders.limit", { max: MAX_FOLDERS }) })}
      >
        <li
          className="flex items-center gap-3 border-b border-[var(--rule)] pe-3.5 text-sm last:border-b-0"
          style={{ height: ROW }}
        >
          <span className="w-9 shrink-0" />
          <span
            aria-hidden="true"
            className="-ms-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"
          >
            <Icon name="chat" size={17} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{t("folders.all")}</span>
            <span className="block truncate text-xs text-[var(--muted)]">{t("folders.allSub")}</span>
          </span>
        </li>
        {folders.map((f, i) => (
          <DragRow
            key={f.id}
            index={i}
            count={folders.length}
            height={ROW}
            label={t("folders.drag", { name: f.name })}
            onMove={(to) => void act.reorder(moveItem(folders, i, to).map((x) => x.id))}
          >
            <button
              type="button"
              onClick={() => openSheet({ _tag: "EditFolder", folderId: f.id })}
              className="flex h-full min-w-0 flex-1 items-center gap-3 pe-3.5 text-start text-sm transition-colors outline-none hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]"
            >
              <FolderIcon emoji={f.emoji} />
              <span className="min-w-0 flex-1">
                <span dir="auto" className="block truncate font-medium">
                  {f.name}
                </span>
                <span className="block truncate text-xs text-[var(--muted)]">
                  {chatCount(folderRows(store, f.id, now).length)}
                </span>
              </span>
              <Chevron />
            </button>
          </DragRow>
        ))}
        {canCreate ? (
          <SettingsRow
            icon="plus"
            tone="accent"
            label={t("folders.create")}
            onClick={() => openSheet({ _tag: "EditFolder", folderId: null })}
          />
        ) : (
          <li className="flex min-h-12 items-center gap-3 px-3.5 py-2.5 text-sm text-[var(--muted)]">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--surface-2)]">
              <Icon name="plus" size={16} />
            </span>
            <span aria-disabled="true">{t("folders.create")}</span>
          </li>
        )}
      </SettingsGroup>
      {suggestions.length > 0 && canCreate ? (
        <SettingsGroup title={t("folders.suggested")}>
          {suggestions.map(([s, name]) => {
            const draft = suggestedDraft(s, name)
            return (
              <SettingsRow
                key={s}
                lead={<FolderIcon emoji={draft.emoji} />}
                label={name}
                sub={t(SUGGESTION_WORDS[s][1])}
                trailing={
                  <Button
                    variant="primary"
                    className="h-8 px-3"
                    disabled={adding !== null}
                    onClick={() => {
                      setAdding(s)
                      void act.save(null, draft).finally(() => setAdding(null))
                    }}
                  >
                    {t("common.add")}
                  </Button>
                }
              />
            )
          })}
        </SettingsGroup>
      ) : null}
    </div>
  )
}
