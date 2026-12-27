// Changing a Channel's Topics. The server takes the whole list, and a Topic missing from it loses its posts' tags for good:
// so each change is made to the list as the server has it at that moment, one after another.
import { applyChannel, channelById, upsertChannel } from "@nawah/client"
import type { ChannelTopic } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import { done, hold } from "../../session/held.ts"
import { inOrder } from "../../session/inOrder.ts"
import type { Session } from "../../session/session.ts"

type Topics = ReadonlyArray<ChannelTopic>
type Has = Pick<Session, "call" | "update" | "getState" | "subscribe">

const send = (session: Has, channelId: string, change: (topics: Topics) => Topics) =>
  inOrder(`topics:${channelId}`, async () => {
    const { channel } = await session.call("channels.get", { channelId: channelId as never })
    const topics = change(channel.topics)
    if (JSON.stringify(topics) === JSON.stringify(channel.topics)) return
    const next = await session.call("channels.setTopics", { channelId: channelId as never, topics })
    session.update((s) => applyChannel(s, next))
  })

/** The Channel as the server has it. */
const reload = (session: Has, channelId: string) =>
  session.call("channels.get", { channelId: channelId as never }).then(
    (row) => session.update((s) => upsertChannel(s, row)),
    () => {},
  )

/** `change` shows at once; what it does must hold for a list with more Topics in it than I see. */
export const changeTopics = (session: Has, channelId: string, change: (topics: Topics) => Topics) => {
  session.update((s) => {
    const channel = channelById(s, channelId)
    return channel ? applyChannel(s, { ...channel, topics: change(channel.topics) }) : s
  })
  return send(session, channelId, change).catch(async (e: Error) => {
    await reload(session, channelId)
    throw e
  })
}

export const heldTopic = (channelId: string, topicId: string) => `topic:${channelId}:${topicId}`

/** New names, by Topic. One that waits to be deleted gives its name up at once: the server has no two alike. */
export const renameTopics = (
  session: Has,
  channelId: string,
  names: ReadonlyMap<string, string>,
  held: ReadonlySet<string>,
) => {
  const taken = new Set([...names.values()].map((x) => x.toLowerCase()))
  const given: Array<string> = []
  return changeTopics(session, channelId, (topics) =>
    topics.flatMap((x) => {
      const name = names.get(x.id)
      if (name !== undefined) return [{ ...x, name }]
      const key = heldTopic(channelId, x.id)
      if (!held.has(key) || !taken.has(x.name.toLowerCase())) return [x]
      given.push(key)
      return []
    }),
  ).then(() => given.forEach(done))
}

/** Gone from the screen now, from its posts when Undo can't be pressed any more. */
export const deleteTopic = (session: Has, channelId: string, topicId: string) => {
  let was: Topics = []
  hold(session, {
    key: heldTopic(channelId, topicId),
    text: t("ch.topicDeleted"),
    hide: (s) => {
      const channel = channelById(s, channelId)
      if (!channel?.topics.some((x) => x.id === topicId)) return s
      was = channel.topics
      return applyChannel(s, { ...channel, topics: channel.topics.filter((x) => x.id !== topicId) })
    },
    show: (s) => {
      const channel = channelById(s, channelId)
      const at = was.findIndex((x) => x.id === topicId)
      if (!channel || at < 0 || channel.topics.some((x) => x.id === topicId)) return s
      // After the nearest one before it that is still there.
      const before = was.slice(0, at).findLast((x) => channel.topics.some((y) => y.id === x.id))
      const to = before ? channel.topics.findIndex((x) => x.id === before.id) + 1 : 0
      return applyChannel(s, { ...channel, topics: channel.topics.toSpliced(to, 0, was[at]!) })
    },
    send: () => send(session, channelId, (topics) => topics.filter((x) => x.id !== topicId)),
  })
}
