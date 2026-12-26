import type { LinkPreview } from "@nawah/contracts"
import { Link } from "one"
import { t } from "../../../i18n.ts"
import { cn } from "../../../ui/index.ts"
import { useMediaUrl } from "./useMediaUrl.ts"

/** A photo wide enough to lead the card (WhatsApp); anything else is a small square beside the text. */
const isWide = (p: LinkPreview) =>
  p.image !== null && (p.image.width ?? 0) >= 300 && (p.image.width ?? 0) > (p.image.height ?? 0) * 1.2

/**
 * A message's link preview inside its bubble (WhatsApp, Telegram): an accent bar, the site, the title, a few lines of
 * description and the page's photo. The whole card opens the link. Tinted from the bubble's own ink, so it reads on
 * mine and theirs in every theme.
 */
export const LinkCard = ({ preview, mine }: { preview: LinkPreview; mine: boolean }) => {
  const url = useMediaUrl(preview.image?.id ?? null)
  const wide = isWide(preview)
  const ratio = wide && preview.image ? `${preview.image.width} / ${preview.image.height}` : undefined
  return (
    <Link
      href={preview.url as never}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("link.open", { site: preview.siteName })}
      data-link-preview=""
      className={cn(
        "relative flex w-80 max-w-full min-w-0 flex-col overflow-hidden rounded-tight bg-[color-mix(in_srgb,currentColor_8%,transparent)] text-start text-meta leading-snug no-underline hover:bg-[color-mix(in_srgb,currentColor_13%,transparent)]",
        "before:absolute before:inset-y-0 before:start-0 before:w-0.75",
        mine ? "before:bg-current" : "before:bg-[var(--accent)]",
      )}
    >
      {wide ? (
        <span
          className="block max-h-56 w-full overflow-hidden bg-[color-mix(in_srgb,currentColor_10%,transparent)]"
          style={{ aspectRatio: ratio }}
        >
          {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : null}
        </span>
      ) : null}
      <span className="flex min-w-0 items-start gap-2 py-1.5 ps-3 pe-2">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            dir="auto"
            className={cn("truncate text-tiny font-semibold", mine ? "opacity-90" : "text-accent-text")}
          >
            {preview.siteName}
          </span>
          {preview.title ? (
            <span dir="auto" className="line-clamp-2 font-semibold">
              {preview.title}
            </span>
          ) : null}
          {preview.description ? (
            <span dir="auto" className="line-clamp-3 opacity-80">
              {preview.description}
            </span>
          ) : null}
        </span>
        {preview.image && !wide ? (
          <span className="mt-0.5 h-14 w-14 shrink-0 overflow-hidden rounded-tight bg-[color-mix(in_srgb,currentColor_10%,transparent)]">
            {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : null}
          </span>
        ) : null}
      </span>
    </Link>
  )
}
