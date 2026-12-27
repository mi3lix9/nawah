// What a message carries besides its text (specs/rich-messages/SPEC.md, "How each kind looks in the chat"): an album,
// files, voice and audio players, a location card, a contact card, a poll and a to-do list. The caption is the
// message's markdown body, drawn under this by MessageRow.
import {
  albumLayout,
  applyLive,
  canClose,
  canMark,
  canVote,
  checklistProgress,
  directory,
  formatBytes,
  formatDuration,
  locationUrl,
  nextVotes,
  pollPercents,
  type PollContent,
  sameId,
  type TodoContent,
  whoOf,
} from "@nawah/client"
import type { Contact, Content, Location, Media, Message } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { useWindowSize } from "one"
import { useAudioPlayer, useAudioPlayerStatus } from "one/audio"
import { createContext, use, useEffect, useState } from "react"
import { conversationHref, navigate } from "../../../app/nav.ts"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Avatar, cn, Icon, type IconName, useToast } from "../../../ui/index.ts"
import { WhoAvatar } from "../../shell/avatars.tsx"
import type { MessageActions } from "./actions.ts"
import { openUrl } from "./open"
import { useMediaUrl } from "./useMediaUrl.ts"
import { VideoThumb } from "./Video"
import { Download, Viewer } from "./Viewer.tsx"

/** Inside my own bubble (the theme's color, else the accent), fills take the bubble's ink so they always show. */
const Mine = createContext(false)
const filled = (mine: boolean) =>
  mine
    ? "bg-[var(--bubble-me-ink,var(--accent-ink))] text-[var(--bubble-me-bg,var(--accent))]"
    : "bg-[var(--accent)] text-[var(--accent-ink)]"

/** Runs a poll or to-do call and puts the answer in the store (the live stream brings it too); false when it failed. */
const useUpdate = () => {
  const session = useSession()
  const toast = useToast()
  return (p: Promise<Message>) =>
    p.then(
      (message) => {
        session.update((s) =>
          applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
        )
        return true
      },
      (e: Error) => {
        toast(e.message)
        return false
      },
    )
}

// ── album ─────────────────────────────────────────────────────────────────────────────────────────

const Tile = ({
  m,
  width,
  height,
  onOpen,
  label,
}: {
  m: Media
  width: number
  height: number
  onOpen: () => void
  label: string
}) => {
  const url = useMediaUrl(m.id)
  return (
    <button
      type="button"
      aria-label={label}
      className="relative overflow-hidden bg-[var(--surface-2)]"
      style={{ width, height }}
      onClick={onOpen}
    >
      {m.kind === "video" ? (
        <VideoThumb url={url} />
      ) : url ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : null}
      {m.kind === "video" ? (
        <>
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white">
              <Icon name="play" size={22} />
            </span>
          </span>
          {m.durationMs !== null ? (
            <span className="absolute start-1.5 top-1.5 rounded-full bg-black/55 px-1.5 text-xs text-white tabular-nums">
              {formatDuration(m.durationMs)}
            </span>
          ) : null}
        </>
      ) : null}
    </button>
  )
}

const GAP = 2

/** Telegram's mosaic: rows of tiles that share a height, widths from each item's ratio. */
const Album = ({ items }: { items: ReadonlyArray<Media> }) => {
  const [open, setOpen] = useState<number | null>(null)
  const width = Math.min(320, Math.round(useWindowSize().width * 0.68))
  const rows = albumLayout(items.map((m) => (m.width && m.height ? m.width / m.height : 1)))
  return (
    <>
      <div data-album="" className="flex flex-col overflow-hidden rounded-lg" style={{ width, gap: GAP }}>
        {rows.map((row, r) => {
          const inner = width - GAP * (row.tiles.length - 1)
          return (
            <div key={r} className="flex" style={{ gap: GAP }}>
              {row.tiles.map((tile) => (
                <Tile
                  key={tile.index}
                  m={items[tile.index]!}
                  width={Math.floor(inner * tile.width)}
                  height={Math.round(width * row.height)}
                  label={t("media.open", { n: tile.index + 1, total: items.length })}
                  onOpen={() => setOpen(tile.index)}
                />
              ))}
            </div>
          )
        })}
      </div>
      {open !== null ? <Viewer items={items} start={open} onClose={() => setOpen(null)} /> : null}
    </>
  )
}

// ── files, voice, audio ───────────────────────────────────────────────────────────────────────────

/** A round icon at the start of a file, voice or audio row; the current text color on a tinted circle. */
const Disc = ({ icon, onClick, label }: { icon: IconName; onClick?: () => void; label?: string }) => {
  const mine = use(Mine)
  return onClick ? (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full", filled(mine))}
    >
      <Icon name={icon} size={20} />
    </button>
  ) : (
    <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full", filled(mine))}>
      <Icon name={icon} size={20} />
    </span>
  )
}

const FileRow = ({ m }: { m: Media }) => (
  <div className="flex min-w-[220px] items-center gap-3">
    <Disc icon="file" />
    <div className="flex min-w-0 flex-1 flex-col">
      <span dir="auto" className="truncate text-sm font-medium">
        {m.name}
      </span>
      <span className="text-xs opacity-70">{formatBytes(m.size)}</span>
    </div>
    <Download
      m={m}
      className="relative h-9 w-9 shrink-0 rounded-full after:absolute after:-inset-1 after:content-[''] opacity-80 hover:bg-[var(--hover)]"
    />
  </div>
)

/** Play/pause with a player made on the first tap (a list of voice messages costs no players until then). */
const Playing = ({
  url,
  onStatus,
}: {
  url: string
  onStatus: (s: { playing: boolean; at: number; duration: number }) => void
}) => {
  const player = useAudioPlayer(url)
  const s = useAudioPlayerStatus(player)
  useEffect(() => player.play(), [player])
  useEffect(
    () => onStatus({ playing: s.playing, at: s.currentTime * 1000, duration: s.duration * 1000 }),
    [s.playing, s.currentTime, s.duration],
  )
  return (
    <Disc
      icon={s.playing ? "pause" : "play"}
      label={s.playing ? t("media.pause") : t("media.play")}
      onClick={() => {
        if (s.playing) player.pause()
        else {
          if (s.didJustFinish || (s.duration > 0 && s.currentTime >= s.duration - 0.05)) void player.seekTo(0)
          player.play()
        }
      }}
    />
  )
}

const usePlayback = (m: Media) => {
  const url = useMediaUrl(m.id)
  const [on, setOn] = useState(false)
  const [st, setSt] = useState({ playing: false, at: 0, duration: m.durationMs ?? 0 })
  const report = (n: typeof st) => {
    if (n.playing !== st.playing || Math.abs(n.at - st.at) > 200 || (n.duration && n.duration !== st.duration)) setSt(n)
  }
  const button =
    on && url ? (
      <Playing url={url} onStatus={report} />
    ) : (
      <Disc icon="play" label={t("media.play")} onClick={() => setOn(true)} />
    )
  const total = m.durationMs ?? st.duration
  return { button, playing: st.playing, at: st.at, total, progress: total > 0 ? Math.min(1, st.at / total) : 0 }
}

const Voice = ({ m }: { m: Media }) => {
  const p = usePlayback(m)
  const bars = m.waveform ?? Array.from({ length: 64 }, () => 4)
  return (
    <div aria-label={t("voice.label")} className="flex w-[240px] max-w-full items-center gap-3">
      {p.button}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex h-6 items-end gap-px" aria-hidden="true">
          {bars.map((b, i) => (
            <span
              key={i}
              className={cn(
                "min-w-px flex-1 rounded-full bg-current",
                i / bars.length < p.progress ? "opacity-100" : "opacity-35",
              )}
              style={{ height: 3 + (b / 31) * 21 }}
            />
          ))}
        </div>
        <span className="text-xs tabular-nums opacity-70">
          {formatDuration(p.playing || p.at > 0 ? p.at : p.total)}
        </span>
      </div>
    </div>
  )
}

const Audio = ({ m }: { m: Media }) => {
  const p = usePlayback(m)
  return (
    <div className="flex min-w-[220px] items-center gap-3">
      {p.button}
      <div className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="truncate text-sm font-medium">
          {m.name}
        </span>
        <span className="text-xs tabular-nums opacity-70">
          {p.playing || p.at > 0 ? `${formatDuration(p.at)} / ` : ""}
          {p.total ? formatDuration(p.total) : formatBytes(m.size)}
        </span>
      </div>
    </div>
  )
}

// ── location and contact ──────────────────────────────────────────────────────────────────────────

/** A map drawn here (no tile server): streets and blocks seeded from the point, and the pin in the middle. */
const MapTile = ({ l }: { l: Location }) => {
  const seed = Math.abs(Math.round(l.latitude * 1000) * 31 + Math.round(l.longitude * 1000))
  const r = (k: number) => ((seed * (k + 7)) % 97) / 97
  return (
    <div
      className={cn(
        "relative h-[120px] w-full overflow-hidden rounded-lg",
        use(Mine) ? "bg-black/15" : "bg-[var(--bg)]",
      )}
    >
      <svg
        viewBox="0 0 260 120"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full text-[var(--muted)]"
        aria-hidden="true"
      >
        <path
          d={`M0 ${30 + r(1) * 60} L260 ${30 + r(2) * 60}`}
          stroke="currentColor"
          strokeOpacity={0.35}
          strokeWidth={7}
          fill="none"
        />
        <path
          d={`M${40 + r(3) * 180} 0 L${40 + r(4) * 180} 120`}
          stroke="currentColor"
          strokeOpacity={0.35}
          strokeWidth={5}
          fill="none"
        />
        <path
          d={`M0 ${r(5) * 120} Q130 ${r(6) * 120} 260 ${r(7) * 120}`}
          stroke="currentColor"
          strokeOpacity={0.2}
          strokeWidth={3}
          fill="none"
        />
        <path
          d={`M${r(8) * 260} 0 L${r(9) * 260} 120`}
          stroke="currentColor"
          strokeOpacity={0.2}
          strokeWidth={3}
          fill="none"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center pb-5 text-[var(--danger)]">
        <Icon name="mapPin" size={30} />
      </span>
    </div>
  )
}

const LocationCard = ({ l }: { l: Location }) => {
  const platform =
    process.env.ONE_PLATFORM === "android" ? "android" : process.env.ONE_PLATFORM === "ios" ? "ios" : "web"
  return (
    <button
      type="button"
      aria-label={t("location.open")}
      className="flex w-[260px] max-w-full flex-col gap-1.5 text-start"
      onClick={() => void openUrl(locationUrl(l, platform))}
    >
      <MapTile l={l} />
      <span dir="auto" className="text-sm font-semibold">
        {l.title ?? t("location.label")}
      </span>
      <span dir="ltr" className="text-xs tabular-nums opacity-70">
        {l.address ?? `${l.latitude.toFixed(5)}, ${l.longitude.toFixed(5)}`}
      </span>
    </button>
  )
}

/** "Message": a chat with the contact, when they are a person on this server other than me. */
const useMessageContact = (memberId: string | null) => {
  const { store } = useSessionState()
  const session = useSession()
  const toast = useToast()
  if (!memberId?.startsWith("p_") || sameId(memberId, store.me?.person.id)) return null
  return () =>
    void session.call("chats.open", { personId: memberId as never }).then(
      (c) => void navigate(conversationHref(c.id)),
      (e: Error) => toast(e.message),
    )
}

const ContactCard = ({ c, act }: { c: Contact; act: MessageActions }) => {
  const message = useMessageContact(c.memberId)
  return (
    <div className="flex min-w-[220px] flex-col gap-2">
      <div className="flex items-center gap-3">
        <Avatar name={c.name} color={colorFor(c.name)} size={44} />
        <div className="flex min-w-0 flex-col">
          <span dir="auto" className="truncate text-sm font-semibold">
            {c.name}
          </span>
          {c.phone ? (
            <span dir="ltr" className="truncate text-xs opacity-75">
              {c.phone}
            </span>
          ) : null}
          {c.email ? (
            <span dir="ltr" className="truncate text-xs opacity-75">
              {c.email}
            </span>
          ) : null}
        </div>
      </div>
      {c.memberId || c.phone || c.email ? (
        <div className="flex gap-1.5 pt-1.5">
          {message ? (
            <button
              type="button"
              className="flex-1 rounded-md py-1 text-sm font-medium hover:bg-[var(--hover)]"
              onClick={message}
            >
              {t("contact.message")}
            </button>
          ) : null}
          {c.memberId ? (
            <button
              type="button"
              className="flex-1 rounded-md py-1 text-sm font-medium hover:bg-[var(--hover)]"
              onClick={() => act.profile(c.memberId!)}
            >
              {t("contact.profile")}
            </button>
          ) : null}
          {c.phone ? (
            <button
              type="button"
              aria-label={c.phone}
              className="flex flex-1 items-center justify-center rounded-md py-1 hover:bg-[var(--hover)]"
              onClick={() => void openUrl(`tel:${c.phone}`)}
            >
              <Icon name="phone" size={16} />
            </button>
          ) : null}
          {c.email ? (
            <button
              type="button"
              aria-label={c.email}
              className="flex flex-1 items-center justify-center rounded-md py-1 hover:bg-[var(--hover)]"
              onClick={() => void openUrl(`mailto:${c.email}`)}
            >
              <Icon name="mail" size={16} />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

// ── poll ──────────────────────────────────────────────────────────────────────────────────────────

/** The kit's own round check (radio) or rounded square (checkbox); filled with the accent when on. */
const Mark = ({ on, square }: { on: boolean; square?: boolean }) => {
  const mine = use(Mine)
  return (
    <span
      className={cn(
        "flex h-5 w-5 shrink-0 items-center justify-center",
        square ? "rounded-[5px]" : "rounded-full",
        on ? filled(mine) : "border-2 border-current opacity-50",
      )}
    >
      {on ? <Icon name="check" size={12} /> : null}
    </span>
  )
}

const Poll = ({ m, c, me }: { m: Message; c: PollContent; me: string }) => {
  const { store } = useSessionState()
  const update = useUpdate()
  const session = useSession()
  const [picked, setPicked] = useState<ReadonlyArray<string>>([])
  const dir = directory(store)
  const voted = c.mine.length > 0
  const results = voted || c.closed
  const percents = pollPercents(c)
  const vote = (optionIds: ReadonlyArray<string>) =>
    update(session.call("polls.vote", { messageId: m.id as never, optionIds: optionIds as never }))
  const kind = c.closed ? t("poll.final") : c.poll.anonymous ? t("poll.anonymousKind") : t("poll.publicKind")
  return (
    <div data-poll="" className="flex w-[280px] max-w-full flex-col gap-2">
      <div className="flex flex-col">
        <span dir="auto" className="font-semibold">
          {c.poll.question}
        </span>
        <span className="text-xs opacity-70">{kind}</span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {c.poll.options.map((o, i) => {
          const mine = c.mine.includes(o.id)
          const tally = c.tallies.find((x) => x.optionId === o.id)
          if (results)
            return (
              <li key={o.id} className="flex flex-col gap-1">
                <div className="flex items-center gap-2 text-sm">
                  <span className="w-10 shrink-0 text-end font-semibold whitespace-nowrap tabular-nums">
                    {percents[i]}%
                  </span>
                  <span dir="auto" className="min-w-0 flex-1 truncate">
                    {o.text}
                  </span>
                  {mine ? <Icon name="check" size={14} /> : null}
                  {!c.poll.anonymous && tally && tally.memberIds.length > 0 ? (
                    <span className="flex -space-x-1.5 rtl:space-x-reverse">
                      {tally.memberIds.slice(0, 3).map((id) => (
                        <WhoAvatar key={id} who={whoOf(dir, id)} size={18} />
                      ))}
                    </span>
                  ) : null}
                </div>
                <div className="relative ms-12 h-1.5 overflow-hidden rounded-full">
                  <div className="absolute inset-0 bg-current opacity-15" />
                  <div className="relative h-full rounded-full bg-current" style={{ width: `${percents[i]}%` }} />
                </div>
              </li>
            )
          const on = picked.includes(o.id)
          return (
            <li key={o.id}>
              <button
                type="button"
                role={c.poll.multiple ? "checkbox" : "radio"}
                aria-checked={on}
                className="flex w-full items-center gap-2.5 rounded-md py-1 text-start text-sm hover:bg-[var(--hover)]"
                onClick={() =>
                  c.poll.multiple
                    ? setPicked(on ? picked.filter((x) => x !== o.id) : [...picked, o.id])
                    : void vote(nextVotes(c, o.id))
                }
              >
                <Mark on={on} square={c.poll.multiple} />
                <span dir="auto" className="min-w-0 flex-1">
                  {o.text}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <div className="flex items-center gap-2 text-xs">
        <span className="opacity-70">{c.voters === 0 ? t("poll.noVotes") : t("poll.votes", { count: c.voters })}</span>
        <span className="flex-1" />
        {!results && c.poll.multiple ? (
          <button
            type="button"
            disabled={picked.length === 0}
            className="rounded-md px-2 py-1 text-sm font-semibold disabled:opacity-40"
            onClick={() => void vote(picked).then((ok) => ok && setPicked([]))}
          >
            {t("poll.vote")}
          </button>
        ) : null}
        {voted && canVote(c) ? (
          <button
            type="button"
            className="rounded-md px-2 py-1 text-sm font-medium hover:bg-[var(--hover)]"
            onClick={() => void vote([])}
          >
            {t("poll.retract")}
          </button>
        ) : null}
        {canClose(m, c, me) ? (
          <button
            type="button"
            className="rounded-md px-2 py-1 text-sm font-medium hover:bg-[var(--hover)]"
            onClick={() => void update(session.call("polls.close", { messageId: m.id as never }))}
          >
            {t("poll.close")}
          </button>
        ) : null}
      </div>
    </div>
  )
}

// ── to-do list ────────────────────────────────────────────────────────────────────────────────────

const Todo = ({ m, c, me }: { m: Message; c: TodoContent; me: string }) => {
  const { store } = useSessionState()
  const session = useSession()
  const update = useUpdate()
  const dir = directory(store)
  const can = canMark(m, c, me)
  const progress = checklistProgress(c)
  return (
    <div data-todo="" className="flex w-[280px] max-w-full flex-col gap-2">
      <span dir="auto" className="font-semibold">
        {c.todo.title}
      </span>
      <ul className="flex flex-col gap-1">
        {c.todo.items.map((item) => {
          const mark = c.done.find((d) => d.itemId === item.id)
          return (
            <li key={item.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={mark !== undefined}
                disabled={!can}
                className="flex w-full items-start gap-2.5 rounded-md py-1 text-start text-sm enabled:hover:bg-[var(--hover)]"
                onClick={() =>
                  void update(
                    session.call("todos.mark", { messageId: m.id as never, itemId: item.id as never, done: !mark }),
                  )
                }
              >
                <Mark on={mark !== undefined} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span dir="auto" className={cn(mark && "line-through opacity-70")}>
                    {item.text}
                  </span>
                  {mark ? (
                    <span className="text-xs opacity-70">{t("todo.doneBy", { name: whoOf(dir, mark.by).name })}</span>
                  ) : null}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <span className="text-xs opacity-70">{t("todo.progress", { done: progress.done, total: progress.total })}</span>
    </div>
  )
}

// ── dispatch ──────────────────────────────────────────────────────────────────────────────────────

export const MessageContent = (p: { m: Message; content: Content; act: MessageActions; mine: boolean }) => (
  <Mine value={p.mine}>
    <Kind {...p} />
  </Mine>
)

const Kind = ({ m, content, act }: { m: Message; content: Content; act: MessageActions }) => {
  const { store } = useSessionState()
  const me = (store.me?.person.id ?? "") as string
  switch (content._tag) {
    case "media": {
      const first = content.items[0]
      if (!first) return null
      if (first.kind === "image" || first.kind === "video") return <Album items={content.items} />
      return (
        <div className="flex flex-col gap-2">
          {content.items.map((x) =>
            x.kind === "voice" ? (
              <Voice key={x.id} m={x} />
            ) : x.kind === "audio" ? (
              <Audio key={x.id} m={x} />
            ) : (
              <FileRow key={x.id} m={x} />
            ),
          )}
        </div>
      )
    }
    case "location":
      return <LocationCard l={content.location} />
    case "contact":
      return <ContactCard c={content.contact} act={act} />
    case "poll":
      return <Poll m={m} c={content} me={me} />
    case "todo":
      return <Todo m={m} c={content} me={me} />
  }
}
