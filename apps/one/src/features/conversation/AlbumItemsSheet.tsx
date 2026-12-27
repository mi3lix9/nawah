import type { Media } from "@nawah/contracts"
import { openSheet, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, press, Row, RowGroup, Sheet } from "../../ui/index.ts"
import { useMessageActions } from "./message/actions.ts"
import { findMessage } from "./message/find.ts"
import { useMediaUrl } from "./message/useMediaUrl.ts"
import { VideoThumb } from "./message/Video"

const Thumb = ({ m }: { m: Media }) => {
  const url = useMediaUrl(m.id)
  return (
    <span className="flex h-13 w-13 shrink-0 items-center justify-center overflow-hidden rounded-tight bg-field text-ink-2">
      {url && m.kind === "image" ? (
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : url && m.kind === "video" ? (
        <VideoThumb url={url} />
      ) : (
        <Icon name={m.kind === "image" ? "image" : m.kind === "video" ? "play" : "file"} size={22} />
      )}
    </span>
  )
}

/** The photos or files of a message of mine, each with a way out of it. The last one stays: that is deleting the message. */
export const AlbumItemsSheet = ({ messageId, open }: { messageId: string; open: boolean }) => {
  const { store } = useSessionState()
  const act = useMessageActions()
  const gone = useUi((u) => u.goneItems)
  const close = () => openSheet(null)
  const content = findMessage(store, messageId)?.content
  const items = content?._tag === "media" ? content.items.filter((i) => !gone.includes(i.id)) : []
  return (
    <Sheet
      open={open}
      onCancel={close}
      label={t("talk.removeOneTitle")}
      title={t("talk.removeOneTitle")}
      className="md:max-w-100"
    >
      <div className="px-3 pb-3">
        <RowGroup label={t("talk.removeOneTitle")} className="bg-field">
          {items.map((m, i) => {
            const nth = t("talk.itemOf", { a: i + 1, b: items.length })
            return (
              <Row
                key={m.id}
                lead={<Thumb m={m} />}
                label={<bdi>{m.name}</bdi>}
                sub={nth}
                end={
                  <button
                    type="button"
                    aria-label={`${t("common.remove")}: ${m.name}, ${nth}`}
                    className={cn(
                      "flex min-h-hit items-center justify-center shrink-0 rounded-pill px-3 text-sub font-semibold text-danger",
                      press,
                    )}
                    onClick={() => {
                      if (items.length === 2) close()
                      act.removeItem(messageId, m.id)
                    }}
                  >
                    {t("common.remove")}
                  </button>
                }
              />
            )
          })}
        </RowGroup>
      </div>
    </Sheet>
  )
}
