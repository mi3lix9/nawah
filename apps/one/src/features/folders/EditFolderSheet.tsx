// New Folder and Edit Folder: its name and emoji, the chats in it and the ones kept out (by kind or one by one), its channels
// and its pins. Choosing chats is a step of the same sheet.
import {
  channelsOn,
  draftOf,
  draftProblem,
  emptyDraft,
  folderById,
  homeRowRef,
  homeRowTitle,
  moveItem,
  type Store,
  toggleRef,
  topicLabel,
} from "@nawah/client"
import {
  type ChatRef,
  chatRefKey,
  FOLDER_NAME_MAX,
  type FolderDraft,
  type FolderTypes,
  type HomeRow,
  MAX_PINNED,
  sameChat,
} from "@nawah/contracts"
import * as UI from "one/ui"
import { useState } from "react"
import { type Sheet as Asked, setUi } from "../../app/ui.ts"
import { type AllKey, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  Button,
  Confirm,
  IconButton,
  type IconName,
  Row,
  RowGroup,
  SearchPill,
  Section,
  Sheet,
} from "../../ui/index.ts"
import { ChipButton, EmojiField, Moves, useOffline } from "../settings/pieces.tsx"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { useFolderActions } from "./actions.ts"
import { ChatAvatar } from "./parts.tsx"

const TYPES: ReadonlyArray<readonly [keyof FolderTypes, AllKey, IconName]> = [
  ["contacts", "folders.type.contacts", "user"],
  ["nonContacts", "folders.type.nonContacts", "userPlus"],
  ["groups", "folders.type.groups", "users"],
  ["bots", "folders.type.bots", "bot"],
  ["channels", "folders.type.channels", "megaphone"],
]
/** The kinds a Folder can take here: no channels on a server without them. */
const typesOf = (store: Store) => TYPES.filter(([k]) => k !== "channels" || channelsOn(store))
const RULES: ReadonlyArray<readonly ["excludeRead" | "excludeMuted", AllKey, IconName]> = [
  ["excludeRead", "folders.rule.read", "checkCheck"],
  ["excludeMuted", "folders.rule.muted", "bellOff"],
]

type Step = "include" | "exclude"
interface Part {
  readonly draft: FolderDraft
  readonly set: (patch: Partial<FolderDraft>) => void
}

const Remove = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <IconButton label={t("folders.remove", { name })} icon="close" onClick={onClick} />
)

/** Channels one by one: whole, or only some topics (a Folder with channels is a tab in the Feed too). */
const FolderChannels = ({ draft, set }: Part) => {
  const { store } = useSessionState()
  const rows = Object.values(store.channels).filter((r) => r.membership !== null)
  const pick = (channelId: string, topicIds: ReadonlyArray<string> | null | undefined) => {
    const rest = draft.channels.filter((c) => c.channelId !== channelId)
    set({ channels: topicIds === undefined ? rest : [...rest, { channelId: channelId as never, topicIds }] })
  }
  return (
    <Section title={t("folders.channels")} hint={t("folders.channelsHint")}>
      <RowGroup className="bg-field">
        {rows.map(({ channel }) => {
          const picked = draft.channels.find((c) => c.channelId === channel.id)
          const all = channel.topics.map((x) => x.id as string)
          return (
            <div key={channel.id} data-folder-channel={channel.id}>
              <Row
                lead={<ChannelAvatar channel={channel} size={36} />}
                label={<bdi>{channel.name}</bdi>}
                on={picked !== undefined}
                onToggle={(on) => pick(channel.id, on ? null : undefined)}
              />
              {picked && all.length > 0 ? (
                <div className="flex flex-wrap gap-2 px-3 pb-3">
                  {channel.topics.map((topic) => {
                    const now = picked.topicIds ?? all
                    const on = now.includes(topic.id)
                    return (
                      <ChipButton
                        key={topic.id}
                        on={on}
                        onClick={() => {
                          const next = on ? now.filter((x) => x !== topic.id) : [...now, topic.id]
                          pick(channel.id, next.length === all.length ? null : next)
                        }}
                      >
                        {topicLabel(topic)}
                      </ChipButton>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )
        })}
      </RowGroup>
    </Section>
  )
}

const Form = ({
  draft,
  set,
  problem,
  onPick,
  onDelete,
}: Part & { problem: AllKey | null; onPick: (step: Step) => void; onDelete: (() => void) | null }) => {
  const { store } = useSessionState()
  const rowOf = (ref: ChatRef) => store.home.find((r) => sameChat(homeRowRef(r), ref))
  const chats = (list: ReadonlyArray<ChatRef>, key: Step) =>
    list.map((ref) => {
      const row = rowOf(ref)
      if (!row) return null
      const name = homeRowTitle(row)
      return (
        <Row
          key={chatRefKey(ref)}
          lead={<ChatAvatar row={row} size={36} />}
          label={<bdi>{name}</bdi>}
          end={<Remove name={name} onClick={() => set({ [key]: toggleRef(draft[key], ref) })} />}
        />
      )
    })
  const pinned = draft.pinned.flatMap((ref) => {
    const row = rowOf(ref)
    return row ? [{ ref, row, name: homeRowTitle(row) }] : []
  })
  const nameProblem = problem?.startsWith("folders.name") ? t(problem) : null
  return (
    <div className="flex flex-col gap-1 px-2 pb-2">
      <EmojiField
        emoji={draft.emoji}
        onEmoji={(emoji) => set({ emoji })}
        onNone={() => set({ emoji: null })}
        label={t("folders.namePlaceholder")}
        value={draft.name}
        onChange={(name) => set({ name })}
        max={FOLDER_NAME_MAX * 2}
        autoFocus={onDelete === null}
        error={nameProblem}
      />
      {problem && !nameProblem ? (
        <p role="alert" className="m-0 px-3 text-sub text-danger">
          {t(problem)}
        </p>
      ) : null}
      <Section title={t("folders.included")} hint={t("folders.includedHint")}>
        <RowGroup className="bg-field">
          <Row icon="plus" tone="accent" label={t("folders.addChats")} onClick={() => onPick("include")} />
          {typesOf(store)
            .filter(([k]) => draft.types[k])
            .map(([k, label, icon]) => (
              <Row
                key={k}
                icon={icon}
                label={t(label)}
                end={<Remove name={t(label)} onClick={() => set({ types: { ...draft.types, [k]: false } })} />}
              />
            ))}
          {chats(draft.include, "include")}
        </RowGroup>
      </Section>
      {channelsOn(store) && Object.keys(store.channels).length > 0 && !draft.types.channels ? (
        <FolderChannels draft={draft} set={set} />
      ) : null}
      <Section title={t("folders.excluded")} hint={t("folders.excludedHint")}>
        <RowGroup className="bg-field">
          <Row icon="minus" tone="accent" label={t("folders.removeChats")} onClick={() => onPick("exclude")} />
          {RULES.filter(([k]) => draft[k]).map(([k, label, icon]) => (
            <Row
              key={k}
              icon={icon}
              label={t(label)}
              end={<Remove name={t(label)} onClick={() => set({ [k]: false })} />}
            />
          ))}
          {chats(draft.exclude, "exclude")}
        </RowGroup>
      </Section>
      {pinned.length > 0 ? (
        <Section title={t("folders.pinnedHere")} hint={t("folders.pinnedMax", { max: MAX_PINNED })}>
          <RowGroup className="bg-field">
            {pinned.map(({ ref, row, name }, i) => (
              <Row
                key={chatRefKey(ref)}
                lead={<ChatAvatar row={row} size={36} />}
                label={<bdi>{name}</bdi>}
                end={
                  <>
                    {pinned.length > 1 ? (
                      <Moves
                        name={name}
                        index={i}
                        count={pinned.length}
                        onMove={(to) => set({ pinned: moveItem(pinned, i, to).map((p) => p.ref) })}
                      />
                    ) : null}
                    <Remove name={name} onClick={() => set({ pinned: toggleRef(draft.pinned, ref) })} />
                  </>
                }
              />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      {onDelete ? (
        <RowGroup className="my-1 bg-field">
          <Row icon="trash" tone="danger" label={t("folders.delete")} flat onClick={onDelete} />
        </RowGroup>
      ) : null}
    </div>
  )
}

/** The kinds (or rules), then every chat, each with a tick. */
const Picker = ({ target, draft, set }: Part & { target: Step }) => {
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const q = query.trim().toLowerCase()
  const other = target === "include" ? "exclude" : "include"
  const toggle = (ref: ChatRef, on: boolean) =>
    set({
      [target]: toggleRef(draft[target], ref),
      // A chat is in one list at most.
      ...(on ? { [other]: draft[other].filter((c) => !sameChat(c, ref)) } : {}),
    })
  const rows = store.home.filter((r) => q === "" || homeRowTitle(r).toLowerCase().includes(q))
  const kinds = (
    <RowGroup className="bg-field">
      {target === "include"
        ? typesOf(store).map(([k, label, icon]) => (
            <Row
              key={k}
              icon={icon}
              label={t(label)}
              check={draft.types[k]}
              onToggle={(on) => set({ types: { ...draft.types, [k]: on } })}
            />
          ))
        : RULES.map(([k, label, icon]) => (
            <Row key={k} icon={icon} label={t(label)} check={draft[k]} onToggle={(on) => set({ [k]: on })} />
          ))}
    </RowGroup>
  )
  const heading = (words: string) => <h3 className="m-0 px-3 pt-3 pb-1 text-meta font-semibold text-muted">{words}</h3>
  return (
    <div className="flex h-[60vh] flex-col gap-1 px-2 pt-1">
      <SearchPill label={t("folders.findChat")} value={query} onChange={setQuery} data-autofocus="" />
      <UI.VirtualList<HomeRow>
        items={rows}
        itemKey={(row) => chatRefKey(homeRowRef(row))}
        estimatedRowHeight={56}
        overscan={6}
        style={{ flex: 1 }}
        header={
          <>
            {q === "" ? (
              <>
                {heading(t(target === "include" ? "folders.chatTypes" : "folders.rules"))}
                {kinds}
              </>
            ) : null}
            {heading(t("folders.pickChats"))}
          </>
        }
        footer={<p className="m-0 px-3 py-3 text-meta wrap-anywhere text-muted">{t("folders.groupHint")}</p>}
        renderItem={(row) => {
          const ref = homeRowRef(row)
          return (
            <Row
              lead={<ChatAvatar row={row} size={36} />}
              label={<bdi>{homeRowTitle(row)}</bdi>}
              check={draft[target].some((c) => sameChat(c, ref))}
              onToggle={(on) => toggle(ref, on)}
            />
          )
        }}
      />
    </div>
  )
}

export const EditFolderSheet = ({
  open,
  onClose,
  s,
}: {
  open: boolean
  onClose: () => void
  s: Extract<Asked, { _tag: "EditFolder" }>
}) => {
  const { store } = useSessionState()
  const act = useFolderActions()
  const offline = useOffline()
  const existing = folderById(store, s.folderId)
  const [draft, setDraft] = useState<FolderDraft>(() => (existing ? draftOf(existing) : (s.preset ?? emptyDraft())))
  const [step, setStep] = useState<Step | null>(s.pick ?? null)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const set = (patch: Partial<FolderDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const problem = draftProblem(draft)
  const save = () => {
    setTried(true)
    if (problem || busy || offline) return
    setBusy(true)
    void act.save(existing?.id ?? null, draft).then((f) => {
      setBusy(false)
      if (!f) return
      onClose()
      if (!existing) setUi({ folderId: f.id })
    })
  }
  const title = step
    ? t(step === "include" ? "folders.addChats" : "folders.removeChats")
    : t(s.folderId === null ? "folders.new" : "folders.editOne")
  return (
    <>
      <Sheet
        open={open}
        onCancel={onClose}
        label={title}
        title={title}
        sizeKey={step ?? "form"}
        className="md:max-w-120"
        {...(step ? { onBack: () => setStep(null) } : {})}
        foot={
          step ? (
            <Button variant="main" wide onClick={() => setStep(null)}>
              {t("folders.done")}
            </Button>
          ) : (
            <Button variant="main" wide busy={busy} disabled={offline} onClick={save}>
              {existing ? t("common.save") : t("folders.create")}
            </Button>
          )
        }
      >
        {step ? (
          <Picker key={step} target={step} draft={draft} set={set} />
        ) : (
          <Form
            draft={draft}
            set={set}
            problem={tried ? problem : null}
            onPick={setStep}
            onDelete={existing && !offline ? () => setAsking(true) : null}
          />
        )}
      </Sheet>
      {existing ? (
        <Confirm
          open={asking}
          onClose={() => setAsking(false)}
          title={t("folders.deleteName", { name: existing.name })}
          text={t("folders.deleteBody")}
          action={t("folders.delete")}
          onConfirm={() => void act.remove(existing.id).then(onClose)}
        />
      ) : null}
    </>
  )
}
