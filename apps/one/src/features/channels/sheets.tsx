// The sheets of Channels: find one, make one, mine, joining and where it shows, my Topics, putting one in a Group; and of a
// post: its Topic, its text, any emoji, deleting it. Each draws its own header and foot.
import {
  amChannelAdmin,
  can,
  channelById,
  channelMuted,
  channelRowById,
  draftOfMessage,
  messageLine,
  overLimit,
  resolveStickers,
  rowTime,
  spansOf,
  stickerLibrary,
  topicLabel,
  upsertChannel,
} from "@nawah/client"
import type { Channel, ChannelPreview, ChannelShowIn, Message } from "@nawah/contracts"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { channelHref, groupChannelHref, navigate, openThread, withSide } from "../../app/nav.ts"
import { openSheet, setUi, type Sheet as Asked, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { callOff, useHeld } from "../../session/held.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  Choice,
  Confirm,
  Empty,
  Failed,
  Field,
  Icon,
  IconButton,
  Menu,
  Row,
  RowGroup,
  SearchPill,
  Section,
  Segmented,
  Sheet,
  SkeletonRows,
  useToast,
} from "../../ui/index.ts"
import { EmojiPanel } from "../stickers/EmojiPanel.tsx"
import { useMessageActions } from "../conversation/message/actions.ts"
import { ChannelAvatar, GroupAvatar } from "../shell/avatars.tsx"
import { useChannelMenu } from "./ChannelPane.tsx"
import { openChannelPage, subscribersLabel, useChannel, useChannelActions } from "./data.ts"
import {
  answersOf,
  ChannelFields,
  type ChannelForm,
  cleanHandle,
  errorsOf,
  type FormErrors,
  isHandle,
  refused,
} from "./form.tsx"
import { PreviewCard } from "./PreviewCard.tsx"
import { Lead } from "./SidePage.tsx"

export interface Open {
  readonly open: boolean
  readonly onClose: () => void
}
type Of<T extends Asked["_tag"]> = Extract<Asked, { _tag: T }>
const WIDE = "md:max-w-110"

const Pad = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col gap-2 px-3 pb-3 [--bubble:var(--field)]">{children}</div>
)

// ---- make, find, mine ------------------------------------------------------------------------------------

export const NewChannel = ({ open, onClose }: Open) => {
  const session = useSession()
  const { connection } = useSessionState()
  const toast = useToast()
  const [form, setForm] = useState<ChannelForm>({ name: "", about: "", visibility: "public", handle: "@" })
  const [errors, setErrors] = useState<FormErrors>({})
  const [busy, setBusy] = useState(false)
  const make = () => {
    const wrong = errorsOf(form)
    setErrors(wrong)
    if (busy || wrong.name || wrong.handle) return
    setBusy(true)
    session
      .call("channels.create", answersOf(form))
      .then(
        (row) => {
          session.update((s) => upsertChannel(s, row))
          toast(t("ch.ready"))
          openChannelPage(row.channel.id, "invite")
        },
        (e: Error & { _tag?: string }) => {
          const about = refused(e)
          if (about) setErrors(about)
          else toast(e.message)
        },
      )
      .finally(() => setBusy(false))
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("channel.new")}
      title={t("channel.new")}
      className={WIDE}
      foot={
        <Button variant="main" wide busy={busy} disabled={connection === "offline"} onClick={make}>
          {t("ch.make")}
        </Button>
      }
    >
      <form
        className="px-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault()
          make()
        }}
      >
        <Lead>{t("ch.newLead")}</Lead>
        <div className="pt-2">
          <ChannelFields opens form={form} onChange={setForm} errors={errors} />
        </div>
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">
          {t("ch.make")}
        </button>
      </form>
    </Sheet>
  )
}

export const FindChannel = ({ open, onClose }: Open) => {
  const session = useSession()
  const { store } = useSessionState()
  const act = useChannelActions()
  const [query, setQuery] = useState("")
  const [found, setFound] = useState<ChannelPreview | null | "none" | "loading" | "failed">(null)
  const [tries, setTries] = useState(0)
  const handle = cleanHandle(query)
  useEffect(() => {
    if (!isHandle(handle)) return setFound(null)
    let live = true
    setFound("loading")
    const timer = setTimeout(
      () =>
        session.call("channels.resolve", { handle }).then(
          (p) => live && setFound(p),
          (e: { _tag?: string }) => live && setFound(e._tag === "NotFound" ? "none" : "failed"),
        ),
      250,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, handle, tries])
  return (
    <Sheet open={open} onCancel={onClose} label={t("channel.find")} title={t("channel.find")} className={WIDE}>
      <div className="flex min-h-80 flex-auto flex-col px-3 pb-3">
        <SearchPill
          label={t("channel.findLabel")}
          placeholder="@designnotes"
          value={query}
          onChange={setQuery}
          autoComplete="off"
          autoCapitalize="none"
          data-autofocus=""
        />
        {found === null ? (
          <p className="m-0 px-2 py-4 text-sub text-ink-2">{t("ch.findHow")}</p>
        ) : found === "loading" ? (
          <SkeletonRows rows={2} photo />
        ) : found === "failed" ? (
          <Failed onRetry={() => setTries((n) => n + 1)} />
        ) : found === "none" ? (
          <p role="status" className="m-0 px-2 py-4 text-sub text-ink-2">
            {t("ch.findNone")}
          </p>
        ) : (
          <PreviewCard
            p={found}
            onJoin={channelRowById(store, found.channel.id)?.membership ? null : () => act.startJoin(found.channel.id)}
            onLook={() => {
              onClose()
              void navigate(channelHref(found.channel.id, "feed"))
            }}
          />
        )}
      </div>
    </Sheet>
  )
}

export const MyChannels = ({ open, onClose }: Open) => {
  const { store } = useSessionState()
  const rows = useMemo(
    () => Object.values(store.channels).sort((a, b) => a.channel.name.localeCompare(b.channel.name)),
    [store.channels],
  )
  return (
    <Sheet open={open} onCancel={onClose} label={t("feed.mineTitle")} title={t("feed.mineTitle")} className={WIDE}>
      <Pad>
        {rows.length ? (
          <RowGroup>
            {rows.map((row) => (
              <MyChannel key={row.channel.id} channel={row.channel} onClose={onClose} />
            ))}
          </RowGroup>
        ) : null}
        <RowGroup>
          <Row icon="search" label={t("channel.find")} onClick={() => openSheet({ _tag: "FindChannel" })} />
          <Row icon="plus" label={t("channel.new")} onClick={() => openSheet({ _tag: "NewChannel" })} />
        </RowGroup>
      </Pad>
    </Sheet>
  )
}

const MyChannel = ({ channel, onClose }: { channel: Channel; onClose: () => void }) => {
  const { store } = useSessionState()
  const row = channelRowById(store, channel.id)
  const menu = useChannelMenu(channel, row)
  const label = t("ch.roleMenu", { name: iso(channel.name) })
  return (
    <Row
      lead={<ChannelAvatar channel={channel} size={44} />}
      label={<bdi>{channel.name}</bdi>}
      sub={[amChannelAdmin(row) ? t("channel.role.admin") : null, subscribersLabel(channel)]
        .filter(Boolean)
        .join(" · ")}
      value={row && channelMuted(row, Date.now()) ? <Icon name="bellOff" size={18} /> : undefined}
      flat
      onClick={() => {
        onClose()
        void navigate(channelHref(channel.id, "feed"))
      }}
      end={
        <Menu
          label={label}
          items={menu.items}
          onPick={(v) => menu.pick(v, { open: () => openChannelPage(channel.id) })}
          trigger={<IconButton label={label} icon="more" />}
        />
      }
    />
  )
}

// ---- where it shows, my Topics ----------------------------------------------------------------------------

export const ShowInChoice = ({ value, onPick }: { value: ChannelShowIn; onPick: (v: ChannelShowIn) => void }) => (
  <Choice
    label={t("channel.showIn")}
    value={value}
    onPick={onPick}
    options={[
      { value: "feed", label: t("channel.in.feed"), sub: t("ch.inFeedSub"), icon: "megaphone" },
      { value: "chats", label: t("channel.in.chats"), sub: t("ch.inChatsSub"), icon: "chat" },
      { value: "both", label: t("channel.in.both"), icon: "panel" },
    ]}
  />
)

/** Which Topics: all of them and new ones (null), or these. */
const TopicPicks = ({
  channel,
  value,
  onChange,
  every,
}: {
  channel: Channel
  value: ReadonlyArray<string> | null
  onChange: (v: ReadonlyArray<string> | null) => void
  /** The switch for all of them; left out where something else says it. */
  every: boolean
}) => (
  <RowGroup label={t("channel.topics")}>
    {every ? (
      <Row
        icon="check"
        label={t("ch.followAll")}
        sub={t("ch.followAllSub")}
        on={value === null}
        onToggle={(on) => onChange(on ? null : channel.topics.map((x) => x.id))}
      />
    ) : null}
    {value === null
      ? null
      : channel.topics.map((x) => (
          <Row
            key={x.id}
            {...(x.emoji ? { lead: <span className="flex w-5.5 justify-center">{x.emoji}</span> } : { icon: "tag" })}
            label={<bdi>{x.name}</bdi>}
            check={value.includes(x.id)}
            onToggle={(on) => onChange(on ? [...value, x.id] : value.filter((id) => id !== x.id))}
          />
        ))}
  </RowGroup>
)

/** Joining asks where it shows; later the same sheet changes it. */
export const ShowIn = ({ open, onClose, s }: Open & { s: Of<"ShowIn"> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const act = useChannelActions()
  const toast = useToast()
  const { row, channel, missing, failed, retry } = useChannel(s.channelId)
  const [preview, setPreview] = useState<Channel | null>(null)
  // A private Channel is only readable by its invite until I'm in it.
  useEffect(() => {
    if (s.code)
      session.call("channels.previewInvite", { code: s.code }).then(
        (p) => setPreview(p.channel),
        () => {},
      )
  }, [session, s.code])
  const shown = channel ?? preview
  const [showIn, setShowIn] = useState<ChannelShowIn>(row?.membership?.showIn ?? store.feedPrefs.defaultShowIn)
  const [topics, setTopics] = useState<ReadonlyArray<string> | null>(row?.membership?.topics ?? null)
  const [busy, setBusy] = useState(false)
  const title = t(s.join ? "channel.join" : "channel.showIn")
  const done = () => {
    if (!shown) return
    setBusy(true)
    const go = s.join
      ? act.join(shown.id, s.code ?? null, showIn, topics).then(() => {
          toast(t("channel.joined"))
          onClose()
          void navigate(channelHref(shown.id, showIn === "chats" ? "chats" : "feed"))
        })
      : act.setMembership(shown.id, showIn, topics).then(onClose)
    void go.catch(() => {}).finally(() => setBusy(false))
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={title}
      title={title}
      className={WIDE}
      foot={
        shown ? (
          <Button variant="main" wide busy={busy} onClick={done}>
            {t(s.join ? "channel.join" : "sto.done")}
          </Button>
        ) : null
      }
    >
      <Pad>
        {!shown ? (
          failed ? (
            <Failed title={t("ch.failed")} onRetry={retry} />
          ) : missing && !s.code ? (
            <Empty icon="megaphone" title={t("ch.failed")} />
          ) : (
            <SkeletonRows rows={3} />
          )
        ) : (
          <>
            {s.join ? (
              <div className="flex items-center gap-3 px-2 pb-1">
                <ChannelAvatar channel={shown} size={52} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <b dir="auto" className="text-title leading-tight font-semibold wrap-anywhere">
                    {shown.name}
                  </b>
                  <span className="text-meta text-muted">{subscribersLabel(shown)}</span>
                </span>
              </div>
            ) : null}
            <Section {...(s.join ? { title: t("channel.showIn") } : {})}>
              <ShowInChoice value={showIn} onPick={setShowIn} />
            </Section>
            {s.join && shown.topics.length > 0 ? (
              <Section title={t("ch.topicsMine")}>
                <TopicPicks channel={shown} value={topics} onChange={setTopics} every />
              </Section>
            ) : null}
            {s.join ? (
              <p className="m-0 px-4 text-center text-meta text-balance text-muted">{t("ch.joinPrivacy")}</p>
            ) : null}
          </>
        )}
      </Pad>
    </Sheet>
  )
}

export const FollowTopics = ({ open, onClose, channelId }: Open & { channelId: string }) => {
  const act = useChannelActions()
  const { row, channel } = useChannel(channelId)
  const [topics, setTopics] = useState<ReadonlyArray<string> | null>(row?.membership?.topics ?? null)
  const [busy, setBusy] = useState(false)
  const member = row?.membership
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("ch.topicsMine")}
      title={t("ch.topicsMine")}
      className={WIDE}
      foot={
        <Button
          variant="main"
          wide
          busy={busy}
          onClick={() => {
            if (!member) return onClose()
            setBusy(true)
            void act
              .setMembership(channelId, member.showIn, topics)
              .then(onClose, () => {})
              .finally(() => setBusy(false))
          }}
        >
          {t("sto.done")}
        </Button>
      }
    >
      <Pad>
        <Lead>{t("ch.followLead")}</Lead>
        {channel ? <TopicPicks channel={channel} value={topics} onChange={setTopics} every /> : null}
      </Pad>
    </Sheet>
  )
}

// ---- in a Group -------------------------------------------------------------------------------------------

/** Where in the Group, and which Topics; the same whether the Channel or the Group was there first. */
const LinkForm = ({
  groupId,
  channel,
  value,
  onChange,
}: {
  groupId: string
  channel: Channel
  value: LinkAnswers
  onChange: (v: LinkAnswers) => void
}) => {
  const sections = useSessionState().store.groups[groupId]?.sections ?? []
  return (
    <>
      {sections.length ? (
        <Section title={t("ch.section")}>
          <Choice
            label={t("ch.section")}
            value={value.sectionId ?? ""}
            onPick={(id) => onChange({ ...value, sectionId: id || null })}
            options={[
              { value: "", label: t("ch.noSection") },
              ...sections.map((x) => ({ value: x.id as string, label: x.name })),
            ]}
          />
        </Section>
      ) : null}
      {channel.topics.length ? (
        <Section title={t("channel.topics")}>
          <Segmented
            label={t("channel.topics")}
            value={value.topics === null ? "all" : "some"}
            onPick={(v) => onChange({ ...value, topics: v === "all" ? null : [] })}
            options={[
              { value: "all", label: t("channel.allTopics") },
              { value: "some", label: t("ch.onlySome") },
            ]}
          />
          {value.topics ? (
            <TopicPicks
              channel={channel}
              value={value.topics}
              onChange={(topics) => onChange({ ...value, topics })}
              every={false}
            />
          ) : null}
        </Section>
      ) : null}
    </>
  )
}
interface LinkAnswers {
  readonly sectionId: string | null
  readonly topics: ReadonlyArray<string> | null
}
const NEW_LINK: LinkAnswers = { sectionId: null, topics: null }

const useLink = (onDone: (groupId: string, channelId: string) => void) => {
  const session = useSession()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const link = (groupId: string, channelId: string, a: LinkAnswers) => {
    setBusy(true)
    void callOff(`link:${channelId}:${groupId}`)
      .then(() =>
        session.call("channels.link", {
          channelId: channelId as never,
          groupId: groupId as never,
          sectionId: a.sectionId as never,
          topicIds: a.topics,
        }),
      )
      .then(
        () => {
          toast(t("ch.shownNow"))
          onDone(groupId, channelId)
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return { busy, link }
}

/** From the Channel: which of the Groups I run shows it. */
export const ShowInGroup = ({ open, onClose, channelId }: Open & { channelId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const held = useHeld()
  const channel = channelById(store, channelId)
  const groups = store.home.flatMap((r) => (r.type === "group" ? [r.group] : []))
  // Whether I may is in the Group itself, which the list doesn't have.
  useEffect(() => {
    for (const g of groups)
      if (!session.getState().store.groups[g.id])
        session.call("groups.get", { groupId: g.id }).then(
          (view) => session.update((s) => ({ ...s, groups: { ...s.groups, [view.group.id]: view } })),
          () => {},
        )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it opens
  }, [session])
  const mine = groups.filter((g) => {
    const view = store.groups[g.id]
    const linked = view?.channelLinks.some((l) => l.channelId === channelId) && !held.has(`link:${channelId}:${g.id}`)
    return view && can(view.myPermissions, "ManageRooms") && !linked
  })
  const [chosen, setPicked] = useState<string | null>(null)
  const picked = chosen ?? (mine[0]?.id as string | undefined) ?? null
  const [answers, setAnswers] = useState(NEW_LINK)
  const { busy, link } = useLink(onClose)
  const waiting = groups.some((g) => !store.groups[g.id])
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("ch.showInGroup")}
      title={t("ch.showInGroup")}
      className={WIDE}
      foot={
        mine.length ? (
          <Button
            variant="main"
            wide
            busy={busy}
            disabled={picked === null || answers.topics?.length === 0}
            onClick={() => picked && link(picked, channelId, answers)}
          >
            {t("ch.showHere")}
          </Button>
        ) : null
      }
    >
      <Pad>
        {mine.length ? (
          <Section title={t("ch.group")}>
            <Choice
              label={t("ch.group")}
              value={picked}
              onPick={(id) => {
                setPicked(id)
                setAnswers({ ...answers, sectionId: null })
              }}
              options={mine.map((g) => ({
                value: g.id as string,
                label: g.name,
                lead: <GroupAvatar group={g} size={36} />,
              }))}
            />
          </Section>
        ) : waiting ? (
          <SkeletonRows rows={3} />
        ) : (
          <Empty icon="users" title={t("ch.noGroups")} />
        )}
        {picked && channel ? (
          <LinkForm groupId={picked} channel={channel} value={answers} onChange={setAnswers} />
        ) : null}
      </Pad>
    </Sheet>
  )
}

/** From the Group: which Channel it shows, one of mine or any public one by its @handle. */
export const LinkChannel = ({ open, onClose, groupId }: Open & { groupId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const view = store.groups[groupId]
  const [query, setQuery] = useState("")
  const [found, setFound] = useState<Channel | null>(null)
  const [picked, setPicked] = useState<Channel | null>(null)
  const [answers, setAnswers] = useState(NEW_LINK)
  const { busy, link } = useLink((g, c) => {
    onClose()
    void navigate(groupChannelHref(g, c))
  })
  const handle = cleanHandle(query)
  useEffect(() => {
    if (!isHandle(handle)) return setFound(null)
    let live = true
    session.call("channels.resolve", { handle }).then(
      (p) => live && setFound(p.channel),
      () => live && setFound(null),
    )
    return () => {
      live = false
    }
  }, [session, handle])
  const linked = new Set(view?.channelLinks.map((l) => l.channelId as string) ?? [])
  const mine = Object.values(store.channels)
    .filter((r) => amChannelAdmin(r) || r.channel.visibility === "public")
    .map((r) => r.channel)
  const choices = [...mine, ...(found && !mine.some((c) => c.id === found.id) ? [found] : [])].filter(
    (c) => !linked.has(c.id),
  )
  const may = view !== undefined && can(view.myPermissions, "ManageRooms")
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("channel.linkTitle")}
      title={t("channel.linkTitle")}
      className={WIDE}
      foot={
        may ? (
          <Button
            variant="main"
            wide
            busy={busy}
            disabled={picked === null || answers.topics?.length === 0}
            onClick={() => picked && link(groupId, picked.id, answers)}
          >
            {t("ch.showHere")}
          </Button>
        ) : null
      }
    >
      <Pad>
        {may ? (
          <>
            <Lead>{t("channel.linkAbout")}</Lead>
            <SearchPill label={t("channel.linkFind")} value={query} onChange={setQuery} autoComplete="off" />
            {choices.length ? (
              <Choice
                label={t("channel.one")}
                value={picked?.id ?? null}
                onPick={(id) => {
                  setPicked(choices.find((c) => c.id === id) ?? null)
                  setAnswers({ ...answers, topics: null })
                }}
                options={choices.map((c) => ({
                  value: c.id as string,
                  label: c.name,
                  sub: c.handle ? iso(`@${c.handle}`) : subscribersLabel(c),
                  lead: <ChannelAvatar channel={c} size={36} />,
                }))}
              />
            ) : null}
            {picked ? <LinkForm groupId={groupId} channel={picked} value={answers} onChange={setAnswers} /> : null}
          </>
        ) : (
          <Empty icon="lock" title={t("channel.linkNeeds")} />
        )}
      </Pad>
    </Sheet>
  )
}

// ---- posts ------------------------------------------------------------------------------------------------

export const SearchChannel = ({ open, onClose, channelId }: Open & { channelId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const channel = channelById(store, channelId)
  const [query, setQuery] = useState("")
  const [found, setFound] = useState<ReadonlyArray<Message> | null | "loading" | "failed">(null)
  const [tries, setTries] = useState(0)
  const q = query.trim()
  useEffect(() => {
    if (q.length < 2 || !channel) return setFound(null)
    let live = true
    setFound((was) => (Array.isArray(was) ? was : "loading"))
    const timer = setTimeout(
      () =>
        session.call("messages.search", { conversationId: channel.conversationId, query: q, limit: 30 }).then(
          (list) => live && setFound(list),
          () => live && setFound("failed"),
        ),
      200,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, channel?.conversationId, q, tries])
  return (
    <Sheet open={open} onCancel={onClose} label={t("ch.search")} title={t("ch.search")} className={WIDE}>
      <div className="flex min-h-80 flex-auto flex-col gap-2 px-3 pb-3">
        <SearchPill label={t("ch.searchPosts")} value={query} onChange={setQuery} data-autofocus="" />
        {found === null ? null : found === "loading" ? (
          <SkeletonRows rows={3} />
        ) : found === "failed" ? (
          <Failed onRetry={() => setTries((n) => n + 1)} />
        ) : found.length === 0 ? (
          <Empty icon="search" title={t("ch.searchNone")} />
        ) : (
          <RowGroup className="bg-field">
            {(found as ReadonlyArray<Message>).map((m) => (
              <Row
                key={m.id}
                label={
                  <span dir="auto" className="line-clamp-2 text-sub">
                    {messageLine(m)}
                  </span>
                }
                sub={`${m.threadRootId === null ? "" : `${t("post.comments")} · `}${rowTime(m.createdAt, Date.now())}`}
                onClick={() => {
                  onClose()
                  const page = channelHref(channelId, "feed")
                  void navigate(withSide(page, { _tag: "thread", rootId: m.threadRootId ?? m.id, pins: false }))
                }}
              />
            ))}
          </RowGroup>
        )}
      </div>
    </Sheet>
  )
}

export const PostTopic = ({ open, onClose, s }: Open & { s: Of<"PostTopic"> }) => {
  const { store } = useSessionState()
  const act = useChannelActions()
  const channel = channelById(store, s.channelId)
  const writing = useUi((u) => (channel ? (u.channelTopic[channel.conversationId] ?? null) : null))
  const message = s.messageId
    ? (store.messages[channel?.conversationId ?? ""] ?? Object.values(store.feed).flat()).find(
        (m) => m.id === s.messageId,
      )
    : null
  const value = s.messageId === null ? writing : (message?.tags[0] ?? null)
  const pick = (id: string) => {
    if (!channel) return
    const topicId = id || null
    if (s.messageId === null) setUi((u) => ({ channelTopic: { ...u.channelTopic, [channel.conversationId]: topicId } }))
    else void act.setPostTopic(s.messageId, topicId).catch(() => {})
    onClose()
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("channel.postTopic")}
      title={t("channel.postTopic")}
      className={WIDE}
    >
      <Pad>
        <Choice
          label={t("channel.postTopic")}
          value={value ?? ""}
          onPick={pick}
          options={[
            { value: "", label: t("channel.noTopic") },
            ...(channel?.topics ?? []).map((x) => ({ value: x.id, label: topicLabel(x) })),
          ]}
        />
        <RowGroup>
          <Row icon="plus" label={t("channel.addTopic")} onClick={() => openChannelPage(s.channelId, "topics")} />
        </RowGroup>
      </Pad>
    </Sheet>
  )
}

export const EditPost = ({ open, onClose, message }: Open & { message: Message }) => {
  const session = useSession()
  const { connection } = useSessionState()
  const toast = useToast()
  const [first] = useState(() => draftOfMessage(message))
  const [text, setText] = useState(first.text)
  const [busy, setBusy] = useState(false)
  const long = overLimit(text)
  const save = () => {
    const { body, stickers } = resolveStickers(text, first.picks, stickerLibrary(session.getState().store))
    if (busy || long || (body === "" && !message.content)) return
    setBusy(true)
    session
      .call("messages.edit", { messageId: message.id, body, stickers: spansOf(stickers) })
      .then(onClose, (e: Error) => toast(e.message))
      .finally(() => setBusy(false))
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("post.edit")}
      title={t("post.edit")}
      className="md:max-w-140"
      foot={
        <Button
          variant="main"
          wide
          busy={busy}
          disabled={long || connection === "offline" || (text.trim() === "" && !message.content)}
          onClick={save}
        >
          {t("common.save")}
        </Button>
      }
    >
      <div className="px-3 pb-2">
        <Field label={t("post.text")} value={text} onChange={setText} rows={7} data-autofocus="" />
      </div>
    </Sheet>
  )
}

export const DeletePost = ({ open, onClose, messageId }: Open & { messageId: string }) => {
  const { deletePost } = useChannelActions()
  const openRoot = useUi((u) => u.threadRootId)
  return (
    <Confirm
      open={open}
      onClose={onClose}
      title={t("post.deleteTitle")}
      text={t("post.deleteText")}
      action={t("post.delete")}
      onConfirm={() => {
        // Its comments stand beside it.
        if (openRoot === messageId) openThread(null)
        void deletePost(messageId)
      }}
    />
  )
}

export const PostEmoji = ({ open, onClose, messageId }: Open & { messageId: string }) => {
  const act = useMessageActions()
  return (
    <Sheet open={open} onCancel={onClose} label={t("post.react")} title={t("post.react")} className={WIDE}>
      <div className="flex h-96 min-h-0 flex-col">
        <EmojiPanel
          onEmoji={(emoji) => {
            onClose()
            act.react(messageId, emoji, true, true)
          }}
          onSticker={(sticker) => {
            onClose()
            act.reactSticker(messageId, sticker, true, true)
          }}
        />
      </div>
    </Sheet>
  )
}
