import { FeedList, FeedPane } from "../../src/features/channels/Feed.tsx"

// "/feed": the web shows the Feed's sources in the shell's sidebar and the stream here; native's Feed tab is the list.
export default function Feed() {
  return process.env.ONE_PLATFORM === "web" ? <FeedPane /> : <FeedList />
}
