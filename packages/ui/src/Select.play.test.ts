import { layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { Checkbox, Select } from "./primitives.ts"

const Msg = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  Picked: { value: Schema.String },
  Ticked: { on: Schema.Boolean },
})

/** A form with one Select and one Checkbox, owning their state as the app does. */
const Form = Html.component({
  name: "Form",
  model: Schema.Struct({ open: Schema.Boolean, value: Schema.String, on: Schema.Boolean }),
  message: Msg,
}).make({
  init: () => ({ open: false, value: "mention", on: false }),
  update: {
    Opened: ($) => $.evolve({ open: true }),
    Closed: ($) => $.evolve({ open: false }),
    Picked: ($, { value }) => $.evolve({ value }),
    Ticked: ($, { on }) => $.evolve({ on }),
  },
  view: (h, m) =>
    h.div.children(
      Select(h, {
        key: "reply",
        label: "Reply when",
        value: m.value,
        options: [
          { value: "mention", label: "Someone @mentions it" },
          { value: "mention-or-reply", label: "@mentioned, or a reply to it" },
          { value: "never", label: "Never" },
        ],
        open: m.open,
        onOpen: Msg.Opened(),
        onClose: Msg.Closed(),
        onPick: (value) => Msg.Picked({ value }),
      }),
      Checkbox(h, { label: "Also send to room", checked: m.on, onToggle: (on) => Msg.Ticked({ on }) }),
      h.output.attr("aria-label", "value").children(m.value),
    ),
})

const trigger = HtmlLocator.role("combobox", { name: "Reply when" })
const option = (name: string | RegExp) => HtmlLocator.role("option", { name })

layer(TestHost.layer(), { buildPerTest: true })("Select (shadcn look on the kit Select)", (it) => {
  it.effect("keyboard: ArrowDown opens on the selected option, arrows move, Enter picks, Escape closes", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Form, {})
      yield* play.expect(trigger).toHaveText(/Someone @mentions it/)
      yield* play.expect(trigger).toHaveAttribute("aria-haspopup", "listbox")
      yield* play.expect(HtmlLocator.role("listbox")).toBeAbsent()

      // (Enter and Space reach the kit as the button's native click, which a Play's keydown doesn't make.)
      yield* play.keydown(trigger, "ArrowDown")
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "true")
      yield* play.expect(option(/^Someone/)).toHaveAttribute("aria-selected", "true")
      yield* play.expect(option(/^Someone/)).toHaveAttribute("data-highlighted", "")

      yield* play.keydown(option(/^Someone/), "ArrowDown")
      yield* play.expect(option(/^@mentioned/)).toHaveAttribute("data-highlighted", "")
      yield* play.keydown(option(/^@mentioned/), "Enter")
      yield* play.expect(HtmlLocator.label("value")).toHaveText("mention-or-reply")
      yield* play.expect(trigger).toHaveText(/@mentioned, or a reply to it/)
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false")

      // Escape closes without changing the value.
      yield* play.keydown(trigger, "ArrowDown")
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "true")
      yield* play.keydown(option(/^@mentioned/), "Escape")
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false")
      yield* play.expect(HtmlLocator.label("value")).toHaveText("mention-or-reply")
    }),
  )

  it.effect("a click on an option picks it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Form, {})
      yield* play.click(trigger)
      yield* play.click(option("Never"))
      yield* play.expect(HtmlLocator.label("value")).toHaveText("never")
    }),
  )

  it.effect("Checkbox: a click ticks it, another unticks it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Form, {})
      const box = HtmlLocator.role("checkbox", { name: "Also send to room" })
      yield* play.expect(box).toHaveAttribute("aria-checked", "false")
      yield* play.click(box)
      yield* play.expect(box).toHaveAttribute("aria-checked", "true")
      yield* play.click(box)
      yield* play.expect(box).toHaveAttribute("aria-checked", "false")
    }),
  )
})
