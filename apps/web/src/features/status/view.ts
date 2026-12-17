import { clearAfterWords } from "@nawah/client"
import { Button, Icon } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { ClearAfter, Model } from "../../app/model.ts"
import { type AllKey, t } from "../../i18n.ts"

type H = Html.H<Message>

/** Suggestions, each with the duration it usually lasts; Focusing also turns on Do not disturb. */
export const PRESETS: ReadonlyArray<{ emoji: string; text: AllKey; clearAfter: ClearAfter; dnd: boolean }> = [
  { emoji: "🗓️", text: "statusMeeting", clearAfter: "1h", dnd: false },
  { emoji: "🚌", text: "statusCommuting", clearAfter: "30m", dnd: false },
  { emoji: "🎧", text: "statusFocusing", clearAfter: "1h", dnd: true },
  { emoji: "🤒", text: "statusSick", clearAfter: "today", dnd: false },
  { emoji: "🏡", text: "statusRemote", clearAfter: "today", dnd: false },
  { emoji: "🌴", text: "statusVacation", clearAfter: "never", dnd: false },
]

const EMOJI = ["🗓️", "🚌", "🎧", "🤒", "🏡", "🌴", "🍽️", "☕", "📞", "💬", "✈️", "🚀", "💻", "🧠", "🎉", "🙂"]

const words = (k: ClearAfter) => clearAfterWords().find(([c]) => c === k)?.[1] ?? ""

const EmojiPicker = (h: H, emoji: string) =>
  // A native <details> popover; keyed by the emoji, so picking one closes it.
  h.details
    .key(`emoji:${emoji}`)
    .class("group relative shrink-0")
    .children(
      h.summary
        .attrs({ "aria-label": t("chooseEmoji"), title: t("chooseEmoji") })
        .class(
          "flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-md text-lg text-[var(--muted)] hover:bg-[var(--hover)] [&::-webkit-details-marker]:hidden",
        )
        .children(emoji || Icon(h, "smile", 18)),
      h.div
        .attrs({ role: "group", "aria-label": t("me.emoji") })
        .class(
          "absolute start-0 top-full z-10 mt-1 grid w-max grid-cols-8 gap-0.5 rounded-lg border border-[var(--rule)] bg-[var(--bg)] p-1 shadow-[var(--shadow)]",
        )
        .children(
          EMOJI.map((e) =>
            h.button
              .attrs({ type: "button", "aria-label": t("me.emojiNamed", { emoji: e }) })
              .class("h-8 w-8 rounded-md text-lg hover:bg-[var(--hover)]", emoji === e && "bg-[var(--selected)]")
              .on("click", Message.ChangedStatusField({ field: "emoji", value: e }))
              .children(e),
          ),
        ),
    )

/** Set a status: one field (emoji + text), suggestions while it's empty, then how long it lasts; DND beside it. */
export const StatusPicker = (h: H, model: Model) => {
  const s = model.ui.status
  const me = model.store.me
  const now = me ? (model.store.presence[me.person.id] ?? me.status) : null
  const empty = s.emoji === "" && s.text === ""
  const unchanged =
    s.emoji === (now?.custom?.emoji ?? "") &&
    s.text === (now?.custom?.text ?? "") &&
    s.dnd === (now?.dnd ?? false) &&
    s.clearAfter === "never"
  return h.form
    .attr("aria-label", t("setStatus"))
    .class("flex flex-col gap-4 p-5")
    .on("submit", Message.SubmittedStatus(), { preventDefault: true })
    .children(
      h.div
        .class(
          "flex h-11 items-center gap-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--bg)] ps-1.5 pe-1 shadow-xs focus-within:border-[var(--accent)] focus-within:ring-3 focus-within:ring-[var(--accent-soft)]",
        )
        .children(
          EmojiPicker(h, s.emoji),
          h.input
            .attrs({
              "aria-label": t("me.statusText"),
              placeholder: t("me.statusPlaceholder"),
              maxlength: "100",
              dir: "auto",
              autofocus: "",
            })
            .class("h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--muted)]")
            .value(s.text)
            .on("input", ({ value }) => Message.ChangedStatusField({ field: "text", value })),
          empty
            ? null
            : h.button
                .attrs({ type: "button", "aria-label": t("clearStatusText"), title: t("clearStatusText") })
                .class(
                  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]",
                )
                .on("click", Message.PickedStatusPreset({ emoji: "", text: "", clearAfter: "never", dnd: false }))
                .children(Icon(h, "close", 15)),
        ),
      empty
        ? h.section.attr("aria-label", t("statusSuggestions")).children(
            h.h3.class("mb-1 px-1 text-xs font-medium text-[var(--muted)]").children(t("statusSuggestions")),
            h.ul.class("flex flex-col").children(
              PRESETS.map((p) =>
                h.li.key(p.text).children(
                  h.button
                    .attr("type", "button")
                    .class(
                      "flex w-full items-center gap-3 rounded-md px-2 py-2 text-start text-sm hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none",
                    )
                    .on(
                      "click",
                      Message.PickedStatusPreset({
                        emoji: p.emoji,
                        text: t(p.text),
                        clearAfter: p.clearAfter,
                        dnd: p.dnd,
                      }),
                    )
                    .children(
                      h.span.class("w-6 text-center text-lg").children(p.emoji),
                      h.span
                        .class("min-w-0 truncate")
                        .children(
                          h.span.class("font-medium").children(t(p.text)),
                          h.span
                            .class("ms-1.5 text-[var(--muted)]")
                            .children(
                              `— ${[words(p.clearAfter), p.dnd ? t("presence.dnd") : null].filter(Boolean).join(" · ")}`,
                            ),
                        ),
                    ),
                ),
              ),
            ),
          )
        : h.fieldset.class("flex flex-col gap-2").children(
            h.legend.class("mb-2 px-1 text-xs font-medium text-[var(--muted)]").children(t("me.clearAfter")),
            h.div
              .attrs({ role: "radiogroup", "aria-label": t("me.clearAfter") })
              .class("flex flex-wrap gap-1.5")
              .children(
                clearAfterWords().map(([k, w]) =>
                  h.button
                    .attrs({ type: "button", role: "radio", "aria-checked": s.clearAfter === k ? "true" : "false" })
                    .class(
                      "h-8 rounded-md border px-3 text-sm transition-colors",
                      s.clearAfter === k
                        ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--bg)]"
                        : "border-[var(--rule)] hover:bg-[var(--hover)]",
                    )
                    .on("click", Message.ChangedClearAfter({ value: k }))
                    .children(w),
                ),
              ),
          ),
      h.button
        .attrs({ type: "button", role: "switch", "aria-checked": s.dnd ? "true" : "false" })
        .class(
          "flex items-center gap-3 rounded-lg border border-[var(--rule)] px-3 py-2.5 text-start hover:bg-[var(--hover)]",
        )
        .on("click", Message.ToggledStatusDnd())
        .children(
          h.span
            .class("min-w-0 flex-1")
            .children(
              h.span.class("block text-sm font-medium").children(t("presence.dnd")),
              h.span.class("block text-xs text-[var(--muted)]").children(t("dndAbout")),
            ),
          // The switch's track and thumb (shadcn Switch).
          h.span
            .attr("aria-hidden", "true")
            .class(
              "relative h-5 w-9 shrink-0 rounded-full transition-colors",
              s.dnd ? "bg-[var(--danger)]" : "bg-[var(--rule-strong)]",
            )
            .children(
              h.span.class(
                "absolute top-0.5 start-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
                s.dnd && "translate-x-4 rtl:-translate-x-4",
              ),
            ),
        ),
      h.div
        .class("flex items-center gap-2 pt-1")
        .children(
          now?.custom
            ? Button(h, "ghost")
                .class("-ms-2 text-[var(--danger)]")
                .on("click", Message.ClickedClearStatus())
                .children(t("clearStatus"))
            : null,
          Button(h, "ghost").class("ms-auto").on("click", Message.ClosedSheet()).children(t("common.cancel")),
          Button(h, "primary").attr("type", "submit").disabled(unchanged).children(t("common.save")),
        ),
    )
}
