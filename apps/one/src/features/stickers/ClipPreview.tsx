// The editor's look at a video or Lottie file on Android and iOS, where One draws neither: an icon in its place.
import type { CSSProperties } from "one/jsx"
import { Icon } from "../../ui/index.ts"

export interface ClipPreviewProps {
  readonly uri: string
  readonly start: number
  readonly ms: number
  readonly lottie?: boolean
  readonly style: CSSProperties
}

export const ClipPreview = (_: ClipPreviewProps) => (
  <span className="absolute inset-0 flex items-center justify-center bg-stage text-stage-ink">
    <Icon name="play" size={16} />
  </span>
)
