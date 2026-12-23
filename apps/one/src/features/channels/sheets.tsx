// The channel sheets: New channel, Find a channel (@handle), Channel settings, "Show it in" (on join and later),
// Follow topics, Manage topics (admins), Link a channel into a Group, and Move a post to another topic.
import { amChannelAdmin, can, channelMuted, channelRowById, topicLabel, upsertChannel } from "@nawah/client"
import {
  ChannelHandle,
  ChannelName,
  type Channel,
  type ChannelPreview,
  type ChannelShowIn,
  type ChannelSubscriber,
  type ChannelTopic,
  MAX_CHANNEL_TOPICS,
  RoomTagName,
} from "@nawah/contracts"
import { Schema } from "effect"
import { One } from "one"
import { type ReactNode, useEffect, useState } from "react"
import { channelHref, channelInviteHref, goHome, groupChannelHref, navigate } from "../../app/nav.ts"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Checkbox, cn, Icon, IconButton, Menu, Switch, Textarea, useToast } from "../../ui/index.ts"
import { BotAvatar, ChannelAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { absoluteHref } from "../shell/platform.ts"
import { subscribersLabel, useChannel, useChannelActions } from "./data.ts"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>

const close = () => openSheet(null)
const field =
  "h-10 w-full rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"
const isName = Schema.is(ChannelName)
const isHandle = Schema.is(ChannelHandle)
const isTopicName = Schema.is(RoomTagName)

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-2">
    <h3 className="text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">{title}</h3>
    {children}
  </section>
)

const Row = ({ label, sub, end }: { label: string; sub?: string | null; end: ReactNode }) => (
  <div className="flex min-h-11 items-center gap-3 rounded-lg px-1">
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium">{label}</span>
      {sub ? <span className="block text-xs text-[var(--muted)]">{sub}</span> : null}
    </span>
    {end}
  </div>
)

/** Chats / Feed / Both, as three pills. */
export const ShowInPicker = ({ value, onChange }: { value: ChannelShowIn; onChange: (v: ChannelShowIn) => void }) => (
  <div
    role="radiogroup"
    aria-label={t("channel.showIn")}
    className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-2)] p-1"
  >
    {(["chats", "feed", "both"] as const).map((v) => (
      <button
        key={v}
        type="button"
        role="radio"
        aria-checked={value === v}
        className={cn(
          "flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition",
          value === v
            ? "bg-[var(--bg)] font-semibold text-[var(--accent)] shadow-xs"
            : "text-[var(--ink-2)] hover:text-[var(--ink)]",
        )}
        onClick={() => onChange(v)}
      >
        <span aria-hidden="true">{v === "chats" ? "💬" : v === "feed" ? "📰" : "⇄"}</span>
        {t(`channel.in.${v}`)}
      </button>
    ))}
  </div>
)

/** Topic checkboxes, and "Follow new topics automatically" (null: every topic, new ones too). */
const TopicPicks = ({
  channel,
  value,
  onChange,
}: {
  channel: Channel
  value: ReadonlyArray<string> | null
  onChange: (v: ReadonlyArray<string> | null) => void
}) => {
  const all = channel.topics.map((x) => x.id)
  const picked = value ?? all
  return (
    <div className="flex flex-col gap-2">
      {channel.topics.map((topic) => (
        <Checkbox
          key={topic.id}
          label={topicLabel(topic)}
          checked={picked.includes(topic.id)}
          onToggle={(on) => {
            const next = on ? [...picked, topic.id] : picked.filter((x) => x !== topic.id)
            onChange(next)
          }}
        />
      ))}
      <Row
        label={t("channel.followNew")}
        sub={t("channel.followNewSub")}
        end={
          <Switch
            label={t("channel.followNew")}
            checked={value === null}
            onCheckedChange={(on) => onChange(on ? null : picked)}
          />
        }
      />
    </div>
  )
}

// ---- New channel ------------------------------------------------------------------------------------------

export const NewChannelSheet = () => {
  const session = useSession()
  const toast = useToast()
  const [form, setForm] = useState({ name: "", about: "", visibility: "public" as "public" | "private", handle: "" })
  const [busy, setBusy] = useState(false)
  const name = form.name.trim()
  const handle = form.handle.trim().replace(/^@/, "").toLowerCase()
  const ok = isName(name) && (form.visibility === "private" || isHandle(handle))
  const submit = () => {
    if (!ok || busy) return
    setBusy(true)
    session
      .call("channels.create", {
        name,
        handle: form.visibility === "public" ? handle : null,
        about: form.about.trim() || null,
        visibility: form.visibility,
      })
      .then(
        (row) => {
          session.update((s) => upsertChannel(s, row))
          close()
          void navigate(channelHref(row.channel.id))
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <form
      aria-label={t("channel.new")}
      className="flex flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("channel.name")}
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          dir="auto"
          maxLength={80}
          className={field}
          placeholder={t("channel.namePlaceholder")}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.currentTarget.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("channel.about")}
        <Textarea
          dir="auto"
          rows={3}
          maxLength={255}
          placeholder={t("channel.aboutPlaceholder")}
          value={form.about}
          onChange={(e) => setForm({ ...form, about: e.currentTarget.value })}
        />
      </label>
      <Section title={t("channel.type")}>
        {(["public", "private"] as const).map((v) => (
          <label key={v} className="flex cursor-pointer items-start gap-3 rounded-lg p-1">
            <input
              type="radio"
              name="visibility"
              checked={form.visibility === v}
              onChange={() => setForm({ ...form, visibility: v })}
              className="mt-1 accent-[var(--accent)]"
            />
            <span>
              <span className="block text-sm font-medium">{t(`channel.${v}`)}</span>
              <span className="block text-xs text-[var(--muted)]">{t(`channel.${v}Sub`)}</span>
            </span>
          </label>
        ))}
        {form.visibility === "public" ? (
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("channel.handle")}
            <span className="flex items-center gap-1">
              <span className="text-[var(--muted)]">@</span>
              <input
                dir="ltr"
                maxLength={30}
                className={field}
                placeholder="nawahdev"
                value={form.handle}
                onChange={(e) => setForm({ ...form, handle: e.currentTarget.value })}
              />
            </span>
            <span className="text-xs font-normal text-[var(--muted)]">{t("channel.handleRule")}</span>
          </label>
        ) : null}
      </Section>
      <Button type="submit" variant="primary" disabled={!ok || busy}>
        {t("channel.create")}
      </Button>
    </form>
  )
}

// ---- Find a channel -------------------------------------------------------------------------------------

const PreviewCard = ({ p, code }: { p: ChannelPreview; code: string | null }) => {
  const { store } = useSessionState()
  const act = useChannelActions()
  const mine = channelRowById(store, p.channel.id)?.membership
  return (
    <div data-channel-preview="" className="flex flex-col gap-3 rounded-xl border border-[var(--rule)] p-4">
      <div className="flex items-center gap-3">
        <ChannelAvatar channel={p.channel} size={48} />
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block truncate text-base font-semibold">
            {p.channel.name}
          </span>
          <span className="block truncate text-xs text-[var(--muted)]">
            {[subscribersLabel(p.channel), p.channel.handle ? `@${p.channel.handle}` : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      </div>
      {p.channel.about ? (
        <p dir="auto" className="text-sm text-[var(--ink-2)]">
          {p.channel.about}
        </p>
      ) : null}
      {p.posts.slice(0, 2).map((m) => (
        <p key={m.id} dir="auto" className="line-clamp-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm">
          {m.body}
        </p>
      ))}
      <div className="flex gap-2">
        {p.channel.visibility === "public" ? (
          <Button
            variant="secondary"
            className="flex-1"
            onClick={() => {
              close()
              void navigate(channelHref(p.channel.id))
            }}
          >
            {t("channel.open")}
          </Button>
        ) : null}
        {mine ? null : (
          <Button variant="primary" className="flex-1" onClick={() => act.startJoin(p.channel.id, code)}>
            {t("channel.join")}
          </Button>
        )}
      </div>
    </div>
  )
}

export const FindChannelSheet = () => {
  const session = useSession()
  const [q, setQ] = useState("")
  const [found, setFound] = useState<ChannelPreview | null | "none">(null)
  const handle = q.trim().replace(/^@/, "").toLowerCase()
  useEffect(() => {
    if (!isHandle(handle)) return setFound(null)
    let live = true
    const timer = setTimeout(() => {
      session.call("channels.resolve", { handle }).then(
        (p) => live && setFound(p),
        () => live && setFound("none"),
      )
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, handle])
  return (
    <div className="flex flex-col gap-4 p-5">
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("channel.findLabel")}
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          dir="ltr"
          className={field}
          placeholder="@designweekly"
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
        />
      </label>
      {found === "none" ? (
        <p className="text-sm text-[var(--muted)]">{t("channel.notFound")}</p>
      ) : found ? (
        <PreviewCard p={found} code={null} />
      ) : (
        <p className="text-xs text-[var(--muted)]">{t("channel.findHint")}</p>
      )}
    </div>
  )
}

/** `/cj/:code`: an invite link's preview with Join. */
export const ChannelInvitePane = ({ code }: { code: string }) => {
  const session = useSession()
  const [p, setP] = useState<ChannelPreview | null | "none">(null)
  useEffect(() => {
    session.call("channels.previewInvite", { code }).then(setP, () => setP("none"))
  }, [session, code])
  return (
    <div className="flex flex-1 items-center justify-center p-4">
      <div className="post-card w-full max-w-[420px] rounded-2xl p-2">
        {p === "none" ? (
          <p className="p-6 text-center text-sm text-[var(--muted)]">{t("channel.inviteGone")}</p>
        ) : p ? (
          <PreviewCard p={p} code={code} />
        ) : (
          <p role="status" className="p-6 text-center text-sm text-[var(--muted)]">
            {t("common.loading")}
          </p>
        )}
      </div>
    </div>
  )
}

// ---- Show it in -----------------------------------------------------------------------------------------

export const ShowInSheet = ({ s }: { s: Of<"ShowIn"> }) => {
  const { store } = useSessionState()
  const act = useChannelActions()
  const { row, channel } = useChannel(s.channelId)
  const [showIn, setShowIn] = useState<ChannelShowIn>(row?.membership?.showIn ?? store.feedPrefs.defaultShowIn)
  const [topics, setTopics] = useState<ReadonlyArray<string> | null>(row?.membership?.topics ?? null)
  const [busy, setBusy] = useState(false)
  if (!channel) return null
  const done = () => {
    setBusy(true)
    const go = s.join
      ? act.join(channel.id, s.code ?? null, showIn, topics)
      : act.setMembership(channel.id, showIn, topics)
    void go.then(close, () => {}).finally(() => setBusy(false))
  }
  return (
    <div className="flex flex-col gap-5 p-5">
      {s.join ? (
        <div className="flex items-center gap-3">
          <ChannelAvatar channel={channel} size={44} />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{t("channel.joinedName", { name: channel.name })}</span>
            <span className="block text-xs text-[var(--muted)]">{subscribersLabel(channel)}</span>
          </span>
        </div>
      ) : null}
      <Section title={t("channel.showIn")}>
        <ShowInPicker value={showIn} onChange={setShowIn} />
        <p className="text-xs text-[var(--muted)]">{t(`channel.in.${showIn}Sub`)}</p>
      </Section>
      {channel.topics.length > 0 ? (
        <Section title={t("channel.followTopics")}>
          <TopicPicks channel={channel} value={topics} onChange={setTopics} />
        </Section>
      ) : null}
      <Button variant="primary" disabled={busy} onClick={done}>
        {s.join ? t("channel.join") : t("common.save")}
      </Button>
    </div>
  )
}

export const FollowTopicsSheet = ({ s }: { s: Of<"FollowTopics"> }) => {
  const act = useChannelActions()
  const { row, channel } = useChannel(s.channelId)
  const [topics, setTopics] = useState<ReadonlyArray<string> | null>(row?.membership?.topics ?? null)
  if (!channel || !row?.membership) return null
  const membership = row.membership
  return (
    <div className="flex flex-col gap-4 p-5">
      <p className="text-sm text-[var(--muted)]">{t("channel.followAbout")}</p>
      <TopicPicks channel={channel} value={topics} onChange={setTopics} />
      <Button
        variant="primary"
        onClick={() => void act.setMembership(channel.id, membership.showIn, topics).then(close, () => {})}
      >
        {t("common.save")}
      </Button>
    </div>
  )
}

// ---- Manage channels ------------------------------------------------------------------------------------

/** Every channel I'm in: tap one to open it; ⋯ has where it shows, its topics, mute and leave. */
export const ManageChannelsSheet = () => {
  const { store } = useSessionState()
  const act = useChannelActions()
  const rows = Object.values(store.channels).sort((a, b) => a.channel.name.localeCompare(b.channel.name))
  const pick = (channelId: string, muted: boolean, v: string) => {
    switch (v) {
      case "showIn":
        return openSheet({ _tag: "ShowIn", channelId, join: false })
      case "follow":
        return openSheet({ _tag: "FollowTopics", channelId })
      case "mute":
        return void act.mute(channelId, muted ? null : "forever").catch(() => {})
      case "settings":
        return openSheet({ _tag: "ChannelSettings", channelId })
      case "leave":
        return void act.leave(channelId).catch(() => {})
    }
  }
  return (
    <div className="flex flex-col gap-4 p-5">
      <ul className="-mx-2 flex flex-col">
        {rows.map((row) => {
          const { channel, membership } = row
          if (!membership) return null
          const muted = channelMuted(row, Date.now())
          return (
            <li
              key={channel.id}
              data-manage-channel={channel.id}
              className="flex items-center gap-1 rounded-lg pe-1 hover:bg-[var(--hover)]"
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-start"
                onClick={() => {
                  close()
                  void navigate(channelHref(channel.id, "feed"))
                }}
              >
                <ChannelAvatar channel={channel} size={40} />
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate text-sm font-semibold">
                    {channel.name}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-[var(--muted)]">
                    {t(`channel.in.${membership.showIn}`)}
                    {muted ? <Icon name="bellOff" size={12} /> : null}
                  </span>
                </span>
              </button>
              <Menu
                label={channel.name}
                items={[
                  { value: "showIn", label: t("channel.showIn"), icon: "panel" as const },
                  ...(channel.topics.length > 0
                    ? [{ value: "follow", label: t("channel.followTopics"), icon: "tag" as const }]
                    : []),
                  {
                    value: "mute",
                    label: t(muted ? "channel.unmute" : "channel.mute"),
                    icon: muted ? ("bell" as const) : ("bellOff" as const),
                  },
                  {
                    value: "settings",
                    label: t(amChannelAdmin(row) ? "channel.settings" : "channel.info"),
                    icon: "info" as const,
                  },
                  ...(membership.role === "owner"
                    ? []
                    : [
                        {
                          value: "leave",
                          label: t("channel.leave"),
                          icon: "logout" as const,
                          danger: true,
                          separated: true,
                        },
                      ]),
                ]}
                onPick={(v) => pick(channel.id, muted, v)}
                trigger={
                  <button
                    type="button"
                    aria-label={`${channel.name}, ${t("feed.menu")}`}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:text-[var(--ink)]"
                  >
                    <Icon name="more" size={18} />
                  </button>
                }
              />
            </li>
          )
        })}
      </ul>
      <Button onClick={() => openSheet({ _tag: "FindChannel" })}>
        <Icon name="search" size={15} />
        {t("channel.find")}
      </Button>
    </div>
  )
}

// ---- Manage topics --------------------------------------------------------------------------------------

const newTopicId = () => `t${Math.random().toString(36).slice(2, 9)}`

export const ManageTopicsSheet = ({ s }: { s: Of<"ManageTopics"> }) => {
  const act = useChannelActions()
  const { channel } = useChannel(s.channelId)
  const [list, setList] = useState<ReadonlyArray<ChannelTopic> | null>(null)
  const topics = list ?? channel?.topics ?? []
  const [draft, setDraft] = useState({ emoji: "", name: "" })
  if (!channel) return null
  const set = (i: number, patch: Partial<ChannelTopic>) =>
    setList(topics.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const move = (i: number, by: number) => {
    const next = [...topics]
    const [x] = next.splice(i, 1)
    next.splice(Math.max(0, Math.min(next.length, i + by)), 0, x!)
    setList(next)
  }
  const valid = topics.every((x) => isTopicName(x.name))
  const add = () => {
    const name = draft.name.trim()
    if (!isTopicName(name) || topics.length >= MAX_CHANNEL_TOPICS) return
    setList([...topics, { id: newTopicId(), name, emoji: draft.emoji.trim() || null }])
    setDraft({ emoji: "", name: "" })
  }
  return (
    <div className="flex flex-col gap-4 p-5">
      <p className="text-sm text-[var(--muted)]">{t("channel.topicsAbout")}</p>
      <ul className="flex flex-col gap-1.5" aria-label={t("channel.topics")}>
        {topics.map((topic, i) => (
          <li key={topic.id} className="flex items-center gap-1.5">
            <input
              aria-label={t("channel.topicEmoji")}
              className={cn(field, "w-12 px-0 text-center")}
              maxLength={4}
              value={topic.emoji ?? ""}
              onChange={(e) => set(i, { emoji: e.currentTarget.value.trim() || null })}
            />
            <input
              aria-label={t("channel.topicName")}
              dir="auto"
              className={field}
              value={topic.name}
              onChange={(e) => set(i, { name: e.currentTarget.value })}
            />
            <IconButton
              label={t("channel.moveUp")}
              icon="chevronDown"
              className="rotate-180"
              disabled={i === 0}
              onClick={() => move(i, -1)}
            />
            <IconButton
              label={t("channel.moveDown")}
              icon="chevronDown"
              disabled={i === topics.length - 1}
              onClick={() => move(i, 1)}
            />
            <IconButton
              label={t("channel.deleteTopic")}
              icon="trash"
              onClick={() => setList(topics.filter((_, j) => j !== i))}
            />
          </li>
        ))}
      </ul>
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input
          aria-label={t("channel.topicEmoji")}
          className={cn(field, "w-12 px-0 text-center")}
          placeholder="🏷️"
          maxLength={4}
          value={draft.emoji}
          onChange={(e) => setDraft({ ...draft, emoji: e.currentTarget.value })}
        />
        <input
          aria-label={t("channel.newTopic")}
          dir="auto"
          className={field}
          placeholder={t("channel.newTopic")}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })}
        />
        <IconButton
          label={t("channel.addTopic")}
          icon="plus"
          type="submit"
          disabled={!isTopicName(draft.name.trim())}
        />
      </form>
      <Button
        variant="primary"
        disabled={!valid || list === null}
        onClick={() =>
          void act
            .setTopics(
              channel.id,
              topics.map((x) => ({ ...x, name: x.name.trim() })),
            )
            .then(close, () => {})
        }
      >
        {t("common.save")}
      </Button>
    </div>
  )
}

export const MovePostSheet = ({ s }: { s: Of<"MovePost"> }) => {
  const act = useChannelActions()
  const { channel } = useChannel(s.channelId)
  if (!channel) return null
  const pick = (topicId: string | null) => void act.setPostTopic(s.messageId, topicId).then(close, () => {})
  return (
    <div className="flex flex-col gap-1 p-3">
      <p className="px-2 pb-2 text-sm text-[var(--muted)]">{t("channel.moveAbout")}</p>
      {[null, ...channel.topics].map((x) => (
        <button
          key={x?.id ?? "none"}
          type="button"
          className="flex h-11 items-center rounded-lg px-3 text-start text-sm hover:bg-[var(--hover)]"
          onClick={() => pick(x?.id ?? null)}
        >
          {x ? topicLabel(x) : t("channel.noTopic")}
        </button>
      ))}
    </div>
  )
}

// ---- Channel settings -----------------------------------------------------------------------------------

const Subscribers = ({ channelId }: { channelId: string }) => {
  const session = useSession()
  const toast = useToast()
  const [list, setList] = useState<ReadonlyArray<ChannelSubscriber> | null>(null)
  const { store } = useSessionState()
  const owner = channelRowById(store, channelId)?.membership?.role === "owner"
  const load = () =>
    session
      .call("channels.subscribers", { channelId: channelId as never, before: null, limit: 100 })
      .then(setList, (e: Error) => toast(e.message))
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId])
  const myBots = store.bots.filter(
    // Channels are only for Bots that work everywhere.
    (b) =>
      b.bot.kind === "everywhere" &&
      b.bot.ownerId === store.me?.person.id &&
      !list?.some((x) => (x.memberId as string) === b.bot.id),
  )
  if (!list) return <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p>
  return (
    <div className="flex flex-col gap-1">
      {list.map((x) => (
        <div key={x.memberId} className="flex items-center gap-3 rounded-lg px-1 py-1">
          {x.person ? (
            <PersonAvatar person={x.person.person} size={32} />
          ) : x.bot ? (
            <BotAvatar bot={x.bot.bot} size={32} />
          ) : null}
          <span className="min-w-0 flex-1 truncate text-sm">
            {x.person?.person.displayName ?? x.bot?.bot.displayName}
          </span>
          <span className="text-xs text-[var(--muted)]">{t(`channel.role.${x.role}`)}</span>
          {owner && x.role !== "owner" && x.person ? (
            <Button
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() =>
                void session
                  .call("channels.setRole", {
                    channelId: channelId as never,
                    memberId: x.memberId,
                    role: x.role === "admin" ? "subscriber" : "admin",
                  })
                  .then(load, (e: Error) => toast(e.message))
              }
            >
              {x.role === "admin" ? t("channel.makeSubscriber") : t("channel.makeAdmin")}
            </Button>
          ) : null}
        </div>
      ))}
      {owner && myBots.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-2">
          {myBots.map((b) => (
            <Button
              key={b.bot.id}
              variant="secondary"
              className="h-8 text-xs"
              onClick={() =>
                void session
                  .call("channels.addBot", { channelId: channelId as never, botId: b.bot.id })
                  .then(load, (e: Error) => toast(e.message))
              }
            >
              <Icon name="bot" size={14} />
              {t("channel.addBot", { name: b.bot.displayName })}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

const LinkedGroups = ({ channelId }: { channelId: string }) => {
  const session = useSession()
  const toast = useToast()
  const [list, setList] = useState<ReadonlyArray<{ groupId: string; groupName: string }> | null>(null)
  const load = () => session.call("channels.links", { channelId: channelId as never }).then(setList, () => setList([]))
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId])
  if (!list) return null
  if (list.length === 0) return <p className="text-sm text-[var(--muted)]">{t("channel.noLinks")}</p>
  return (
    <div className="flex flex-col gap-1">
      {list.map((l) => (
        <Row
          key={l.groupId}
          label={l.groupName}
          end={
            <IconButton
              label={t("channel.unlink", { name: l.groupName })}
              icon="close"
              onClick={() =>
                void session
                  .call("channels.unlink", { channelId: channelId as never, groupId: l.groupId as never })
                  .then(load, (e: Error) => toast(e.message))
              }
            />
          }
        />
      ))}
    </div>
  )
}

const InviteLink = ({ channelId }: { channelId: string }) => {
  const session = useSession()
  const toast = useToast()
  const [code, setCode] = useState<string | null>(null)
  useEffect(() => {
    session.call("channels.inviteCode", { channelId: channelId as never }).then(setCode, () => {})
  }, [session, channelId])
  const href = code ? absoluteHref(channelInviteHref(code)) : ""
  return (
    <div className="flex items-center gap-2">
      <code dir="ltr" className="min-w-0 flex-1 truncate rounded-md bg-[var(--surface-2)] px-2 py-1.5 text-xs">
        {href || "…"}
      </code>
      <IconButton
        label={t("ctx.copyLink")}
        icon="copy"
        disabled={!code}
        onClick={() =>
          void One.Clipboard.setString(href).then((ok) => toast(ok ? t("common.copied") : t("copyFailed")))
        }
      />
      <IconButton
        label={t("channel.resetLink")}
        icon="clock"
        onClick={() =>
          void session
            .call("channels.resetInvite", { channelId: channelId as never })
            .then(setCode, (e: Error) => toast(e.message))
        }
      />
    </div>
  )
}

export const ChannelSettingsSheet = ({ s }: { s: Of<"ChannelSettings"> }) => {
  const session = useSession()
  const toast = useToast()
  const act = useChannelActions()
  const { row, channel } = useChannel(s.channelId)
  const [form, setForm] = useState<Channel | null>(null)
  if (!channel) return null
  const admin = amChannelAdmin(row)
  const role = row?.membership?.role ?? null
  const f = form ?? channel
  const handleOk = f.visibility === "private" || (f.handle !== null && isHandle(f.handle))
  const dirty = form !== null && JSON.stringify(form) !== JSON.stringify(channel)
  if (!admin)
    return (
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-center gap-3">
          <ChannelAvatar channel={channel} size={56} />
          <span className="min-w-0">
            <span dir="auto" className="block text-lg font-semibold">
              {channel.name}
            </span>
            <span className="block text-xs text-[var(--muted)]">
              {[subscribersLabel(channel), channel.handle ? `@${channel.handle}` : null].filter(Boolean).join(" · ")}
            </span>
          </span>
        </div>
        {channel.about ? (
          <p dir="auto" className="text-sm">
            {channel.about}
          </p>
        ) : null}
        {role === "subscriber" ? (
          <Button
            variant="danger"
            onClick={() =>
              void act.leave(channel.id).then(
                () => (close(), goHome()),
                () => {},
              )
            }
          >
            {t("channel.leave")}
          </Button>
        ) : null}
      </div>
    )
  return (
    <div className="flex flex-col gap-5 p-5" data-channel-settings="">
      <div className="flex items-center gap-3">
        <ChannelAvatar channel={channel} size={56} />
        <span className="text-xs text-[var(--muted)]">{subscribersLabel(channel)}</span>
      </div>
      <Section title={t("channel.section.channel")}>
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t("channel.name")}
          <input
            dir="auto"
            className={field}
            value={f.name}
            onChange={(e) => setForm({ ...f, name: e.currentTarget.value })}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t("channel.about")}
          <Textarea
            dir="auto"
            rows={2}
            maxLength={255}
            value={f.about ?? ""}
            onChange={(e) => setForm({ ...f, about: e.currentTarget.value || null })}
          />
        </label>
        <Row
          label={t("channel.type")}
          sub={f.visibility === "public" ? t("channel.publicSub") : t("channel.privateSub")}
          end={
            <Switch
              label={t("channel.public")}
              checked={f.visibility === "public"}
              onCheckedChange={(on) => setForm({ ...f, visibility: on ? "public" : "private" })}
            />
          }
        />
        {f.visibility === "public" ? (
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("channel.handle")}
            <input
              dir="ltr"
              className={field}
              value={f.handle ?? ""}
              onChange={(e) => setForm({ ...f, handle: e.currentTarget.value.replace(/^@/, "").toLowerCase() || null })}
            />
          </label>
        ) : null}
        <Row
          label={t("channel.signPosts")}
          sub={t("channel.signPostsSub")}
          end={
            <Switch
              label={t("channel.signPosts")}
              checked={f.signPosts}
              onCheckedChange={(on) => setForm({ ...f, signPosts: on })}
            />
          }
        />
        <Row
          label={t("channel.commentsOn")}
          sub={t("channel.commentsOnSub")}
          end={
            <Switch
              label={t("channel.commentsOn")}
              checked={f.comments}
              onCheckedChange={(on) => setForm({ ...f, comments: on })}
            />
          }
        />
        {dirty ? (
          <Button
            variant="primary"
            disabled={!isName(f.name.trim()) || !handleOk}
            onClick={() =>
              void act.update(channel, { ...f, name: f.name.trim() }).then(
                () => setForm(null),
                () => {},
              )
            }
          >
            {t("common.save")}
          </Button>
        ) : null}
      </Section>
      <Section title={t("channel.inviteLink")}>
        <InviteLink channelId={channel.id} />
      </Section>
      <Section title={t("channel.topics")}>
        <Row
          label={channel.topics.length > 0 ? channel.topics.map(topicLabel).join(", ") : t("channel.noTopics")}
          end={
            <Button
              variant="secondary"
              className="h-8 text-xs"
              onClick={() => openSheet({ _tag: "ManageTopics", channelId: channel.id })}
            >
              {t("channel.manageTopics")}
            </Button>
          }
        />
      </Section>
      <Section title={t("channel.section.people")}>
        <Subscribers channelId={channel.id} />
      </Section>
      <Section title={t("channel.linkedGroups")}>
        <LinkedGroups channelId={channel.id} />
      </Section>
      {role === "owner" ? (
        <Button
          variant="danger"
          onClick={() =>
            void session.call("channels.delete", { channelId: channel.id }).then(
              () => (close(), goHome()),
              (e: Error) => toast(e.message),
            )
          }
        >
          {t("channel.delete")}
        </Button>
      ) : (
        <Button
          variant="danger"
          onClick={() =>
            void act.leave(channel.id).then(
              () => (close(), goHome()),
              () => {},
            )
          }
        >
          {t("channel.leave")}
        </Button>
      )}
    </div>
  )
}

// ---- Link a channel into a Group ------------------------------------------------------------------------

export const LinkChannelSheet = ({ s }: { s: Of<"LinkChannel"> }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const view = store.groups[s.groupId]
  const [handle, setHandle] = useState("")
  const [found, setFound] = useState<Channel | null>(null)
  const [pick, setPick] = useState<Channel | null>(null)
  const [sectionId, setSectionId] = useState<string | null>(null)
  const [topics, setTopics] = useState<ReadonlyArray<string> | null>(null)
  const linked = new Set(view?.channelLinks.map((l) => l.channelId as string) ?? [])
  // Channels I admin (private ones need that), then a public one found by @handle.
  const mine = Object.values(store.channels)
    .filter((r) => amChannelAdmin(r) || r.channel.visibility === "public")
    .map((r) => r.channel)
    .filter((c) => !linked.has(c.id))
  const h = handle.trim().replace(/^@/, "").toLowerCase()
  useEffect(() => {
    if (!isHandle(h)) return setFound(null)
    let live = true
    session.call("channels.resolve", { handle: h }).then(
      (p) => live && setFound(p.channel),
      () => live && setFound(null),
    )
    return () => {
      live = false
    }
  }, [session, h])
  if (!view) return null
  if (!can(view.myPermissions, "ManageRooms"))
    return <p className="p-5 text-sm text-[var(--muted)]">{t("channel.linkNeeds")}</p>
  const choices = [...mine, ...(found && !mine.some((c) => c.id === found.id) && !linked.has(found.id) ? [found] : [])]
  const submit = () => {
    if (!pick) return
    session
      .call("channels.link", {
        channelId: pick.id,
        groupId: s.groupId as never,
        sectionId: sectionId as never,
        topicIds: topics,
      })
      .then(
        () => {
          close()
          void navigate(groupChannelHref(s.groupId, pick.id))
        },
        (e: Error) => toast(e.message),
      )
  }
  return (
    <div className="flex flex-col gap-4 p-5">
      <p className="text-sm text-[var(--muted)]">{t("channel.linkAbout")}</p>
      <Section title={t("channel.one")}>
        <div className="flex flex-col gap-1">
          {choices.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={pick?.id === c.id}
              className={cn(
                "flex items-center gap-3 rounded-lg px-2 py-1.5 text-start",
                pick?.id === c.id ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--hover)]",
              )}
              onClick={() => (setPick(c), setTopics(null))}
            >
              <ChannelAvatar channel={c} size={32} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
              <span className="text-xs text-[var(--muted)]">
                {amChannelAdmin(channelRowById(store, c.id)) ? t("channel.youAdmin") : c.handle ? `@${c.handle}` : ""}
              </span>
            </button>
          ))}
        </div>
        <input
          dir="ltr"
          className={field}
          placeholder={t("channel.linkFind")}
          value={handle}
          onChange={(e) => setHandle(e.currentTarget.value)}
        />
      </Section>
      {pick ? (
        <>
          <Section title={t("section")}>
            <select
              aria-label={t("section")}
              className={field}
              value={sectionId ?? ""}
              onChange={(e) => setSectionId(e.currentTarget.value || null)}
            >
              <option value="">{t("channel.noSection")}</option>
              {view.sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.name}
                </option>
              ))}
            </select>
          </Section>
          {pick.topics.length > 0 ? (
            <Section title={t("channel.topics")}>
              <div role="radiogroup" className="flex gap-2">
                {[true, false].map((all) => (
                  <label key={String(all)} className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      checked={(topics === null) === all}
                      onChange={() => setTopics(all ? null : [])}
                      className="accent-[var(--accent)]"
                    />
                    {all ? t("channel.allTopics") : t("channel.onlyThese")}
                  </label>
                ))}
              </div>
              {topics !== null
                ? pick.topics.map((x) => (
                    <Checkbox
                      key={x.id}
                      label={topicLabel(x)}
                      checked={topics.includes(x.id)}
                      onToggle={(on) => setTopics(on ? [...topics, x.id] : topics.filter((y) => y !== x.id))}
                    />
                  ))
                : null}
            </Section>
          ) : null}
        </>
      ) : null}
      <Button variant="primary" disabled={!pick || (topics !== null && topics.length === 0)} onClick={submit}>
        {t("channel.link")}
      </Button>
    </div>
  )
}

/** The sheet titles. */
export const channelSheetTitle = (s: Sheet): string | null => {
  switch (s._tag) {
    case "NewChannel":
      return t("channel.new")
    case "FindChannel":
      return t("channel.find")
    case "ManageChannels":
      return t("feed.manage")
    case "ChannelSettings":
      return t("channel.settings")
    case "ShowIn":
      return s.join ? t("channel.join") : t("channel.showIn")
    case "FollowTopics":
      return t("channel.followTopics")
    case "ManageTopics":
      return t("channel.manageTopics")
    case "LinkChannel":
      return t("channel.linkTitle")
    case "MovePost":
      return t("channel.moveTopic")
    default:
      return null
  }
}

export const ChannelSheetBody = ({ s }: { s: Sheet }) => {
  switch (s._tag) {
    case "NewChannel":
      return <NewChannelSheet />
    case "FindChannel":
      return <FindChannelSheet />
    case "ManageChannels":
      return <ManageChannelsSheet />
    case "ChannelSettings":
      return <ChannelSettingsSheet key={s.channelId} s={s} />
    case "ShowIn":
      return <ShowInSheet key={s.channelId} s={s} />
    case "FollowTopics":
      return <FollowTopicsSheet key={s.channelId} s={s} />
    case "ManageTopics":
      return <ManageTopicsSheet key={s.channelId} s={s} />
    case "LinkChannel":
      return <LinkChannelSheet key={s.groupId} s={s} />
    case "MovePost":
      return <MovePostSheet key={s.messageId} s={s} />
    default:
      return null
  }
}
