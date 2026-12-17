import { dotLabel, Icon, type IconName, StatusDot } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../app/messages.ts"
import type { Model } from "../app/model.ts"
import { AppRoute, settingsHref } from "../app/route.ts"
import { timeLabel } from "../app/select.ts"
import { PersonAvatar } from "../features/group/photo.ts"
import { t } from "../i18n.ts"

type H = Html.H<Message>
type Me = NonNullable<Model["store"]["me"]>

const myStatus = (model: Model, me: Me) => model.store.presence[me.person.id] ?? me.status
const customWords = (c: NonNullable<Me["status"]["custom"]>) => `${c.emoji ?? ""} ${c.text ?? ""}`.trim()

const itemClass =
  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm outline-none hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] [&_svg]:text-[var(--muted)]"

const Separator = (h: H) => h.div.attr("role", "separator").class("-mx-1 my-1 h-px bg-[var(--rule)]")

const LinkItem = (h: H, href: string, icon: IconName, label: string) =>
  h.a
    .attrs({ href, role: "menuitem", tabindex: "-1" })
    .class(itemClass)
    .children(Icon(h, icon, 16), label)

const ButtonItem = (h: H, icon: IconName, label: string, msg: Message) =>
  h.button
    .attrs({ type: "button", role: "menuitem", tabindex: "-1" })
    .class(itemClass)
    .on("click", msg)
    .children(Icon(h, icon, 16), label)

/** Online-or-away on its own, or Do not disturb: the two choices the server takes (`me.setStatus` dnd). */
const PresenceItem = (h: H, o: { dnd: boolean; checked: boolean; label: string; sub: string | null }) =>
  h.button
    .attrs({ type: "button", role: "menuitemradio", tabindex: "-1", "aria-checked": o.checked ? "true" : "false" })
    .class(itemClass)
    .on("click", o.checked ? Message.ClosedAccountMenu() : Message.ToggledDnd())
    .children(
      h.span
        .attr("aria-hidden", "true")
        .class("flex w-4 justify-center")
        .children(StatusDot(h, o.dnd ? "dnd" : "online", 9)),
      h.span
        .class("flex-1")
        .children(o.label, o.sub ? h.span.class("block text-xs text-[var(--muted)]").children(o.sub) : null),
      o.checked ? Icon(h, "check", 15) : null,
    )

const AccountMenu = (h: H, model: Model, me: Me) => {
  const st = myStatus(model, me)
  const custom = st.custom
  return (
    h.div
      .attrs({ role: "menu", "aria-label": t("accountMenu"), "data-menu": "account" })
      // Fixed, so the rail's narrow panel doesn't clip it; it opens upward from the footer.
      .class(
        "enter-pop fixed start-2 bottom-[60px] z-50 w-[min(272px,calc(100vw-16px))] origin-bottom rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-1 text-[var(--ink)] shadow-[var(--shadow)]",
      )
      .on("keydown", (k) =>
        k.key === "ArrowDown"
          ? Message.MovedMenuFocus({ step: 1 })
          : k.key === "ArrowUp"
            ? Message.MovedMenuFocus({ step: -1 })
            : k.key === "Home"
              ? Message.MovedMenuFocus({ step: 0 })
              : k.key === "Tab"
                ? Message.ClosedAccountMenu()
                : undefined,
      )
      .children(
        h.div
          .class("flex items-center gap-2.5 px-2 py-1.5")
          .children(
            PersonAvatar(h, model, me.person, { size: 36, dot: st.dnd ? "dnd" : st.presence }),
            h.div
              .class("min-w-0 leading-tight")
              .children(
                h.p.attr("dir", "auto").class("truncate text-sm font-semibold").children(me.person.displayName),
                h.p.attr("dir", "ltr").class("truncate text-xs text-[var(--muted)]").children(`@${me.person.handle}`),
              ),
          ),
        Separator(h),
        custom
          ? h.div.class("flex items-center gap-1").children(
              h.button
                .attrs({ type: "button", role: "menuitem", tabindex: "-1", title: t("setStatus") })
                .class(itemClass, "min-w-0 flex-1")
                .on("click", Message.ClickedSetStatus())
                .children(
                  h.span
                    .class("min-w-0 flex-1")
                    .children(
                      h.span.attr("dir", "auto").class("block truncate").children(customWords(custom)),
                      custom.until
                        ? h.span
                            .class("block text-xs text-[var(--muted)]")
                            .children(t("me.clearsAt", { time: timeLabel(custom.until) }))
                        : null,
                    ),
                ),
              h.button
                .attrs({
                  type: "button",
                  role: "menuitem",
                  tabindex: "-1",
                  "aria-label": t("clearStatus"),
                  title: t("clearStatus"),
                })
                .class(
                  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] outline-none hover:bg-[var(--hover)] hover:text-[var(--ink)] focus-visible:bg-[var(--hover)]",
                )
                .on("click", Message.ClickedClearStatus())
                .children(Icon(h, "close", 15)),
            )
          : ButtonItem(h, "smile", t("setStatus"), Message.ClickedSetStatus()),
        Separator(h),
        h.div.attrs({ role: "group", "aria-label": t("me.status") }).children(
          PresenceItem(h, {
            dnd: false,
            checked: !st.dnd,
            label: t("automatic"),
            sub: st.dnd ? null : dotLabel(st.presence),
          }),
          PresenceItem(h, { dnd: true, checked: st.dnd, label: t("presence.dnd"), sub: t("dndAbout") }),
        ),
        Separator(h),
        LinkItem(h, settingsHref("profile"), "user", t("mySettings.profile")),
        LinkItem(h, AppRoute.Settings.href(), "gear", t("tabs.settings")),
        Separator(h),
        ButtonItem(h, "logout", t("common.signOut"), Message.ClickedSignOut()),
      )
  )
}

/** The bottom of the chat list: me, my status, and the account menu (shadcn NavUser). The rail shows the avatar alone. */
export const AccountFooter = (h: H, model: Model) => {
  const me = model.store.me
  if (!me) return null
  const st = myStatus(model, me)
  const open = model.ui.accountMenu
  const line = st.custom ? customWords(st.custom) : dotLabel(st.dnd ? "dnd" : st.presence)
  return h.div.class("py-2").children(
    h.button
      .attrs({
        type: "button",
        "aria-haspopup": "menu",
        "aria-expanded": open ? "true" : "false",
        title: t("accountMenu"),
        "data-account-trigger": "",
      })
      .class(
        "side-row relative mx-2 flex w-[calc(100%-16px)] items-center gap-3 rounded-lg px-2 py-1.5 text-start",
        open && "bg-[var(--hover)]",
      )
      .on("click", Message.ToggledAccountMenu())
      .children(
        PersonAvatar(h, model, me.person, { size: 40, dot: st.dnd ? "dnd" : st.presence }),
        h.span
          .class("rail-fade min-w-0 flex-1 leading-tight")
          .children(
            h.span.attr("dir", "auto").class("block truncate text-sm font-semibold").children(me.person.displayName),
            h.span.attr("dir", "auto").class("block truncate text-xs text-[var(--muted)]").children(line),
          ),
        h.span.class("rail-fade shrink-0 text-[var(--muted)]").children(Icon(h, "chevronsUpDown", 16)),
      ),
    open
      ? [
          // Outside click closes, like a dropdown's overlay.
          h.div.attr("aria-hidden", "true").class("fixed inset-0 z-40").on("click", Message.ClosedAccountMenu()),
          AccountMenu(h, model, me),
        ]
      : null,
  )
}
