// What the reporting screens share: a copy of what was reported, dates, and a call that says what went wrong.
import { rowTime } from "@nawah/client"
import type { Media, ReportedItem } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { type ReactNode, useState } from "react"
import { iso, t } from "../../i18n.ts"
import { Button, cn, Icon, type IconName } from "../../ui/index.ts"
import { openUrl } from "../conversation/message/open"
import { useMediaUrl } from "../conversation/message/useMediaUrl.ts"
import { VideoStage } from "../conversation/message/Video"

/** "12 January 2027". */
export const onDay = (at: number) =>
  new Date(at).toLocaleDateString(intlTag(), { day: "numeric", month: "long", year: "numeric" })

const KIND_ICON: Readonly<Record<Media["kind"], IconName>> = {
  image: "image",
  video: "video",
  audio: "music",
  voice: "mic",
  file: "file",
}
export const ITEM_ICON: Readonly<Record<ReportedItem["kind"], IconName>> = {
  message: "chat",
  person: "user",
  group: "users",
  channel: "megaphone",
  story: "camera",
  sticker: "sticker",
  bot: "bot",
}

/** Asked for only once somebody chose to see it. */
const Shown = ({ file }: { file: Media }) => {
  const url = useMediaUrl(file.id)
  if (!url) return <p className="m-0 text-meta text-muted">{t("common.loading")}</p>
  if (file.kind === "video")
    return (
      <div className="aspect-video w-full overflow-hidden rounded-control bg-stage">
        <VideoStage url={url} name={file.name} />
      </div>
    )
  if (file.kind === "image")
    return <img src={url} alt={file.name} className="max-h-80 max-w-full self-start rounded-control object-contain" />
  return (
    <Button className="self-start" onClick={() => void openUrl(url, file.name)}>
      <Icon name={KIND_ICON[file.kind]} size={20} />
      <bdi className="min-w-0 truncate">{file.name}</bdi>
    </Button>
  )
}

const FileName = ({ file }: { file: Media }) => (
  <span className="flex min-w-0 items-center gap-2 text-sub text-ink-2">
    <Icon name={KIND_ICON[file.kind]} size={18} />
    <bdi className="min-w-0 truncate">{file.name || file.contentType}</bdi>
  </span>
)

/**
 * The item, whole. `files`: "names" says what goes along without loading it; "covered" keeps every picture and file covered
 * until somebody opens them.
 */
export const ItemCard = ({
  item,
  files = "names",
  small = false,
}: {
  item: ReportedItem
  files?: "names" | "covered"
  small?: boolean
}) => {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState(false)
  const head = [item.by ? iso(item.by.name) : null, item.at ? rowTime(item.at, Date.now()) : null].filter(Boolean)
  return (
    <div
      data-reported={item.kind}
      className={cn("flex min-w-0 flex-col gap-1.5 rounded-card bg-bubble", small ? "p-3" : "p-4")}
    >
      <p className="m-0 flex items-center gap-1.5 text-meta text-muted">
        <Icon name={ITEM_ICON[item.kind]} size={16} />
        <span className="min-w-0 wrap-anywhere">
          {[
            ...(small ? [] : [t(`report.kind.${item.kind}`)]),
            ...head,
            ...(item.place && !small ? [iso(item.place)] : []),
          ].join(" · ")}
        </span>
      </p>
      {item.name ? (
        <b dir="auto" className="text-name font-semibold wrap-anywhere">
          {item.name}
        </b>
      ) : null}
      {item.about ? (
        <p dir="auto" className="m-0 text-sub wrap-anywhere whitespace-pre-line text-ink-2">
          {item.about}
        </p>
      ) : null}
      {item.words ? (
        <p dir="auto" className="m-0 text-body wrap-anywhere whitespace-pre-wrap select-text">
          {item.words}
        </p>
      ) : null}
      {item.photo ? (
        <p className="m-0 flex items-center gap-2 text-sub text-ink-2">
          <Icon name="image" size={18} />
          {t("report.withPhoto")}
        </p>
      ) : null}
      {item.files.length === 0 ? null : files === "names" ? (
        item.files.map((f) => <FileName key={f.id} file={f} />)
      ) : open ? (
        item.files.map((f) => <Shown key={f.id} file={f} />)
      ) : (
        <div data-covered="" className="flex flex-col items-start gap-2 rounded-control bg-field p-3">
          {item.files.map((f) => (
            <FileName key={f.id} file={f} />
          ))}
          <Button onClick={() => setOpen(true)}>
            <Icon name="eye" size={20} />
            {t("report.showFiles")}
          </Button>
        </div>
      )}
      {item.page === null || files === "names" ? null : source ? (
        // As text: a page somebody reported isn't run here.
        <pre
          dir="ltr"
          className="m-0 max-h-80 overflow-auto rounded-control bg-field p-3 font-mono text-meta select-text"
        >
          {item.page}
        </pre>
      ) : (
        <Button className="self-start" onClick={() => setSource(true)}>
          {t("report.showPage")}
        </Button>
      )}
    </div>
  )
}

export const Wrong = ({ children }: { children: ReactNode }) =>
  children ? (
    <p role="alert" dir="auto" className="m-0 px-1 text-sub text-danger">
      {children}
    </p>
  ) : null
