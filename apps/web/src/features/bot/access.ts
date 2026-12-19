// Bot access and Bots on people's computers (SPEC permissions §C, §D): the Recipe, Access and Activity tabs of Bot
// settings, the New Bot template picker, request rows and the "Run on my computer" card.
import {
  BOT_TEMPLATES,
  type Bot,
  type BotTemplate,
  type BotRequest,
  type Cap,
  type GrantLevel,
  type GroupId,
  type PersonId,
  type LevelCaps,
  MAX_INSTRUCTIONS,
  MAX_SOUL,
  type Message as ChatMessage,
  type RuntimeMode,
  TOOL_GROUPS,
  type ToolGroup,
} from "@nawah/contracts"
import {
  activityMinutes,
  activityState,
  botActivityOf,
  botGrantsOf,
  botOwnerId,
  dayLabel,
  directory,
  GRANT_LEVELS,
  mayRunOnMyComputer,
  modelKey,
  myRunnerOf,
  openBotRequests,
  recipeCapableConnectors,
  requestNoticeState,
  sameId,
  t3ThreadUrl,
  timeLabel,
  whoOf,
} from "@nawah/client"
import { Button, Icon, type IconName, Select } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type BotTab, type Model, type Sheet } from "../../app/model.ts"
import { RUNTIME_MODES } from "../../app/select.ts"
import { iso, t } from "../../i18n.ts"
import { BotAvatar, GroupAvatar, PersonAvatar } from "../group/photo.ts"
import { selectState } from "./view.ts"

type H = Html.H<Message>
type Settings = Extract<Sheet, { _tag: "BotSettings" }>

const fieldClass =
  "w-full rounded-md border border-[var(--rule)] bg-transparent px-3 text-sm font-normal shadow-xs outline-none transition-[border-color,box-shadow] focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)]"

const sectionTitle = (h: H, title: string, hint?: string) =>
  h.div
    .class("flex flex-col gap-0.5")
    .children(
      h.h3.class("text-sm font-semibold").children(title),
      hint ? h.p.class("text-xs text-[var(--muted)]").children(hint) : null,
    )

/** A segmented choice (shadcn's ToggleGroup): one row of options, the picked one raised. */
export const Segmented = (
  h: H,
  o: {
    readonly label: string
    readonly value: string
    readonly options: ReadonlyArray<{ readonly value: string; readonly label: string; readonly icon?: IconName }>
    readonly pick: (value: string) => Message
  },
) =>
  h.div.class("flex flex-col gap-1.5 text-sm font-medium").children(
    h.span.children(o.label),
    h.div
      .attrs({ role: "radiogroup", "aria-label": o.label })
      .class("flex gap-1 rounded-lg bg-[var(--surface-2)] p-1")
      .children(
        o.options.map((x) =>
          h.button
            .key(x.value)
            .attrs({ type: "button", role: "radio", "aria-checked": o.value === x.value ? "true" : "false" })
            .class(
              "flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] transition-colors",
              o.value === x.value
                ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-sm"
                : "font-normal text-[var(--ink-2)] hover:bg-[var(--hover)]",
            )
            .on("click", o.pick(x.value))
            .children(x.icon ? Icon(h, x.icon, 14) : null, h.span.class("truncate").children(x.label)),
        ),
      ),
  )

/** A drawn switch (shadcn's) with its label and an optional hint. */
const Switch = (
  h: H,
  o: { readonly label: string; readonly hint?: string; readonly on: boolean; readonly msg: Message },
) =>
  h.button
    .attrs({ type: "button", role: "switch", "aria-checked": o.on ? "true" : "false" })
    .class("flex w-full items-center justify-between gap-3 rounded-lg text-start")
    .on("click", o.msg)
    .children(
      h.span
        .class("flex min-w-0 flex-col")
        .children(
          h.span.class("text-sm font-medium").children(o.label),
          o.hint ? h.span.class("text-xs text-[var(--muted)]").children(o.hint) : null,
        ),
      h.span
        .attr("aria-hidden", "true")
        .class(
          "relative h-5 w-9 shrink-0 rounded-full transition-colors",
          o.on ? "bg-[var(--accent)]" : "bg-[var(--rule-strong)]",
        )
        .children(
          h.span.class(
            "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[inset-inline-start]",
            o.on ? "start-[18px]" : "start-0.5",
          ),
        ),
    )

// ---- Tabs ------------------------------------------------------------------------------------------

const TABS: ReadonlyArray<readonly [BotTab, IconName]> = [
  ["general", "gear"],
  ["recipe", "file"],
  ["access", "users"],
  ["activity", "clock"],
]

/** Bot settings' tabs: General · Recipe · Access · Activity. The Access tab counts open requests. */
export const BotTabs = (h: H, model: Model, s: Settings) => {
  const active = s.tab ?? "general"
  const waiting = openBotRequests(model.store).filter((r) => r.botId === s.botId).length
  return h.div
    .attrs({ role: "tablist", "aria-label": t("title.botSettings") })
    .class(
      "flex shrink-0 gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--rule)] px-3 [scrollbar-width:none] max-sm:gap-0 max-sm:px-1 [&::-webkit-scrollbar]:hidden",
    )
    .children(
      TABS.map(([tab, icon]) =>
        h.button
          .key(tab)
          .attrs({ type: "button", role: "tab", "aria-selected": active === tab ? "true" : "false" })
          .class(
            "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2.5 text-sm transition-colors max-sm:flex-1 max-sm:justify-center max-sm:px-1 max-sm:[&>svg]:hidden",
            active === tab
              ? "border-[var(--accent)] font-semibold text-[var(--ink)]"
              : "border-transparent text-[var(--ink-2)] hover:text-[var(--ink)]",
          )
          .on("click", Message.ChangedBotTab({ tab }))
          .children(
            Icon(h, icon, 15),
            t(`botTab.${tab}`),
            tab === "access" && waiting > 0
              ? h.span
                  .class(
                    "min-w-[18px] rounded-full bg-[var(--warn)] px-1.5 text-center text-[11px] leading-[18px] font-semibold text-[var(--warn-ink)]",
                  )
                  .children(String(waiting))
              : null,
          ),
      ),
    )
}

// ---- Recipe ----------------------------------------------------------------------------------------

/** Soul and Instructions as two Markdown editors, with their limits. Used by New Bot and the Recipe tab. */
export const RecipeFields = (
  h: H,
  o: {
    readonly soul: string
    readonly instructions: string
    readonly change: (field: "soul" | "instructions", value: string) => Message
    readonly rows?: number
  },
) =>
  h.div.class("flex flex-col gap-4").children(
    (
      [
        ["soul", o.soul, MAX_SOUL, 4],
        ["instructions", o.instructions, MAX_INSTRUCTIONS, 7],
      ] as const
    ).map(([field, value, max, rows]) =>
      h.label
        .key(field)
        .class("flex flex-col gap-1.5")
        .children(
          h.span
            .class("flex items-baseline justify-between gap-2")
            .children(
              h.span.class("text-sm font-medium").children(t(`recipe.${field}`)),
              h.span
                .class("text-[11px] tabular-nums", value.length > max ? "text-[var(--danger)]" : "text-[var(--muted)]")
                .children(t("recipe.chars", { count: value.length.toLocaleString(), max: max.toLocaleString() })),
            ),
          h.textarea
            .attrs({
              "aria-label": t(`recipe.${field}`),
              rows: String(o.rows ?? rows),
              dir: "auto",
              spellcheck: "true",
              maxlength: String(max),
            })
            .class(fieldClass, "min-h-20 resize-y py-2 font-mono text-[13px] leading-relaxed")
            .value(value)
            .on("input", ({ value }) => o.change(field, value)),
          h.span.class("text-xs text-[var(--muted)]").children(t(`recipe.${field}Hint`)),
        ),
    ),
  )

export const RecipeTab = (h: H, model: Model, s: Settings, bot: Bot) => {
  const soul = s.soul ?? bot.soul
  const instructions = s.instructions ?? bot.instructions
  const changed = soul !== bot.soul || instructions !== bot.instructions
  return h.form
    .attr("aria-label", t("botTab.recipe"))
    .class("flex flex-col")
    .on("submit", Message.SubmittedRecipe(), { preventDefault: true })
    .children(
      h.div
        .class("flex flex-col gap-4 p-5")
        .children(
          h.p
            .class(
              "inline-flex w-fit items-center gap-1.5 rounded-md bg-[var(--surface-2)] px-2 py-1 text-xs text-[var(--ink-2)]",
            )
            .children(
              Icon(h, "file", 13),
              bot.recipeVersion > 0 ? t("recipe.version", { version: bot.recipeVersion }) : t("recipe.none"),
            ),
          RecipeFields(h, { soul, instructions, change: (field, value) => Message.ChangedRecipe({ field, value }) }),
        ),
      Footer(
        h,
        Button(h, "primary")
          .attr("type", "submit")
          .disabled(!changed || model.ui.busy.includes(Busy.saveRecipe))
          .children(t("common.save")),
      ),
    )
}

const Footer = (h: H, ...actions: ReadonlyArray<View.Input<Message>>) =>
  h.footer
    .class(
      "sticky bottom-0 z-10 flex justify-end gap-2 border-t border-[var(--rule)] bg-[var(--bg)] px-5 py-3 max-md:pb-[max(12px,env(safe-area-inset-bottom))]",
    )
    .children(Button(h, "secondary").on("click", Message.ClosedSheet()).children(t("common.close")), ...actions)

// ---- New Bot: templates ----------------------------------------------------------------------------

const TEMPLATE_ICONS: Record<string, IconName> = {
  assistant: "chat",
  coder: "terminal",
  reviewer: "shieldCheck",
  writer: "edit",
  blank: "plus",
}

/** The first step of New Bot: five starting points as cards. */
export const TemplatePicker = (h: H) =>
  h.div
    .attr("role", "tabpanel")
    .class("flex flex-col gap-3")
    .children(
      sectionTitle(h, t("template.pick"), t("template.pickHint")),
      h.ul.class("grid grid-cols-1 gap-2 sm:grid-cols-2").children(
        BOT_TEMPLATES.map((tpl) =>
          h.li
            .key(tpl.id)
            .class(tpl.id === "blank" && "sm:col-span-2")
            .children(
              h.button
                .attrs({ type: "button", "data-template": tpl.id })
                .class(
                  "flex w-full items-start gap-3 rounded-xl border border-[var(--rule)] bg-[var(--surface)] p-3 text-start transition hover:border-[var(--accent)] hover:bg-[var(--hover)] active:scale-[0.99]",
                )
                .on("click", Message.PickedBotTemplate({ template: tpl.id }))
                .children(
                  h.span
                    .class(
                      "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]",
                    )
                    .children(Icon(h, TEMPLATE_ICONS[tpl.id] ?? "bot", 18)),
                  h.span
                    .class("flex min-w-0 flex-col")
                    .children(
                      h.span.class("text-sm font-semibold").children(t(`template.${tpl.id}`)),
                      h.span.class("text-xs text-[var(--muted)]").children(t(`template.${tpl.id}.hint`)),
                    ),
                ),
            ),
        ),
      ),
    )

/** Above the New Bot form: which template it started from, and Change. */
export const TemplateChip = (h: H, template: BotTemplate["id"]) =>
  h.div.class("flex items-center gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm").children(
    h.span.class("text-[var(--accent)]").children(Icon(h, TEMPLATE_ICONS[template] ?? "bot", 16)),
    h.span.class("min-w-0 flex-1 truncate font-medium").children(t(`template.${template}`)),
    Button(h, "ghost")
      .class("h-7 px-2 text-xs")
      .on("click", Message.PickedBotTemplate({ template: "" }))
      .children(t("template.change")),
  )

// ---- Access ----------------------------------------------------------------------------------------

const LEVEL_ICONS: Record<GrantLevel, IconName> = { trusted: "shieldCheck", user: "user", blocked: "shieldOff" }
const TOOL_ICONS: Record<ToolGroup, IconName> = {
  read: "search",
  send: "send",
  threads: "thread",
  content: "file",
  admin: "gear",
}
const RUNS_ON: ReadonlyArray<readonly [Bot["runsOn"], IconName]> = [
  ["owner", "laptop"],
  ["user-then-owner", "users"],
  ["user", "user"],
]

const access =
  (botId: string, field: "useAccess" | "guestAccess" | "chatAccess" | "runsOn" | "paused" | "levelCaps") =>
  (value: string) =>
    Message.ChangedBotAccess({ botId, field, value })

export const AccessTab = (h: H, model: Model, s: Settings, bot: Bot) => {
  const requests = openBotRequests(model.store).filter((r) => r.botId === bot.id)
  return h.div.class("flex flex-col").children(
    h.div.class("flex flex-col gap-6 p-5").children(
      requests.length > 0
        ? h.section
            .attr("aria-label", t("access.requests"))
            .class("flex flex-col gap-2")
            .children(
              sectionTitle(h, t("access.requests")),
              h.ul
                .class("flex flex-col gap-2")
                .children(requests.map((r) => h.li.key(r.id).children(RequestCard(h, model, r, bot)))),
            )
        : null,
      h.section
        .attr("aria-label", t("access.who"))
        .class("flex flex-col gap-4")
        .children(
          sectionTitle(h, t("access.who")),
          Segmented(h, {
            label: t("access.use"),
            value: bot.useAccess,
            options: (["owner", "granted", "members"] as const).map((v) => ({ value: v, label: t(`access.use.${v}`) })),
            pick: access(bot.id, "useAccess"),
          }),
          Select(h, {
            key: "bot.guestAccess",
            label: t("access.guest"),
            value: bot.guestAccess,
            options: [
              { value: "off", label: t("bot.guestOff") },
              { value: "contacts", label: t("access.guest.contacts") },
              { value: "groups", label: t("bot.guestGroups") },
              { value: "everyone", label: t("bot.guestEveryone") },
            ],
            ...selectState(model, "bot.guestAccess"),
            onPick: access(bot.id, "guestAccess"),
          }),
          Segmented(h, {
            label: t("access.chat"),
            value: bot.chatAccess,
            options: (["owner", "granted", "everyone"] as const).map((v) => ({
              value: v,
              label: t(`access.chat.${v}`),
            })),
            pick: access(bot.id, "chatAccess"),
          }),
        ),
      Grants(h, model, s, bot),
      h.section
        .attr("aria-label", t("access.caps"))
        .class("flex flex-col gap-3")
        .children(
          sectionTitle(h, t("access.caps"), t("access.capsHint")),
          h.div
            .class("grid gap-3 md:grid-cols-2")
            .children((["trusted", "user"] as const).map((level) => CapCard(h, model, bot, level))),
        ),
      h.div.class("rounded-xl border border-[var(--rule)] p-3").children(
        Switch(h, {
          label: t("access.pause"),
          hint: t("access.pauseHint"),
          on: bot.paused,
          msg: Message.ChangedBotAccess({ botId: bot.id, field: "paused", value: bot.paused ? "false" : "true" }),
        }),
      ),
      h.section
        .attr("aria-label", t("access.where"))
        .class("flex flex-col gap-2")
        .children(
          sectionTitle(h, t("access.where")),
          h.div
            .attrs({ role: "radiogroup", "aria-label": t("access.where") })
            .class("grid gap-2 sm:grid-cols-3")
            .children(
              RUNS_ON.map(([value, icon]) => {
                const on = bot.runsOn === value
                return h.button
                  .key(value)
                  .attrs({ type: "button", role: "radio", "aria-checked": on ? "true" : "false" })
                  .class(
                    "flex flex-col items-start gap-1.5 rounded-xl border p-3 text-start transition",
                    on
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-[3px] ring-[color-mix(in_srgb,var(--accent)_18%,transparent)]"
                      : "border-[var(--rule)] hover:bg-[var(--hover)]",
                  )
                  .on("click", Message.ChangedBotAccess({ botId: bot.id, field: "runsOn", value }))
                  .children(
                    h.span
                      .class("flex w-full items-center justify-between")
                      .children(
                        h.span.class(on ? "text-[var(--accent)]" : "text-[var(--muted)]").children(Icon(h, icon, 18)),
                        on ? h.span.class("text-[var(--accent)]").children(Icon(h, "check", 15)) : null,
                      ),
                    h.span.class("text-sm font-semibold").children(t(`runsOn.${value}`)),
                    h.span.class("text-xs text-[var(--muted)]").children(t(`runsOn.${value}.hint`)),
                  )
              }),
            ),
        ),
    ),
    Footer(h),
  )
}

const Grants = (h: H, model: Model, s: Settings, bot: Bot) => {
  const grants = botGrantsOf(model.store, bot.id)
  const query = (s.grantQuery ?? "").trim().toLowerCase()
  const granted = new Set(grants.map((g) => `${g.subjectKind}:${g.subjectId}`))
  const me = model.store.me?.person.id
  const people =
    query === ""
      ? []
      : (s.grantPeople ?? []).filter((p) => !sameId(p.person.id, me) && !granted.has(`person:${p.person.id}`))
  const groups =
    query === ""
      ? []
      : model.store.home
          .flatMap((r) => (r.type === "group" ? [r.group] : []))
          .filter((g) => g.name.toLowerCase().includes(query) && !granted.has(`group:${g.id}`))
          .slice(0, 5)
  const dir = directory(model.store)
  return h.section
    .attr("aria-label", t("access.people"))
    .class("flex flex-col gap-3")
    .children(
      sectionTitle(h, t("access.people"), t("access.peopleHint")),
      h.div.class("relative").children(
        h.span
          .class("pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--muted)]")
          .children(Icon(h, "search", 15)),
        h.input
          .attrs({ type: "search", "aria-label": t("access.search"), placeholder: t("access.add"), dir: "auto" })
          .class(fieldClass, "h-9 ps-9")
          .value(s.grantQuery ?? "")
          .on("input", ({ value }) => Message.ChangedGrantQuery({ value })),
      ),
      query !== ""
        ? h.ul
            .attrs({ role: "listbox", "aria-label": t("access.search") })
            .class("flex flex-col overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--surface)]")
            .children(
              people.length === 0 && groups.length === 0
                ? h.li.class("px-3 py-2 text-sm text-[var(--muted)]").children(t("access.noMatches"))
                : [
                    ...people.map((p) =>
                      h.li.key(p.person.id).children(
                        h.button
                          .attrs({ type: "button", role: "option", "aria-selected": "false" })
                          .class("flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-[var(--hover)]")
                          .on(
                            "click",
                            Message.PickedGrant({
                              botId: bot.id,
                              subjectKind: "person",
                              subjectId: p.person.id,
                              level: "user",
                            }),
                          )
                          .children(
                            PersonAvatar(h, model, p.person, { size: 28 }),
                            h.span
                              .attr("dir", "auto")
                              .class("min-w-0 flex-1 truncate text-sm")
                              .children(p.person.displayName),
                            h.span
                              .attr("dir", "ltr")
                              .class("text-xs text-[var(--muted)]")
                              .children(`@${p.person.handle}`),
                            h.span.class("text-[var(--muted)]").children(Icon(h, "plus", 15)),
                          ),
                      ),
                    ),
                    ...groups.map((g) =>
                      h.li.key(g.id).children(
                        h.button
                          .attrs({ type: "button", role: "option", "aria-selected": "false" })
                          .class("flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-[var(--hover)]")
                          .on(
                            "click",
                            Message.PickedGrant({
                              botId: bot.id,
                              subjectKind: "group",
                              subjectId: g.id,
                              level: "user",
                            }),
                          )
                          .children(
                            GroupAvatar(h, model, g, 28),
                            h.span.attr("dir", "auto").class("min-w-0 flex-1 truncate text-sm").children(g.name),
                            h.span.class("text-xs text-[var(--muted)]").children(t("title.group")),
                            h.span.class("text-[var(--muted)]").children(Icon(h, "plus", 15)),
                          ),
                      ),
                    ),
                  ],
            )
        : null,
      grants.length === 0
        ? h.p
            .class(
              "rounded-lg border border-dashed border-[var(--rule)] px-3 py-4 text-center text-sm text-[var(--muted)]",
            )
            .children(t("access.noGrants"))
        : h.ul.class("flex flex-col divide-y divide-[var(--rule)] rounded-xl border border-[var(--rule)]").children(
            grants.map((g) => {
              const name = g.subjectName || (g.subjectKind === "person" ? whoOf(dir, g.subjectId).name : g.subjectId)
              const key = `grant.${g.subjectKind}.${g.subjectId}`
              const group =
                g.subjectKind === "group"
                  ? model.store.home.find((r) => r.type === "group" && r.group.id === g.subjectId)
                  : undefined
              return h.li
                .key(key)
                .class("flex items-center gap-3 px-3 py-2")
                .children(
                  g.subjectKind === "group"
                    ? GroupAvatar(
                        h,
                        model,
                        group?.type === "group"
                          ? group.group
                          : { id: g.subjectId as GroupId, name, photoUpdatedAt: null },
                        32,
                      )
                    : PersonAvatar(
                        h,
                        model,
                        {
                          id: g.subjectId as PersonId,
                          displayName: name,
                          avatarColor: whoOf(dir, g.subjectId).color,
                          photoUpdatedAt: whoOf(dir, g.subjectId).photoUpdatedAt,
                        },
                        { size: 32 },
                      ),
                  h.span
                    .class("flex min-w-0 flex-1 flex-col")
                    .children(
                      h.span.attr("dir", "auto").class("truncate text-sm font-medium").children(name),
                      g.subjectKind === "group"
                        ? h.span.class("text-xs text-[var(--muted)]").children(t("title.group"))
                        : null,
                    ),
                  h.div.class("w-32 shrink-0 [&>div>div:first-child]:sr-only").children(
                    Select(h, {
                      key,
                      label: t("access.level", { name }),
                      value: g.level,
                      options: GRANT_LEVELS.map((l) => ({ value: l, label: t(`level.${l}`) })),
                      ...selectState(model, key),
                      onPick: (level) =>
                        Message.PickedGrant({
                          botId: bot.id,
                          subjectKind: g.subjectKind,
                          subjectId: g.subjectId,
                          level: GRANT_LEVELS.find((l) => l === level) ?? "user",
                        }),
                    }),
                  ),
                  h.button
                    .attrs({ type: "button", "aria-label": t("access.removeGrant", { name }) })
                    .class(
                      "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]",
                    )
                    .on(
                      "click",
                      Message.ClickedRemoveGrant({ botId: bot.id, subjectKind: g.subjectKind, subjectId: g.subjectId }),
                    )
                    .children(Icon(h, "close", 15)),
                )
            }),
          ),
    )
}

const withCap = (caps: LevelCaps, level: "trusted" | "user", cap: Partial<Cap>): string =>
  JSON.stringify({ ...caps, [level]: { ...caps[level], ...cap } })

const CapCard = (h: H, model: Model, bot: Bot, level: "trusted" | "user") => {
  const cap = bot.levelCaps[level]
  const set = (c: Partial<Cap>) =>
    Message.ChangedBotAccess({ botId: bot.id, field: "levelCaps", value: withCap(bot.levelCaps, level, c) })
  const key = `cap.${level}.mode`
  return h.div
    .key(level)
    .attr("aria-label", t(`level.${level}`))
    .class("flex flex-col gap-3 rounded-xl border border-[var(--rule)] p-3")
    .children(
      h.p
        .class("flex items-center gap-1.5 text-sm font-semibold")
        .children(h.span.class("text-[var(--accent)]").children(Icon(h, LEVEL_ICONS[level], 15)), t(`level.${level}`)),
      Select(h, {
        key,
        label: t("access.mode"),
        value: cap.runtimeMode ?? "bot",
        options: [
          { value: "bot", label: t("access.botsMode") },
          ...RUNTIME_MODES.map((m) => ({ value: m, label: t(`permissions.${m}`) })),
        ],
        ...selectState(model, key),
        onPick: (v) => set({ runtimeMode: RUNTIME_MODES.find((m) => m === v) ?? null }),
      }),
      h.div.class("flex flex-col gap-1.5").children(
        h.span.class("text-sm font-medium").children(t("access.tools")),
        h.div
          .attrs({ role: "group", "aria-label": t("access.tools") })
          .class("flex flex-wrap gap-1.5")
          .children(
            TOOL_GROUPS.map((tool) => {
              const on = cap.tools.includes(tool)
              return h.button
                .key(tool)
                .attrs({ type: "button", "aria-pressed": on ? "true" : "false" })
                .class(
                  "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors",
                  on
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                    : "border-[var(--rule)] text-[var(--ink-2)] hover:bg-[var(--hover)]",
                )
                .on(
                  "click",
                  set({
                    tools: on
                      ? cap.tools.filter((x) => x !== tool)
                      : TOOL_GROUPS.filter((x) => x === tool || cap.tools.includes(x)),
                  }),
                )
                .children(Icon(h, on ? "check" : TOOL_ICONS[tool], 12), t(`tool.${tool}`))
            }),
          ),
      ),
      h.label.class("flex items-center justify-between gap-3").children(
        h.span.class("text-sm font-medium").children(t("access.turns")),
        h.input
          .attrs({ type: "number", min: "0", max: "10000", step: "1", inputmode: "numeric", dir: "ltr" })
          .class(fieldClass, "h-8 w-20 text-end tabular-nums")
          .value(String(cap.turnsPerHour))
          .on("change", ({ value }) => {
            const n = Math.round(Number(value))
            return Number.isFinite(n) && n >= 0 && n <= 10_000 && n !== cap.turnsPerHour
              ? set({ turnsPerHour: n })
              : Message.Ignored()
          }),
      ),
    )
}

// ---- Requests --------------------------------------------------------------------------------------

/** The owner's answer to a request: who asks, where, and Allow once · Always allow · Decline. */
export const RequestCard = (h: H, model: Model, r: BotRequest, bot: Pick<Bot, "handle"> | null) => {
  const busy = model.ui.busy.includes(Busy.answer(r.id))
  const dir = directory(model.store)
  const who = whoOf(dir, r.personId)
  const name = r.personName || who.name
  return h.div
    .attrs({
      role: "group",
      "aria-label": t("request.asks", { name: iso(name), handle: iso(`@${bot?.handle ?? ""}`) }),
    })
    .class(
      "flex flex-col gap-3 rounded-xl border border-[color-mix(in_srgb,var(--warn)_45%,transparent)] bg-[var(--surface)] p-3 shadow-sm",
    )
    .children(
      h.div
        .class("flex items-center gap-3")
        .children(
          PersonAvatar(
            h,
            model,
            { id: r.personId, displayName: name, avatarColor: who.color, photoUpdatedAt: who.photoUpdatedAt },
            { size: 32 },
          ),
          h.p
            .class("min-w-0 flex-1 text-sm")
            .children(
              h.span
                .class("font-medium")
                .children(t("request.asks", { name: iso(name), handle: iso(`@${bot?.handle ?? ""}`) })),
              h.span
                .class("block text-xs text-[var(--muted)]")
                .children(`${dayLabel(r.createdAt, Date.now())} · ${timeLabel(r.createdAt)}`),
            ),
        ),
      h.div.class("flex flex-wrap items-center gap-2").children(
        Button(h, "danger")
          .class("h-8 px-3")
          .disabled(busy)
          .on("click", Message.ClickedAnswerRequest({ requestId: r.id, answer: "decline" }))
          .children(t("request.decline")),
        h.span.class("flex-1"),
        Button(h, "secondary")
          .class("h-8 px-3")
          .disabled(busy)
          .on("click", Message.ClickedAnswerRequest({ requestId: r.id, answer: "always" }))
          .children(t("request.always")),
        Button(h, "primary")
          .class("h-8 px-3")
          .disabled(busy)
          .on("click", Message.ClickedAnswerRequest({ requestId: r.id, answer: "once" }))
          .children(Icon(h, "check", 15), t("request.once")),
      ),
    )
}

const NOTICE_ICONS = { open: "hand", allowed: "check", declined: "close", expired: "clock" } as const

/**
 * A `bot-request` message: one compact system row, "Asked <owner> to use @bot" then Allowed / Declined. Its owner,
 * while the request is open and loaded, answers right there.
 */
export const RequestNotice = (h: H, model: Model, m: ChatMessage) => {
  const state = requestNoticeState(m.body)
  const request = m.ref ? (openBotRequests(model.store).find((r) => r.id === m.ref) ?? null) : null
  const bot = model.store.bots.find((b) => sameId(b.bot.id, m.authorId))?.bot ?? null
  // The words in the reader's language when the Bot and its owner are known; the server's English otherwise.
  const dir = directory(model.store)
  const author = dir.get(m.authorId)
  const ownerId = botOwnerId(model.store, m.authorId)
  const owner = ownerId ? (dir.get(ownerId)?.name ?? null) : null
  const handle = author?.handle ?? ""
  return h.li
    .key(m.id)
    .attrs({ id: `msg-${m.id}`, "data-notice": "bot-request" })
    .class("flex flex-col items-center gap-2 px-4 py-1.5")
    .children(
      h.p
        .attr("role", "status")
        .class(
          "inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
          state === "open"
            ? "bg-[var(--warn-soft)] text-[var(--ink)]"
            : state === "allowed"
              ? "bg-[var(--surface-2)] text-[var(--ok)]"
              : "bg-[var(--surface-2)] text-[var(--muted)]",
        )
        .children(
          h.span.class(state === "open" && "text-[var(--warn)]").children(Icon(h, NOTICE_ICONS[state], 13)),
          h.span
            .class("truncate")
            .children(
              state !== "open"
                ? t(`request.${state}`)
                : owner
                  ? t("request.asked", { owner: iso(owner), handle: iso(`@${handle}`) })
                  : m.body,
            ),
        ),
      request && bot ? h.div.class("w-full max-w-md").children(RequestCard(h, model, request, bot)) : null,
    )
}

// ---- Activity --------------------------------------------------------------------------------------

const STATE_CLASS = {
  done: "text-[var(--ok)]",
  failed: "text-[var(--danger)]",
  stopped: "text-[var(--muted)]",
  waiting: "text-[var(--warn)]",
  running: "text-[var(--accent)]",
} as const

export const ActivityTab = (h: H, model: Model, s: Settings, bot: Bot) => {
  const items = botActivityOf(model.store, bot.id)
  const dir = directory(model.store)
  const now = Date.now()
  return h.div.class("flex flex-col").children(
    h.div.class("flex flex-col gap-3 p-5").children(
      items.length === 0
        ? h.div
            .class("flex flex-col items-center gap-2 py-10 text-center text-sm text-[var(--muted)]")
            .children(
              h.span
                .class("inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface-2)]")
                .children(Icon(h, "clock", 22)),
              t("activity.empty"),
            )
        : h.ol
            .attr("aria-label", t("botTab.activity"))
            .class("flex flex-col divide-y divide-[var(--rule)] rounded-xl border border-[var(--rule)]")
            .children(
              items.map((a) => {
                const who = whoOf(dir, a.personId)
                const name = a.personName || who.name
                const state = activityState(a.state)
                const minutes = activityMinutes(a)
                const theirs = a.ranOn === "asker"
                return h.li
                  .key(a.turnId)
                  .class("flex items-start gap-3 px-3 py-2.5")
                  .children(
                    PersonAvatar(
                      h,
                      model,
                      { id: a.personId, displayName: name, avatarColor: who.color, photoUpdatedAt: who.photoUpdatedAt },
                      { size: 32 },
                    ),
                    h.div
                      .class("flex min-w-0 flex-1 flex-col gap-0.5")
                      .children(
                        h.p
                          .class("flex items-baseline gap-1.5 text-sm")
                          .children(
                            h.span.attr("dir", "auto").class("truncate font-semibold").children(name),
                            h.span.class("text-[var(--muted)]").children("·"),
                            h.span.attr("dir", "auto").class("truncate text-[var(--ink-2)]").children(a.where),
                          ),
                        h.p
                          .class("flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]")
                          .children(
                            h.span
                              .class("font-medium", STATE_CLASS[state])
                              .children(state === "running" ? t("activity.running") : t(`activity.state.${state}`)),
                            h.span
                              .class("inline-flex items-center gap-1")
                              .children(
                                Icon(h, theirs ? "user" : "laptop", 12),
                                theirs ? t("activity.onTheirs") : t("activity.onMine"),
                              ),
                            h.span.children(`${dayLabel(a.startedAt, now)} · ${timeLabel(a.startedAt)}`),
                            minutes !== null
                              ? h.span.class("tabular-nums").children(t("activity.minutes", { count: minutes }))
                              : null,
                          ),
                        theirs
                          ? h.p.class("text-xs text-[var(--muted)] italic").children(t("activity.summaryOnly"))
                          : null,
                      ),
                    a.t3ThreadId
                      ? h.a
                          .attrs({ href: t3ThreadUrl(a.t3ThreadId), target: "_blank", rel: "noopener" })
                          .class(
                            "inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[var(--rule)] px-2.5 text-xs font-medium hover:bg-[var(--hover)]",
                          )
                          .children(Icon(h, "link", 13), t("activity.openT3"))
                      : null,
                  )
              }),
            ),
      items.length > 0 && s.activityEnd !== true
        ? Button(h, "secondary")
            .class("self-center")
            .on("click", Message.ClickedMoreActivity({ botId: bot.id }))
            .children(t("activity.more"))
        : null,
    ),
    Footer(h),
  )
}

// ---- Run on my computer ----------------------------------------------------------------------------

const ROW = "flex items-center gap-3 rounded-xl border border-[var(--rule)] bg-[var(--surface)] p-3"

/**
 * "Run on my computer", in a Bot's profile and its Bot Chat: my setup, or Set up; while open, the computer (only
 * those that can run a recipe), project, model and mode, then Save or Remove.
 */
export const RunnerCard = (h: H, model: Model, bot: Bot) => {
  const runner = myRunnerOf(model.store, bot.id)
  const draft = model.ui.runner?.botId === bot.id ? model.ui.runner : null
  const computer = runner ? (model.store.connectors.find((c) => c.id === runner.connectorId)?.name ?? "") : ""
  if (!draft)
    return h.section
      .attrs({ "aria-label": t("runner.title"), "data-runner": bot.id })
      .class(ROW)
      .children(
        h.span
          .class(
            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]",
          )
          .children(Icon(h, "laptop", 18)),
        h.div
          .class("flex min-w-0 flex-1 flex-col")
          .children(
            h.p.class("text-sm font-semibold").children(t("runner.title")),
            h.p
              .class(
                "text-xs",
                runner ? (runner.online ? "text-[var(--ok)]" : "text-[var(--muted)]") : "text-[var(--muted)]",
              )
              .children(
                runner
                  ? runner.online
                    ? t("runner.online", { computer })
                    : t("runner.offline", { computer })
                  : t("runner.hint"),
              ),
          ),
        Button(h, runner ? "secondary" : "primary")
          .class("h-8 px-3")
          .on("click", Message.OpenedRunner({ botId: bot.id }))
          .children(runner ? t("template.change") : t("runner.setUp")),
      )
  const capable = new Set(recipeCapableConnectors(model.store).map((c) => c.id as string))
  const projects = model.store.projects[draft.connectorId] ?? []
  const models = model.store.models[draft.connectorId] ?? []
  const busy = model.ui.busy.includes(Busy.saveRunner)
  return h.form
    .attrs({ "aria-label": t("runner.title"), "data-runner": bot.id })
    .class("flex flex-col gap-4 rounded-xl border border-[var(--accent)] bg-[var(--surface)] p-4 shadow-sm")
    .on("submit", Message.SubmittedRunner(), { preventDefault: true })
    .children(
      h.div.class("flex items-center gap-2").children(
        h.span.class("text-[var(--accent)]").children(Icon(h, "laptop", 18)),
        h.h3.class("flex-1 text-sm font-semibold").children(t("runner.title")),
        h.button
          .attrs({ type: "button", "aria-label": t("common.close") })
          .class(
            "inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)]",
          )
          .on("click", Message.ClosedRunner())
          .children(Icon(h, "close", 15)),
      ),
      h.p.class("-mt-2 text-xs text-[var(--muted)]").children(t("runner.hint")),
      model.store.connectors.length === 0
        ? h.p.class("rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm").children(t("runner.noComputers"))
        : h.div
            .attrs({ role: "radiogroup", "aria-label": t("runner.computer") })
            .class("flex flex-col gap-1.5")
            .children(
              h.span.class("text-sm font-medium").children(t("runner.computer")),
              model.store.connectors.map((c) => {
                const ok = capable.has(c.id)
                const on = draft.connectorId === c.id
                return h.button
                  .key(c.id)
                  .attrs({
                    type: "button",
                    role: "radio",
                    "aria-checked": on ? "true" : "false",
                    "aria-disabled": ok ? "false" : "true",
                  })
                  .class(
                    "flex items-center gap-3 rounded-lg border px-3 py-2 text-start transition",
                    on ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--rule)]",
                    ok ? "hover:bg-[var(--hover)]" : "cursor-not-allowed opacity-60",
                  )
                  .on("click", ok ? Message.ChangedRunner({ field: "connectorId", value: c.id }) : Message.Ignored())
                  .children(
                    h.span.class(c.online ? "text-[var(--ok)]" : "text-[var(--muted)]").children(Icon(h, "laptop", 16)),
                    h.span
                      .class("flex min-w-0 flex-1 flex-col")
                      .children(
                        h.span.attr("dir", "auto").class("truncate text-sm font-medium").children(c.name),
                        ok ? null : h.span.class("text-xs text-[var(--warn)]").children(t("runner.update")),
                      ),
                    on ? h.span.class("text-[var(--accent)]").children(Icon(h, "check", 15)) : null,
                  )
              }),
            ),
      draft.connectorId === ""
        ? null
        : h.div.class("grid gap-3 sm:grid-cols-2").children(
            Select(h, {
              key: "runner.project",
              label: t("runner.project"),
              value: draft.projectId === "" ? OWN : draft.projectId,
              options: [
                { value: OWN, label: t("runner.ownFolder") },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ],
              ...selectState(model, "runner.project"),
              onPick: (v) => Message.ChangedRunner({ field: "projectId", value: v === OWN ? "" : v }),
            }),
            Select(h, {
              key: "runner.model",
              label: t("runner.model"),
              value: draft.model === "" ? OWN : draft.model,
              options: [
                { value: OWN, label: t("runner.botsModel") },
                ...models.map((x) => ({ value: modelKey(x.selection), label: `${x.label} · ${x.provider}` })),
              ],
              ...selectState(model, "runner.model"),
              onPick: (v) => Message.ChangedRunner({ field: "model", value: v === OWN ? "" : v }),
            }),
          ),
      draft.connectorId === ""
        ? null
        : Segmented(h, {
            label: t("permissions.title"),
            value: draft.runtimeMode,
            options: RUNTIME_MODES.map((m: RuntimeMode) => ({ value: m, label: t(`permissions.${m}`) })),
            pick: (value) => Message.ChangedRunner({ field: "runtimeMode", value }),
          }),
      h.div.class("flex flex-wrap items-center gap-2").children(
        runner
          ? Button(h, "danger")
              .class("h-8 px-3")
              .on("click", Message.ClickedRemoveRunner({ botId: bot.id }))
              .children(t("common.remove"))
          : null,
        h.span.class("flex-1"),
        Button(h, "primary")
          .attr("type", "submit")
          .class("h-8 px-3")
          .disabled(draft.connectorId === "" || !capable.has(draft.connectorId) || busy)
          .children(t("runner.save")),
      ),
    )
}

/** The option for "nothing picked": a Select value can't be empty. */
const OWN = "own"

/** "Set up @bot on your computer to use it": the notice with a button that opens the card. */
export const RunnerSetupNotice = (h: H, model: Model, m: ChatMessage, bot: Bot | null) =>
  h.li
    .key(m.id)
    .attrs({ id: `msg-${m.id}`, "data-notice": "runner-setup" })
    .class("flex flex-col items-center gap-2 px-4 py-1.5")
    .children(
      h.p
        .attr("role", "status")
        .class(
          "inline-flex max-w-full items-center gap-2 rounded-full bg-[var(--surface-2)] py-1 ps-3 pe-1 text-xs font-medium text-[var(--ink-2)]",
        )
        .children(
          Icon(h, "laptop", 13),
          h.span.attr("dir", "auto").class("truncate").children(m.body),
          bot
            ? h.button
                .attr("type", "button")
                .class(
                  "rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-ink)] hover:opacity-90",
                )
                .on("click", Message.OpenedRunner({ botId: bot.id }))
                .children(t("runner.setUp"))
            : null,
        ),
      bot && model.ui.runner?.botId === bot.id
        ? h.div.class("w-full max-w-md").children(RunnerCard(h, model, bot))
        : null,
    )

/** In someone else's Bot Chat: the card while I haven't set the Bot up on my computer, or while I change it. */
export const BotChatRunner = (h: H, model: Model, bot: Bot) =>
  mayRunOnMyComputer(bot, model.store.me?.person.id) &&
  (model.store.runners[bot.id] === null || model.ui.runner?.botId === bot.id)
    ? h.div
        .class("border-b border-[var(--rule)] px-4 py-3")
        .children(h.div.class("mx-auto max-w-2xl").children(RunnerCard(h, model, bot)))
    : null
