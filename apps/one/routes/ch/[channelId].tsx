import { useParams } from "one"
import { ChannelPane } from "../../src/features/channels/ChannelPane.tsx"

// A channel opened from Chats (or a link).
export default function ChannelRoute() {
  const channelId = useParams<{ channelId: string }>().channelId ?? ""
  return <ChannelPane channelId={channelId} from="chats" />
}
