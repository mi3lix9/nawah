// Bot settings › In each Group (specs/bot-model/SPEC.md §2): what differs in each Group the Bot is in, then one Group:
// the modes, who may use it, when it replies, extra instructions and its memory there. "Same as Bot" is no setting.
import {
  customIn,
  loadPlaces,
  memoryItems,
  modesHere,
  notesOf,
  type PlacePatch,
  placesOf,
  type PlaceSetting,
  raisesMembers,
} from "@nawah/client"
import { type Bot, type BotGroupPlace, MAX_PLACE_INSTRUCTIONS, type RuntimeMode } from "@nawah/contracts"
import { useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { AlertDialog, Button, cn, Textarea } from "../../../ui/index.ts"
import { loadGroupNotes, useLoad } from "../../agents/data.ts"
import { modeOptions, modeWord, OpenWarning, openWords } from "./modes.tsx"
import { Heading, KeptNote, LinkRow, List, NoRows, Note, Page, PageHead, type PageProps, PickRow } from "./parts.tsx"
import { useSavedText, useSavePlace } from "./save.ts"

export const loadBotPlaces = (session: Session, botId: string) =>
  session.run((call) => loadPlaces(call, botId as Bot["id"])).then(session.update)

export const openPlace = (botId: string, groupId: string) =>
  openSheet({ _tag: "BotSettings", botId, tab: "groups", groupId })

/** "Custom permissions and instructions". */
const customWords = (settings: ReadonlyArray<PlaceSetting>) => {
  const words = settings.map((s) => t(`bs.place.${s}`))
  const last = words.pop()!
  return t("bs.place.custom", {
    what: words.length === 0 ? last : t("bs.and", { a: words.join(t("bs.comma")), b: last }),
  })
}

export const Groups = ({ bot, titleRef, load }: PageProps & { load: ReturnType<typeof useLoad> }) => {
  const { store } = useSessionState()
  const places = placesOf(store, bot.id)
  return (
    <Page>
      <PageHead titleRef={titleRef} title={t("bs.groups")} lead={t("bs.groupsLead")} />
      {places === undefined || places.length === 0 ? (
        <NoRows load={places ? null : load} empty={t("bs.groupsEmpty")} />
      ) : (
        <List label={t("bs.groups")}>
          {[...places]
            .sort((a, b) => a.groupName.localeCompare(b.groupName))
            .map((p) => {
              const custom = customIn(p)
              return (
                <li key={p.groupId}>
                  <LinkRow
                    auto
                    icon="users"
                    title={p.groupName}
                    sub={custom.length > 0 ? customWords(custom) : t("bs.same")}
                    tag={custom.length > 0 ? t("bs.custom") : null}
                    onClick={() => openPlace(bot.id, p.groupId)}
                  />
                </li>
              )
            })}
        </List>
      )}
    </Page>
  )
}

const SAME = "same"

/** One Group's page; while its settings load (a link straight to it), or once the Bot is gone from it, the list's words. */
export const OnePlace = ({
  bot,
  titleRef,
  groupId,
  load,
}: PageProps & { groupId: string; load: ReturnType<typeof useLoad> }) => {
  const { store } = useSessionState()
  const places = placesOf(store, bot.id)
  const place = places?.find((p) => p.groupId === groupId)
  return place ? (
    <Place bot={bot} titleRef={titleRef} place={place} />
  ) : (
    <Page>
      <PageHead titleRef={titleRef} title={t("bs.groups")} lead={t("bs.placeLead")} />
      <NoRows load={places ? null : load} empty={t("bs.placeGone")} />
    </Page>
  )
}

const Place = ({ bot, titleRef, place }: PageProps & { place: BotGroupPlace }) => {
  const { store } = useSessionState()
  const save = useSavePlace(place)
  const [raising, setRaising] = useState<PlacePatch | null>(null)
  useLoad(`${bot.id} ${place.groupId}`, loadGroupNotes)
  const now = modesHere(store, bot, place)
  const change = (patch: PlacePatch) => (raisesMembers(store, bot, place, patch) ? setRaising(patch) : void save(patch))
  const modes = modeOptions(store, bot)
  const membersMode = bot.levelCaps.user.runtimeMode ?? bot.runtimeMode

  /** One setting: "Same as Bot" or "Custom", what holds here, and Reset. */
  const setting = <K extends "mode" | "memberMode" | "useAccess" | "replyIn">(o: {
    key: K
    title: string
    options: ReadonlyArray<{ value: string; label: string }>
    /** The Bot's own, that holds without one here. */
    own: string
    /** What runs, when it isn't what was picked. */
    runs?: RuntimeMode
  }) => {
    const value = place[o.key] as string | null
    const custom = value !== null
    const word = (v: string) =>
      o.options.find((x) => x.value === v)?.label ?? (o.runs === undefined ? v : modeWord(v as RuntimeMode))
    return (
      <li className="flex items-center">
        <div className="min-w-0 flex-1">
          <PickRow
            title={o.title}
            sub={
              <>
                <span className={cn(custom && "font-medium text-[var(--warn)]")}>
                  {t(custom ? "bs.custom" : "bs.same")}
                </span>
                {o.runs !== undefined && o.runs !== (value ?? o.own) ? (
                  <span className="block">{t("bs.runsAs", { mode: modeWord(o.runs) })}</span>
                ) : null}
              </>
            }
            value={value ?? SAME}
            shown={word(value ?? o.own)}
            options={[{ value: SAME, label: `${t("bs.same")} (${word(o.own)})` }, ...o.options]}
            pick={(v) => change({ [o.key]: v === SAME ? null : v })}
          />
        </div>
        {custom ? (
          <Button
            variant="ghost"
            aria-label={t("bs.resetName", { name: o.title })}
            className="me-2 h-8 px-2.5 text-[13px] text-[var(--accent)] max-md:h-11"
            onClick={() => change({ [o.key]: null })}
          >
            {t("bs.reset")}
          </Button>
        ) : null}
      </li>
    )
  }

  return (
    <Page>
      <PageHead
        titleRef={titleRef}
        title={t("bs.placeTitle", { name: iso(bot.displayName), group: iso(place.groupName) })}
        lead={t("bs.placeLead")}
      />
      <List>
        {setting({ key: "mode", title: t("bs.whenMine"), options: modes, own: bot.runtimeMode, runs: now.mine })}
        {setting({
          key: "memberMode",
          title: t("bs.whenMembers"),
          options: modes,
          own: membersMode,
          runs: now.others,
        })}
        {setting({
          key: "useAccess",
          title: t("bs.placeUses"),
          options: (["owner", "granted", "members"] as const).map((v) => ({
            value: v,
            label: t(v === "members" ? "bs.use.place" : `bs.use.${v}`),
          })),
          own: bot.useAccess,
        })}
        {setting({
          key: "replyIn",
          title: t("bs.repliesWhen"),
          options: [
            { value: "mention", label: t("new.replyMention") },
            { value: "mention-or-reply", label: t("new.replyMentionOrReply") },
          ],
          own: bot.replyIn,
        })}
      </List>
      {place.limitMode !== null ? (
        <div className="mt-2.5">
          <Note tone="info">{t("bs.placeLimit", { mode: modeWord(place.limitMode) })}</Note>
        </div>
      ) : null}
      <OpenWarning
        mode={now.others}
        group={place.groupName}
        back={() => void save({ memberMode: "approval-required" })}
      />
      <Heading>{t("bs.placeText")}</Heading>
      <PlaceText place={place} />
      <Heading>{t("bs.placeMemory")}</Heading>
      <MemoryRow bot={bot} groupId={place.groupId} />
      <AlertDialog
        open={raising !== null}
        onOpenChange={(open) => {
          if (!open) setRaising(null)
        }}
        title={t("bs.open.ask")}
        description={
          raising
            ? openWords(modesHere(store, bot, { ...place, limitMode: null, ...raising }).others, place.groupName)
            : ""
        }
        confirmLabel={t("bs.open.allow")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => {
          if (raising) void save(raising)
          setRaising(null)
        }}
      />
    </Page>
  )
}

const PlaceText = ({ place }: { place: BotGroupPlace }) => {
  const save = useSavePlace(place)
  const text = useSavedText({
    key: `${place.botId}:${place.groupId}:instructions`,
    saved: place.instructions,
    save: (instructions) => save({ instructions }),
  })
  return (
    <div className="flex flex-col gap-2">
      <KeptNote field={text} />
      <Textarea
        aria-label={t("bs.placeText")}
        placeholder={t("bs.placeTextPlaceholder")}
        dir={text.value === "" ? undefined : "auto"}
        rows={3}
        maxLength={MAX_PLACE_INSTRUCTIONS}
        value={text.value}
        onChange={(e) => text.set(e.currentTarget.value)}
        onBlur={() => void text.commit()}
      />
    </div>
  )
}

const MemoryRow = ({ bot, groupId }: { bot: Bot; groupId: string }) => {
  const { store } = useSessionState()
  const notes = notesOf(store, bot.id, groupId)
  const count = memoryItems(notes ?? "").length
  return (
    <List>
      <li>
        <LinkRow
          icon="bookmark"
          title={
            notes === undefined
              ? t("bs.memory")
              : count > 0
                ? t("bs.placeLearned", { count })
                : t(notes.trim() === "" ? "bs.placeLearnedNone" : "bs.memory")
          }
          sub={t("bs.placeMemoryHint")}
          onClick={() => openSheet({ _tag: "BotSettings", botId: bot.id, tab: "groups", groupId, memory: true })}
        />
      </li>
    </List>
  )
}
