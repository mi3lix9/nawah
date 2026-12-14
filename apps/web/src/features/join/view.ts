import { Avatar, Button, colorFor } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"

type H = Html.H<Message>

export const JoinView = (h: H, model: Model, code: string) => {
  const { preview, error } = model.ui.join
  return h.section
    .attr("aria-label", "Join a Group")
    .class("flex flex-1 items-center justify-center p-5")
    .children(
      h.div
        .class(
          "flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl border border-[var(--rule)] p-6 text-center",
        )
        .children(
          error
            ? [
                h.h1.class("text-xl font-bold").children("This invite doesn't work"),
                h.p.attr("role", "alert").class("text-sm text-[var(--muted)]").children(error),
                h.a
                  .attr("href", AppRoute.Home.href())
                  .class("text-sm font-semibold text-[var(--accent)]")
                  .children("Back to chats"),
              ]
            : !preview
              ? h.p.attr("role", "status").class("text-sm text-[var(--muted)]").children("Loading the invite…")
              : [
                  Avatar(h, {
                    name: preview.group.name,
                    color: colorFor(preview.group.name),
                    shape: "square",
                    size: 72,
                  }),
                  h.p.class("text-sm text-[var(--muted)]").children("You're invited to"),
                  h.h1.class("text-2xl font-bold").children(preview.group.name),
                  h.p
                    .class("text-sm text-[var(--muted)]")
                    .children(
                      `${preview.memberCount} member${preview.memberCount === 1 ? "" : "s"} · invite expires ${new Date(preview.expiresAt).toLocaleDateString()}`,
                    ),
                  Button(h, "primary")
                    .class("mt-2 w-full")
                    .disabled(model.ui.busy.includes(Busy.join))
                    .on("click", Message.ClickedJoin({ code }))
                    .children("Join Group"),
                ],
        ),
    )
}
