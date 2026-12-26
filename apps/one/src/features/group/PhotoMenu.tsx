// Port of apps/web/src/features/group/photo.ts (PhotoMenu, PhotoError): a large avatar that opens View / Change /
// Remove photo. A camera badge says it can change, a dark overlay on hover says how.
import type { ReactNode } from "react"
import { t } from "../../i18n.ts"
import { cn, Icon, Menu } from "../../ui/index.ts"

/** The server's answer to a failed photo upload, inline. */
export const PhotoError = ({ reason }: { reason: string | null }) =>
  reason ? (
    <p role="alert" className="rounded-lg bg-[var(--warn-soft)] p-3 text-sm">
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
  rounded = "rounded-full",
  side = "bottom",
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
  /** The overlay's corners: round for people, the Group photo's square corners for Groups. */
  rounded?: string
  /** Where the menu opens: below the photo, or beside it (Group settings, over the name rather than the tabs). */
  side?: "bottom" | "inline-end"
}) => {
  const face = (
    <>
      {avatar}
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-black/50 text-[11px] font-medium text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100",
          rounded,
        )}
      >
        <Icon name="camera" size={20} />
        {t("settings.changePhoto")}
      </span>
      <span
        aria-hidden="true"
        className="absolute -end-0.5 -bottom-0.5 flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-[var(--bg)] bg-[var(--accent)] text-[var(--accent-ink)] shadow-xs"
      >
        <Icon name="camera" size={15} />
      </span>
    </>
  )
  const button = cn(
    "group relative block shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]",
    rounded,
  )
  // No photo: a menu of one item is a detour, so the photo is the picker itself.
  if (view === null && remove === null && !choose)
    return (
      <button type="button" aria-label={t("settings.changePhoto")} className={button} onClick={pick}>
        {face}
      </button>
    )
  return (
    <Menu
      label={t("settings.photoOptions")}
      side={side}
      align="start"
      items={[
        ...(view ? [{ value: "view", label: t("settings.viewPhoto"), icon: "image" as const }] : []),
        ...(choose ? [{ value: "choose", label: t("ava.choose"), icon: "bot" as const }] : []),
        { value: "change", label: t("settings.changePhoto"), icon: "camera" },
        ...(remove
          ? [{ value: "remove", label: removeLabel ?? t("settings.removePhoto"), icon: "trash" as const, danger: true }]
          : []),
      ]}
      onPick={(v) => (v === "view" ? view?.() : v === "remove" ? remove?.() : v === "choose" ? choose?.() : pick())}
      trigger={
        <button type="button" aria-label={t("settings.photoOptions")} className={button}>
          {face}
        </button>
      }
    />
  )
}
