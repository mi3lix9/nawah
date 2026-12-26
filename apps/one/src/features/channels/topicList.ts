// A Channel's Topics being edited: pure changes to the list, and whether the server would take it.
import { type ChannelTopic, MAX_CHANNEL_TOPICS, RoomTagName } from "@nawah/contracts"
import { Schema } from "effect"

const isName = Schema.is(RoomTagName)
type Topics = ReadonlyArray<ChannelTopic>

export const moved = (topics: Topics, from: number, to: number): Topics => {
  if (to < 0 || to >= topics.length) return topics
  const next = [...topics]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** A name nobody else in the list has: "New Topic", "New Topic 2". */
export const added = (topics: Topics, name: string, id: string): Topics => {
  if (topics.length >= MAX_CHANNEL_TOPICS) return topics
  const taken = new Set(topics.map((x) => x.name.toLowerCase()))
  let own = name
  for (let n = 2; taken.has(own.toLowerCase()); n++) own = `${name} ${n}`
  return [...topics, { id, name: own, emoji: null }]
}

/** Which Topics can't be saved: no name, a wrong one, or another one's. */
export const badTopics = (topics: Topics): ReadonlySet<string> => {
  const seen = new Set<string>()
  const bad = new Set<string>()
  for (const x of topics) {
    const name = x.name.trim()
    if (!isName(name) || seen.has(name.toLowerCase())) bad.add(x.id)
    seen.add(name.toLowerCase())
  }
  return bad
}

export const full = (topics: Topics) => topics.length >= MAX_CHANNEL_TOPICS
