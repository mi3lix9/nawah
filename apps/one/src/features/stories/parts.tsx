// The small pieces every story surface shares: the ring around a photo, an owner's photo, and a story's picture (a
// photo, a video, or a text card on its gradient) at any size.
import type { RingState } from "@nawah/client"
import type { StoryContent } from "@nawah/contracts"
import { STORY_RING, storyBackground } from "@nawah/ui/stories"
import type { ReactNode } from "react"
import { cn } from "../../ui/index.ts"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { VideoThumb } from "../conversation/message/Video"
import { GroupAvatar } from "../shell/avatars.tsx"
import { Avatar } from "../../ui/index.ts"
import { usePhoto } from "../shell/avatars.tsx"
import type { OwnerView } from "./data.ts"

/** The gap between the ring and the photo, and the ring's width. */
const GAP = 2
const WIDTH = 2

/**
 * A photo with a story ring around it, the same outer `size` as without one: the photo shrinks inside the ring
 * (Telegram's). `render` draws the photo at the size it gets. No ring (`tone` null): the photo at full size.
 */
export const Ringed = ({
  tone,
  size,
  square = false,
  render,
}: {
  tone: RingState | null
  size: number
  square?: boolean
  render: (inner: number) => ReactNode
}) => {
  if (!tone) return <>{render(size)}</>
  const inner = size - 2 * (GAP + WIDTH)
  const radius = square ? Math.round(size * 0.3) : 9999
  return (
    <span
      data-story-ring={tone}
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      {/* The ring alone (its middle masked out), so the gap shows whatever is behind: glass, a sheet, the viewer. */}
      <span
        aria-hidden="true"
        className="story-ring absolute inset-0"
        style={{ borderRadius: radius, background: STORY_RING[tone], padding: WIDTH }}
      />
      {/* Native has no CSS mask (browser.web.css), so the gap is drawn: the page colour inside the ring. */}
      {process.env.ONE_PLATFORM === "web" ? null : (
        <span
          aria-hidden="true"
          className="absolute bg-[var(--bg)]"
          style={{ inset: WIDTH, borderRadius: square ? Math.max(0, radius - WIDTH) : 9999 }}
        />
      )}
      <span className="relative inline-flex">{render(inner)}</span>
    </span>
  )
}

/** A ring owner's photo: a person's round one or a Group's square tile. */
export const OwnerAvatar = ({ owner, size }: { owner: OwnerView; size: number }) => {
  const photo = usePhoto({ id: owner.key, photoUpdatedAt: owner.photoUpdatedAt }, owner.kind === "group")
  return owner.kind === "group" ? (
    <GroupAvatar
      group={{ id: owner.key as never, name: owner.name, photoUpdatedAt: owner.photoUpdatedAt }}
      size={size}
    />
  ) : (
    <Avatar name={owner.name} color={owner.color} size={size} photo={photo} />
  )
}

/**
 * A story's picture filling its box. `text`: how a text card's words show, full (the viewer) or small (thumbnails,
 * where the font scales down; mini: the background alone). `video` draws the playing video (the viewer passes its own player).
 */
export const StoryPicture = ({
  content,
  size = "full",
  video,
  className,
}: {
  content: StoryContent
  size?: "full" | "thumb" | "mini"
  video?: ReactNode
  className?: string
}) => {
  if (content._tag === "text")
    return (
      <div
        className={cn(
          "flex h-full w-full items-center justify-center overflow-hidden text-center text-white",
          className,
        )}
        style={{ background: storyBackground(content.background) }}
      >
        {size === "mini" ? null : (
          <p
            dir="auto"
            className={cn(
              "font-semibold break-words [text-shadow:0_1px_8px_rgba(0,0,0,.25)]",
              size === "full" ? "px-8 text-[26px] leading-snug" : "line-clamp-4 px-1 text-[7px] leading-tight",
            )}
          >
            {content.text}
          </p>
        )}
      </div>
    )
  return <MediaPicture media={content.media} video={video} className={className} />
}

const MediaPicture = ({
  media,
  video,
  className,
}: {
  media: Extract<StoryContent, { _tag: "media" }>["media"]
  video: ReactNode
  className: string | undefined
}) => {
  const url = useMediaUrl(media.id)
  if (media.kind === "video")
    return <div className={cn("h-full w-full bg-black", className)}>{video ?? <VideoThumb url={url} />}</div>
  return url ? (
    <img src={url} alt="" className={cn("h-full w-full bg-black object-cover", className)} />
  ) : (
    <div className={cn("h-full w-full bg-[#111]", className)} />
  )
}
