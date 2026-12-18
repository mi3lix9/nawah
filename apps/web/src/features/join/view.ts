import { OpenListButton } from "../conversation/topbar.ts"
import { Avatar, Button, colorFor, intlTag } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

export const JoinView = (h: H, model: Model, code: string) => {
  const { preview, error } = model.ui.join
  return h.section
    .attr("aria-label", t("joinGroup"))
    .class("relative flex flex-1 items-center justify-center p-5")
    .children(
      // The sidebar closed: this pane is first on screen, so it carries the way back (as Not found does).
      h.div.class("open-list absolute top-2 start-3").children(OpenListButton(h, "pill", false)),
      h.div
        .class(
          "flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-[var(--rule)] p-6 text-center",
        )
        .children(
          error
            ? [
                h.h1.class("text-xl font-bold").children(t("join.broken")),
                h.p.attr("role", "alert").class("text-sm text-[var(--muted)]").children(error),
                h.a
                  .attr("href", AppRoute.Home.href())
                  .class("text-sm font-semibold text-[var(--accent)]")
                  .children(t("common.backToChats")),
              ]
            : !preview
              ? h.p.attr("role", "status").class("text-sm text-[var(--muted)]").children(t("join.loading"))
              : [
                  Avatar(h, {
                    name: preview.group.name,
                    color: colorFor(preview.group.name),
                    shape: "square",
                    size: 72,
                  }),
                  h.p.class("text-sm text-[var(--muted)]").children(t("join.invited")),
                  h.h1.attr("dir", "auto").class("text-2xl font-bold").children(preview.group.name),
                  h.p.class("text-sm text-[var(--muted)]").children(
                    t("inviteMeta", {
                      members: t("group.members", { count: preview.memberCount }),
                      date: new Date(preview.expiresAt).toLocaleDateString(intlTag()),
                    }),
                  ),
                  Button(h, "primary")
                    .class("mt-2 w-full")
                    .disabled(model.ui.busy.includes(Busy.join))
                    .on("click", Message.ClickedJoin({ code }))
                    .children(t("join.join")),
                ],
        ),
    )
}
