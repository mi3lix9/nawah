// Port of apps/web/src/shell/AccountMenu.ts: the bottom of the chat list (me, my status) and the account menu
// (status, Do not disturb, Profile, Settings, Sign out), shadcn's NavUser. The rail shows the avatar alone.
import { timeLabel } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { dotLabel } from "@nawah/ui/names"
import { Menu as OneMenu } from "one/ui"
import { useState, type ReactNode } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { customWords, myStatus } from "../../app/select.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useAuth, useSessionState } from "../../session/provider.tsx"
import { cn, Icon, type IconName, StatusDot } from "../../ui/index.ts"
import { useStatusActions } from "../status/actions.ts"
import { PersonAvatar } from "./avatars.tsx"

const itemClass =
  "flex w-full cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm outline-none select-none data-[highlighted]:bg-[var(--hover)] [&_svg]:text-[var(--muted)]"

const Separator = () => <OneMenu.Separator className="-mx-1 my-1 h-px bg-[var(--rule)]" />

const Item = ({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) => (
  <OneMenu.Item label={label} className={itemClass} onClick={onClick}>
    <OneMenu.ItemIcon className="flex">
      <Icon name={icon} size={16} />
    </OneMenu.ItemIcon>
    {label}
  </OneMenu.Item>
)

/** Online-or-away on its own, or Do not disturb: the two choices the server takes (`me.setStatus` dnd). */
const PresenceItem = (o: { dnd: boolean; checked: boolean; label: string; sub: string | null; onPick: () => void }) => (
  <OneMenu.Item label={o.label} className={itemClass} onClick={() => !o.checked && o.onPick()}>
    <span aria-hidden="true" className="flex w-4 justify-center">
      <StatusDot dot={o.dnd ? "dnd" : "online"} size={9} />
    </span>
    <span className="flex-1">
      {o.label}
      {o.sub ? <span className="block text-xs text-[var(--muted)]">{o.sub}</span> : null}
    </span>
    {o.checked ? <Icon name="check" size={15} /> : null}
  </OneMenu.Item>
)

const MenuBody = ({ me }: { me: PersonWithStatus }) => {
  const { store } = useSessionState()
  const auth = useAuth()
  const status = useStatusActions()
  const st = myStatus(store, me)
  const custom = st.custom
  const setStatus = () => openSheet({ _tag: "Status" })
  return (
    <>
      <div className="flex items-center gap-2.5 px-2 py-1.5">
        <PersonAvatar person={me.person} size={36} dot={st.dnd ? "dnd" : st.presence} />
        <div className="min-w-0 leading-tight">
          <p dir="auto" className="truncate text-sm font-semibold">
            {me.person.displayName}
          </p>
          <p dir="ltr" className="truncate text-xs text-[var(--muted)]">
            @{me.person.handle}
          </p>
        </div>
      </div>
      <Separator />
      {custom ? (
        <div className="flex items-center gap-1">
          <OneMenu.Item label={t("setStatus")} className={cn(itemClass, "min-w-0 flex-1")} onClick={setStatus}>
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate">
                {customWords(custom)}
              </span>
              {custom.until ? (
                <span className="block text-xs text-[var(--muted)]">
                  {t("me.clearsAt", { time: timeLabel(custom.until) })}
                </span>
              ) : null}
            </span>
          </OneMenu.Item>
          <OneMenu.Item
            label={t("clearStatus")}
            aria-label={t("clearStatus")}
            className="inline-flex h-8 w-8 shrink-0 cursor-default items-center justify-center rounded-md text-[var(--muted)] outline-none data-[highlighted]:bg-[var(--hover)] data-[highlighted]:text-[var(--ink)]"
            onClick={() => void status.clear()}
          >
            <Icon name="close" size={15} />
          </OneMenu.Item>
        </div>
      ) : (
        <Item icon="smile" label={t("setStatus")} onClick={setStatus} />
      )}
      <Separator />
      <OneMenu.Group aria-label={t("me.status")}>
        <PresenceItem
          dnd={false}
          checked={!st.dnd}
          label={t("automatic")}
          sub={st.dnd ? null : dotLabel(st.presence)}
          onPick={() => void status.toggleDnd()}
        />
        <PresenceItem
          dnd
          checked={st.dnd}
          label={t("presence.dnd")}
          sub={t("dndAbout")}
          onPick={() => void status.toggleDnd()}
        />
      </OneMenu.Group>
      <Separator />
      <Item icon="user" label={t("mySettings.profile")} onClick={() => navigate(settingsHref("profile"))} />
      <Item icon="gear" label={t("tabs.settings")} onClick={() => navigate(settingsHref())} />
      <Separator />
      <Item icon="logout" label={t("common.signOut")} onClick={() => void auth.signOut()} />
    </>
  )
}

/** The bottom of the chat list: me, my status, and the account menu. */
export const AccountFooter = () => {
  const { store } = useSessionState()
  const [open, setOpen] = useState(false)
  const me = store.me
  if (!me) return null
  const st = myStatus(store, me)
  const line = st.custom ? customWords(st.custom) : dotLabel(st.dnd ? "dnd" : st.presence)
  const trigger: ReactNode = (
    <button
      type="button"
      aria-label={`${me.person.displayName}, ${t("accountMenu")}`}
      data-account-trigger=""
      className={cn(
        "side-row relative mx-2 flex w-[calc(100%-16px)] items-center gap-3 rounded-lg px-2 py-1.5 text-start",
        open && "bg-[var(--hover)]",
      )}
    >
      <PersonAvatar person={me.person} size={40} dot={st.dnd ? "dnd" : st.presence} />
      <span className="rail-fade min-w-0 flex-1 leading-tight">
        <span dir="auto" className="block truncate text-sm font-semibold">
          {me.person.displayName}
        </span>
        <span dir="auto" className="block truncate text-xs text-[var(--muted)]">
          {line}
        </span>
      </span>
      <span className="rail-fade shrink-0 text-[var(--muted)]">
        <Icon name="chevronsUpDown" size={16} />
      </span>
    </button>
  )
  return (
    <div className="py-2">
      <OneMenu.Root open={open} onOpenChange={(o: boolean) => setOpen(o)}>
        <OneMenu.Trigger render={trigger as never} />
        <OneMenu.Popup
          aria-label={t("accountMenu")}
          data-menu="account"
          side="top"
          align="start"
          sideOffset={6}
          className="z-50 w-[min(272px,calc(100vw-16px))] rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-1 text-[var(--ink)] shadow-[var(--shadow)] outline-none"
        >
          <MenuBody me={me} />
        </OneMenu.Popup>
      </OneMenu.Root>
    </div>
  )
}
