// Native has no <video> element in One 3.11: a dark tile in the album, and the system's player from the viewer.
import { t } from "../../../i18n.ts"
import { Button, Icon } from "../../../ui/index.ts"
import { openUrl } from "./open"

export const VideoThumb = (_: { url: string | null }) => <div className="h-full w-full bg-stage" />

const play = (url: string) =>
  // The demo's media is a data: URL: too big for the intent that starts the system player (it crashes the app).
  void (url.startsWith("http") && openUrl(url))

export const VideoPlayer = ({ url }: { url: string }) => (
  <button
    type="button"
    aria-label={t("media.play")}
    className="flex h-20 w-20 items-center justify-center rounded-pill bg-stage-ctl text-stage-ink"
    onClick={() => play(url)}
  >
    <Icon name="play" size={36} />
  </button>
)

export const VideoStage = ({ url, name }: { url: string; name: string }) => (
  <div className="flex h-full w-full flex-col items-center justify-center gap-5 px-6">
    <VideoPlayer url={url} />
    <span dir="auto" className="text-center text-sub wrap-anywhere">
      {name}
    </span>
    <Button className="bg-stage-ctl text-stage-ink" onClick={() => play(url)}>
      {t("see.playSystem")}
    </Button>
  </div>
)
