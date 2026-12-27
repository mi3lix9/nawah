// Settings › Folders: All chats first, my Folders in the order of their tabs, New Folder, and ready ones to add.
import {
  canCreateFolder,
  folderRows,
  openSuggestions,
  pinsOf,
  SUGGESTED_FOLDERS,
  type SuggestedFolder,
  suggestedDraft,
} from "@nawah/client"
import { type Folder, MAX_FOLDERS } from "@nawah/contracts"
import { useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { type AllKey, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Icon, Row, RowGroup, Section } from "../../ui/index.ts"
import { EmojiLead, Lead, Moves, Page, useOffline } from "../settings/pieces.tsx"
import { markSaved } from "../settings/save.ts"
import { useFolderActions } from "./actions.ts"
import { PinnedSheet } from "./PinnedSheet.tsx"

const SUGGESTION_WORDS: Record<SuggestedFolder, readonly [AllKey, AllKey]> = {
  unread: ["folders.sugUnread", "folders.sugUnreadSub"],
  people: ["folders.sugPeople", "folders.sugPeopleSub"],
  groups: ["folders.sugGroups", "folders.sugGroupsSub"],
  bots: ["folders.sugBots", "folders.sugBotsSub"],
}

const FolderLead = ({ emoji }: { emoji: string | null }) =>
  emoji ? <EmojiLead emoji={emoji} /> : <Icon name="folder" size={22} className="mx-0.5 text-ink-2" />

export const FoldersPage = () => {
  const { store } = useSessionState()
  const act = useFolderActions()
  const offline = useOffline()
  const [adding, setAdding] = useState<SuggestedFolder | null>(null)
  const [pins, setPins] = useState(false)
  const folders = store.folders.folders
  const now = Date.now()
  const canCreate = canCreateFolder(store)
  const suggestions = openSuggestions(
    store,
    SUGGESTED_FOLDERS.map((s) => [s, t(SUGGESTION_WORDS[s][0])] as const),
  )
  const holds = (f: Folder) =>
    [
      t("folders.count", { count: folderRows(store, f.id, now).length }),
      f.channels.length ? t("folders.channelCount", { count: f.channels.length }) : null,
    ]
      .filter(Boolean)
      .join(" · ")
  return (
    <Page title={t("set.folders")} root>
      <Lead>{t("folders.lead")}</Lead>
      <Section hint={canCreate ? undefined : t("folders.limit", { max: MAX_FOLDERS })}>
        <RowGroup>
          <Row
            icon="chat"
            label={t("folders.all")}
            sub={t("folders.allSub")}
            value={t("folders.pinnedCount", { count: pinsOf(store, null).length })}
            onClick={() => setPins(true)}
          />
          {folders.map((f, i) => (
            <Row
              key={f.id}
              lead={<FolderLead emoji={f.emoji} />}
              label={<bdi>{f.name}</bdi>}
              sub={holds(f)}
              flat
              disabled={offline}
              onClick={() => openSheet({ _tag: "EditFolder", folderId: f.id })}
              end={
                folders.length > 1 && !offline ? (
                  <Moves
                    name={f.name}
                    index={i}
                    count={folders.length}
                    onMove={(to) => void act.move(f.id, to).then((ok) => ok && markSaved())}
                  />
                ) : null
              }
            />
          ))}
          {canCreate ? (
            <Row
              icon="plus"
              tone="accent"
              label={t("folders.new")}
              disabled={offline}
              onClick={() => openSheet({ _tag: "EditFolder", folderId: null })}
            />
          ) : null}
        </RowGroup>
      </Section>
      {suggestions.length > 0 && canCreate ? (
        <Section title={t("folders.suggested")}>
          <RowGroup>
            {suggestions.map(([s, name]) => {
              const draft = suggestedDraft(s, name)
              return (
                <Row
                  key={s}
                  lead={<FolderLead emoji={draft.emoji} />}
                  label={name}
                  sub={t(SUGGESTION_WORDS[s][1])}
                  end={
                    <Button
                      aria-label={`${t("common.add")}: ${name}`}
                      disabled={adding !== null || offline}
                      onClick={() => {
                        setAdding(s)
                        void act
                          .save(null, draft)
                          .then((f) => f && markSaved())
                          .finally(() => setAdding(null))
                      }}
                    >
                      {t("common.add")}
                    </Button>
                  }
                />
              )
            })}
          </RowGroup>
        </Section>
      ) : null}
      <PinnedSheet open={pins} onClose={() => setPins(false)} />
    </Page>
  )
}
