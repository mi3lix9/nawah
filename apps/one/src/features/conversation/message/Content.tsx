// What a message carries besides its text: photos and videos, files, voice and songs, a place, a contact, a poll, a to-do
// list. Its words are drawn under this by MessageRow.
import type { Content, Message } from "@nawah/contracts"
import type { MessageActions } from "./actions.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Album } from "./Album.tsx"
import { useContentWidth } from "./room.ts"
import { Poll, Todo } from "./Ballot.tsx"
import { ContactCard, LocationCard } from "./Cards.tsx"
import { FileRow } from "./Files.tsx"
import { Mine } from "./mine.ts"
import { Song, Voice } from "./Sound.tsx"

interface Props {
  readonly m: Message
  readonly content: Content
  readonly act: MessageActions
}

export const MessageContent = ({ mine, ...p }: Props & { mine: boolean }) => (
  <Mine value={mine}>
    <Kind {...p} />
  </Mine>
)

const Kind = ({ m, content, act }: Props) => {
  const { store } = useSessionState()
  const width = useContentWidth(340)
  const me = (store.me?.person.id ?? "") as string
  switch (content._tag) {
    case "media": {
      const first = content.items[0]
      if (!first) return null
      if (first.kind === "image" || first.kind === "video") return <Album m={m} items={content.items} act={act} />
      if (first.kind === "voice") return <Voice m={first} />
      return (
        <div className="flex max-w-full flex-col gap-1" style={{ width }}>
          {content.items.map((x) => (x.kind === "audio" ? <Song key={x.id} m={x} /> : <FileRow key={x.id} m={x} />))}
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
