// A photo over the whole screen; without one, the initials it stands for.
import { initials } from "@nawah/ui/names"
import { t } from "../../i18n.ts"
import { usePhotoByKey } from "../shell/avatars.tsx"
import { Stage, StageBar } from "./Stage.tsx"

export const PhotoStage = ({
  photo,
  name,
  color,
  onClose,
}: {
  /** Its `photoKey`; null: there is none. */
  photo: string | null
  name: string
  color?: string | undefined
  onClose: () => void
}) => {
  const url = usePhotoByKey(photo ?? "")
  const label = t("prof.photoOf", { name })
  return (
    <Stage label={label} onClose={onClose}>
      <div className="flex min-h-0 flex-1 items-center justify-center md:p-4">
        <div className="relative aspect-square max-h-full w-full max-w-[min(100%,80vh)] overflow-hidden rounded-card">
          {url ? (
            <img src={url} alt={label} className="h-full w-full object-contain" />
          ) : photo ? (
            <p role="status" className="m-0 flex h-full items-center justify-center text-sub">
              {t("common.loading")}
            </p>
          ) : (
            <div
              role="img"
              aria-label={label}
              className="flex h-full w-full items-center justify-center font-semibold text-on-color"
              style={{ background: color, fontSize: "min(30vw, 30vh)" }}
            >
              <span aria-hidden="true">{initials(name)}</span>
            </div>
          )}
          <StageBar title={name} onClose={onClose} />
        </div>
      </div>
    </Stage>
  )
}
