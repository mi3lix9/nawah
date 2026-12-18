// Native has no <video> element in One 3.11: a dark tile in the album, and the system player from the viewer.
import { One } from "one"
import { t } from "../../../i18n.ts"
import { Icon } from "../../../ui/index.ts"

export const VideoThumb = (_: { url: string | null }) => <div className="h-full w-full bg-[#111]" />

export const VideoPlayer = ({ url }: { url: string }) => (
  <button
    type="button"
    aria-label={t("media.play")}
    className="flex h-20 w-20 items-center justify-center rounded-full bg-white/15 text-white"
    // The demo's media is a data: URL: too big for the intent that starts the system player (it crashes the app).
    onClick={() => url.startsWith("http") && void One.Linking.open(url)}
  >
    <Icon name="play" size={36} />
  </button>
)
