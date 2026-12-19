// Native has no <video> element in One 3.11: the video's tile, and the system player from its button.
import { VideoPlayer, VideoThumb } from "../conversation/message/Video"

export const StoryVideo = ({ url }: { url: string; paused: boolean }) => (
  <div className="relative flex h-full w-full items-center justify-center">
    <div className="absolute inset-0">
      <VideoThumb url={url} />
    </div>
    <VideoPlayer url={url} />
  </div>
)
