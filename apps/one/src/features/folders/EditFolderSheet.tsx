// New Folder and Edit Folder: its name and emoji, the chats and Channels in it, what it leaves out, and its pins. Choosing
// chats, and what few people need (chats never in it, some Topics of a Channel, only some people), are steps of the sheet.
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
import { formatNumber } from "@nawah/ui/i18n"
import * as UI from "one/ui"
import { useLayoutEffect, useRef, useState } from "react"
import { type Sheet as Asked, setUi } from "../../app/ui.ts"
import { type AllKey, iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  Button,
  Chip,
  Confirm,
  IconButton,
  type IconName,
  Note,
  Row,
  RowGroup,
  SearchPill,
  Section,
  Sheet,
  useToast,
} from "../../ui/index.ts"
import { EmojiField, Moves, useOffline } from "../settings/pieces.tsx"
import { ChannelAvatar } from "../shell/avatars.tsx"
import { useFolderActions } from "./actions.ts"
import { ChatAvatar } from "./parts.tsx"

/** Every chat of a kind: people in my Contacts and not. */
const KINDS: ReadonlyArray<readonly [AllKey, ReadonlyArray<keyof FolderTypes>]> = [
  ["folders.sugPeople", ["contacts", "nonContacts"]],
  ["folders.sugGroups", ["groups"]],
  ["folders.sugBots", ["bots"]],
]
/** The same, in the parts a chip has no place for. */
const FINE: ReadonlyArray<readonly [keyof FolderTypes, AllKey, IconName]> = [
  ["contacts", "folders.type.contacts", "user"],
  ["nonContacts", "folders.type.nonContacts", "userPlus"],
  ["channels", "folders.everyChannel", "megaphone"],
]
const fineOf = (store: Store) => FINE.filter(([k]) => k !== "channels" || channelsOn(store))
const RULES: ReadonlyArray<readonly ["excludeRead" | "excludeMuted", AllKey, IconName]> = [
  ["excludeRead", "folders.leaveRead", "checkCheck"],
  ["excludeMuted", "folders.leaveMuted", "bellOff"],
]

type List = "include" | "exclude"
type Step = List | "more"
interface Part {
  readonly draft: FolderDraft
  readonly set: (patch: Partial<FolderDraft>) => void
}

const Remove = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <IconButton label={t("folders.remove", { name })} icon="close" onClick={onClick} />
)

const myChannels = (store: Store) => Object.values(store.channels).filter((r) => r.membership !== null)

/** Channels one by one (a Folder with Channels is a tab in the Feed too). */
const FolderChannels = ({ draft, set }: Part) => {
  const { store } = useSessionState()
  return (
    <Section title={t("folders.channels")} hint={t("folders.channelsHint")}>
      <RowGroup className="bg-field">
        {myChannels(store).map(({ channel }) => (
          <Row
            key={channel.id}
            lead={<ChannelAvatar channel={channel} size={36} />}
            label={<bdi>{channel.name}</bdi>}
            check={draft.channels.some((c) => c.channelId === channel.id)}
            onToggle={(on) => {
              const rest = draft.channels.filter((c) => c.channelId !== channel.id)
              set({ channels: on ? [...rest, { channelId: channel.id, topicIds: null }] : rest })
            }}
          />
        ))}
      </RowGroup>
    </Section>
  )
}

/** Only some Topics of a Channel in the Folder; nothing where none has any. */
const FolderTopics = ({ draft, set }: Part) => {
  const { store } = useSessionState()
  const some = draft.channels.flatMap((picked) => {
    const channel = store.channels[picked.channelId]?.channel
    return channel && channel.topics.length > 0 ? [{ picked, channel }] : []
  })
  return some.map(({ picked, channel }) => {
    const all = channel.topics.map((x) => x.id as string)
    const now = picked.topicIds ?? all
    return (
      <Section key={channel.id} title={t("folders.topicsOf", { name: iso(channel.name) })}>
        <div data-folder-channel={channel.id} className="flex flex-wrap gap-2 px-2">
          {channel.topics.map((topic) => {
            const on = now.includes(topic.id)
            return (
              <Chip
                key={topic.id}
                label={topicLabel(topic)}
                on={on}
                onClick={() => {
                  const next = on ? now.filter((x) => x !== topic.id) : [...now, topic.id]
                  set({
                    // Without its last Topic the Channel isn't in the Folder.
                    channels: draft.channels.flatMap((c) =>
                      c !== picked
                        ? [c]
                        : next.length === 0
                          ? []
                          : [{ ...c, topicIds: next.length === all.length ? null : next }],
                    ),
                  })
                }}
              />
            )
          })}
        </div>
      </Section>
    )
  })
}

/** Its chats of one list, each with a way out of it. */
const ChatsOf = ({ list, draft, set }: Part & { list: List }) => {
  const { store } = useSessionState()
  return draft[list].map((ref) => {
    const row = store.home.find((r) => sameChat(homeRowRef(r), ref))
    if (!row) return null
    const name = homeRowTitle(row)
    return (
      <Row
        key={chatRefKey(ref)}
        lead={<ChatAvatar row={row} size={36} />}
        label={<bdi>{name}</bdi>}
        end={<Remove name={name} onClick={() => set({ [list]: toggleRef(draft[list], ref) })} />}
      />
    )
  })
}

/** What few people need, one press away from the form. */
const More = ({ draft, set, onPick }: Part & { onPick: (step: Step) => void }) => {
  const { store } = useSessionState()
  const top = useRef<HTMLDivElement>(null)
  // The form it stands in place of may have been scrolled.
  useLayoutEffect(() => void top.current?.scrollIntoView?.({ block: "start" }), [])
  return (
    <div ref={top} className="flex flex-col gap-1 px-2 pb-2">
      <Section title={t("folders.excluded")} hint={t("folders.excludedHint")}>
        <RowGroup className="bg-field">
          <ChatsOf list="exclude" draft={draft} set={set} />
          <Row icon="plus" tone="accent" label={t("folders.removeChats")} onClick={() => onPick("exclude")} />
        </RowGroup>
      </Section>
      <Section title={t("folders.everyOf")}>
        <RowGroup className="bg-field">
          {fineOf(store).map(([k, label, icon]) => (
            <Row
              key={k}
              icon={icon}
              label={t(label)}
              check={draft.types[k]}
              onToggle={(on) => set({ types: { ...draft.types, [k]: on } })}
            />
          ))}
        </RowGroup>
      </Section>
      {draft.types.channels ? null : <FolderTopics draft={draft} set={set} />}
    </div>
  )
}

/** How much of `More` is in use: a Folder made there says so. */
const moreIn = (draft: FolderDraft) =>
  draft.exclude.length +
  Number(draft.types.contacts !== draft.types.nonContacts) +
  Number(draft.types.channels) +
  draft.channels.filter((c) => c.topicIds !== null).length

const Form = ({
  draft,
  set,
  problem,
  onPick,
  onDelete,
  onRead,
  isNew,
}: Part & {
  problem: AllKey | null
  onPick: (step: Step) => void
  /** Of a Folder that is there already. */
  onDelete: (() => void) | null
  onRead: (() => void) | null
  isNew: boolean
}) => {
  const { store } = useSessionState()
  const rowOf = (ref: ChatRef) => store.home.find((r) => sameChat(homeRowRef(r), ref))
  const pinned = draft.pinned.flatMap((ref) => {
    const row = rowOf(ref)
    return row ? [{ ref, row, name: homeRowTitle(row) }] : []
  })
  const used = moreIn(draft)
  const nameProblem = problem?.startsWith("folders.name") ? t(problem) : null
  return (
    <div className="flex flex-col gap-1 px-2 pb-2">
      <EmojiField
        emoji={draft.emoji}
        onEmoji={(emoji) => set({ emoji })}
        onNone={() => set({ emoji: null })}
        label={t("folders.namePlaceholder")}
        placeholder={t("folders.nameExample")}
        value={draft.name}
        onChange={(name) => set({ name })}
        max={FOLDER_NAME_MAX * 2}
        autoFocus={isNew}
        error={nameProblem}
      />
      {problem && !nameProblem ? (
        <p role="alert" className="m-0 px-3 text-sub text-danger">
          {t(problem)}
        </p>
      ) : null}
      <Section title={t("folders.included")}>
        <RowGroup className="bg-field">
          <ChatsOf list="include" draft={draft} set={set} />
          <Row icon="plus" tone="accent" label={t("folders.addChats")} onClick={() => onPick("include")} />
        </RowGroup>
      </Section>
      <Section title={t("folders.everyOf")}>
        <div role="group" aria-label={t("folders.everyOf")} className="flex flex-wrap gap-2 px-2">
          {KINDS.map(([label, types]) => {
            const on = types.every((k) => draft.types[k])
            return (
              <Chip
                key={label}
                label={t(label)}
                on={on}
                onClick={() =>
                  set({ types: { ...draft.types, ...Object.fromEntries(types.map((k) => [k, !on] as const)) } })
                }
              />
            )
          })}
        </div>
      </Section>
      {channelsOn(store) && myChannels(store).length > 0 && !draft.types.channels ? (
        <FolderChannels draft={draft} set={set} />
      ) : null}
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
      <RowGroup className="my-1 bg-field">
        {RULES.map(([k, label, icon]) => (
          <Row key={k} icon={icon} label={t(label)} on={draft[k]} onToggle={(on) => set({ [k]: on })} />
        ))}
      </RowGroup>
      <RowGroup className="my-1 bg-field">
        <Row
          icon="more"
          label={t("folders.more")}
          value={used > 0 ? formatNumber(used) : ""}
          onClick={() => onPick("more")}
        />
      </RowGroup>
      {onDelete && onRead ? (
        <RowGroup className="my-1 bg-field">
          <Row icon="checkCheck" label={t("folders.markAllRead")} flat onClick={onRead} />
          <Row icon="trash" tone="danger" label={t("folders.delete")} flat onClick={onDelete} />
        </RowGroup>
      ) : null}
    </div>
  )
}

/** Every chat, each with a tick. */
const Picker = ({ target, draft, set }: Part & { target: List }) => {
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
  return (
    <div className="flex h-[60vh] flex-col gap-1 px-2 pt-1">
      <SearchPill label={t("folders.findChat")} value={query} onChange={setQuery} data-autofocus="" />
      <UI.VirtualList<HomeRow>
        items={rows}
        itemKey={(row) => chatRefKey(homeRowRef(row))}
        estimatedRowHeight={56}
        overscan={6}
        style={{ flex: 1 }}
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
  const toast = useToast()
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
  /** The chats left out are picked from More. */
  const out = () => setStep(step === "exclude" ? "more" : null)
  const title = step
    ? t(step === "include" ? "folders.addChats" : step === "exclude" ? "folders.removeChats" : "folders.more")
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
        {...(step ? { onBack: out } : {})}
        foot={
          step ? (
            <Button variant="main" wide onClick={out}>
              {t("folders.done")}
            </Button>
          ) : (
            <Button variant="main" wide busy={busy} disabled={offline} onClick={save}>
              {existing ? t("common.save") : t("folders.create")}
            </Button>
          )
        }
      >
        {offline ? <Note className="mx-3 mb-2">{t("con.offlineTitle")}</Note> : null}
        {step === "more" ? (
          <More draft={draft} set={set} onPick={setStep} />
        ) : step ? (
          <Picker key={step} target={step} draft={draft} set={set} />
        ) : (
          <Form
            draft={draft}
            set={set}
            problem={tried ? problem : null}
            onPick={setStep}
            isNew={existing === null}
            onDelete={existing && !offline ? () => setAsking(true) : null}
            onRead={
              existing && !offline
                ? () => void act.markAllRead(existing.id).then(() => toast(t("folders.allRead")))
                : null
            }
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
          icon="trash"
          onConfirm={() => void act.remove(existing.id).then(onClose)}
        />
      ) : null}
    </>
  )
}
