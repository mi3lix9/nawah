import { Button } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"

type H = Html.H<Message>

const field =
  "h-11 w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

const Field = (
  h: H,
  o: {
    label: string
    name: "email" | "password" | "handle" | "displayName"
    type: string
    value: string
    autocomplete: string
  },
) =>
  h.label.class("flex flex-col gap-1 text-sm font-medium").children(
    o.label,
    h.input
      .attrs({ type: o.type, name: o.name, autocomplete: o.autocomplete, required: "" })
      .class(field)
      .value(o.value)
      .on("input", ({ value }) => Message.ChangedAuthField({ field: o.name, value })),
  )

export const AuthView = (h: H, model: Model) => {
  const a = model.auth
  const up = a.mode === "sign-up"
  return h.main.class("flex min-h-full items-center justify-center bg-[var(--surface)] p-4").children(
    h.form
      .attr("aria-label", up ? "Sign up" : "Sign in")
      .class(
        "flex w-full max-w-sm flex-col gap-4 rounded-3xl border border-[var(--rule)] bg-[var(--bg)] p-6 shadow-[var(--shadow)]",
      )
      .on("submit", Message.SubmittedAuth(), { preventDefault: true })
      .children(
        h.div.children(
          h.img.attrs({ src: "/favicon.svg", alt: "", width: "44", height: "44" }).class("h-11 w-11"),
          h.h1.class("mt-2 text-2xl font-bold").children(up ? "Make your Nawah account" : "Sign in to Nawah"),
          h.p.class("text-sm text-[var(--muted)]").children("Chats, Groups and Bots that run on your own computer."),
        ),
        Field(h, { label: "Email", name: "email", type: "email", value: a.email, autocomplete: "email" }),
        Field(h, {
          label: "Password",
          name: "password",
          type: "password",
          value: a.password,
          autocomplete: up ? "new-password" : "current-password",
        }),
        up
          ? Field(h, { label: "Handle", name: "handle", type: "text", value: a.handle, autocomplete: "username" })
          : null,
        up
          ? Field(h, {
              label: "Display name",
              name: "displayName",
              type: "text",
              value: a.displayName,
              autocomplete: "name",
            })
          : null,
        a.error
          ? h.p
              .attr("role", "alert")
              .class("rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]")
              .children(a.error)
          : null,
        Button(h, "primary")
          .attr("type", "submit")
          .class("h-11")
          .disabled(a.busy)
          .children(a.busy ? "One moment…" : up ? "Sign up" : "Sign in"),
        h.p.class("text-center text-sm text-[var(--muted)]").children(
          up ? "Have an account? " : "New here? ",
          h.button
            .attr("type", "button")
            .class("font-semibold text-[var(--accent)]")
            .on("click", Message.ToggledAuthMode())
            .children(up ? "Sign in" : "Sign up"),
        ),
      ),
  )
}
