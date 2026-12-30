// Making a Story: a photo, a video or a text on a color, then who sees it and for how long, then Post.
import { directory } from "@nawah/client"
import { STORY_CAPTION_MAX, STORY_HOURS, STORY_TEXT_MAX, type StoryAudience, type StoryHours } from "@nawah/contracts"
import { STORY_BACKGROUNDS, storyBackground } from "@nawah/ui/stories"
import { type Dispatch, type SetStateAction, useState } from "react"
import { setUi, type Ui, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  Choice,
  cn,
  Icon,
  Row,
  RowGroup,
  Section,
  Segmented,
  Sheet,
  useRadios,
  useToast,
} from "../../ui/index.ts"
import { firstField } from "../../ui/firstField.ts"
import { Stage, StageBar } from "../profile/Stage.tsx"
import { setCloseFriend } from "./closeFriends.ts"
import { closeComposer } from "./data.ts"
import { AUDIENCE_ICON, FIELD, HINT, hintOf, StageHint, StoryCard, StoryFrame } from "./frame.tsx"
import { GroupPicker, PeoplePicker } from "./pickers.tsx"
import { StoryVideo } from "./StoryVideo"
import { type Draft, postStory } from "./unsent.ts"
import { RADIOS } from "../../ui/radio.ts"

/** Ready to type as it opens. */
const FIRST = { "data-autofocus": "", ...firstField({ "data-autofocus": "" }) }
const close = () => setUi({ storyComposer: null })
const ticked = (ids: Ids, id: string, on: boolean) => (on ? [...ids, id] : ids.filter((x) => x !== id))
type Tag = StoryAudience["_tag"]
type Ids = ReadonlyArray<string>

interface Who {
  readonly tag: Tag
  readonly except: Ids
  readonly selected: Ids
  readonly groups: Ids
  readonly hours: StoryHours
  readonly keep: boolean
  readonly saving: boolean
}

const audienceOf = (w: Who): StoryAudience => {
  switch (w.tag) {
    case "contacts":
      return { _tag: "contacts", except: w.except as never }
    case "closeFriends":
      return { _tag: "closeFriends" }
    case "selected":
      return { _tag: "selected", personIds: w.selected as never }
    case "groups":
      return { _tag: "groups", groupIds: w.groups as never }
  }
}

export const StoryComposer = () => {
  const open = useUi((u) => u.storyComposer)
  return open ? <Making open={open} /> : null
}

const Making = ({ open }: { open: NonNullable<Ui["storyComposer"]> }) => {
  const { groupId, file } = open
  const session = useSession()
  const { store, connection } = useSessionState()
  const toast = useToast()
  const [draft, setDraft] = useState<Draft>(file ? { _tag: "media", file } : { _tag: "text", text: "", background: 0 })
  const [caption, setCaption] = useState("")
  const [asking, setAsking] = useState(false)
  const [posting, setPosting] = useState(false)
  const [who, setWho] = useState<Who>({
    tag: "contacts",
    except: [],
    selected: [],
    groups: [],
    hours: 24,
    keep: false,
    saving: true,
  })
  const friends = store.stories?.settings.closeFriends ?? []
  /** Who sees it needs somebody in it. */
  const nobody =
    groupId === null &&
    ((who.tag === "selected" && who.selected.length === 0) ||
      (who.tag === "groups" && who.groups.length === 0) ||
      (who.tag === "closeFriends" && friends.length === 0))
  const group = groupId
    ? (store.home.flatMap((r) => (r.type === "group" && r.group.id === groupId ? [r.group.name] : []))[0] ??
      store.groups[groupId]?.group.name ??
      "")
    : null
  const title = group === null ? t("story.new") : t("sto.newFor", { name: iso(group) })
  const empty = draft._tag === "text" && draft.text.trim() === ""
  const post = () => {
    if (nobody) return setAsking(true)
    setPosting(true)
    void postStory(session, {
      draft,
      caption,
      groupId,
      audience: groupId ? null : audienceOf(who),
      hours: who.hours,
      keep: who.keep,
      saving: who.saving,
    }).then(
      () => {
        closeComposer(open)
        toast(t("story.posted"))
      },
      (e: Error & { _tag?: string }) => {
        if (e._tag === "AgainstRules") {
          setPosting(false)
          return toast(e.message)
        }
        // It waits in My story, with Try again.
        closeComposer(open)
        toast(`${t("sto.notPosted")}. ${t("sto.safe")}`)
      },
    )
  }
  return (
    <Stage label={title} onClose={close}>
      <StoryFrame
        panel={
          <>
            {draft._tag === "text" ? (
              <Backgrounds value={draft.background} onPick={(background) => setDraft({ ...draft, background })} />
            ) : (
              <span className="relative flex items-center">
                <input
                  value={caption}
                  maxLength={STORY_CAPTION_MAX}
                  dir={caption === "" ? undefined : "auto"}
                  aria-label={t("sto.caption")}
                  {...hintOf(t("sto.caption"))}
                  className={cn(
                    "h-13 w-full min-w-0 rounded-pill px-5 text-body outline-none focus-visible:ring-2 focus-visible:ring-stage-ink",
                    FIELD,
                  )}
                  onChange={(e) => setCaption(e.currentTarget.value)}
                />
                <StageHint words={t("sto.caption")} value={caption} className="start-5 text-body" />
              </span>
            )}
            <button
              type="button"
              // With large text "Change" stands under the words, which are never cut in the middle.
              className="flex min-h-hit flex-wrap items-center gap-x-3 rounded-pill px-4 text-start text-sub"
              onClick={() => setAsking(true)}
            >
              <Icon name={groupId ? "users" : AUDIENCE_ICON[who.tag]} size={20} />
              <span className="min-w-min flex-1 wrap-break-word">
                {groupId ? t("sto.everyMember") : t(`story.audience.${who.tag}`)} ·{" "}
                {t("sto.hours", { count: who.hours })}
              </span>
              <b className="ms-auto font-semibold">{t("sto.change")}</b>
            </button>
            <Button variant="main" wide busy={posting} disabled={empty || connection === "offline"} onClick={post}>
              {t(posting ? "story.posting" : "story.post")}
            </Button>
          </>
        }
      >
        <StoryCard>
          {draft._tag === "media" ? (
            draft.file.kind === "video" ? (
              <StoryVideo url={draft.file.uri} paused={asking} />
            ) : (
              <img src={draft.file.uri} alt="" className="h-full w-full object-cover" />
            )
          ) : (
            <div
              // Clear of the bar over it, however large the text.
              className="flex h-full w-full items-center justify-center px-10"
              style={{
                background: storyBackground(draft.background),
                paddingBlock: "calc(var(--hit) + var(--space-4))",
              }}
            >
              <div className="relative flex max-h-full w-full">
                <textarea
                  value={draft.text}
                  maxLength={STORY_TEXT_MAX}
                  rows={5}
                  dir="auto"
                  {...FIRST}
                  aria-label={t("sto.text")}
                  {...hintOf(t("sto.type"))}
                  className={cn(
                    "max-h-full w-full resize-none bg-transparent text-center! text-page leading-snug font-semibold text-stage-ink outline-none",
                    HINT,
                  )}
                  onChange={(e) => setDraft({ ...draft, text: e.currentTarget.value })}
                />
                <StageHint
                  words={t("sto.type")}
                  value={draft.text}
                  className="inset-x-0 top-0 text-center text-page leading-snug font-semibold"
                />
              </div>
            </div>
          )}
          <StageBar title={title} onClose={close} />
        </StoryCard>
      </StoryFrame>
      <WhoSheet
        open={asking}
        onClose={() => setAsking(false)}
        value={who}
        onChange={setWho}
        group={group}
        closeFriends={friends}
        nobody={nobody}
        onCloseFriend={(id, on) => void setCloseFriend(session, id, on).catch((e: Error) => toast(e.message))}
      />
    </Stage>
  )
}

const Backgrounds = ({ value, onPick }: { value: number; onPick: (i: number) => void }) => {
  const all = STORY_BACKGROUNDS.map((_, i) => String(i))
  const radio = useRadios(all, String(value), (v) => onPick(Number(v)))
  return (
    // In two halves: where one row of them has no room, they stand four over four, each still as wide as a finger.
    <div role={RADIOS} aria-label={t("story.background")} className="flex flex-wrap justify-center">
      {[all.slice(0, all.length / 2), all.slice(all.length / 2)].map((half) => (
        <div key={half[0]} className="flex shrink-0">
          {half.map((v) => {
            const i = Number(v)
            return (
              <button
                key={v}
                {...radio(i)}
                aria-label={t("story.backgroundN", { n: i + 1 })}
                className="flex h-hit w-hit items-center justify-center rounded-pill"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-7 w-7 rounded-pill ring-offset-2 ring-offset-stage",
                    value === i ? "ring-3 ring-stage-ink" : "ring-1 ring-stage-ctl",
                  )}
                  style={{ background: storyBackground(i) }}
                />
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/** Who sees it, how long, and what stays; each list of people is a step of its own. */
const WhoSheet = ({
  open,
  onClose,
  value,
  onChange,
  group,
  closeFriends,
  onCloseFriend,
  nobody,
}: {
  open: boolean
  onClose: () => void
  value: Who
  onChange: Dispatch<SetStateAction<Who>>
  /** The Group it is for: every member sees it. */
  group: string | null
  closeFriends: Ids
  onCloseFriend: (id: string, on: boolean) => void
  nobody: boolean
}) => {
  const { store } = useSessionState()
  const [picking, setPicking] = useState(false)
  const dir = directory(store)
  const names = (ids: Ids) =>
    ids
      .flatMap((id) => dir.get(id)?.name.split(" ")[0] ?? [])
      .slice(0, 4)
      .join(t("sto.comma"))
  const groupNames = store.home.flatMap((r) =>
    r.type === "group" && value.groups.includes(r.group.id) ? [r.group.name] : [],
  )
  const tick = (key: "except" | "selected" | "groups") => (id: string, on: boolean) =>
    onChange((w) => ({ ...w, [key]: ticked(w[key], id, on) }))
  /** The list behind the kind that is picked. */
  const list = {
    contacts: { title: t("sto.except"), ids: value.except, tick: tick("except") },
    closeFriends: { title: t("sto.chooseClose"), ids: closeFriends, tick: onCloseFriend },
    selected: { title: t("sto.choosePeople"), ids: value.selected, tick: tick("selected") },
    groups: { title: t("sto.chooseGroups"), ids: value.groups, tick: tick("groups") },
  }[value.tag]
  const title = picking ? list.title : t("sto.who")
  const done = () => {
    setPicking(false)
    onClose()
  }
  return (
    <Sheet
      open={open}
      onCancel={picking ? () => setPicking(false) : done}
      label={title}
      title={title}
      {...(picking ? { onBack: () => setPicking(false) } : {})}
      sizeKey={String(picking)}
      className="md:max-w-110"
      foot={
        <Button variant="main" wide disabled={!picking && nobody} onClick={picking ? () => setPicking(false) : done}>
          {t("sto.done")}
        </Button>
      }
    >
      <div className="flex flex-col gap-2 px-3 pb-2 [--bubble:var(--field)]">
        {picking ? (
          value.tag === "groups" ? (
            <GroupPicker value={list.ids} onTick={list.tick} />
          ) : (
            <PeoplePicker key={value.tag} value={list.ids} onTick={list.tick} />
          )
        ) : (
          <>
            {group === null ? (
              <>
                <Choice
                  label={t("story.audience")}
                  value={value.tag}
                  onPick={(tag) => onChange({ ...value, tag })}
                  options={[
                    {
                      value: "contacts",
                      label: t("story.audience.contacts"),
                      sub: t("story.contactsAll"),
                      icon: AUDIENCE_ICON.contacts,
                    },
                    {
                      value: "closeFriends",
                      label: t("story.audience.closeFriends"),
                      sub: t("story.people", { count: closeFriends.length }),
                      icon: AUDIENCE_ICON.closeFriends,
                    },
                    {
                      value: "selected",
                      label: t("sto.selected"),
                      sub: names(value.selected) || t("sto.choosePeople"),
                      icon: AUDIENCE_ICON.selected,
                    },
                    {
                      value: "groups",
                      label: t("story.audience.groups"),
                      sub: groupNames.join(t("sto.comma")) || t("sto.chooseGroups"),
                      icon: AUDIENCE_ICON.groups,
                    },
                  ]}
                />
                <RowGroup>
                  <Row
                    icon={value.tag === "contacts" ? "ban" : AUDIENCE_ICON[value.tag]}
                    label={list.title}
                    value={list.ids.length ? String(list.ids.length) : t("sto.noOne")}
                    onClick={() => setPicking(true)}
                  />
                </RowGroup>
                {nobody ? (
                  <p role="status" className="m-0 px-3 text-meta text-danger">
                    {t("sto.pickSome")}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="m-0 px-3 text-sub">{t("story.groupAudience", { name: iso(group) })}</p>
            )}
            <Section title={t("sto.lasts")}>
              <Segmented
                label={t("sto.lasts")}
                value={String(value.hours)}
                onPick={(h) => onChange({ ...value, hours: Number(h) as StoryHours })}
                options={STORY_HOURS.map((h) => ({ value: String(h), label: t("story.hoursShort", { count: h }) }))}
              />
            </Section>
            <RowGroup>
              <Row
                icon="user"
                label={t("story.keep")}
                sub={t("story.keepAbout")}
                on={value.keep}
                onToggle={(keep) => onChange({ ...value, keep })}
              />
              <Row
                icon="image"
                label={t("sto.canSave")}
                on={value.saving}
                onToggle={(saving) => onChange({ ...value, saving })}
              />
            </RowGroup>
          </>
        )}
      </div>
    </Sheet>
  )
}
