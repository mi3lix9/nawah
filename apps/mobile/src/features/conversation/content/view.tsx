// A message's `content`, in its bubble above the caption (specs/rich-messages/SPEC.md, "How each kind looks").
import type { Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { StyleSheet, View } from "react-native"
import { Album } from "./album.tsx"
import { ContactCard, FileRow, LocationCard } from "./cards.tsx"
import { AudioPlayer, VoicePlayer } from "./players.tsx"
import { PollView, TodoView } from "./poll.tsx"

export const ContentView = ({ store, m, ink, mine }: { store: Store; m: Message; ink: string; mine: boolean }) => {
  const c = m.content
  if (!c) return null
  switch (c._tag) {
    case "media": {
      const visual = c.items.filter((i) => i.kind === "image" || i.kind === "video")
      const rest = c.items.filter((i) => i.kind !== "image" && i.kind !== "video")
      return (
        <View style={s.stack}>
          {visual.length > 0 ? <Album items={visual} /> : null}
          {rest.map((i) =>
            i.kind === "voice" ? (
              <VoicePlayer key={i.id} m={i} ink={ink} mine={mine} />
            ) : i.kind === "audio" ? (
              <AudioPlayer key={i.id} m={i} ink={ink} mine={mine} />
            ) : (
              <FileRow key={i.id} m={i} ink={ink} mine={mine} />
            ),
          )}
        </View>
      )
    }
    case "location":
      return <LocationCard l={c.location} ink={ink} mine={mine} />
    case "contact":
      return <ContactCard store={store} contact={c.contact} ink={ink} mine={mine} />
    case "poll":
      return <PollView store={store} m={m} poll={c} ink={ink} mine={mine} />
    case "todo":
      return <TodoView store={store} m={m} todo={c} ink={ink} mine={mine} />
  }
}

const s = StyleSheet.create({ stack: { gap: 8 } })
