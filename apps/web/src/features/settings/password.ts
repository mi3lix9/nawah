// Settings › Security › Change password: a shadcn-style dialog (description, three fields, the error, Cancel / Change password).
import { Button } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model } from "../../app/model.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

const field =
  "h-9 w-full rounded-md border border-[var(--rule)] bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)]"

export const PasswordDialog = (h: H, model: Model) => {
  const pw = model.ui.password
  const busy = model.ui.busy.includes(Busy.changePassword)
  const input = (f: "current" | "next" | "confirm", label: string, autocomplete: string) =>
    h.label.class("flex flex-col gap-1.5 text-sm font-medium").children(
      label,
      h.input
        .attrs({ type: "password", "aria-label": label, autocomplete, minlength: f === "current" ? undefined : "8" })
        .class(field)
        .value(pw[f])
        .on("input", ({ value }) => Message.ChangedPasswordField({ field: f, value })),
    )
  return h.form
    .attr("aria-label", t("mySettings.changePassword"))
    .class("flex flex-col gap-4 p-5")
    .on("submit", Message.SubmittedPassword(), { preventDefault: true })
    .children(
      h.p.class("-mt-1 text-sm text-[var(--muted)]").children(t("changePasswordAbout")),
      input("current", t("mySettings.currentPassword"), "current-password"),
      input("next", t("mySettings.newPassword"), "new-password"),
      input("confirm", t("mySettings.confirmPassword"), "new-password"),
      h.p.class("text-xs text-[var(--muted)]").children(t("passwordHint")),
      pw.error
        ? h.p
            .attr("role", "alert")
            .class(
              "rounded-md border border-[color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]",
            )
            .children(pw.error)
        : null,
      h.div
        .class("flex justify-end gap-2 pt-1 max-md:flex-col-reverse")
        .children(
          Button(h, "secondary").attr("type", "button").on("click", Message.ClosedSheet()).children(t("common.cancel")),
          Button(h, "primary").attr("type", "submit").disabled(busy).children(t("mySettings.changePassword")),
        ),
    )
}
