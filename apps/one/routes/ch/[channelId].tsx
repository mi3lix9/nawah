import { useParams } from "one"
import { ChannelsGate } from "../../src/features/channels/ChannelsGate.tsx"
import { ChannelPane } from "../../src/features/channels/ChannelPane.tsx"

// A channel opened from Chats (or a link).
export default function ChannelRoute() {
  const channelId = useParams<{ channelId: string }>().channelId ?? ""
  return (
    <ChannelsGate>
      <ChannelPane channelId={channelId} from="chats" />
    </ChannelsGate>
  )
}
