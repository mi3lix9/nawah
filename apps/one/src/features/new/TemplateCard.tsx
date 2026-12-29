// A template's link in a chat, as a card that opens its preview; `otherwise` when I can't have it.
import { loadTemplate } from "@nawah/client"
import type { TemplatePreview } from "@nawah/contracts"
import { type ReactNode, useEffect, useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { BOT_COLOR } from "../shell/avatars.tsx"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Avatar, Icon } from "../../ui/index.ts"
import { Shown } from "./TemplateText.tsx"

/** Each template is asked for once a session, however many messages link to it. */
const asked = new WeakMap<Session, Map<string, Promise<TemplatePreview | null>>>()
const ask = (session: Session, id: string) => {
  const mine = asked.get(session) ?? new Map<string, Promise<TemplatePreview | null>>()
  asked.set(session, mine)
  const known = mine.get(id)
  if (known) return known
  const found = session
    .run((call) => loadTemplate(call, { _tag: "server", id: id as never }))
    .catch(() => {
      mine.delete(id)
      return null
    })
  mine.set(id, found)
  return found
}
const CARD = 68

export const TemplateCard = ({ id, otherwise }: { id: string; otherwise: ReactNode }) => {
  const session = useSession()
  const [template, setTemplate] = useState<TemplatePreview | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    void ask(session, id).then((found) => live && setTemplate(found))
    return () => {
      live = false
    }
  }, [session, id])
  if (template === undefined) return <div aria-hidden="true" style={{ height: CARD }} />
  if (template === null) return otherwise
  const { package: pkg } = template
  return (
    // As the sticker pack's card: a fixed height, and a clear button over it (Android sizes a <button> to its content).
    <div
      data-template-card=""
      className="relative flex w-72 max-w-full shrink-0 items-center gap-3 overflow-hidden rounded-control px-2.5"
      style={{ height: CARD }}
    >
      <span aria-hidden="true" className="absolute inset-0 bg-current opacity-10" />
      <Avatar
        name={pkg.name}
        color={BOT_COLOR}
        bot
        size={44}
        photo={pkg.photo ? `data:${pkg.photo.mediaType};base64,${pkg.photo.data}` : null}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="block truncate text-sub font-semibold">
          <Shown text={pkg.name} />
        </span>
        <span className="truncate text-meta opacity-75">{t("gal.card")}</span>
      </span>
      <Icon name="chevronRight" size={16} className="opacity-60 rtl:-scale-x-100" />
      <button
        type="button"
        aria-label={t("gal.openCard", { name: iso(pkg.name) })}
        className="absolute inset-0 border-0 bg-transparent"
        onClick={() => openSheet({ _tag: "NewBot", pages: [{ _tag: "preview", ref: template.ref }] })}
      />
    </div>
  )
}
