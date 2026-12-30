// The company of a workspace: its logo, its name with its menu at the top of its tab, and its Rooms on the strip. The
// tab's list is ./CompanyList.tsx.
import { can, type GroupView, orderedRooms } from "@nawah/client"
import type { Group } from "@nawah/contracts"
import { Link } from "one"
import { useState } from "react"
import { useLayout, useMobile } from "../../app/layout.ts"
import { openGroupSettings, roomHref } from "../../app/nav.ts"
import { STRIP } from "../../app/panes.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { cn, Icon, Menu, type MenuItem, Tooltip } from "../../ui/index.ts"
import { RoomGlyph } from "../group/RoomIcon.tsx"
import { GroupAvatar } from "./avatars.tsx"

/** The server's logo, or the main Group's photo without one (or when it doesn't load). */
export const CompanyLogo = ({ group, size }: { group: Group | null; size: number }) => {
  const { logoUrl } = useSessionState().store.server.rules
  const [broken, setBroken] = useState(false)
  return logoUrl && !broken ? (
    <img
      src={logoUrl}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-control object-contain"
      style={{ width: size, height: size }}
      onError={() => setBroken(true)}
    />
  ) : group ? (
    <GroupAvatar group={group} size={size} />
  ) : (
    <Icon name="home" size={size} />
  )
}

/** The company at the top: a tap opens Group settings and, for who may, Invite people. */
export const Company = ({ view }: { view: GroupView }) => {
  // On the narrowest phones the name has the size it has beside a conversation: it would be cut.
  const narrow = useLayout().width < 360
  const mobile = useMobile() && !narrow
  const items: ReadonlyArray<MenuItem> = [
    { value: "settings", label: t("settings.title"), icon: "gear" },
    ...(can(view.myPermissions, "CreateInvites")
      ? [{ value: "invite", label: t("group.invite"), icon: "userPlus" as const }]
      : []),
  ]
  return (
    <Menu
      label={t("ws.menu", { name: view.group.name })}
      align="start"
      items={items}
      onPick={(v) =>
        v === "invite" ? openSheet({ _tag: "AddMembers", groupId: view.group.id }) : openGroupSettings(view.group.id)
      }
      trigger={
        <button
          type="button"
          className={cn(
            "flex max-w-full min-w-0 items-center rounded-control text-start text-ink",
            mobile
              ? "min-h-hit gap-3 text-heading font-bold"
              : "min-h-hit gap-2.5 px-1.5 text-name font-semibold hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]",
          )}
        >
          {/* A Group without a photo shows its initials: not part of its name. */}
          <span aria-hidden="true" className="flex shrink-0">
            <CompanyLogo group={view.group} size={mobile ? 36 : 28} />
          </span>
          <span dir="auto" className="truncate">
            {view.group.name}
          </span>
          <span className="flex shrink-0 text-muted">
            <Icon name="chevronDown" size={mobile ? 20 : 16} />
          </span>
        </button>
      }
    />
  )
}

/** The closed sidebar's rooms: each room's icon on a tile, shaped like the chat photos of the other tab. */
export const RailRooms = ({ view, open }: { view: GroupView; open: string | null }) => (
  <ul className="flex flex-col gap-1 pb-2" style={{ width: STRIP }}>
    {orderedRooms(view).map((r) => {
      const href = roomHref(view.group.id, r.room.id)
      return (
        <li key={r.room.id}>
          <Tooltip label={r.room.name} side="inline-end">
            <Link href={href as never} asChild>
              <a
                href={href}
                aria-label={[
                  `#${r.room.name}`,
                  r.mentioned ? t("common.mentionsYou") : null,
                  r.unread ? t("common.unread") : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
                aria-current={open === r.room.conversationId ? "page" : undefined}
                data-unread={r.unread ? "" : undefined}
                className="side-row relative mx-2 flex rounded-control px-2 py-1"
              >
                <span className="relative flex h-10 w-10 items-center justify-center rounded-control bg-field text-ink-2">
                  <RoomGlyph icon={r.room.icon} kind={r.room.kind} size={18} />
                  {r.mentioned ? (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -inset-e-0.5 h-3 w-3 rounded-full bg-accent ring-2 ring-bg"
                    />
                  ) : null}
                </span>
              </a>
            </Link>
          </Tooltip>
        </li>
      )
    })}
  </ul>
)
