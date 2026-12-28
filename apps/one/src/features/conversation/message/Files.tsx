import type { Media } from "@nawah/contracts"
import { t } from "../../../i18n.ts"
import { IconButton } from "../../../ui/index.ts"
import { FileTile } from "../attach/FileTile.tsx"
import { openUrl } from "./open"
import { useMedia } from "./useMediaUrl.ts"

/** Saves the file: the browser downloads it, a phone hands it to the app that opens it. */
export const Download = ({ m }: { m: Media }) => {
  const { link: url, retry, ...got } = useMedia(m.id)
  const failed = got.failed && !got.insecure
  return (
    <IconButton
      label={failed ? `${t("see.didntLoad")}. ${t("unsent.retry")}` : `${t("see.download")}: ${m.name}`}
      icon="download"
      className="-me-1.5 text-inherit"
      disabled={!url && !failed}
      onClick={() => (url ? void openUrl(url, m.name) : retry())}
    />
  )
}

export const FileRow = ({ m }: { m: Media }) => (
  <FileTile name={m.name} size={m.size}>
    <Download m={m} />
  </FileTile>
)
