import { useParams } from "one"
import { useGroupLoad } from "../../../../src/app/loads.ts"
import { NotFoundPane } from "../../../../src/app/NotFoundPane.tsx"
import { ChannelsGate } from "../../../../src/features/channels/ChannelsGate.tsx"
import { ChannelPane } from "../../../../src/features/channels/ChannelPane.tsx"

// A channel linked into a Group: its 📢 room. Members read and comment without subscribing.
export default function GroupChannelRoute() {
  const { groupId = "", channelId = "" } = useParams<{ groupId: string; channelId: string }>()
  const { missing } = useGroupLoad(groupId)
  if (missing) return <NotFoundPane />
  return (
    <ChannelsGate>
      <ChannelPane channelId={channelId} from={{ groupId }} />
    </ChannelsGate>
  )
}
