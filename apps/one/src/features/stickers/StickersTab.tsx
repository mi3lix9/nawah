// The panel's Stickers tab: search, then Recent, Saved, my packs, added packs and my Groups' packs in one list, and a
// bar at the bottom that follows the scroll and jumps to a pack. ＋ opens Settings › Stickers & emoji.
import { allPacks, recentStickers, searchStickers, stickerLibrary } from "@nawah/client"
import type { Sticker, StickerPack } from "@nawah/contracts"
import * as UI from "one/ui"
import { type ReactNode, useRef, useState } from "react"
import { navigate, settingsHref } from "../../app/nav.ts"
import { useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, cn, ContextMenu, Icon, SearchField } from "../../ui/index.ts"
import { HScroll } from "../conversation/attach/HScroll"
import { StickerButton, StickerPicture } from "./Sticker.tsx"

const COLUMNS = 5
/** The picker's header, and a row of stickers. */
const HEADER = 30
const ROW = 68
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

/** A long press (or right click) on a sticker in the composer's panel. */
export interface StickerHold {
  readonly big: (sticker: Sticker) => void
  readonly inText: (sticker: Sticker) => void
}

const Cell = ({ sticker, onPick, hold }: { sticker: Sticker; onPick: () => void; hold: StickerHold | undefined }) => {
  const button = (
    <StickerButton sticker={sticker} size={56} keepFocus onClick={onPick} className="h-[66px] w-full">
      {sticker.soundMediaId ? (
        <span className="absolute end-0.5 bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/55 text-white">
          <Icon name="volume" size={10} />
        </span>
      ) : null}
    </StickerButton>
  )
  return hold ? (
    <ContextMenu
      label={`:${sticker.name}:`}
      items={[
        { value: "big", label: t("stickers.sendBig"), icon: "send" },
        { value: "text", label: t("stickers.putInText"), icon: "type" },
      ]}
      onPick={(v) => (v === "big" ? hold.big(sticker) : hold.inText(sticker))}
    >
      {button}
    </ContextMenu>
  ) : (
    button
  )
}

const Header = ({ section }: { section: Section }) => (
  <p
    className="flex items-center gap-1.5 bg-[var(--bg)] px-3 text-xs font-medium text-[var(--muted)]"
    style={{ height: HEADER }}
  >
    <span dir="auto" className="truncate">
      {section.title}
    </span>
    {section.pack?.owner._tag === "Group" ? <Icon name="users" size={12} /> : null}
    {section.pack?.stickers.some((s) => s.soundMediaId) ? <Icon name="volume" size={12} /> : null}
  </p>
)

const Grid = ({ stickers, children }: { stickers: ReadonlyArray<Sticker>; children: (s: Sticker) => ReactNode }) => (
  <div className="flex px-2" style={{ height: ROW }}>
    {Array.from({ length: COLUMNS }, (_, i) => (
      <div key={stickers[i]?.id ?? i} className="min-w-0 flex-1">
        {stickers[i] ? children(stickers[i]) : null}
      </div>
    ))}
  </div>
)

export const packTitle = (p: StickerPack) =>
  p.owner._tag === "Group" ? `${iso(p.name)} · ${iso(p.owner.name)}` : p.name

export const StickersTab = ({
  onPick,
  hold,
}: {
  onPick: (sticker: Sticker) => void
  hold?: StickerHold | undefined
}) => {
  const { store } = useSessionState()
  const recent = useUi((u) => u.recentStickers)
  const [query, setQuery] = useState("")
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
          plain("recent", t("emoji.recent"), "clock", recentStickers(lib, recent)),
          plain("saved", t("stickers.savedTitle"), "star", lib.saved),
          ...allPacks(lib).map((p) => ({ id: p.id, title: packTitle(p), icon: null, stickers: p.stickers, pack: p })),
        ]
  ).filter((s) => s.stickers.length > 0)
  const rows: ReadonlyArray<Row> = sections.flatMap((section) => [
    { key: section.id, section, stickers: null },
    ...Array.from({ length: Math.ceil(section.stickers.length / COLUMNS) }, (_, i) => ({
      key: `${section.id}:${i}`,
      section,
      stickers: section.stickers.slice(i * COLUMNS, (i + 1) * COLUMNS),
    })),
  ])
  const shown = sections.some((s) => s.id === current) ? current : sections[0]?.id
  const follow = (offset: number) => {
    let id = sections[0]?.id ?? null
    let y = 0
    for (const x of sections) {
      if (y <= offset + HEADER / 2) id = x.id
      y += HEADER + Math.ceil(x.stickers.length / COLUMNS) * ROW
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
  const manage = () => void navigate(settingsHref("stickers"))
  const barButton = (key: string, label: string, on: boolean, onClick: () => void, face: ReactNode) => (
    <button
      key={key}
      type="button"
      aria-label={label}
      aria-current={on ? "true" : undefined}
      className={cn(
        "relative flex h-8 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--ink-2)] hover:bg-[var(--hover)]",
        on && "bg-[var(--selected)] text-[var(--ink)]",
      )}
      onMouseDown={keepFocus}
      onClick={onClick}
    >
      {face}
    </button>
  )
  return (
    <div data-stickers-tab="" className="flex min-h-0 flex-1 flex-col bg-[var(--bg)]">
      <div className="shrink-0 p-2 pt-0 pb-1">
        <SearchField
          label={t("stickers.search")}
          value={query}
          onChange={setQuery}
          // Enter mustn't reach the composer, which would send the draft.
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault()
          }}
        />
      </div>
      {rows.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-sm text-[var(--muted)]">{t(searching ? "stickers.none" : "stickers.empty")}</p>
          {searching ? null : (
            <Button variant="primary" onClick={manage}>
              {t("stickers.newPack")}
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
            onScrollOffsetChange={follow}
            renderItem={(r) =>
              r.stickers === null ? (
                <Header section={r.section} />
              ) : (
                <Grid stickers={r.stickers}>{(s) => <Cell sticker={s} hold={hold} onPick={() => onPick(s)} />}</Grid>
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
      <div className="flex shrink-0 items-center gap-1 border-t border-[var(--rule)] px-2 py-1">
        {searching ? (
          <span className="flex-1" />
        ) : (
          <HScroll label={t("stickers.packs")} className="flex min-w-0 flex-1 gap-0.5">
            {sections.map((s) =>
              barButton(
                s.id,
                s.title,
                s.id === shown,
                () => jump(s.id),
                s.icon ? (
                  <Icon name={s.icon} size={18} />
                ) : (
                  <>
                    <StickerPicture sticker={s.stickers[0]!} size={26} />
                    {s.pack?.owner._tag === "Group" ? (
                      <span className="absolute end-0 bottom-0 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--bg)] text-[var(--ink-2)]">
                        <Icon name="users" size={9} />
                      </span>
                    ) : null}
                  </>
                ),
              ),
            )}
          </HScroll>
        )}
        {barButton("manage", t("stickers.title"), false, manage, <Icon name="plus" size={18} />)}
      </div>
    </div>
  )
}
