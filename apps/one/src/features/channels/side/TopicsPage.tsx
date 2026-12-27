import type { Channel, ChannelTopic } from "@nawah/contracts"
import { useEffect, useRef, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { cn, IconButton, Note, press, Row, RowGroup, Sheet } from "../../../ui/index.ts"
import { toasts } from "../../../ui/toasts.ts"
import { EmojiPicker } from "../../conversation/composer/EmojiPicker.tsx"
import { useUi } from "../../../app/ui.ts"
import { useChannelActions } from "../data.ts"
import { Lead, SidePage } from "../SidePage.tsx"
import { added, badTopics, full, moved } from "../topicList.ts"

type Topics = ReadonlyArray<ChannelTopic>
const newId = () => `t${Math.random().toString(36).slice(2, 9)}`

/** It saves as I go: a name when I leave its field, the rest at once. */
export const TopicsPage = ({ channel }: { channel: Channel }) => {
  const { connection } = useSessionState()
  const act = useChannelActions()
  const recent = useUi((u) => u.recentEmoji)
  const [topics, setTopics] = useState<Topics>(channel.topics)
  const latest = useRef(topics)
  latest.current = topics
  /** As the server has them. */
  const kept = useRef(channel.topics)
  kept.current = channel.topics
  const [emojiOf, setEmojiOf] = useState<string | null>(null)
  const [fresh, setFresh] = useState<string | null>(null)
  const offline = connection === "offline"
  const bad = badTopics(topics)

  const save = (next: Topics) => {
    setTopics(next)
    if (badTopics(next).size > 0 || JSON.stringify(next) === JSON.stringify(kept.current)) return
    act
      .setTopics(
        channel.id,
        next.map((x) => ({ ...x, name: x.name.trim() })),
      )
      .catch(() => {})
  }
  const edit = (id: string, patch: Partial<ChannelTopic>) =>
    latest.current.map((x) => (x.id === id ? { ...x, ...patch } : x))
  /** Gone from the list now, from its posts when Undo can't be pressed any more. */
  const remove = (topic: ChannelTopic, at: number) => {
    setTopics(latest.current.filter((x) => x.id !== topic.id))
    toasts.hold(t("ch.topicDeleted"), t("con.undo"), {
      commit: () => save(latest.current.filter((x) => x.id !== topic.id)),
      undo: () => save([...latest.current.slice(0, at), topic, ...latest.current.slice(at)]),
    })
  }
  return (
    <SidePage title={t("channel.topics")} deep>
      {offline ? <Note>{t("offlinePosts")}</Note> : null}
      <Lead>{t("ch.topicsLead")}</Lead>
      <RowGroup label={t("channel.topics")}>
        {topics.map((x, i) => (
          <TopicLine
            key={x.id}
            topic={x}
            index={i}
            count={topics.length}
            wrong={bad.has(x.id)}
            offline={offline}
            fresh={fresh === x.id}
            onEmoji={() => setEmojiOf(x.id)}
            onName={(name) => setTopics(edit(x.id, { name }))}
            onDone={() => save(latest.current)}
            onMove={(to) => save(moved(latest.current, i, to))}
            onRemove={() => remove(x, i)}
          />
        ))}
        {full(topics) ? null : (
          <Row
            icon="plus"
            tone="accent"
            label={t("channel.addTopic")}
            disabled={offline}
            onClick={() => {
              const id = newId()
              setFresh(id)
              save(added(latest.current, t("ch.topicNew"), id))
            }}
          />
        )}
      </RowGroup>
      {bad.size > 0 ? (
        <p role="alert" className="m-0 px-3 text-meta text-danger">
          {t("ch.topicBad")}
        </p>
      ) : (
        <p className="m-0 px-3 text-meta text-muted">{t("ch.savesAsYouGo")}</p>
      )}
      <Sheet
        open={emojiOf !== null}
        onCancel={() => setEmojiOf(null)}
        label={t("channel.topicEmoji")}
        title={t("channel.topicEmoji")}
        className="md:max-w-110"
      >
        <div className="flex h-96 flex-col">
          <EmojiPicker
            recent={recent}
            onPick={(emoji) => {
              if (emojiOf) save(edit(emojiOf, { emoji }))
              setEmojiOf(null)
            }}
          />
        </div>
      </Sheet>
    </SidePage>
  )
}

const TopicLine = ({
  topic,
  index,
  count,
  wrong,
  offline,
  fresh,
  onEmoji,
  onName,
  onDone,
  onMove,
  onRemove,
}: {
  topic: ChannelTopic
  index: number
  count: number
  wrong: boolean
  offline: boolean
  /** Just added: its name is there to be typed over. */
  fresh: boolean
  onEmoji: () => void
  onName: (name: string) => void
  onDone: () => void
  onMove: (to: number) => void
  onRemove: () => void
}) => {
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!fresh) return
    field.current?.focus?.()
    field.current?.select?.()
  }, [fresh])
  return (
    <div className="flex items-center gap-0.5 p-1">
      <button
        type="button"
        aria-label={`${t("channel.topicEmoji")}: ${topic.name}`}
        disabled={offline}
        className={cn(
          "color-emoji flex h-hit w-hit shrink-0 items-center justify-center rounded-control bg-field text-title",
          press,
        )}
        onClick={onEmoji}
      >
        {topic.emoji ?? "🏷️"}
      </button>
      <input
        ref={field}
        dir="auto"
        aria-label={t("channel.topicName")}
        aria-invalid={wrong || undefined}
        value={topic.name}
        maxLength={40}
        disabled={offline}
        className={cn(
          "ms-1 h-hit min-w-0 flex-1 rounded-control border bg-bubble px-2 text-name text-ink outline-none focus-visible:border-accent",
          wrong ? "border-danger" : "border-control",
        )}
        onChange={(e) => onName(e.currentTarget.value)}
        onBlur={onDone}
        onKeyDown={(e) => e.key === "Enter" && field.current?.blur?.()}
      />
      <IconButton
        label={t("ch.topicUp", { name: topic.name })}
        icon="arrowUp"
        size={20}
        className="text-ink"
        disabled={offline || index === 0}
        onClick={() => onMove(index - 1)}
      />
      <IconButton
        label={t("ch.topicDown", { name: topic.name })}
        icon="arrowDown"
        size={20}
        className="text-ink"
        disabled={offline || index === count - 1}
        onClick={() => onMove(index + 1)}
      />
      <IconButton
        label={t("ch.topicDelete", { name: topic.name })}
        icon="trash"
        size={20}
        className="text-ink"
        disabled={offline}
        onClick={onRemove}
      />
    </div>
  )
}
