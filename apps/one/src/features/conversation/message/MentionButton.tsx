// A person or Bot named in a message: a click or tap opens their profile; on the web, resting the mouse on it (or
// keyboard focus) shows their card, the same card a message's sender shows.
import { t } from "../../../i18n.ts"
import { hoverSender, leaveSender, openMemberProfile } from "../MembersPanel.tsx"

type At = {
  readonly currentTarget: {
    getBoundingClientRect(): { left: number; width: number; bottom: number }
    matches(s: string): boolean
  }
}

/** The card opens just under the mention (the sender card sits 12 px below its point), never over it. */
const cardUnder = (id: string, e: At) => {
  const r = e.currentTarget.getBoundingClientRect()
  hoverSender(id, r.left + r.width / 2, r.bottom - 6)
}

/** Keyboard focus shows the card; a mouse focus (a click) opens the profile instead. */
const focusCard = (id: string) => (e: At) => {
  if (e.currentTarget.matches(":focus-visible")) cardUnder(id, e)
}

export const MentionButton = ({ id, label }: { id: string; label: string }) => (
  <button
    type="button"
    dir="ltr"
    data-mention={id}
    aria-label={t("members.profileOf", { name: label })}
    className="mention inline cursor-pointer rounded bg-[var(--accent-soft)] px-0.5 font-medium text-[var(--mention)] transition hover:bg-[color-mix(in_srgb,var(--mention)_24%,transparent)] focus-visible:outline-2 focus-visible:outline-[var(--mention)]"
    onClick={() => openMemberProfile(id)}
    {...(process.env.ONE_PLATFORM === "web"
      ? {
          onPointerEnter: (e: At & { pointerType: string }) => e.pointerType === "mouse" && cardUnder(id, e),
          onPointerLeave: (e: { pointerType: string }) => e.pointerType === "mouse" && leaveSender(),
          onFocus: focusCard(id),
          onBlur: leaveSender,
        }
      : {})}
  >
    {label}
  </button>
)
