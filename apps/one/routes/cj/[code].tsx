import { useParams } from "one"
import { ChannelInvitePane } from "../../src/features/channels/sheets.tsx"

// A channel's invite link: its preview with Join.
export default function ChannelInviteRoute() {
  const code = useParams<{ code: string }>().code ?? ""
  return <ChannelInvitePane code={code} />
}
