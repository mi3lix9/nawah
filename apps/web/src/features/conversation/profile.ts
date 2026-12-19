// A person's or Bot's profile, as in chat apps: big photo, name and presence, actions, details, Groups in common.
import {
  isBlockedByMe,
  isContact,
  mayOpenBotChat,
  mayRunOnMyComputer,
  sameId,
  shownName,
  statusWords,
} from "@nawah/client"
import { RunnerCard } from "../bot/access.ts"
import { BotBadge, Icon, type IconName, intlTag } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { AppRoute } from "../../app/route.ts"
import { botDot, botStateWords, customOf, presenceOf } from "../../app/select.ts"
import { BotAvatar, GroupAvatar, PersonAvatar, photoKey } from "../group/photo.ts"
import { t } from "../../i18n.ts"
import { memberRow } from "./members.ts"

type H = Html.H<Message>

/** A round action with its label under it. */
const Action = (h: H, icon: IconName, label: string, on: Message) =>
  h.button
    .attr("type", "button")
    .class("group flex w-20 flex-col items-center gap-1.5 text-xs text-[var(--ink-2)]")
    .on("click", on)
    .children(
      h.span
        .class(
          "inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--ink)] transition group-hover:bg-[var(--hover)]",
        )
        .children(Icon(h, icon, 20)),
      label,
    )

/** One detail: a small label over its value. */
const Detail = (h: H, label: string, value: View.Input<Message>, dir: "auto" | "ltr" = "auto") =>
  h.div
    .class("px-4 py-2.5")
    .children(
      h.p.class("text-xs text-[var(--muted)]").children(label),
      h.p.attr("dir", dir).class("truncate text-[15px]").children(value),
    )

export const ProfileView = (h: H, model: Model, id: string) => {
  const row = memberRow(model, id)
  if (!row) return h.p.class("p-6 text-center text-sm text-[var(--muted)]").children(t("profile.gone"))
  const me = model.store.me?.person.id
  const person = row.kind === "person" ? row.p : null
  const bot = row.kind === "bot" ? row.b : null
  const subject = person?.person ?? bot!.bot
  const dot = person ? presenceOf(model.store, person) : botDot(model.store, bot!)
  const custom = person ? customOf(model.store, person) : null
  const message = person
    ? sameId(person.person.id, me)
      ? null
      : Message.ClickedOpenChat({ personId: person.person.id })
    : mayOpenBotChat(bot!.bot, me)
      ? Message.ClickedOpenBotChat({ botId: bot!.bot.id })
      : null
  const owner = bot ? memberRow(model, bot.bot.ownerId) : null
  const common =
    person && !sameId(person.person.id, me)
      ? Object.values(model.store.groups).filter((g) => g.members.some((m) => sameId(m.memberId, person.person.id)))
      : []
  const hasPhoto = photoKey(subject) !== null
  // Someone else (never me, never a Bot): Contacts and blocking apply.
  const other = person && !sameId(person.person.id, me) ? person.person.id : null
  const contact = other !== null && isContact(model.store, other)
  const blocked = other !== null && isBlockedByMe(model.store, other)
  const avatar = person
    ? PersonAvatar(h, model, person.person, { size: 112, dot })
    : BotAvatar(h, model, bot!.bot, { size: 112, dot })
  return h.div
    .attr("data-profile", id)
    .class("flex flex-col gap-4 pb-5 select-text")
    .children(
      h.div.class("flex flex-col items-center gap-1 px-5 pt-6 text-center").children(
        hasPhoto
          ? h.button
              .attrs({ type: "button", "aria-label": t("settings.viewPhoto") })
              .class("rounded-full transition hover:opacity-90")
              .on("click", Message.ClickedViewMemberPhoto({ memberId: id }))
              .children(avatar)
          : avatar,
        h.h3.class("mt-3 flex max-w-full items-center gap-1.5 text-xl font-semibold").children(
          h.span
            .attr("dir", "auto")
            .class("truncate")
            .children(person ? shownName(person.person) : subject.displayName),
          bot ? BotBadge(h) : null,
        ),
        h.p
          .class("text-sm text-[var(--muted)]")
          .children(
            person
              ? statusWords(model.store, person, Date.now())
              : botStateWords(dot, (model.store.botStatus[bot!.bot.id] ?? bot!.status).detail),
          ),
      ),
      h.div
        .class("flex justify-center gap-2")
        .children(
          message && !blocked
            ? Action(
                h,
                "chat",
                bot && !sameId(bot.bot.ownerId, me) ? t("botProfile.openChat") : t("members.message"),
                message,
              )
            : null,
          other
            ? contact
              ? Action(h, "userCheck", t("contacts.edit"), Message.ClickedEditContact({ personId: other }))
              : Action(h, "userPlus", t("contacts.add"), Message.ClickedEditContact({ personId: other }))
            : null,
          Action(h, "copy", t("profile.copy"), Message.ClickedCopy({ text: `@${subject.handle}` })),
        ),
      h.div
        .class("mx-4 divide-y divide-[var(--rule)] rounded-xl bg-[var(--surface-2)]")
        .children(
          Detail(h, t("profile.username"), h.span.class("text-[var(--accent)]").children(`@${subject.handle}`), "ltr"),
          person && person.person.contact?.name && person.person.contact.name !== person.person.displayName
            ? Detail(h, t("contacts.theirName"), person.person.displayName)
            : null,
          custom ? Detail(h, t("profile.status"), `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()) : null,
          row.kind === "person" && row.role !== "member" ? Detail(h, t("profile.role"), t(`role.${row.role}`)) : null,
          bot && owner?.kind === "person" ? Detail(h, t("profile.owner"), owner.p.person.displayName) : null,
          bot ? Detail(h, t("profile.project"), bot.bot.t3ProjectName) : null,
          person
            ? Detail(
                h,
                t("profile.joined"),
                new Date(person.person.createdAt).toLocaleDateString(intlTag(), { month: "long", year: "numeric" }),
              )
            : null,
        ),
      bot && mayRunOnMyComputer(bot.bot, me) ? h.div.class("mx-4").children(RunnerCard(h, model, bot.bot)) : null,
      common.length > 0
        ? h.section
            .attr("aria-label", t("profile.groups"))
            .class("mx-4")
            .children(
              h.h4
                .class("px-1 pb-1.5 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase")
                .children(`${t("profile.groups")} — ${common.length.toLocaleString()}`),
              h.ul.class("overflow-hidden rounded-xl bg-[var(--surface-2)]").children(
                common.map((g) =>
                  h.li.children(
                    h.a
                      .attr("href", AppRoute.Group.href({ params: { groupId: g.group.id } }))
                      .class("flex items-center gap-3 px-3 py-2 transition hover:bg-[var(--hover)]")
                      .on("click", Message.ClosedSheet())
                      .children(
                        GroupAvatar(h, model, g.group, 36),
                        h.span.attr("dir", "auto").class("min-w-0 flex-1 truncate text-[15px]").children(g.group.name),
                        h.span
                          .class("text-xs text-[var(--muted)]")
                          .children(t("group.members", { count: g.members.length })),
                      ),
                  ),
                ),
              ),
            )
        : null,
      other
        ? h.ul
            .attr("aria-label", t("profile.title"))
            .class("mx-4 overflow-hidden rounded-xl bg-[var(--surface-2)]")
            .children(
              contact
                ? h.li.children(
                    dangerRow(h, "trash", t("contacts.remove"), Message.ClickedRemoveContact({ personId: other })),
                  )
                : null,
              h.li.children(
                blocked
                  ? dangerRow(
                      h,
                      "ban",
                      t("blocked.unblock"),
                      Message.ClickedBlock({ personId: other, block: false }),
                      false,
                    )
                  : dangerRow(h, "ban", t("blocked.block"), Message.ClickedBlock({ personId: other, block: true })),
              ),
            )
        : null,
    )
}

/** A full-width action under the details: Remove contact, Block (red) or Unblock. */
const dangerRow = (h: H, icon: IconName, label: string, on: Message, danger = true) =>
  h.button
    .attr("type", "button")
    .class(
      "flex w-full items-center gap-3 border-b border-[var(--rule)] px-4 py-3 text-start text-[15px] transition last:border-b-0 hover:bg-[var(--hover)]",
      danger ? "text-[var(--danger)]" : "text-[var(--accent)]",
    )
    .on("click", on)
    .children(Icon(h, icon, 18), label)
