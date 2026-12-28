import { type Channel, type ChannelTopic, MAX_CHANNEL_TOPICS } from "@nawah/contracts"
import { useEffect, useRef, useState } from "react"
import { t } from "../../../i18n.ts"
import { useHeld } from "../../../session/held.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { cn, IconButton, Note, press, Row, RowGroup, Sheet, useToast } from "../../../ui/index.ts"
import { EmojiPicker } from "../../conversation/composer/EmojiPicker.tsx"
import { useUi } from "../../../app/ui.ts"
import { Lead, SidePage } from "../SidePage.tsx"
import { added, badTopics, moved } from "../topicList.ts"
import { changeTopics, deleteTopic, heldTopic, renameTopics } from "../topics.ts"

type Topics = ReadonlyArray<ChannelTopic>
const newId = () => `t${Math.random().toString(36).slice(2, 9)}`

/** It saves as I go: a name when I leave its field, the rest at once. */
export const TopicsPage = ({ channel }: { channel: Channel }) => {
  const session = useSession()
  const { connection } = useSessionState()
  const toast = useToast()
  const held = useHeld()
  const recent = useUi((u) => u.recentEmoji)
  /** Names being typed, and those that can't be saved. */
  const [typed, setTyped] = useState<ReadonlyMap<string, string>>(new Map())
  const [emojiOf, setEmojiOf] = useState<string | null>(null)
  const [fresh, setFresh] = useState<string | null>(null)
  const offline = connection === "offline"
  const topics = channel.topics.map((x) => ({ ...x, name: typed.get(x.id) ?? x.name }))
  const bad = badTopics(topics)
  // Those that wait to be deleted are still the server's.
  const waiting = [...held].filter((key) => key.startsWith(heldTopic(channel.id, ""))).length

  const fail = (e: Error) => toast(e.message)
  const change = (f: (topics: Topics) => Topics) => void changeTopics(session, channel.id, f).catch(fail)
  const saveNames = () => {
    const names = new Map([...typed].flatMap(([id, name]) => (bad.has(id) ? [] : [[id, name.trim()] as const])))
    if (names.size === 0) return
    setTyped(new Map([...typed].filter(([id]) => bad.has(id))))
    void renameTopics(session, channel.id, names, held).catch(fail)
  }
  /** To the place of the one beside it. */
  const move = (id: string, beside: string | undefined) =>
    change((list) =>
      moved(
        list,
        list.findIndex((x) => x.id === id),
        list.findIndex((x) => x.id === beside),
      ),
    )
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
            onName={(name) => setTyped(new Map(typed).set(x.id, name))}
            onDone={saveNames}
            onMove={(to) => move(x.id, topics[to]?.id)}
            onRemove={() => deleteTopic(session, channel.id, x.id)}
          />
        ))}
        {topics.length + waiting >= MAX_CHANNEL_TOPICS ? null : (
          <Row
            icon="plus"
            tone="accent"
            label={t("channel.addTopic")}
            disabled={offline}
            onClick={() => {
              const id = newId()
              setFresh(id)
              change((list) => added(list, t("ch.topicNew"), id))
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
        <div className="flex h-96 min-h-0 flex-col">
          <EmojiPicker
            recent={recent}
            onPick={(emoji) => {
              if (emojiOf) change((list) => list.map((x) => (x.id === emojiOf ? { ...x, emoji } : x)))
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
          "color-emoji flex h-hit w-hit shrink-0 items-center justify-center rounded-control bg-field text-heading",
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
        changes
        size={20}
        className="text-ink"
        disabled={offline || index === 0}
        onClick={() => onMove(index - 1)}
      />
      <IconButton
        label={t("ch.topicDown", { name: topic.name })}
        icon="arrowDown"
        changes
        size={20}
        className="text-ink"
        disabled={offline || index === count - 1}
        onClick={() => onMove(index + 1)}
      />
      <IconButton
        label={t("ch.topicDelete", { name: topic.name })}
        icon="trash"
        changes
        size={20}
        className="text-ink"
        disabled={offline}
        onClick={onRemove}
      />
    </div>
  )
}
