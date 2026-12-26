// A large photo that opens View, Change and Remove. The camera on it says it can change.
import type { ReactNode } from "react"
import { t } from "../../i18n.ts"
import { cn, Icon, Menu, press } from "../../ui/index.ts"

/** The server's answer to a photo it didn't take. */
export const PhotoError = ({ reason }: { reason: string | null }) =>
  reason ? (
    <p role="alert" className="m-0 rounded-control bg-warn-soft px-3 py-2 text-sub wrap-anywhere text-ink">
      {reason}
    </p>
  ) : null

export const PhotoMenu = ({
  avatar,
  pick,
  view,
  remove,
  choose,
  removeLabel,
  kind = "person",
}: {
  avatar: ReactNode
  pick: () => void
  /** null while there is no photo. */
  view: (() => void) | null
  remove: (() => void) | null
  /** A Bot: opens the characters it can have instead of a photo. */
  choose?: () => void
  /** What `remove` takes away, when it isn't the photo. */
  removeLabel?: string
  kind?: "person" | "group"
}) => {
  const face = (
    <>
      <span aria-hidden="true">{avatar}</span>
      <span
        aria-hidden="true"
        className="absolute -end-1 -bottom-1 flex h-9 w-9 items-center justify-center rounded-pill border-2 border-bg bg-accent text-accent-ink"
      >
        <Icon name="camera" size={18} />
      </span>
    </>
  )
  const button = cn("relative block shrink-0", press, kind === "group" ? "rounded-card" : "rounded-pill")
  // No photo: a menu of one is a detour, so the photo is the picker itself.
  if (view === null && remove === null && !choose)
    return (
      <button type="button" className={button} onClick={pick}>
        {face}
        <span className="sr-only">{t("settings.changePhoto")}</span>
      </button>
    )
  return (
    <Menu
      label={t("settings.photoOptions")}
      items={[
        ...(view ? [{ value: "view", label: t("settings.viewPhoto"), icon: "image" as const }] : []),
        ...(choose ? [{ value: "choose", label: t("ava.choose"), icon: "bot" as const }] : []),
        { value: "change", label: t("settings.changePhoto"), icon: "camera" as const },
        ...(remove
          ? [{ value: "remove", label: removeLabel ?? t("settings.removePhoto"), icon: "trash" as const, danger: true }]
          : []),
      ]}
      onPick={(v) => (v === "view" ? view?.() : v === "remove" ? remove?.() : v === "choose" ? choose?.() : pick())}
      trigger={
        <button type="button" className={button}>
          {face}
          <span className="sr-only">{t("settings.photoOptions")}</span>
        </button>
      }
    />
  )
}
