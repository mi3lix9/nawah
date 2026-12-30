// The ＋ of the composer and everything behind it: one sheet that goes from the list of what can be added to each step and
// back. Photos and files dropped or pasted on the conversation come in at the last step.
import { allowedAttachTabs, type AttachTab } from "@nawah/client"
import { MAX_ALBUM, type NewContent } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react"
import { setUi, useUi } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { boxOf } from "../../../motion/index.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { cn, Icon, IconButton, type IconName, KeepLive, Layer, press, Sheet, useToast } from "../../../ui/index.ts"
import { keepFocus } from "../composer/Over.tsx"
import { launch } from "../composer/flight.ts"
import { draftTarget, sendContent } from "../composer/send.ts"
import { touchKeyboard } from "../composer/touch"
import { addTo, afterSend, type Batch, NO_BATCH, without } from "./batch.ts"
import { useFileDrop } from "./drop"
import { useContact, usePlace, usePoll, useTodo } from "./forms.tsx"
import { type Permission, PermissionButtons, PermissionSteps } from "./PermissionSheet.tsx"
import { usePhotos, useRecent } from "./photos.tsx"
import { release } from "./release" // no extension: the platform file wins
import { exportRecent, pickFiles, pickGallery, takePhoto } from "./pick.ts"
import type { Picked } from "./picked.ts"
import { useReady } from "./ready.tsx"
import type { StepParts } from "./step.ts"

type Step = "menu" | "photos" | "ready" | "location" | "contact" | "poll" | "todo" | { readonly off: Permission }
const web = process.env.ONE_PLATFORM === "web"

type Tile = {
  readonly icon: IconName
  readonly label: string
  readonly needs: AttachTab | null
  readonly go: () => void
}

interface Props {
  readonly draftKey: string
  /** An element of the conversation whose files these are: a drop anywhere on it counts. */
  readonly pane: RefObject<HTMLElement | null>
  /** Files dropped and pasted come here now. */
  readonly drop: boolean
}

/** A sheet that was opened, and in which conversation: what is under way in it goes there or nowhere. */
interface Opened {
  readonly n: number
  readonly place: string
  readonly tabs: ReadonlyArray<AttachTab>
  readonly open: boolean
  readonly given: ReadonlyArray<Picked>
  /** The words that were under them, when they come back to be changed. */
  readonly caption: string
}
/** Long enough for a sheet to leave the screen. */
const GONE_MS = 1000

export const useAdding = (p: Props): { readonly button: ReactNode; readonly node: ReactNode } => {
  const { store } = useSessionState()
  const target = draftTarget(store, p.draftKey)
  const tabs = target ? allowedAttachTabs(store, target.conversationId) : []
  const plus = useRef<HTMLButtonElement>(null)
  const count = useRef(0)
  // Each opening is a new sheet: nothing of the last one is left in its forms. One left open when I go elsewhere is still
  // there when I am back.
  const [sheets, setSheets] = useState<ReadonlyArray<Opened>>([])
  const place = p.draftKey
  const show = (given: ReadonlyArray<Picked>, caption = "") =>
    setSheets((all) => {
      const now = all.find((x) => x.place === place && x.open)
      return now
        ? all.map((x) => (x === now ? { ...x, given } : x))
        : [...all, { n: ++count.current, place, tabs, open: true, given, caption }]
    })
  const close = (n: number) => {
    setSheets((all) => all.map((x) => (x.n === n ? { ...x, open: false } : x)))
    setTimeout(() => setSheets((all) => all.filter((x) => x.n !== n)), GONE_MS)
  }
  const back = useUi((u) => (u.filesBack?.key === place ? u.filesBack : null))
  useEffect(() => {
    if (back === null) return
    setUi({ filesBack: null })
    show(back.files, back.caption)
    // `show` is new each time and reads only the place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [back])
  const over = useFileDrop(p.drop && tabs.includes("gallery"), p.pane, show)
  return {
    button: (
      <IconButton
        ref={plus}
        label={t("write.add")}
        icon="plus"
        data-attach=""
        aria-haspopup="dialog"
        onMouseDown={keepFocus}
        onClick={() => show([])}
      />
    ),
    node: (
      <>
        {sheets.map((x) => (
          <AddSheet
            key={x.n}
            draftKey={x.place}
            pane={p.pane}
            onLong={() => setUi({ fullEditor: x.place })}
            tabs={x.tabs}
            anchor={plus}
            open={x.open && x.place === place}
            given={x.given}
            caption={x.caption}
            onClose={() => close(x.n)}
          />
        ))}
        {over ? <DropHere pane={p.pane} /> : null}
      </>
    ),
  }
}

/** Over the conversation while files are dragged on it. */
const DropHere = ({ pane }: { pane: RefObject<HTMLElement | null> }) => {
  const [box] = useState(() => {
    const el = pane.current?.closest("[data-pane]") ?? pane.current
    return el ? boxOf(el) : null
  })
  if (!box) return null
  return (
    <Layer>
      <div
        role="status"
        data-drop=""
        className="pointer-events-none fixed flex flex-col items-center justify-center gap-1.5 rounded-card border-2 border-dashed border-accent bg-[color-mix(in_srgb,var(--bg)_88%,transparent)] p-6 text-center"
        style={{ left: box.x + 8, top: box.y + 8, width: box.width - 16, height: box.height - 16 }}
      >
        <Icon name="image" size={40} className="text-accent-text" />
        <b className="text-title">{t("add.drop")}</b>
        <span className="text-ink-2">{t("add.dropText", { max: formatNumber(MAX_ALBUM) })}</span>
      </div>
    </Layer>
  )
}

const AddSheet = ({
  draftKey,
  pane,
  tabs,
  anchor,
  open,
  given,
  caption,
  onLong,
  onClose,
}: Omit<Props, "drop"> & {
  onLong: () => void
  tabs: ReadonlyArray<AttachTab>
  anchor: RefObject<HTMLButtonElement | null>
  open: boolean
  /** What was dropped or pasted; new ones join what is there. */
  given: ReadonlyArray<Picked>
  caption: string
  onClose: () => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [step, setStep] = useState<Step>(given.length > 0 ? "ready" : "menu")
  const [batch, setBatch] = useState<Batch>(NO_BATCH)
  const direct = useRef(given.length > 0)
  const fail = (e: unknown) => toast(e instanceof Error && e.message ? e.message : t("common.error"))

  const add = (picked: ReadonlyArray<Picked>) => {
    if (picked.length === 0) return
    setBatch((b) => addTo(b, picked, store.server.rules))
    setStep("ready")
  }
  useEffect(() => add(given), [given])

  // Whatever was chosen and never sent is let go of with the sheet.
  const held = useRef(new Map<string, string>())
  useEffect(() => {
    const now = new Map([...batch.files, ...batch.rest, ...batch.tooBig].map((f) => [f.key, f.uri]))
    for (const [key, uri] of held.current) if (!now.has(key)) release(uri)
    held.current = now
  }, [batch])
  useEffect(() => () => held.current.forEach((uri) => release(uri)), [])

  const send = (what: Parameters<typeof sendContent>[2], caption = "") => {
    launch(draftKey, pane.current)
    if (sendContent(session, draftKey, what, caption)) return true
    toast(t("common.error"))
    return false
  }
  const content = (c: NewContent) => {
    if (send({ content: c })) onClose()
  }
  const files = () => void pickFiles("file").then(add, fail)
  const gallery = () => void pickGallery().then(add, fail)
  const camera = () =>
    void takePhoto().then((x) => (x === "off" ? setStep({ off: "camera" }) : x ? add([x]) : undefined), fail)

  const { recent, again } = useRecent(open)
  const ready = useReady({
    batch,
    words: caption,
    onRemove: (key) => {
      const left = without(batch, key)
      setBatch(left)
      if (left.files.length === 0) {
        if (direct.current) onClose()
        else setStep("menu")
      }
    },
    onMore: () => {
      const first = batch.files[0]
      if (first && first.kind !== "image" && first.kind !== "video") files()
      else gallery()
    },
    onSend: (caption) => {
      if (!send({ files: batch.files }, caption)) return
      // These are the message's now.
      for (const f of batch.files) held.current.delete(f.key)
      const next = afterSend(batch)
      setBatch(next)
      if (next.files.length === 0) onClose()
    },
  })
  const photos = usePhotos({
    recent,
    again,
    onPicked: add,
    onBrowse: gallery,
    onOff: () => setStep({ off: "photos" }),
  })
  const poll = usePoll(content)
  const todo = useTodo(content)
  const place = usePlace(content, () => setStep({ off: "location" }), open && step === "location")
  const contact = useContact(content, step === "contact")

  const tiles: ReadonlyArray<Tile> = [
    { icon: "image", label: t("add.photos"), needs: "gallery", go: web ? gallery : () => setStep("photos") },
    // A computer's browser would only open its files again.
    ...(touchKeyboard()
      ? [{ icon: "camera", label: t("add.camera"), needs: "gallery", go: camera } satisfies Tile]
      : []),
    { icon: "file", label: t("add.file"), needs: "file", go: files },
    { icon: "mapPin", label: t("add.location"), needs: "location", go: () => setStep("location") },
    { icon: "user", label: t("add.contact"), needs: "contact", go: () => setStep("contact") },
    { icon: "poll", label: t("add.poll"), needs: "poll", go: () => setStep("poll") },
    { icon: "todo", label: t("add.todo"), needs: "todo", go: () => setStep("todo") },
    {
      icon: "type",
      label: t("add.long"),
      needs: null,
      go: () => {
        onClose()
        onLong()
      },
    },
  ]
  const menu: StepParts = {
    title: t("add.title"),
    foot: null,
    body: (
      <>
        {recent && recent.length > 0 && tabs.includes("gallery") ? (
          <div className="flex shrink-0 gap-2 overflow-x-auto px-2 pb-2 [scrollbar-width:none]">
            <KeepLive />
            {recent.slice(0, 12).map((r, i) => (
              <button
                key={r.key}
                type="button"
                aria-label={t(r.video ? "add.videoN" : "add.photoN", { n: i + 1 })}
                className={cn("h-21 w-21 shrink-0 overflow-hidden rounded-control bg-field", press)}
                onClick={() => void exportRecent(r).then((f) => add([f]), fail)}
              >
                <img src={r.uri} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        ) : null}
        <div className="grid grid-cols-4 gap-2 p-2">
          {tiles
            .filter((x) => x.needs === null || tabs.includes(x.needs))
            .map((x) => (
              <button
                key={x.label}
                type="button"
                className={cn(
                  "flex min-h-21 flex-col items-center justify-start gap-1.5 rounded-control p-1 text-center text-aside leading-tight font-medium hover:bg-field",
                  press,
                )}
                onClick={x.go}
              >
                <span className="flex h-13 w-13 items-center justify-center rounded-card bg-accent-soft text-accent-text">
                  <Icon name={x.icon} size={24} />
                </span>
                {x.label}
              </button>
            ))}
        </div>
      </>
    ),
  }
  const parts: StepParts =
    typeof step === "object"
      ? {
          title: "",
          body: <PermissionSteps what={step.off} />,
          foot: <PermissionButtons onClose={onClose} />,
        }
      : { menu, photos, ready, poll, todo, location: place, contact }[step]

  const key = typeof step === "object" ? "off" : step
  const box = useRef<HTMLDivElement>(null)
  const was = useRef(key)
  // The step that opened this one is gone, and the keyboard with it.
  useEffect(() => {
    if (was.current === key) return
    was.current = key
    const first = box.current?.querySelector?.("[data-autofocus]") as HTMLElement | null | undefined
    if (first) return first.focus()
    box.current?.focus?.()
    // Android scrolls a box taller than the sheet to its end as it gets the focus: past the newest photos.
    const top = () => box.current?.scrollIntoView?.({ block: "start" })
    top()
    const frame = requestAnimationFrame(top)
    return () => cancelAnimationFrame(frame)
  }, [key])
  return (
    <Sheet
      label={parts.title || t("add.title")}
      title={parts.title}
      open={open}
      onCancel={onClose}
      anchor={step === "menu" ? anchor : undefined}
      side="top"
      align="start"
      sizeKey={key}
      foot={parts.foot}
      {...(step === "menu" || (step === "ready" && direct.current) ? {} : { onBack: () => setStep("menu") })}
    >
      <div ref={box} tabIndex={-1} className="flex flex-auto flex-col outline-none">
        {parts.body}
      </div>
    </Sheet>
  )
}
