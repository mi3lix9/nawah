// The phone attach sheet (Telegram's, design-refs/telegram-attach-*.png), drawn by the kit: half height, dragged up to
// full screen; the camera, then recent photos and videos with numbered select circles; a send bar with a caption
// once something is picked; the tabs along the bottom scroll sideways.
import { HScroll } from "./HScroll.tsx"
import { ATTACH_TABS, type AttachTab, attachInitial, attachReduce, formatDuration } from "@nawah/client"
import type { NewContent } from "@nawah/contracts"
import { useWindowSize } from "one"
import { Gestures, useGesture } from "one/gestures"
import { useValue } from "one/values"
import { useEffect, useReducer, useState } from "react"
import { t } from "../../../i18n.ts"
import { smooth, spring } from "../../../motion/index.ts"
import { cn, Icon, IconButton, type IconName, Layer, useDismiss, useToast } from "../../../ui/index.ts"
import { ContactForm, LocationForm, PollForm, TodoForm } from "./AttachForms.tsx"
import { exportRecent, pickFiles, pickGallery, type Recent, recentMedia, takePhoto } from "./pick.ts"
import type { Picked } from "./picked.ts"

export const TAB_ICON: Record<AttachTab, IconName> = {
  gallery: "image",
  file: "file",
  location: "mapPin",
  poll: "poll",
  todo: "todo",
  contact: "contact",
  audio: "music",
}

type Cell = { readonly key: string; readonly uri: string; readonly video: boolean; readonly durationMs: number } & (
  | { readonly picked: Picked }
  | { readonly recent: Recent }
)
const cellOf = (p: Picked): Cell => ({
  key: p.key,
  uri: p.uri,
  video: p.kind === "video",
  durationMs: p.durationMs ?? 0,
  picked: p,
})

export interface AttachSheetProps {
  readonly onClose: () => void
  /** Gallery picks with their caption: send now. */
  readonly onSendFiles: (files: ReadonlyArray<Picked>, caption: string) => void
  /** File or Audio picks: go to the preview. */
  readonly onFiles: (files: ReadonlyArray<Picked>) => void
  readonly onSendContent: (content: NewContent) => void
  /** The tabs this room allows (AttachMedia, CreatePolls); all of them when left out. */
  readonly tabs?: ReadonlyArray<AttachTab>
}

const Circle = ({ n }: { n: number | null }) => (
  <span
    className={cn(
      "flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-xs font-semibold",
      n === null ? "bg-black/20" : "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]",
    )}
  >
    {n}
  </span>
)

export const AttachSheet = (p: AttachSheetProps) => {
  useDismiss(p.onClose)
  const toast = useToast()
  const tabs = p.tabs ?? ATTACH_TABS
  const [s, dispatch] = useReducer(attachReduce<Cell>, attachInitial<Cell>())
  // Opens on the first tab the room allows (Gallery, unless media is off here).
  useEffect(() => {
    if (!tabs.includes(s.tab) && tabs[0]) dispatch({ _tag: "Tab", tab: tabs[0] })
  }, [])
  const [recent, setRecent] = useState<ReadonlyArray<Recent> | null>(null)
  const [added, setAdded] = useState<ReadonlyArray<Cell>>([])
  const [caption, setCaption] = useState("")
  const [busy, setBusy] = useState(false)
  const { width, height } = useWindowSize()
  const tile = Math.floor((width - 4) / 3)

  useEffect(() => {
    let live = true
    recentMedia().then(
      (r) => live && setRecent(r),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])

  // The handle drags: up opens the full screen, down goes back to half height, then closes.
  const drag = useValue(0)
  const handle = useGesture(
    Gestures.pan({
      outputs: { translationY: drag },
      onEnd: (e) => {
        void spring(drag, 0, smooth, e.velocity.y)
        if (e.translation.y < -40) dispatch({ _tag: "Expand", expanded: true })
        else if (e.translation.y > 60 && s.expanded) dispatch({ _tag: "Expand", expanded: false })
        else if (e.translation.y > 60) p.onClose()
      },
    }),
  )

  const fail = (e: unknown) => toast(e instanceof Error ? e.message : t("common.error"))
  const add = (picks: ReadonlyArray<Picked>) => {
    const cells = picks.map(cellOf)
    setAdded((a) => [...cells, ...a])
    for (const c of cells) dispatch({ _tag: "Toggle", item: c })
  }
  const camera = () => takePhoto().then((x) => (x ? add([x]) : toast(t("attach.cameraOff"))), fail)
  const browse = () => pickGallery().then(add, fail)
  const tab = (next: AttachTab) => {
    dispatch({ _tag: "Tab", tab: next })
    if (next === "poll" || next === "todo" || next === "location" || next === "contact")
      dispatch({ _tag: "Expand", expanded: true })
    // File and Audio are the system picker; it opens at once.
    if (next === "file" || next === "audio") void pickFiles(next).then((f) => f.length > 0 && p.onFiles(f), fail)
  }
  const send = async () => {
    setBusy(true)
    try {
      const files = await Promise.all(s.selected.map((c) => ("picked" in c ? c.picked : exportRecent(c.recent))))
      p.onSendFiles(files, caption)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const cells: ReadonlyArray<Cell> = [
    ...added,
    ...(recent ?? []).map((r) => ({ key: r.key, uri: r.uri, video: r.video, durationMs: r.durationMs, recent: r })),
  ]
  const gallery = (
    <div className="grid grid-cols-3 gap-0.5">
      <button
        type="button"
        aria-label={t("attach.camera")}
        className="relative flex items-center justify-center bg-[#1b1b1b] text-white"
        style={{ height: tile }}
        onClick={() => void camera()}
      >
        <Icon name="camera" size={30} />
      </button>
      {recent === null ? (
        <button
          type="button"
          className="flex flex-col items-center justify-center gap-1.5 bg-[var(--surface-2)] text-sm text-[var(--ink-2)]"
          style={{ height: tile }}
          onClick={() => void browse()}
        >
          <Icon name="image" size={26} />
          {t("attach.browse")}
        </button>
      ) : null}
      {cells.map((c) => {
        const at = s.selected.findIndex((x) => x.key === c.key)
        return (
          <button
            key={c.key}
            type="button"
            role="checkbox"
            aria-checked={at >= 0}
            aria-label={t("attach.select", { name: c.video ? t("media.video") : t("attach.tab.gallery") })}
            className="relative overflow-hidden bg-[var(--surface-2)]"
            style={{ height: tile }}
            onClick={() => dispatch({ _tag: "Toggle", item: c })}
          >
            {c.video ? (
              <span className="flex h-full w-full items-center justify-center bg-[#111] text-white/70">
                <Icon name="play" size={24} />
              </span>
            ) : (
              <img
                src={c.uri}
                alt=""
                className={cn("h-full w-full object-cover transition-transform", at >= 0 && "scale-90")}
              />
            )}
            <span className="absolute end-1.5 top-1.5">
              <Circle n={at >= 0 ? at + 1 : null} />
            </span>
            {c.video && c.durationMs > 0 ? (
              <span className="absolute start-1.5 bottom-1.5 flex items-center gap-0.5 text-xs font-medium text-white tabular-nums">
                <Icon name="play" size={10} />
                {formatDuration(c.durationMs)}
              </span>
            ) : null}
          </button>
        )
      })}
      {recent === null && cells.length === 0 ? (
        <p className="col-span-3 p-4 text-center text-sm text-[var(--muted)]">{t("attach.noLibrary")}</p>
      ) : null}
    </div>
  )
  const picker = (hint: string, label: string, kind: "file" | "audio") => (
    <div className="flex flex-col items-center gap-4 px-6 py-10 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--accent)]">
        <Icon name={TAB_ICON[kind]} size={30} />
      </span>
      <p className="text-sm text-[var(--ink-2)]">{hint}</p>
      <button
        type="button"
        className="rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-semibold text-[var(--accent-ink)]"
        onClick={() => void pickFiles(kind).then((f) => f.length > 0 && p.onFiles(f), fail)}
      >
        {label}
      </button>
    </div>
  )
  const body = {
    gallery,
    file: picker(t("attach.fileHint"), t("attach.chooseFile"), "file"),
    audio: picker(t("attach.audioHint"), t("attach.chooseAudio"), "audio"),
    poll: <PollForm onSend={p.onSendContent} />,
    todo: <TodoForm onSend={p.onSendContent} />,
    location: <LocationForm onSend={p.onSendContent} />,
    contact: <ContactForm onSend={p.onSendContent} />,
  }[s.tab]

  const picking = s.tab === "gallery" && s.selected.length > 0
  return (
    <Layer>
      <div className="fixed inset-0 z-40 flex flex-col justify-end">
        <button
          type="button"
          aria-label={t("attach.close")}
          tabIndex={-1}
          className="absolute inset-0 bg-black/45"
          onClick={p.onClose}
        />
        <section
          role="dialog"
          aria-modal="true"
          aria-label={t("attach.sheet")}
          data-expanded={s.expanded ? "" : undefined}
          motion={{ translateY: drag }}
          className={cn(
            "relative flex flex-col overflow-hidden bg-[var(--bg)] text-[var(--ink)] shadow-[var(--shadow)] transition-[height,border-radius] duration-200",
            s.expanded ? "rounded-none pt-[env(safe-area-inset-top)]" : "rounded-t-2xl",
          )}
          style={{ height: s.expanded ? height : Math.round(height * 0.62) }}
        >
          <div
            ref={handle}
            aria-label={t("attach.resize")}
            className="flex shrink-0 cursor-grab justify-center pt-2 pb-1.5"
            style={{ touchAction: "none" }}
          >
            <button
              type="button"
              aria-label={t("attach.resize")}
              aria-expanded={s.expanded}
              className="h-1.5 w-10 rounded-full bg-[var(--rule-strong)]"
              onClick={() => dispatch({ _tag: "Expand", expanded: !s.expanded })}
            />
          </div>
          {s.expanded ? (
            <header className="flex shrink-0 items-center gap-1 px-2 pb-2">
              <IconButton label={t("attach.close")} icon="close" onClick={p.onClose} />
              {s.tab === "gallery" ? (
                <button
                  type="button"
                  className="flex items-center gap-1 rounded-md px-2 py-1 text-base font-semibold"
                  onClick={() => void browse()}
                >
                  {t("attach.tab.gallery")}
                  <Icon name="chevronDown" size={16} />
                </button>
              ) : (
                <h2 className="px-2 text-base font-semibold">{t(`attach.tab.${s.tab}`)}</h2>
              )}
            </header>
          ) : null}
          <div className={cn("min-h-0 flex-1 overflow-y-auto", s.tab !== "gallery" && "px-4 pb-4")}>{body}</div>
          {picking ? (
            <form
              className="flex shrink-0 items-center gap-2 border-t border-[var(--rule)] p-2 pb-[calc(8px+env(safe-area-inset-bottom))]"
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
            >
              <input
                aria-label={t("attach.caption")}
                placeholder={t("attach.caption")}
                dir="auto"
                value={caption}
                onChange={(e) => setCaption(e.currentTarget.value)}
                className="h-11 min-w-0 flex-1 rounded-full bg-[var(--surface-2)] px-4 text-[15px] outline-none placeholder:text-[var(--muted)]"
              />
              <button
                type="submit"
                disabled={busy}
                aria-label={`${t("attach.send")} (${s.selected.length})`}
                className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-60"
              >
                <Icon name="send" size={18} />
                <span className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-[var(--bg)] bg-[var(--accent)] px-1 text-[11px] font-semibold">
                  {s.selected.length}
                </span>
              </button>
            </form>
          ) : (
            <HScroll
              label={t("attach.tabs")}
              className="flex shrink-0 border-t border-[var(--rule)] pb-[env(safe-area-inset-bottom)]"
            >
              {tabs.map((x) => (
                <button
                  key={x}
                  type="button"
                  aria-current={s.tab === x ? "page" : undefined}
                  className={cn(
                    "flex min-w-[76px] shrink-0 flex-col items-center gap-1 px-2 py-2 text-xs",
                    s.tab === x ? "text-[var(--accent)]" : "text-[var(--ink-2)]",
                  )}
                  onClick={() => tab(x)}
                >
                  <span
                    className={cn(
                      "flex h-8 w-12 items-center justify-center rounded-full",
                      s.tab === x && "bg-[var(--selected)]",
                    )}
                  >
                    <Icon name={TAB_ICON[x]} size={22} />
                  </span>
                  <span className="whitespace-nowrap">{t(`attach.tab.${x}`)}</span>
                </button>
              ))}
            </HScroll>
          )}
        </section>
      </div>
    </Layer>
  )
}
