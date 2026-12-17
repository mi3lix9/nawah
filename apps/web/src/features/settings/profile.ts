import { isBotHandle } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { Button } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model } from "../../app/model.ts"
import { t } from "../../i18n.ts"
import { PersonAvatar, PhotoError, PhotoMenu } from "../group/photo.ts"

type H = Html.H<Message>

const card = "rounded-xl border border-[var(--rule)] bg-[var(--bg)] p-4 shadow-xs"
const hint = "px-1 pt-2 text-xs leading-relaxed text-[var(--muted)]"
const input =
  "h-10 w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-[var(--muted)] disabled:opacity-60"
const box =
  "flex h-10 items-center rounded-lg border bg-[var(--bg)] px-3 shadow-xs transition-[border-color,box-shadow] focus-within:ring-3 focus-within:ring-[var(--accent-soft)]"

/**
 * Settings › Profile, after Telegram's Edit Profile: the photo (View / Change / Remove from a menu on it) beside the
 * name, then the @handle, each with a line on where it shows. One Save for both.
 */
export const ProfilePage = (h: H, model: Model, me: PersonWithStatus) => {
  const p = me.person
  const name = model.ui.profileName ?? p.displayName
  const handle = model.ui.profileHandle ?? p.handle
  const trimmed = name.trim()
  const nameOk = trimmed !== "" && trimmed.length <= 60
  const handleOk = isBotHandle(handle)
  const busy = model.ui.busy.includes(Busy.saveProfile)
  const changed = trimmed !== p.displayName || handle !== p.handle
  const handleError = model.ui.handleError ?? (handleOk ? null : t("mySettings.handleRule"))
  const hasPhoto = p.photoUpdatedAt !== null
  return h.form
    .attr("aria-label", t("mySettings.profile"))
    .class("flex flex-col gap-5")
    .on("submit", Message.SubmittedProfileName(), { preventDefault: true })
    .children(
      h.div.children(
        h.div.class(`${card} flex items-center gap-5 max-sm:flex-col max-sm:items-stretch`).children(
          h.div.class("max-sm:self-center").children(
            PhotoMenu(h, {
              avatar: PersonAvatar(h, model, p, { size: 88, alt: t("myPhoto") }),
              open: model.ui.photoMenu,
              toggle: Message.ToggledPhotoMenu(),
              close: Message.ClosedPhotoMenu(),
              pick: (files) => Message.PickedAccountPhoto({ botId: null, files }),
              view: hasPhoto ? Message.ClickedViewPhoto() : null,
              remove: hasPhoto ? Message.ClickedRemoveAccountPhoto({ botId: null }) : null,
            }),
          ),
          h.label.class("flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium").children(
            t("mySettings.name"),
            h.span
              .class(
                box,
                nameOk ? "border-[var(--rule-strong)] focus-within:border-[var(--accent)]" : "border-[var(--danger)]",
              )
              .children(
                h.input
                  .attrs({
                    "aria-label": t("displayName"),
                    "aria-invalid": nameOk ? "false" : "true",
                    maxlength: "60",
                    autocomplete: "name",
                    dir: "auto",
                  })
                  .class(input)
                  .value(name)
                  .on("input", ({ value }) => Message.ChangedProfileName({ value })),
              ),
          ),
        ),
        h.p.class(hint).children(t("mySettings.nameNote")),
      ),
      PhotoError(h, model.ui.photoError?.botId === null ? model.ui.photoError.reason : null),
      h.div.children(
        h.div.class(card).children(
          h.label.class("flex flex-col gap-1.5 text-sm font-medium").children(
            t("mySettings.handle"),
            h.span
              .attr("dir", "ltr")
              .class(
                box,
                handleError
                  ? "border-[var(--danger)]"
                  : "border-[var(--rule-strong)] focus-within:border-[var(--accent)]",
              )
              .children(
                h.span.attr("aria-hidden", "true").class("pe-0.5 text-[15px] text-[var(--muted)]").children("@"),
                h.input
                  .attrs({
                    "aria-label": t("mySettings.handle"),
                    "aria-invalid": handleError ? "true" : "false",
                    "aria-describedby": "handle-help",
                    maxlength: "30",
                    autocomplete: "username",
                    autocapitalize: "none",
                    spellcheck: "false",
                  })
                  .class(input)
                  .value(handle)
                  .on("input", ({ value }) => Message.ChangedProfileHandle({ value })),
              ),
          ),
          h.p
            .attrs({ id: "handle-help", role: handleError ? "alert" : undefined })
            .class("pt-2 text-xs", handleError ? "text-[var(--danger)]" : "text-[var(--muted)]")
            .children(handleError ?? t("mySettings.handleRule")),
        ),
        h.p.class(hint).children(t("mySettings.handleNote", { handle: handleError ? p.handle : handle })),
      ),
      model.ui.profileError
        ? h.p
            .attr("role", "alert")
            .class("rounded-xl bg-[var(--warn-soft)] p-3 text-sm")
            .children(model.ui.profileError)
        : null,
      h.div.class("flex justify-end").children(
        Button(h, "primary")
          .attr("type", "submit")
          .class("min-w-24")
          .disabled(!changed || !nameOk || !handleOk || busy)
          .children(busy ? t("mySettings.saving") : t("common.save")),
      ),
    )
}
