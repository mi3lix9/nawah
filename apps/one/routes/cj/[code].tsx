import { useParams } from "one"
import { ChannelsGate } from "../../src/features/channels/ChannelsGate.tsx"
import { ChannelInvitePane } from "../../src/features/channels/sheets.tsx"

// A channel's invite link: its preview with Join.
export default function ChannelInviteRoute() {
  const code = useParams<{ code: string }>().code ?? ""
  return (
    <ChannelsGate>
      <ChannelInvitePane code={code} />
    </ChannelsGate>
  )
}
