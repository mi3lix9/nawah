import { ChannelsGate } from "../../src/features/channels/ChannelsGate.tsx"
import { FeedList, FeedPane } from "../../src/features/channels/Feed.tsx"

// "/feed": the web shell's sidebar has my feeds and the stream shows here; on native (always a phone) the tab is both.
export default function Feed() {
  return <ChannelsGate>{process.env.ONE_PLATFORM === "web" ? <FeedPane /> : <FeedList />}</ChannelsGate>
}
