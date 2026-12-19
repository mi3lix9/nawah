// Contacts, Privacy and Security, Blocked people, and their dialogs (SPEC permissions §B, Telegram's screens).
// The settings list's rows and cards come from ../settings/list.ts; nothing here is per platform.
import {
  exceptionLists,
  isContact,
  pickerPeople,
  PRIVACY_BASE_ORDER,
  PRIVACY_ORDER,
  personById,
  privacyRule,
  privacySummary,
  shownName,
  statusWords,
  presenceOf,
} from "@nawah/client"
import type { PersonWithStatus, PrivacyKey } from "@nawah/contracts"
import { Button, Icon, type IconName } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model, Sheet } from "../../app/model.ts"
import { settingsHref } from "../../app/route.ts"
import { t } from "../../i18n.ts"
import { PersonAvatar } from "../group/photo.ts"
import { SettingsGroup, SettingsRow } from "../settings/list.ts"

type H = Html.H<Message>

/** Each key's tile on Privacy and Security. */
export const PRIVACY_TILES: Record<PrivacyKey, readonly [IconName, string]> = {
  lastSeen: ["clock", "#22c55e"],
  photo: ["image", "#3b82f6"],
  messages: ["chat", "#8b5cf6"],
  groupAdds: ["users", "#f97316"],
  search: ["search", "#14b8a6"],
  forwards: ["forward", "#0ea5e9"],
}

const muted = (h: H, text: string) =>
  h.span.attr("dir", "auto").class("max-w-[45%] shrink-0 truncate text-sm text-[var(--muted)]").children(text)

/** shadcn's Switch: the track and thumb, inside a row that is the control. */
export const SwitchTrack = (h: H, on: boolean) =>
  h.span
    .attr("aria-hidden", "true")
    .class(
      "relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150",
      on ? "bg-[var(--accent)]" : "bg-[var(--rule-strong)]",
    )
    .children(
      h.span.class(
        "absolute start-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-150",
        on && "translate-x-4 rtl:-translate-x-4",
      ),
    )

const radio = (h: H, on: boolean) =>
  h.span
    .attr("aria-hidden", "true")
    .class(
      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors",
      on ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "border border-[var(--rule-strong)]",
    )
    .children(on ? Icon(h, "check", 13) : null)

/** A person: avatar, the name I see, a line under it. The avatar and name open their profile; `trailing` sits beside
 *  that button, never inside it. */
const personRow = (
  h: H,
  model: Model,
  p: PersonWithStatus,
  o: { readonly key?: string; readonly sub?: string; readonly trailing?: View.Input<Message> },
) =>
  h.li
    .key(o.key ?? p.person.id)
    .class("flex items-center gap-1 border-b border-[var(--rule)] pe-2 last:border-b-0")
    .children(
      h.button
        .attrs({ type: "button", "aria-label": shownName(p.person) })
        .class(
          "flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 ps-3.5 text-start text-sm transition-colors hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none",
        )
        .on("click", Message.ClickedProfile({ memberId: p.person.id }))
        .children(
          PersonAvatar(h, model, p.person, { size: 36, dot: presenceOf(model.store, p) }),
          h.span
            .class("min-w-0 flex-1")
            .children(
              h.span.attr("dir", "auto").class("block truncate font-medium").children(shownName(p.person)),
              h.span
                .class("block truncate text-xs text-[var(--muted)]")
                .children(o.sub ?? statusWords(model.store, p, Date.now())),
            ),
        ),
      o.trailing ?? null,
    )

const iconAction = (h: H, icon: IconName, label: string, on: Message, danger = false) =>
  h.button
    .attrs({ type: "button", "aria-label": label, title: label })
    .class(
      "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)]",
      danger ? "hover:text-[var(--danger)]" : "hover:text-[var(--ink)]",
    )
    .on("click", on)
    .children(Icon(h, icon, 16))

// ---- Privacy and Security ----------------------------------------------------------------------------

/** The top of Privacy and Security: the six rules, Read receipts, Blocked people. Password and sessions follow. */
export const PrivacySections = (h: H, model: Model) => {
  const privacy = model.store.privacy
  return [
    SettingsGroup(
      h,
      { title: t("privacy.section"), key: "privacy" },
      ...PRIVACY_ORDER.map((key) => {
        const [icon, color] = PRIVACY_TILES[key]
        return SettingsRow(h, {
          key,
          icon,
          tile: color,
          label: t(`privacy.key.${key}`),
          trailing: muted(h, privacySummary(privacy[key])),
          href: settingsHref(`privacy-${key}`),
          chevron: "always",
        })
      }),
    ),
    SettingsGroup(
      h,
      { key: "receipts", hint: t("privacy.readReceiptsHint") },
      h.li.key("receipts").children(
        h.button
          .attrs({
            type: "button",
            role: "switch",
            "aria-checked": privacy.readReceipts ? "true" : "false",
            "aria-label": t("privacy.readReceipts"),
          })
          .class(
            "flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-start text-sm transition-colors hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none",
          )
          .on("click", Message.ToggledReadReceipts())
          .children(
            h.span
              .attr("aria-hidden", "true")
              .class("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white")
              .style({ background: "#16a34a" })
              .children(Icon(h, "checkCheck", 16)),
            h.span.class("min-w-0 flex-1 truncate font-medium").children(t("privacy.readReceipts")),
            SwitchTrack(h, privacy.readReceipts),
          ),
      ),
    ),
    SettingsGroup(
      h,
      { key: "blocked" },
      SettingsRow(h, {
        key: "blocked",
        icon: "ban",
        tile: "#ef4444",
        label: t("blocked.title"),
        trailing: model.store.blocked.length > 0 ? muted(h, model.store.blocked.length.toLocaleString()) : null,
        href: settingsHref("blocked"),
        chevron: "always",
      }),
    ),
  ]
}

/** One rule: Everybody / My contacts / Nobody, then the exception lists that base shows. */
export const PrivacyKeyPage = (h: H, model: Model, key: PrivacyKey) => {
  const rule = privacyRule(model.store, key)
  const shows = exceptionLists(rule.base)
  const list = (which: "allow" | "deny") => {
    const ids = rule[which]
    return SettingsGroup(
      h,
      { key: which, title: t(which === "allow" ? "privacy.alwaysAllow" : "privacy.neverAllow") },
      ...ids.map((id) => {
        const p = personById(model.store, id)
        const label = p ? shownName(p.person) : id
        return p
          ? personRow(h, model, p, {
              key: id,
              sub: `@${p.person.handle}`,
              trailing: iconAction(
                h,
                "close",
                t("privacy.removeName", { name: label }),
                Message.ClickedRemoveException({ key, list: which, personId: id }),
                true,
              ),
            })
          : SettingsRow(h, {
              key: id,
              icon: "user",
              label,
              trailing: iconAction(
                h,
                "close",
                t("privacy.removeName", { name: label }),
                Message.ClickedRemoveException({ key, list: which, personId: id }),
                true,
              ),
            })
      }),
      SettingsRow(h, {
        key: "add",
        icon: "userPlus",
        tone: "accent",
        label: t("privacy.addPeople"),
        onClick: Message.ClickedPickPeople({ target: which, key }),
      }),
    )
  }
  return [
    SettingsGroup(
      h,
      { key: "base", title: t(`privacy.question.${key}`), hint: t(`privacy.hint.${key}`) },
      h.li.key("radios").children(
        h.div
          .attrs({ role: "radiogroup", "aria-label": t(`privacy.question.${key}`) })
          .class("divide-y divide-[var(--rule)]")
          .children(
            PRIVACY_BASE_ORDER.map((base) =>
              h.button
                .key(base)
                .attrs({ type: "button", role: "radio", "aria-checked": rule.base === base ? "true" : "false" })
                .class(
                  "flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-start text-sm font-medium transition-colors hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)] focus-visible:outline-none",
                )
                .on("click", Message.PickedPrivacyBase({ key, base }))
                .children(
                  h.span.class("min-w-0 flex-1").children(t(`privacy.base.${base}`)),
                  radio(h, rule.base === base),
                ),
            ),
          ),
      ),
    ),
    h.div
      .key(`exceptions-${rule.base}`)
      .class("flex flex-col gap-6 motion-safe:animate-[fade-in_150ms_ease-out]")
      .children(
        shows.deny ? list("deny") : null,
        shows.allow ? list("allow") : null,
        h.p.class("-mt-4 px-1 text-xs leading-relaxed text-[var(--muted)]").children(t("privacy.exceptionsHint")),
      ),
  ]
}

export const BlockedPage = (h: H, model: Model) =>
  SettingsGroup(
    h,
    { label: t("blocked.title"), hint: t("blocked.hint") },
    SettingsRow(h, {
      key: "add",
      icon: "ban",
      tone: "danger",
      label: t("blocked.add"),
      onClick: Message.ClickedPickPeople({ target: "block", key: null }),
    }),
    model.store.blocked.length === 0
      ? h.li
          .key("none")
          .attr("role", "status")
          .class("px-3.5 py-6 text-center text-sm text-[var(--muted)]")
          .children(t("blocked.none"))
      : model.store.blocked.map((p) =>
          personRow(h, model, p, {
            sub: `@${p.person.handle}`,
            trailing: Button(h, "secondary")
              .class("h-8 px-3")
              .attr("aria-label", `${t("blocked.unblock")} ${shownName(p.person)}`)
              .on("click", Message.ClickedBlock({ personId: p.person.id, block: false }))
              .children(t("blocked.unblock")),
          }),
        ),
  )

// ---- Contacts ----------------------------------------------------------------------------------------

const searchBox = (h: H, o: { label: string; value: string; on: (value: string) => Message; autofocus?: boolean }) =>
  h.label
    .class(
      "flex h-10 items-center gap-2 rounded-full border border-[var(--rule)] bg-[var(--surface-2)] px-3.5 text-[var(--muted)] focus-within:border-[var(--accent)]",
    )
    .children(
      Icon(h, "search", 16),
      h.input
        .attrs({
          type: "search",
          "aria-label": o.label,
          placeholder: o.label,
          dir: "auto",
          autofocus: o.autofocus ? "" : undefined,
        })
        .class(
          "min-w-0 flex-1 bg-transparent text-[15px] text-[var(--ink)] outline-none placeholder:text-[var(--muted)]",
        )
        .value(o.value)
        .on("input", ({ value }) => o.on(value)),
    )

export const ContactsPage = (h: H, model: Model) => {
  const q = model.ui.contactsQuery.trim().toLowerCase().replace(/^@/, "")
  const all = model.store.contacts
  const shown = all.filter(
    (p) =>
      q === "" ||
      shownName(p.person).toLowerCase().includes(q) ||
      p.person.displayName.toLowerCase().includes(q) ||
      p.person.handle.toLowerCase().includes(q),
  )
  return [
    searchBox(h, {
      label: t("contacts.search"),
      value: model.ui.contactsQuery,
      on: (value) => Message.ChangedContactsQuery({ value }),
    }),
    SettingsGroup(
      h,
      { label: t("contacts.title"), title: all.length > 0 ? t("contacts.count", { count: all.length }) : undefined },
      SettingsRow(h, {
        key: "add",
        icon: "userPlus",
        tone: "accent",
        label: t("contacts.addPerson"),
        onClick: Message.ClickedPickPeople({ target: "contact", key: null }),
      }),
      shown.length === 0
        ? h.li
            .key("none")
            .attr("role", "status")
            .class("px-3.5 py-8 text-center")
            .children(
              h.p.class("text-sm font-medium").children(t(all.length === 0 ? "contacts.none" : "contacts.noMatch")),
              all.length === 0 ? h.p.class("mt-1 text-xs text-[var(--muted)]").children(t("contacts.noneHint")) : null,
            )
        : shown.map((p) =>
            personRow(h, model, p, {
              trailing: h.span
                .class("flex shrink-0 gap-0.5")
                .children(
                  iconAction(
                    h,
                    "edit",
                    t("contacts.rename", { name: shownName(p.person) }),
                    Message.ClickedEditContact({ personId: p.person.id }),
                  ),
                  iconAction(
                    h,
                    "trash",
                    `${t("contacts.remove")}: ${shownName(p.person)}`,
                    Message.ClickedRemoveContact({ personId: p.person.id }),
                    true,
                  ),
                ),
            }),
          ),
    ),
  ]
}

// ---- dialogs -----------------------------------------------------------------------------------------

type EditContactSheet = Extract<Sheet, { _tag: "EditContact" }>
type PickSheet = Extract<Sheet, { _tag: "PickPeople" }>

export const editContactTitle = (s: EditContactSheet) => t(s.adding ? "contacts.add" : "contacts.edit")

export const EditContactDialog = (h: H, model: Model, s: EditContactSheet) => {
  const p = personById(model.store, s.personId)
  return h.form
    .class("flex flex-col gap-4 p-5")
    .on("submit", Message.SubmittedContact(), { preventDefault: true })
    .children(
      p
        ? h.div
            .class("flex items-center gap-3")
            .children(
              PersonAvatar(h, model, p.person, { size: 44 }),
              h.div
                .class("min-w-0")
                .children(
                  h.p.attr("dir", "auto").class("truncate text-[15px] font-medium").children(p.person.displayName),
                  h.p.attr("dir", "ltr").class("truncate text-xs text-[var(--muted)]").children(`@${p.person.handle}`),
                ),
            )
        : null,
      h.label.class("flex flex-col gap-1.5 text-sm font-medium").children(
        t("contacts.name"),
        h.input
          .attrs({ maxlength: "60", dir: "auto", placeholder: p?.person.displayName ?? "", autofocus: "" })
          .class(
            "h-10 rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] font-normal shadow-xs outline-none focus:border-[var(--accent)] focus:ring-[3px] focus:ring-[color-mix(in_srgb,var(--accent)_20%,transparent)]",
          )
          .value(s.name)
          .on("input", ({ value }) => Message.ChangedContactName({ value })),
        h.span.class("text-xs font-normal text-[var(--muted)]").children(t("contacts.nameHint")),
      ),
      h.div.class("flex items-center justify-end gap-2").children(
        s.adding
          ? null
          : Button(h, "ghost")
              .attr("type", "button")
              .class("me-auto text-[var(--danger)]! hover:text-[var(--danger)]!")
              .on("click", Message.ClickedRemoveContact({ personId: s.personId }))
              .children(t("contacts.remove")),
        Button(h, "ghost").attr("type", "button").on("click", Message.ClosedSheet()).children(t("common.cancel")),
        Button(h, "primary")
          .attr("type", "submit")
          .children(t(s.adding ? "contacts.add" : "common.save")),
      ),
    )
}

export const confirmBody = (h: H, body: string, confirm: string, on: Message) =>
  h.div
    .class("flex flex-col gap-4 p-5")
    .children(
      h.p.class("text-sm text-[var(--ink-2)]").children(body),
      h.div
        .class("flex justify-end gap-2")
        .children(
          Button(h, "ghost").on("click", Message.ClosedSheet()).children(t("common.cancel")),
          Button(h, "danger").on("click", on).children(confirm),
        ),
    )

export const pickerTitle = (s: PickSheet) =>
  s.target === "allow"
    ? t("privacy.alwaysAllow")
    : s.target === "deny"
      ? t("privacy.neverAllow")
      : s.target === "block"
        ? t("blocked.add")
        : t("contacts.addPerson")

/** Who a picker leaves out: people already in the list it adds to. */
const alreadyIn = (model: Model, s: PickSheet): ReadonlySet<string> => {
  if (s.target === "block") return new Set(model.store.blocked.map((p) => p.person.id))
  if (s.target === "contact") return new Set(model.store.contacts.map((p) => p.person.id))
  return new Set(s.key ? privacyRule(model.store, s.key)[s.target] : [])
}

/** A person picker: search, my Contacts then other people, ticks, and one button that adds them all. */
export const PeoplePicker = (h: H, model: Model, s: PickSheet) => {
  const skip = alreadyIn(model, s)
  const people = pickerPeople(model.store, s.query, s.found).filter(
    (p) => !skip.has(p.person.id) && !(s.target === "contact" && p.person.contact),
  )
  const contacts = people.filter((p) => isContact(model.store, p.person.id))
  const others = people.filter((p) => !isContact(model.store, p.person.id))
  const group = (title: string, list: ReadonlyArray<PersonWithStatus>) =>
    list.length === 0
      ? null
      : h.li.key(title).children(
          h.p.class("px-2 pt-2 pb-1 text-xs font-medium text-[var(--muted)]").children(title),
          h.ul.children(
            list.map((p) => {
              const on = s.picked.includes(p.person.id)
              return h.li.key(p.person.id).children(
                h.button
                  .attrs({ type: "button", role: "checkbox", "aria-checked": on ? "true" : "false" })
                  .class(
                    "flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-[var(--hover)]",
                  )
                  .on("click", Message.ToggledPickedPerson({ personId: p.person.id }))
                  .children(
                    PersonAvatar(h, model, p.person, { size: 36 }),
                    h.span
                      .class("min-w-0 flex-1")
                      .children(
                        h.span.attr("dir", "auto").class("block truncate text-[15px]").children(shownName(p.person)),
                        h.span
                          .attr("dir", "ltr")
                          .class("block truncate text-start text-xs text-[var(--muted)]")
                          .children(`@${p.person.handle}`),
                      ),
                    h.span
                      .attr("aria-hidden", "true")
                      .class(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
                        on
                          ? s.target === "block"
                            ? "bg-[var(--danger)] text-white"
                            : "bg-[var(--accent)] text-[var(--accent-ink)]"
                          : "border border-[var(--rule-strong)]",
                      )
                      .children(on ? Icon(h, "check", 13) : null),
                  ),
              )
            }),
          ),
        )
  const count = s.picked.length
  return h.div.class("flex min-h-0 flex-col gap-3 p-5 pt-2").children(
    searchBox(h, {
      label: t("picker.search"),
      value: s.query,
      on: (value) => Message.ChangedPickerQuery({ value }),
      autofocus: true,
    }),
    people.length === 0
      ? h.p.attr("role", "status").class("py-8 text-center text-sm text-[var(--muted)]").children(t("picker.none"))
      : h.ul
          .attrs({ "aria-label": pickerTitle(s), "data-people-picker": "" })
          .class("-mx-2 max-h-[min(50vh,420px)] overflow-y-auto")
          .children(group(t("picker.contacts"), contacts), group(t("picker.others"), others)),
    s.query.trim().length < 2
      ? h.p.class("text-center text-xs text-[var(--muted)]").children(t("picker.typeMore"))
      : null,
    Button(h, s.target === "block" ? "danger" : "primary")
      .disabled(count === 0)
      .on("click", Message.SubmittedPicker())
      .children(
        count === 0
          ? t(s.target === "block" ? "blocked.block" : "privacy.addPeople")
          : t(s.target === "block" ? "picker.block" : "picker.add", { count }),
      ),
  )
}
