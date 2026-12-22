import { useParams } from "one"
import { ChannelsGate } from "../../src/features/channels/ChannelsGate.tsx"
import { ChannelPane } from "../../src/features/channels/ChannelPane.tsx"

// "/feed/<channel>": a channel opened from the Feed.
export default function FeedChannelRoute() {
  return (
    <ChannelsGate>
      <ChannelPane channelId={useParams<{ channelId: string }>().channelId ?? ""} from="feed" />
    </ChannelsGate>
  )
}
