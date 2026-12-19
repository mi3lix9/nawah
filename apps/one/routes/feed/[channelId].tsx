import { useParams } from "one"
import { ChannelPane } from "../../src/features/channels/ChannelPane.tsx"
import { FeedPane } from "../../src/features/channels/Feed.tsx"

// "/feed/posts": the stream on its own (a phone opens it from the Feed list); "/feed/<channel>": a channel from the Feed.
export default function FeedChannelRoute() {
  const channelId = useParams<{ channelId: string }>().channelId ?? ""
  return channelId === "posts" ? <FeedPane /> : <ChannelPane channelId={channelId} from="feed" />
}
