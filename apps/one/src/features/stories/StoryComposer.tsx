// Posting a story: pick a photo or video from the gallery, or write a text card on one of the 8 backgrounds; then a
// preview with a caption; then one settings sheet (who sees it, how long it lasts, keep on profile, allow saving)
// and Post story. A Group's story (posted by one of its admins) has no audience step: every member sees it.
import { directory, uploadMetaOf } from "@nawah/client"
import {
  STORY_CAPTION_MAX,
  STORY_HOURS,
  STORY_TEXT_MAX,
  type NewStoryContent,
  type StoryAudience,
  type StoryHours,
} from "@nawah/contracts"
import { STORY_BACKGROUNDS, storyBackground } from "@nawah/ui/stories"
import { type ReactNode, useState } from "react"
import { useMobile } from "../../app/mobile.ts"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, IconButton, Layer, SearchField, Switch, useDismiss, useToast } from "../../ui/index.ts"
import { pickGallery } from "../conversation/attach/pick.ts"
import { type Picked, typedBlob } from "../conversation/attach/picked.ts"
import { GroupAvatar, WhoAvatar } from "../shell/avatars.tsx"
import { storyActions } from "./data.ts"
import { StoryVideo } from "./StoryVideo"

const close = () => setUi({ storyComposer: null })

type Draft =
  | { readonly _tag: "text"; readonly text: string; readonly background: number }
  | { readonly _tag: "media"; readonly file: Picked }

type AudienceTag = StoryAudience["_tag"]

export const StoryComposer = () => {
  const open = useUi((u) => u.storyComposer)
  return open ? <Composer groupId={open.groupId} /> : null
}

const Composer = ({ groupId }: { groupId: string | null }) => {
  const toast = useToast()
  const mobile = useMobile()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [caption, setCaption] = useState("")
  const [settings, setSettings] = useState(false)
  useDismiss(() => (settings ? setSettings(false) : close()))
  const pickMedia = () =>
    void pickGallery(1)
      .then((files) => files[0] && setDraft({ _tag: "media", file: files[0] }))
      .catch((e: Error) => toast(e.message))
  const ready = draft !== null && (draft._tag === "media" || draft.text.trim() !== "")
  return (
    <Layer>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={groupId ? t("story.newGroup") : t("story.new")}
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0b0f] text-white"
      >
        <div
          className={cn(
            "relative flex flex-col overflow-hidden bg-black",
            mobile ? "h-dvh w-full" : "aspect-[9/16] h-[min(92dvh,880px)] rounded-2xl shadow-2xl",
          )}
        >
          {draft === null ? (
            <Start onText={() => setDraft({ _tag: "text", text: "", background: 0 })} onMedia={pickMedia} />
          ) : (
            <Preview draft={draft} setDraft={setDraft} />
          )}
          <header
            className="absolute inset-x-0 top-0 flex items-center gap-2 px-3 pt-3"
            style={mobile ? { paddingTop: "calc(env(safe-area-inset-top) + 8px)" } : undefined}
          >
            <IconButton
              label={t("common.close")}
              icon="close"
              size={22}
              className="h-10 w-10 rounded-full bg-black/25 text-white backdrop-blur-md hover:bg-black/40 hover:text-white"
              onClick={close}
            />
            {draft ? (
              <>
                <span className="flex-1" />
                <IconButton
                  label={t("story.textCard")}
                  icon="type"
                  className={cn(
                    "h-10 w-10 rounded-full text-white backdrop-blur-md hover:text-white",
                    draft._tag === "text" ? "bg-white/30" : "bg-black/25 hover:bg-black/40",
                  )}
                  onClick={() => setDraft({ _tag: "text", text: "", background: 0 })}
                />
                <IconButton
                  label={t("story.fromGallery")}
                  icon="image"
                  className="h-10 w-10 rounded-full bg-black/25 text-white backdrop-blur-md hover:bg-black/40 hover:text-white"
                  onClick={pickMedia}
                />
              </>
            ) : null}
          </header>
          {draft ? (
            <footer
              className="relative mt-auto flex items-center gap-2 bg-gradient-to-t from-black/50 to-transparent px-3 pt-6 pb-3"
              style={mobile ? { paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" } : undefined}
            >
              <input
                value={caption}
                maxLength={STORY_CAPTION_MAX}
                onChange={(e) => setCaption(e.currentTarget.value)}
                placeholder={t("story.caption")}
                aria-label={t("story.caption")}
                dir="auto"
                className="h-11 min-w-0 flex-1 rounded-full border border-white/30 bg-black/30 px-4 text-sm text-white outline-none backdrop-blur-md placeholder:text-white/70 focus:border-white/70"
              />
              <IconButton
                label={t("story.next")}
                icon="send"
                disabled={!ready}
                className="h-11 w-11 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent)] hover:text-[var(--accent-ink)] disabled:opacity-50"
                onClick={() => setSettings(true)}
              />
            </footer>
          ) : null}
          {settings && draft ? (
            <SettingsSheet groupId={groupId} draft={draft} caption={caption} onBack={() => setSettings(false)} />
          ) : null}
        </div>
      </div>
    </Layer>
  )
}

/** The first step: a text card, or a photo or video from the gallery. */
const Start = ({ onText, onMedia }: { onText: () => void; onMedia: () => void }) => (
  <div
    className="flex flex-1 flex-col items-center justify-center gap-4 p-8"
    style={{ background: storyBackground(1) }}
  >
    <h2 className="mb-2 text-xl font-semibold">{t("story.new")}</h2>
    <button
      type="button"
      onClick={onMedia}
      className="flex w-full max-w-64 items-center gap-3 rounded-2xl bg-white/15 px-4 py-3.5 text-start backdrop-blur-md hover:bg-white/25"
    >
      <Icon name="image" size={22} />
      <span className="flex-1 font-medium">{t("story.fromGallery")}</span>
    </button>
    <button
      type="button"
      onClick={onText}
      className="flex w-full max-w-64 items-center gap-3 rounded-2xl bg-white/15 px-4 py-3.5 text-start backdrop-blur-md hover:bg-white/25"
    >
      <Icon name="type" size={22} />
      <span className="flex-1 font-medium">{t("story.textCard")}</span>
    </button>
  </div>
)

/** The story as it will look: the photo or video, or the text card being written with its background swatches. */
const Preview = ({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) => {
  if (draft._tag === "media")
    return (
      <div className="absolute inset-0">
        {draft.file.kind === "video" ? (
          <StoryVideo url={draft.file.uri} paused={false} />
        ) : (
          <img src={draft.file.uri} alt="" className="h-full w-full object-cover" />
        )}
      </div>
    )
  return (
    <div className="absolute inset-0 flex flex-col" style={{ background: storyBackground(draft.background) }}>
      <div className="flex flex-1 items-center justify-center px-8">
        <textarea
          autoFocus
          value={draft.text}
          maxLength={STORY_TEXT_MAX}
          onChange={(e) => setDraft({ ...draft, text: e.currentTarget.value })}
          placeholder={t("story.textPlaceholder")}
          aria-label={t("story.textCard")}
          dir="auto"
          rows={3}
          style={{ textAlign: "center" }}
          className="w-full resize-none bg-transparent text-center text-[26px] leading-snug font-semibold text-white outline-none placeholder:text-white/60 [text-shadow:0_1px_8px_rgba(0,0,0,.25)]"
        />
      </div>
      <div role="radiogroup" aria-label={t("story.background")} className="mb-20 flex justify-center gap-2.5 px-4">
        {STORY_BACKGROUNDS.map(([a, b], i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={draft.background === i}
            aria-label={t("story.backgroundN", { n: i + 1 })}
            onClick={() => setDraft({ ...draft, background: i })}
            className={cn(
              "h-7 w-7 rounded-full ring-2 transition-transform",
              draft.background === i ? "scale-110 ring-white" : "ring-white/40",
            )}
            style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}
          />
        ))}
      </div>
    </div>
  )
}

type Pick = { readonly kind: "except" | "close" | "selected" | "groups" } | null

/** Story settings: audience (person stories), Lasts, Keep on profile, Allow saving, Post story. */
const SettingsSheet = ({
  groupId,
  draft,
  caption,
  onBack,
}: {
  groupId: string | null
  draft: Draft
  caption: string
  onBack: () => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const settings = store.stories?.settings
  const [tag, setTag] = useState<AudienceTag>("contacts")
  const [except, setExcept] = useState<ReadonlyArray<string>>([])
  const [selected, setSelected] = useState<ReadonlyArray<string>>([])
  const [groups, setGroups] = useState<ReadonlyArray<string>>([])
  const [hours, setHours] = useState<StoryHours>(24)
  const [keep, setKeep] = useState(false)
  const [saving, setSaving] = useState(true)
  const [picking, setPicking] = useState<Pick>(null)
  const [posting, setPosting] = useState(false)
  const closeList = settings?.closeFriends ?? []
  const dir = directory(store)
  const names = (ids: ReadonlyArray<string>) =>
    ids
      .map((id) => dir.get(id)?.name.split(" ")[0])
      .filter(Boolean)
      .join(", ")
  const groupName = (id: string) => {
    const row = store.home.find((r) => r.type === "group" && r.group.id === id)
    return row?.type === "group" ? row.group.name : ""
  }

  const audience = (): StoryAudience | null => {
    if (groupId) return null
    switch (tag) {
      case "contacts":
        return { _tag: "contacts", except: except as never }
      case "closeFriends":
        return { _tag: "closeFriends" }
      case "selected":
        return { _tag: "selected", personIds: selected as never }
      case "groups":
        return { _tag: "groups", groupIds: groups as never }
    }
  }
  const valid =
    groupId !== null ||
    (tag === "selected"
      ? selected.length > 0
      : tag === "groups"
        ? groups.length > 0
        : tag === "closeFriends"
          ? closeList.length > 0
          : true)

  const post = async () => {
    setPosting(true)
    try {
      let content: NewStoryContent
      if (draft._tag === "media") {
        const blob = await (await fetch(draft.file.uri)).blob()
        const media = await session.upload(typedBlob(blob, draft.file.type), uploadMetaOf(draft.file))
        content = { _tag: "media", mediaId: media.id }
      } else content = { _tag: "text", text: draft.text.trim(), background: draft.background }
      const story = await session.call("stories.post", {
        content,
        caption: caption.trim(),
        audience: audience(),
        groupId: groupId as never,
        hours,
        keepOnProfile: keep,
        allowSaving: saving,
      })
      storyActions(session).posted(story)
      setUi({ storyComposer: null })
      toast(t("story.posted"))
    } catch (e) {
      toast((e as Error).message)
      setPosting(false)
    }
  }

  if (picking)
    return (
      <Sheet label={t(`story.pick.${picking.kind}`)} onBack={() => setPicking(null)}>
        {picking.kind === "groups" ? (
          <GroupPicker value={groups} onChange={setGroups} />
        ) : (
          <PeoplePicker
            value={picking.kind === "except" ? except : picking.kind === "selected" ? selected : closeList}
            onChange={(ids) =>
              picking.kind === "except"
                ? setExcept(ids)
                : picking.kind === "selected"
                  ? setSelected(ids)
                  : void storyActions(session)
                      .setCloseFriends(ids)
                      .catch((e: Error) => toast(e.message))
            }
          />
        )}
      </Sheet>
    )

  const radio = (value: AudienceTag, label: string, sub: string, kind: NonNullable<Pick>["kind"], green = false) => {
    const on = tag === value
    return (
      <li className="flex items-center border-b border-[var(--rule)] last:border-b-0">
        <button
          type="button"
          role="radio"
          aria-checked={on}
          onClick={() => setTag(value)}
          className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3.5 py-2 text-start hover:bg-[var(--hover)]"
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
              on ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "border border-[var(--rule-strong)]",
            )}
          >
            {on ? <span className="h-2 w-2 rounded-full bg-current" /> : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className={cn("block text-[15px] font-medium", green && "text-[#16a34a]")}>{label}</span>
            <span className="block truncate text-xs text-[var(--muted)]">{sub}</span>
          </span>
        </button>
        <button
          type="button"
          aria-label={t(`story.pick.${kind}`)}
          onClick={() => {
            setTag(value)
            setPicking({ kind })
          }}
          className="flex h-14 w-11 shrink-0 items-center justify-center text-[var(--muted)] hover:text-[var(--ink)]"
        >
          <Icon name="chevronRight" size={18} className="rtl:-scale-x-100" />
        </button>
      </li>
    )
  }

  return (
    <Sheet label={t("story.settings")} onBack={onBack}>
      <div className="flex flex-col gap-5">
        {groupId ? (
          <p className="text-sm text-[var(--muted)]">{t("story.groupAudience", { name: groupName(groupId) })}</p>
        ) : (
          <section aria-label={t("story.audience")}>
            <h3 className="px-1 pb-2 text-[13px] font-medium text-[var(--muted)]">{t("story.audience")}</h3>
            <ul
              role="radiogroup"
              aria-label={t("story.audience")}
              className="overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)]"
            >
              {radio(
                "contacts",
                t("story.audience.contacts"),
                except.length > 0 ? t("story.contactsExcept", { count: except.length }) : t("story.contactsAll"),
                "except",
              )}
              {radio(
                "closeFriends",
                t("story.audience.closeFriends"),
                t("story.people", { count: closeList.length }),
                "close",
                true,
              )}
              {radio(
                "selected",
                t("story.audience.selected"),
                selected.length > 0 ? names(selected) : t("story.choosePeople"),
                "selected",
              )}
              {radio(
                "groups",
                t("story.audience.groups"),
                groups.length > 0 ? groups.map(groupName).join(", ") : t("story.chooseGroups"),
                "groups",
              )}
            </ul>
          </section>
        )}
        <section aria-label={t("story.lasts")}>
          <h3 className="px-1 pb-2 text-[13px] font-medium text-[var(--muted)]">{t("story.lasts")}</h3>
          <div role="radiogroup" aria-label={t("story.lasts")} className="flex gap-2">
            {STORY_HOURS.map((h) => (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={hours === h}
                onClick={() => setHours(h)}
                className={cn(
                  "h-9 flex-1 rounded-full text-sm font-medium transition-colors",
                  hours === h
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "bg-[var(--surface-2)] text-[var(--ink-2)] hover:bg-[var(--hover)]",
                )}
              >
                {t("story.hoursShort", { count: h })}
              </button>
            ))}
          </div>
        </section>
        <ul className="overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)]">
          <li className="flex min-h-14 items-center gap-3 border-b border-[var(--rule)] px-3.5 py-2">
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{t("story.keep")}</span>
              <span className="block text-xs text-[var(--muted)]">{t("story.keepAbout")}</span>
            </span>
            <Switch checked={keep} onCheckedChange={setKeep} label={t("story.keep")} />
          </li>
          <li className="flex min-h-14 items-center gap-3 px-3.5 py-2">
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{t("story.allowSaving")}</span>
              <span className="block text-xs text-[var(--muted)]">{t("story.allowSavingAbout")}</span>
            </span>
            <Switch checked={saving} onCheckedChange={setSaving} label={t("story.allowSaving")} />
          </li>
        </ul>
        <Button
          variant="primary"
          className="h-11 w-full rounded-full"
          disabled={!valid || posting}
          onClick={() => void post()}
        >
          {posting ? t("story.posting") : t("story.post")}
        </Button>
      </div>
    </Sheet>
  )
}

/** A sheet over the story preview, with Back. */
const Sheet = ({ label, onBack, children }: { label: string; onBack: () => void; children: ReactNode }) => (
  <div className="absolute inset-0 z-10 flex flex-col justify-end bg-black/40" onClick={onBack}>
    <section
      aria-label={label}
      className="enter-rise flex max-h-[88%] flex-col overflow-hidden rounded-t-2xl bg-[var(--bg)] text-[var(--ink)] shadow-[var(--shadow)]"
      onClick={(e) => e.stopPropagation()}
    >
      <header className="flex items-center gap-1 border-b border-[var(--rule)] px-2 py-2">
        <IconButton label={t("common.back")} icon="back" className="rtl:-scale-x-100" onClick={onBack} />
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{label}</h2>
      </header>
      <div className="min-h-0 overflow-y-auto p-4">{children}</div>
    </section>
  </div>
)

/** People I know (Contacts, Chats, Groups), ticked or not; a search narrows them. */
export const PeoplePicker = ({
  value,
  onChange,
}: {
  value: ReadonlyArray<string>
  onChange: (ids: ReadonlyArray<string>) => void
}) => {
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const me = store.me?.person.id
  const people = [...directory(store).values()]
    .filter((w) => !w.bot && w.id !== me)
    .sort((a, b) => a.name.localeCompare(b.name))
  const q = query.trim().toLowerCase()
  const shown = q ? people.filter((p) => p.name.toLowerCase().includes(q) || p.handle.includes(q)) : people
  const on = new Set(value)
  return (
    <div className="flex flex-col gap-3">
      <SearchField label={t("story.searchPeople")} value={query} onChange={setQuery} />
      <ul className="flex flex-col">
        {shown.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              role="checkbox"
              aria-checked={on.has(p.id)}
              onClick={() => onChange(on.has(p.id) ? value.filter((x) => x !== p.id) : [...value, p.id])}
              className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start hover:bg-[var(--hover)]"
            >
              <WhoAvatar who={p} size={36} />
              <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-medium">
                {p.name}
              </span>
              <Tick on={on.has(p.id)} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

const GroupPicker = ({
  value,
  onChange,
}: {
  value: ReadonlyArray<string>
  onChange: (ids: ReadonlyArray<string>) => void
}) => {
  const { store } = useSessionState()
  const on = new Set(value)
  const groups = store.home.flatMap((r) => (r.type === "group" ? [r.group] : []))
  return (
    <ul className="flex flex-col">
      {groups.map((g) => (
        <li key={g.id}>
          <button
            type="button"
            role="checkbox"
            aria-checked={on.has(g.id)}
            onClick={() => onChange(on.has(g.id) ? value.filter((x) => x !== g.id) : [...value, g.id])}
            className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start hover:bg-[var(--hover)]"
          >
            <GroupAvatar group={g} size={36} />
            <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-medium">
              {g.name}
            </span>
            <Tick on={on.has(g.id)} />
          </button>
        </li>
      ))}
    </ul>
  )
}

const Tick = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    className={cn(
      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
      on ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "border border-[var(--rule-strong)]",
    )}
  >
    {on ? <Icon name="check" size={12} /> : null}
  </span>
)
