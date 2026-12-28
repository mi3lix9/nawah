// New Bot (sheet `NewBot`): four questions, a page each, and the gallery of templates and a template's preview as pages of
// the same window, so what was picked on one page stays on the next.
import {
  botHandleInput,
  canUseTemplate,
  createBot,
  EMPTY_NEW_BOT,
  firstRoomOf,
  loadTemplate,
  modelKey,
  type NewBotForm,
  newBotModes,
  placesOn,
  templateChangedTo,
  templateKey,
  type TemplatePlace,
} from "@nawah/client"
import { type TemplatePreview, TemplateRef } from "@nawah/contracts"
import { Schema } from "effect"
import { useEffect, useRef, useState } from "react"
import { conversationHref, goHome, navigate, roomHref } from "../../app/nav.ts"
import { getUi, type NewBotPage, openSheet, type Sheet, setDraft } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, Empty, Skeleton, useToast } from "../../ui/index.ts"
import { deviceZone } from "../agents/data.ts"
import { anyAvatar } from "../bot/avatar/AvatarPicker.tsx"
import { Note, Page, SmallButton } from "../bot/settings/parts.tsx"
import { loadMePage } from "../settings/data.ts"
import { photoKey, putPhoto } from "../settings/photo.ts"
import { ConnectPage } from "./Connect.tsx"
import { Gallery, LinkPage, useGallery } from "./Gallery.tsx"
import { usePageFocus, Window } from "./parts.tsx"
import { Preview, ReadPage } from "./Preview.tsx"
import { ComputerStep, JobStep, NameStep, WhoStep } from "./Steps.tsx"

const isRef = Schema.is(TemplateRef)

type NewBotSheet = Extract<Sheet, { _tag: "NewBot" }>

/** One page back; null on the first one. */
export const backInNewBot = (s: NewBotSheet): NewBotSheet | null => {
  const [first, ...rest] = s.pages
  return rest.length === 0 ? null : { ...s, pages: [first, ...rest.slice(0, -1)] }
}

const pageKey = (page: NewBotPage) =>
  page._tag === "preview"
    ? `preview ${templateKey(page.ref)}`
    : page._tag === "read"
      ? `read ${page.place.part} ${page.place.file} ${page.place.line}`
      : page._tag

/** The questions, in order: the dots in the bar. */
const STEPS = ["job", "kind", "name", "make"] as const

const Dots = ({ at }: { at: number }) => (
  <span role="img" aria-label={t("newBot.step", { n: at + 1, total: STEPS.length })} className="flex gap-1.5 px-2">
    {STEPS.map((step, i) => (
      <i key={step} className={cn("h-2 rounded-pill", i === at ? "w-6 bg-accent" : "w-2 bg-rule-strong")} />
    ))}
  </span>
)

// ---- the window --------------------------------------------------------------------------------------------

export const NewBot = ({ s }: { s: NewBotSheet }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const gallery = useGallery()
  const page = s.pages.at(-1)!
  const titleRef = usePageFocus(pageKey(page))
  const [form, setForm] = useState<NewBotForm>(() => ({
    ...EMPTY_NEW_BOT,
    avatar: anyAvatar(),
    ...(s.homeGroupId ? { kind: "group", homeGroupId: s.homeGroupId as never } : {}),
  }))
  const [photo, setPhoto] = useState<string | null>(null)
  /** What was picked to make the Bot from, exactly as it was shown. */
  const [template, setTemplate] = useState<TemplatePreview | null>(null)
  /** Templates as they were last shown, by key. */
  const [previews, setPreviews] = useState<
    Readonly<Record<string, TemplatePreview | "gone" | { readonly error: string }>>
  >({})
  /** Previews that came with their content (a link, a file, a newer version): not asked for again. */
  const given = useRef(new Set<string>())
  /** The one that turned out to be another version when the Bot was made. */
  const [changed, setChanged] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => void loadMePage(session).catch(() => {}), [session])
  const model = store.models[form.connectorId ?? ""]?.find((x) => modelKey(x.selection) === modelKey(form.model))
  const mode = newBotModes(store, form.runtimeMode, model)
  // Where only one of the two places is possible on this computer, it is that one; my own choice is kept for another.
  const computer = store.connectors.find((c) => c.id === form.connectorId)
  const places = computer && placesOn(computer, template)
  const place = !places || places[form.place] ? form.place : places.own ? "own" : "project"
  const shown: NewBotForm = { ...form, runtimeMode: mode.stored, place }

  const set = (patch: Partial<NewBotForm>) => setForm((f) => ({ ...f, ...patch }))
  const go = (next: NewBotPage) => openSheet({ ...s, pages: [...s.pages, next] })
  const before = backInNewBot(s)
  const back = () => openSheet(before)

  const load = (ref: TemplateRef) => {
    const key = templateKey(ref)
    // Not an address of a template: the server wouldn't take it, however often it is asked.
    if (!isRef(ref)) return setPreviews((p) => ({ ...p, [key]: "gone" }))
    session
      .run((call) => loadTemplate(call, ref))
      .then(
        (got) => setPreviews((p) => ({ ...p, [key]: got })),
        (e: Error & { _tag?: string }) =>
          setPreviews((p) => ({ ...p, [key]: e._tag === "NotFound" ? "gone" : { error: e.message } })),
      )
  }
  const open = (ref: TemplateRef) => {
    setChanged(null)
    // The gallery's own are asked for again each time: what is shown is what the Bot is made from.
    given.current.delete(templateKey(ref))
    setPreviews(({ [templateKey(ref)]: _, ...rest }) => rest)
    go({ _tag: "preview", ref })
  }
  const give = (found: TemplatePreview) => {
    given.current.add(templateKey(found.ref))
    setPreviews((p) => ({ ...p, [templateKey(found.ref)]: found }))
  }
  const show = (found: TemplatePreview) => {
    setChanged(null)
    give(found)
    go({ _tag: "preview", ref: found.ref })
  }
  const ref = page._tag === "preview" || page._tag === "read" ? page.ref : null
  const key = ref && templateKey(ref)
  const loaded = key ? previews[key] : undefined
  useEffect(() => {
    if (ref && key && previews[key] === undefined && !given.current.has(key)) load(ref)
  }, [key, loaded === undefined])
  const preview = loaded && loaded !== "gone" && !("error" in loaded) ? loaded : null

  /** From the preview on: what it does is known, so who it is for comes next. */
  const use = (picked: TemplatePreview) => {
    if (!canUseTemplate(picked)) return
    setTemplate(picked)
    setError(null)
    const { name } = picked.package
    setPhoto(null)
    set({
      // A template with a photo looks like it, unless another look is picked.
      avatar: picked.package.photo ? null : anyAvatar(),
      displayName: name,
      handle: botHandleInput(name),
      soul: "",
      instructions: "",
      ...(picked.needsOwnFolder ? { place: "own" as const, projectId: null } : {}),
    })
    go({ _tag: "kind" })
  }

  /** The template may be another version by now, or taken down: shows it as it is, to be read again. */
  const showNewer = async (): Promise<boolean> => {
    const now = template && (await session.run((call) => templateChangedTo(call, template)).catch(() => null))
    if (!now) return false
    setTemplate(null)
    give(now)
    setChanged(templateKey(now.ref))
    const from = s.pages.filter((p) => p._tag === "job" || p._tag === "gallery" || p._tag === "link")
    openSheet({ ...s, pages: [...from, { _tag: "preview", ref: now.ref }] as never })
    return true
  }

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      if (await showNewer()) return
      const bot = await session.run((call) => createBot(call, shown, template, deviceZone()))
      if (photo)
        await session.call("bots.setPhoto", { botId: bot.id, photo: { contentType: "image/jpeg", data: photo } }).then(
          (next) => putPhoto(photoKey(next), `data:image/jpeg;base64,${photo}`),
          // The Bot is made: its photo can be set again in its settings.
          (e: Error) => toast(e.message),
        )
      const task = template?.package.firstTask ?? null
      void loadMePage(session).catch(() => {})
      // A server from before kinds makes a Bot for everywhere, whatever was asked.
      if (bot.kind !== shown.kind) toast(t("gal.updateServer"))
      const room = bot.kind === "group" ? await roomOf(bot) : null
      if (room) {
        openSheet(null)
        if (task) offerTask(room.conversationId, `@${bot.handle} ${task}`)
        void navigate(roomHref(room.groupId, room.roomId))
      } else if (bot.kind !== "group") {
        const chat = await session.call("bots.openChat", { botId: bot.id })
        openSheet(null)
        if (task) {
          offerTask(chat.id, task)
        }
        void navigate(conversationHref(chat.id))
      } else openSheet(null)
    } catch (e) {
      if (!(await showNewer())) setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  /** The Group's first room; the Group is asked for when it isn't loaded. */
  const roomOf = async (bot: Parameters<typeof firstRoomOf>[1]) => {
    const known = firstRoomOf(session.getState().store, bot)
    if (known || bot.homeGroupId === null) return known
    const view = await session.call("groups.get", { groupId: bot.homeGroupId }).catch(() => null)
    return view && firstRoomOf({ groups: { [view.group.id]: view } } as never, bot)
  }

  const read = (place: TemplatePlace) => ref && go({ _tag: "read", ref, place })
  const step = STEPS.findIndex((x) => x === page._tag)
  const steps = { form: shown, set, template, titleRef }
  return (
    <Window
      title={t(
        step >= 0
          ? "newBot.title"
          : page._tag === "connect"
            ? "newBot.connect"
            : page._tag === "gallery"
              ? "gal.gallery"
              : page._tag === "link"
                ? "gal.linkTitle"
                : "gal.preview",
      )}
      back={before && back}
      place={pageKey(page)}
      end={step >= 0 ? <Dots at={step} /> : undefined}
    >
      {page._tag === "job" ? (
        <JobStep {...steps} next={() => go({ _tag: "kind" })} gallery={() => go({ _tag: "gallery" })} />
      ) : page._tag === "kind" ? (
        <WhoStep
          {...steps}
          next={() => go({ _tag: "name" })}
          dropTemplate={() => {
            setTemplate(null)
            set({ displayName: "", handle: "", avatar: form.avatar ?? anyAvatar() })
            openSheet({ ...s, pages: [{ _tag: "job" }] })
          }}
        />
      ) : page._tag === "name" ? (
        <NameStep
          {...steps}
          next={() => go({ _tag: "make" })}
          photo={photo}
          setPhoto={setPhoto}
          templatePhoto={
            template?.package.photo
              ? `data:${template.package.photo.mediaType};base64,${template.package.photo.data}`
              : null
          }
        />
      ) : page._tag === "make" ? (
        <ComputerStep
          {...steps}
          next={() => void create()}
          runs={mode.runs}
          busy={busy}
          error={error}
          connect={() => go({ _tag: "connect" })}
        />
      ) : page._tag === "connect" ? (
        <ConnectPage done={before ? back : () => openSheet(null)} titleRef={titleRef} />
      ) : page._tag === "gallery" ? (
        <Gallery state={gallery} open={open} openLink={() => go({ _tag: "link" })} />
      ) : page._tag === "link" ? (
        <LinkPage open={show} titleRef={titleRef} />
      ) : preview === null ? (
        <Page>
          {loaded === "gone" ? (
            <Empty icon="search" title={t("gal.gone")} text={t("gal.goneText")} />
          ) : loaded && "error" in loaded ? (
            <Note action={<SmallButton onClick={() => load(page.ref)}>{t("bs.retry")}</SmallButton>}>
              {t("gal.cantOpen")} <span dir="auto">{loaded.error}</span>
            </Note>
          ) : (
            <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-3">
              <Skeleton className="h-14 rounded-card" />
              <Skeleton className="h-12 rounded-card" />
              <Skeleton className="h-48 rounded-card" />
            </div>
          )}
        </Page>
      ) : page._tag === "preview" ? (
        <Preview template={preview} changed={changed === key} go={read} use={() => use(preview)} titleRef={titleRef} />
      ) : (
        <ReadPage pkg={preview.package} place={page.place} titleRef={titleRef} />
      )}
    </Window>
  )
}

/** The template's first task in the composer, unless something is written there; its owner sends it, or not. */
const offerTask = (conversationId: string, task: string) => {
  if (!getUi().drafts[conversationId]?.trim()) setDraft(conversationId, task)
}

/** `/bots/t/:id`: the template's preview over my chats. */
export const BotTemplateRoute = ({ id }: { id: string }) => {
  useEffect(() => {
    openSheet({ _tag: "NewBot", pages: [{ _tag: "preview", ref: { _tag: "server", id: id as never } }] })
    goHome()
  }, [id])
  return null
}
