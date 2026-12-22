import { useParams } from "one"
import { ChannelPane } from "../../src/features/channels/ChannelPane.tsx"

// "/feed/<channel>": a channel opened from the Feed.
export default function FeedChannelRoute() {
  return <ChannelPane channelId={useParams<{ channelId: string }>().channelId ?? ""} from="feed" />
}
