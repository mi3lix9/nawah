// What is about to be sent (files picked, dropped or pasted): remove any, add a caption, add more, send.
import { formatBytes, overLimit } from "@nawah/client"
import { MAX_ALBUM, MAX_BODY } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { Button, Icon, IconButton, Input, Sheet } from "../../../ui/index.ts"
import type { Picked } from "./picked.ts"

export const Preview = ({
  files,
  onChange,
  onMore,
  onSend,
  onCancel,
}: {
  files: ReadonlyArray<Picked>
  onChange: (files: ReadonlyArray<Picked>) => void
  onMore: () => void
  onSend: (caption: string) => void
  onCancel: () => void
}) => {
  const [caption, setCaption] = useState("")
  // A new batch starts with no caption.
  if (files.length === 0 && caption !== "") setCaption("")
  const remove = (key: string) => onChange(files.filter((f) => f.key !== key))
  const visual = files.filter((f) => f.kind === "image" || f.kind === "video")
  const rows = files.filter((f) => f.kind !== "image" && f.kind !== "video")
  return (
    <Sheet label={t("attach.preview")} open={files.length > 0} onCancel={onCancel}>
      <form
        className="flex flex-col gap-3 p-4"
        onSubmit={(e) => {
          e.preventDefault()
          onSend(caption)
        }}
      >
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-base font-semibold">{t("attach.preview")}</h2>
          <IconButton label={t("attach.close")} icon="close" onClick={onCancel} />
        </div>
        {visual.length > 0 ? (
          <ul className="grid grid-cols-3 gap-1">
            {visual.map((f) => (
              <li key={f.key} className="relative h-24 overflow-hidden rounded-md bg-[var(--surface-2)]">
                {f.kind === "image" ? (
                  <img src={f.uri} alt={f.name} className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center bg-[#111] text-white">
                    <Icon name="play" size={22} />
                  </span>
                )}
                <button
                  type="button"
                  aria-label={t("attach.remove", { name: f.name })}
                  className="absolute end-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white"
                  onClick={() => remove(f.key)}
                >
                  <Icon name="close" size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {rows.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {rows.map((f) => (
              <li key={f.key} className="flex items-center gap-3 rounded-md px-1 py-1.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)]">
                  <Icon name={f.kind === "audio" ? "music" : "file"} size={18} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span dir="auto" className="truncate text-sm font-medium">
                    {f.name}
                  </span>
                  {f.size ? <span className="text-xs text-[var(--muted)]">{formatBytes(f.size)}</span> : null}
                </span>
                <IconButton
                  label={t("attach.remove", { name: f.name })}
                  icon="close"
                  size={16}
                  onClick={() => remove(f.key)}
                />
              </li>
            ))}
          </ul>
        ) : null}
        <Input
          aria-label={t("attach.caption")}
          placeholder={t("attach.caption")}
          dir="auto"
          maxLength={MAX_BODY}
          value={caption}
          onChange={(e) => setCaption(e.currentTarget.value)}
        />
        <div className="flex items-center gap-2">
          {files.length < MAX_ALBUM ? (
            <Button onClick={onMore}>
              <Icon name="plus" size={16} />
              {t("attach.addMore")}
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button type="submit" variant="primary" disabled={overLimit(caption)}>
            {t("attach.send")}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
