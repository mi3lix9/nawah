// The panel's Stickers tab: search, then the ones used often, saved, my packs, added packs and my Groups' packs in one
// list, and a bar that follows the scroll and jumps to a pack. A tap sends; "Put it in my text" makes a tap do that.
import { allPacks, recentStickers, searchStickers, stickerLibrary } from "@nawah/client"
import type { Sticker, StickerPack } from "@nawah/contracts"
import * as UI from "one/ui"
import { type ReactNode, useRef, useState } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { openSheet, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, Chip, chosenRow, cn, Icon, IconButton, press, SearchPill, useToast } from "../../ui/index.ts"
import { HScroll } from "../conversation/attach/HScroll"
import { pickGallery } from "../conversation/attach/pick.ts"
import { pickedSource } from "./source.ts"
import { StickerButton, StickerPicture } from "./Sticker.tsx"

/** The header, and a row of stickers. */
const HEADER = 34
const ROW = 80
const columnsFor = (width: number) => Math.max(3, Math.floor((width - 12) / 80))
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

interface Section {
  readonly id: string
  readonly title: string
  readonly stickers: ReadonlyArray<Sticker>
  /** In the bottom bar: an icon, or the pack's first sticker. */
  readonly icon: "clock" | "star" | null
  readonly pack: StickerPack | null
}
type Row = { readonly key: string; readonly section: Section; readonly stickers: ReadonlyArray<Sticker> | null }

/** It has a sound: a small speaker in its corner. */
export const SoundDot = () => (
  <span
    aria-hidden="true"
    className="absolute end-0.5 bottom-0.5 flex h-5 w-5 items-center justify-center rounded-pill bg-[color-mix(in_srgb,var(--stage)_60%,transparent)] text-stage-ink"
  >
    <Icon name="volume" size={12} />
  </span>
)

const Header = ({ section }: { section: Section }) => (
  <p className="m-0 flex items-center gap-1.5 bg-bg px-3 text-meta font-semibold text-muted" style={{ height: HEADER }}>
    <span dir="auto" className="truncate">
      {section.title}
    </span>
    {section.pack?.owner._tag === "Group" ? <Icon name="users" size={14} /> : null}
  </p>
)

export const packTitle = (p: StickerPack) =>
  p.owner._tag === "Group" ? `${iso(p.name)} · ${iso(p.owner.name)}` : p.name

/** Makes stickers from photos or videos picked now; they go in the pack chosen at the end. */
const useMake = () => {
  const toast = useToast()
  return () =>
    void pickGallery().then(
      (files) => {
        if (files.length > 0)
          openSheet({
            _tag: "StickerEditor",
            sources: files.map(pickedSource),
            sticker: null,
            packId: null,
            groupId: null,
          })
      },
      (e: Error) => toast(e.message || t("common.error")),
    )
}

export const StickersTab = ({
  onPick,
  onInText,
}: {
  onPick: (sticker: Sticker) => void
  onInText?: ((sticker: Sticker) => void) | undefined
}) => {
  const { store } = useSessionState()
  const recent = useUi((u) => u.recentStickers)
  const make = useMake()
  const [query, setQuery] = useState("")
  const [inText, setInText] = useState(false)
  const [columns, setColumns] = useState(4)
  const [current, setCurrent] = useState<string | null>(null)
  /** The section at the top of the view: its header stays there, as in the emoji picker. */
  const [top, setTop] = useState<string | null>(null)
  /** A jump names its own pack: the last ones can't scroll all the way up. */
  const jumped = useRef(0)
  const list = useRef<UI.VirtualListHandle>(null)
  const lib = stickerLibrary(store)
  const searching = query.trim() !== ""
  const plain = (id: string, title: string, icon: Section["icon"], stickers: ReadonlyArray<Sticker>): Section => ({
    id,
    title,
    icon,
    stickers,
    pack: null,
  })
  const sections: ReadonlyArray<Section> = (
    searching
      ? [plain("found", t("stickers.results"), null, searchStickers(lib, query))]
      : [
          plain("recent", t("stick.used"), "clock", recentStickers(lib, recent)),
          plain("saved", t("stickers.savedTitle"), "star", lib.saved),
          ...allPacks(lib).map((p) => ({ id: p.id, title: packTitle(p), icon: null, stickers: p.stickers, pack: p })),
        ]
  ).filter((s) => s.stickers.length > 0)
  const rows: ReadonlyArray<Row> = sections.flatMap((section) => [
    { key: section.id, section, stickers: null },
    ...Array.from({ length: Math.ceil(section.stickers.length / columns) }, (_, i) => ({
      key: `${section.id}:${i}`,
      section,
      stickers: section.stickers.slice(i * columns, (i + 1) * columns),
    })),
  ])
  const shown = sections.some((s) => s.id === current) ? current : sections[0]?.id
  const follow = (offset: number) => {
    let id = sections[0]?.id ?? null
    let y = 0
    for (const x of sections) {
      if (y <= offset + HEADER / 2) id = x.id
      y += HEADER + Math.ceil(x.stickers.length / columns) * ROW
    }
    setTop(id)
    if (Date.now() - jumped.current > 700) setCurrent(id)
  }
  const jump = (id: string) => {
    jumped.current = Date.now()
    setCurrent(id)
    list.current?.scrollToIndex({ index: rows.findIndex((r) => r.key === id), viewPosition: 0 })
  }
  const pinned = sections.find((s) => s.id === top) ?? sections[0]
  const barButton = (key: string, label: string, on: boolean, onClick: () => void, face: ReactNode) => (
    <button
      key={key}
      type="button"
      aria-label={label}
      aria-current={on ? "true" : undefined}
      className={cn(
        "relative flex h-hit w-hit shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-field focus-visible:-outline-offset-2",
        press,
        on && chosenRow,
        on && "text-ink",
      )}
      onMouseDown={keepFocus}
      onClick={onClick}
    >
      {face}
    </button>
  )
  return (
    <div data-stickers-tab="" className="flex min-h-0 flex-1 flex-col bg-bg">
      {/* One row in a low window: in two, the stickers under them had 40 px. */}
      <div className="flex shrink-0 flex-col short:flex-row short:items-center short:overflow-x-auto short:[scrollbar-width:none]">
        <div
          className={cn(
            "flex shrink-0 items-center gap-1 px-2 pt-2 pb-1 short:pt-1 short:pb-0",
            onInText ? "short:pe-0" : "short:flex-1",
          )}
        >
          <SearchPill
            className={cn("flex-1", onInText && "short:w-36 short:flex-none")}
            label={t("stickers.search")}
            value={query}
            onChange={setQuery}
            // Enter mustn't reach the composer, which would send the draft.
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault()
            }}
          />
          {onInText ? (
            <IconButton label={t("stick.mine")} icon="gear" onClick={() => void navigate(settingsHref("stickers"))} />
          ) : null}
        </div>
        {onInText ? (
          <div className="flex shrink-0 gap-2 overflow-x-auto px-2 pb-1 [scrollbar-width:none] short:overflow-visible short:pt-1 short:pb-0">
            <Chip label={t("stick.make")} icon="plus" onClick={make} />
            <Chip label={t("stick.inText")} on={inText} onClick={() => setInText(!inText)} />
          </div>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="m-0 text-sub text-muted">{t(searching ? "stickers.none" : "stickers.empty")}</p>
          {searching ? null : (
            <Button variant="main" onClick={() => openSheet({ _tag: "NewStickerPack", groupId: null })}>
              {t("stick.newPack")}
            </Button>
          )}
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <UI.VirtualList
            ref={list}
            items={rows}
            itemKey={(r) => r.key}
            estimatedRowHeight={ROW}
            overscan={3}
            style={{ flex: 1 }}
            onViewportLayout={(e) => setColumns(columnsFor(e.width))}
            onScrollOffsetChange={follow}
            renderItem={(r) =>
              r.stickers === null ? (
                <Header section={r.section} />
              ) : (
                <div className="flex px-1.5" style={{ height: ROW }}>
                  {Array.from({ length: columns }, (_, i) => {
                    const s = r.stickers?.[i]
                    return (
                      <div key={s?.id ?? i} className="min-w-0 flex-1 p-0.5">
                        {s ? (
                          <StickerButton
                            sticker={s}
                            size={62}
                            keepFocus
                            className="h-full w-full"
                            onClick={() => (inText && onInText ? onInText(s) : onPick(s))}
                          >
                            {s.soundMediaId ? <SoundDot /> : null}
                          </StickerButton>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              )
            }
          />
          {pinned ? (
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0">
              <Header section={pinned} />
            </div>
          ) : null}
        </div>
      )}
      {searching || sections.length === 0 ? null : (
        <div className="flex shrink-0 items-center gap-0.5 border-t border-glass-border px-1.5 py-1">
          <HScroll label={t("stickers.packs")} className="flex min-w-0 flex-1 gap-0.5">
            {sections.map((s) =>
              barButton(
                s.id,
                s.title,
                s.id === shown,
                () => jump(s.id),
                s.icon ? <Icon name={s.icon} size={20} /> : <StickerPicture sticker={s.stickers[0]!} size={30} />,
              ),
            )}
          </HScroll>
          {onInText
            ? barButton(
                "new",
                t("stick.newPack"),
                false,
                () => openSheet({ _tag: "NewStickerPack", groupId: null }),
                <Icon name="plus" size={20} />,
              )
            : null}
        </div>
      )}
    </div>
  )
}
