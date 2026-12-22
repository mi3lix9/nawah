// A channel page or the Feed, opened by its address on a server whose owner turned Channels off: Not found.
import { channelsOn } from "@nawah/client"
import type { ReactNode } from "react"
import { NotFoundPane } from "../../app/NotFoundPane.tsx"
import { useSessionState } from "../../session/provider.tsx"

export const ChannelsGate = ({ children }: { children: ReactNode }) =>
  channelsOn(useSessionState().store) ? children : <NotFoundPane />
