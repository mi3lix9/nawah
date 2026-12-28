// The emoji panel: search, then every emoji in one list (Recent first) and a bar of categories that follows it. Fills
// its container, else is 320px tall. Used by the composer, a message's and a story's "More reactions", and folders.
import {
  EMOJI_SECTIONS,
  type EmojiSet,
  type EmojiTones,
  findEmoji,
  loadEmojiSet,
  parseTones,
  rememberTone,
  searchEmojiSet,
  type SetEmoji,
  tonedEmoji,
  toneLabel,
} from "@nawah/client"
import { dirOf, locale } from "@nawah/ui/i18n"
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { t } from "../../../i18n.ts"
import { readPref, writePref } from "../../../session/storage.ts"
import { chosenRow, cn, Icon, Menu, press, SearchPill } from "../../../ui/index.ts"
import { drawable } from "./drawable" // no extension: the platform file wins
import { emojiFont } from "./emojiFont.ts"
import { EmojiGrid } from "./EmojiGrid"
import type { EmojiGridHandle } from "./EmojiGrid.tsx"
import {
  type Cell,
  columnsFor,
  gridRows,
  type GridRow,
  moveCell,
  rowOf,
  type Section,
  type SectionId,
} from "./emojiRows.ts"
import { type ToneAnchor, ToneMenu } from "./ToneMenu.tsx"

// Keep the editor's selection: a button in the picker mustn't take focus.
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

/** On the web: how long a press opens the skin tones, and how far the finger may drift meanwhile. */
const HOLD_MS = 400
const DRIFT = 8

const TONES = "emoji.tones"
/** The tone of every hand and face without one of its own. */
const TONE = "emoji.tone"
const EVERY = ["", "1", "2", "3", "4", "5"]
const HAND: Pick<SetEmoji, "char" | "toned"> = { char: "👋", toned: "👋*" }

interface Measured {
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number }
}

/** What a cell does; one object for all of them, so scrolling doesn't re-render the ones already there. */
interface CellActions {
  readonly pick: (cell: Cell) => void
  readonly tones: (cell: Cell, el: Measured) => void
  readonly hold: (cell: Cell, el: Measured, x: number, y: number) => void
  readonly moved: (x: number, y: number) => void
  readonly release: () => void
  readonly focused: (index: number | null) => void
}

const CellButton = memo(function CellButton({
  cell,
  index,
  tabbable,
  focus,
  on,
}: {
  cell: Cell
  index: number
  tabbable: boolean
  /** Goes up each time the keyboard moves here. */
  focus: number
  on: CellActions
}) {
  const ref = useRef<HTMLButtonElement>(null)
  // Before the next key: a held arrow repeats faster than an effect after paint.
  useLayoutEffect(() => {
    if (focus > 0) ref.current?.focus({ preventScroll: true })
  }, [focus])
  const toned = cell.entry?.toned !== undefined
  return (
    <button
      ref={ref}
      type="button"
      aria-label={cell.name}
      aria-haspopup={toned ? "menu" : undefined}
      tabIndex={tabbable ? 0 : -1}
      className="flex h-full w-full touch-manipulation select-none items-center justify-center rounded-control text-emoji [-webkit-touch-callout:none] hover:bg-field focus-visible:-outline-offset-2"
      style={emojiFont}
      onMouseDown={keepFocus}
      onPointerDown={(e) => on.hold(cell, e.currentTarget, e.clientX, e.clientY)}
      onPointerMove={(e) => on.moved(e.clientX, e.clientY)}
      onPointerUp={on.release}
      onPointerCancel={on.release}
      onPointerLeave={on.release}
      onContextMenu={(e) => {
        // Nor the message menu or the browser's around it.
        e.preventDefault()
        e.stopPropagation()
        if (toned) on.tones(cell, e.currentTarget)
      }}
      onFocus={() => on.focused(index)}
      onBlur={() => on.focused(null)}
      onClick={() => on.pick(cell)}
    >
      {cell.char}
    </button>
  )
})

export function EmojiPicker({ recent, onPick }: { recent: ReadonlyArray<string>; onPick: (char: string) => void }) {
  const [set, setSet] = useState<EmojiSet | null>(null)
  const [query, setQuery] = useState("")
  const [tones, setTones] = useState<EmojiTones>(() => parseTones(readPref(TONES)))
  const [tone, setTone] = useState(() => readPref(TONE) ?? "")
  const [columns, setColumns] = useState(8)
  const [current, setCurrent] = useState<SectionId | null>(null)
  const [cursor, setCursor] = useState({ index: 0, focus: 0 })
  const [open, setOpen] = useState<{ entry: SetEmoji; at: ToneAnchor; focus: boolean } | null>(null)
  // As it was when the panel opened: a pick mustn't move the grid under the pointer.
  const [first] = useState(recent)
  const root = useRef<HTMLDivElement>(null)
  const grid = useRef<EmojiGridHandle>(null)
  /** Where to go once the search it was tapped from is gone. */
  const jump = useRef<SectionId | null>(null)

  useEffect(() => {
    let gone = false
    void loadEmojiSet().then((s) => gone || setSet(drawable(s)))
    return () => {
      gone = true
    }
  }, [])

  const searching = query.trim() !== ""
  const sections = useMemo((): ReadonlyArray<Section> => {
    if (!set) return []
    const cell = (e: SetEmoji): Cell => ({ char: tonedEmoji(e, tones[e.char] ?? tone), name: e.name, entry: e })
    if (searching) {
      const found = searchEmojiSet(set, query)
      return found.length === 0 ? [] : [{ id: "search", label: t("emoji.search"), cells: found.map(cell) }]
    }
    const recents = first.map((char): Cell => {
      const entry = findEmoji(set, char) ?? null
      return { char, name: entry?.name ?? char, entry }
    })
    return [
      ...(recents.length > 0 ? [{ id: "recent" as const, label: t("emoji.recent"), cells: recents }] : []),
      ...EMOJI_SECTIONS.map((s) => ({
        id: s.id,
        label: s.label(),
        cells: (set.find((x) => x.id === s.id)?.emojis ?? []).map(cell),
      })).filter((s) => s.cells.length > 0),
    ]
  }, [set, searching, query, tones, tone, first])
  const rows = useMemo(() => gridRows(sections, columns), [sections, columns])

  const search = (q: string) => {
    setQuery(q)
    setCursor({ index: 0, focus: 0 })
  }
  useEffect(() => {
    if (searching || jump.current === null) return
    grid.current?.toSection(jump.current)
    jump.current = null
  }, [searching])
  const goTo = (id: SectionId) => {
    if (searching) {
      jump.current = id
      search("")
    } else grid.current?.toSection(id)
  }

  const inGrid = useRef(false)
  const held = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)
  /** The press opened the tones: its click isn't a pick. */
  const opened = useRef(false)
  /** The cell under the last press. */
  const pressed = useRef<{ cell: Cell; el: Measured } | null>(null)
  const pick = useRef(onPick)
  pick.current = onPick
  const release = useCallback(() => {
    if (held.current) clearTimeout(held.current.timer)
    held.current = null
  }, [])
  useEffect(() => release, [release])
  const { on, hold } = useMemo((): { on: CellActions; hold: () => void } => {
    const show = (cell: Cell, el: Measured) => {
      release()
      const box = (root.current as Measured | null)?.getBoundingClientRect()
      if (!box || !cell.entry?.toned) return
      const r = el.getBoundingClientRect()
      const at = { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }
      setOpen({ entry: cell.entry, at: { ...at, width: box.width, height: box.height }, focus: inGrid.current })
    }
    const hold = () => {
      const p = pressed.current
      if (!p?.cell.entry?.toned) return
      opened.current = true
      show(p.cell, p.el)
    }
    const on: CellActions = {
      pick: (cell) => {
        if (opened.current) opened.current = false
        else pick.current(cell.char)
      },
      tones: show,
      hold: (cell, el, x, y) => {
        release()
        opened.current = false
        pressed.current = { cell, el }
        // Native has the system's long press (EmojiGrid.tsx).
        if (process.env.ONE_PLATFORM === "web") held.current = { timer: setTimeout(hold, HOLD_MS), x, y }
      },
      moved: (x, y) => {
        const h = held.current
        if (h && Math.hypot(x - h.x, y - h.y) > DRIFT) release()
      },
      release,
      focused: (index) => {
        inGrid.current = index !== null
        if (index !== null) setCursor((c) => (c.index === index ? c : { index, focus: 0 }))
      },
    }
    return { on, hold }
  }, [release])

  const focusCell = (index: number) => {
    grid.current?.reveal(rowOf(rows, index))
    setCursor((c) => ({ index, focus: c.focus + 1 }))
  }
  const closeTones = () => {
    opened.current = false
    setOpen(null)
    if (open?.focus) setCursor((c) => ({ ...c, focus: c.focus + 1 }))
  }

  const renderRow = (r: GridRow) =>
    r.kind === "header" ? (
      <p className="m-0 flex h-7.5 items-center bg-bg px-3 text-meta font-semibold text-muted">{r.section.label}</p>
    ) : (
      <div role="presentation" className="flex h-11.5 px-1.5">
        {r.cells.map((cell, i) => (
          <div key={i} role="gridcell" className="h-full" style={{ width: `${100 / columns}%` }}>
            <CellButton
              cell={cell}
              index={r.start + i}
              tabbable={r.start + i === cursor.index}
              focus={r.start + i === cursor.index ? cursor.focus : 0}
              on={on}
            />
          </div>
        ))}
      </div>
    )

  const barButton = (id: SectionId, label: string, icon: string | null) => {
    const here = !searching && id === (current ?? sections[0]?.id)
    return (
      <button
        key={id}
        type="button"
        aria-label={label}
        // A title, not a Tooltip: that would take the first Escape for itself, and the panel would stay (CM26).
        {...(process.env.ONE_PLATFORM === "web" ? { title: label } : {})}
        aria-current={here ? "true" : undefined}
        className={cn(
          "flex h-hit min-w-hit flex-1 items-center justify-center rounded-control text-heading text-ink-2 hover:bg-field focus-visible:-outline-offset-2",
          here && chosenRow,
        )}
        style={emojiFont}
        onMouseDown={keepFocus}
        onClick={() => goTo(id)}
      >
        {icon ?? <Icon name="clock" size={20} />}
      </button>
    )
  }

  return (
    <div ref={root} className="relative flex h-80 min-h-0 flex-1 flex-col bg-bg">
      <div className="flex shrink-0 items-center gap-1 px-2 pt-2 pb-1">
        <SearchPill
          className="flex-1"
          label={t("emoji.search")}
          value={query}
          onChange={search}
          onKeyDown={(e) => {
            // Enter mustn't reach the composer, which would send the draft.
            if (e.key === "Enter") e.preventDefault()
            if (e.key === "ArrowDown" && rows.length > 0) {
              e.preventDefault()
              focusCell(cursor.index)
            }
          }}
        />
        <Menu
          label={t("write.tone")}
          align="end"
          items={EVERY.map((x) => ({
            value: `tone${x}`,
            label: `${tonedEmoji(HAND as SetEmoji, x)}  ${toneLabel(x)}`,
            checked: x === tone,
          }))}
          onPick={(v) => {
            const next = v.slice(4)
            setTone(next)
            writePref(TONE, next || null)
          }}
          trigger={
            <button
              type="button"
              aria-label={`${t("write.tone")}: ${toneLabel(tone)}`}
              className={cn(
                "flex h-hit w-hit shrink-0 items-center justify-center rounded-pill text-emoji hover:bg-field",
                press,
              )}
              style={emojiFont}
            >
              {tonedEmoji(HAND as SetEmoji, tone)}
            </button>
          }
        />
      </div>
      <div
        className="flex min-h-0 flex-1 flex-col"
        onKeyDown={(e) => {
          const next = moveCell(rows, cursor.index, e.key, dirOf(locale()) === "rtl")
          if (next === null) return
          e.preventDefault()
          focusCell(next)
        }}
      >
        {set && rows.length === 0 ? (
          <p role="status" className="m-0 flex-1 px-4 py-8 text-center text-sub text-muted">
            {t("emoji.none")}
          </p>
        ) : (
          <EmojiGrid
            // Each search starts at the top.
            key={searching ? query : ""}
            label={searching ? t("emoji.search") : t("emoji")}
            rows={rows}
            pinned={rowOf(rows, cursor.index)}
            renderRow={renderRow}
            handle={grid}
            onSection={setCurrent}
            onWidth={(w) => setColumns(columnsFor(w))}
            onScroll={release}
            onHold={hold}
          />
        )}
      </div>
      <div
        role="group"
        aria-label={t("emojiCategories")}
        className="flex shrink-0 gap-0.5 overflow-x-auto border-t border-glass-border px-1.5 py-1 [scrollbar-width:none]"
      >
        {first.length > 0 ? barButton("recent", t("emoji.recent"), null) : null}
        {EMOJI_SECTIONS.map((s) => barButton(s.id, s.label(), s.icon))}
      </div>
      {open ? (
        <ToneMenu
          emoji={open.entry}
          tone={(tones[open.entry.char] ?? tone).replace("0", "")}
          at={open.at}
          focus={open.focus}
          onClose={closeTones}
          onPick={(picked) => {
            // "0": none, though every other hand has one.
            const next = rememberTone(tones, open.entry.char, picked === "" && tone !== "" ? "0" : picked)
            setTones(next)
            writePref(TONES, JSON.stringify(next))
            closeTones()
            onPick(tonedEmoji(open.entry, picked))
          }}
        />
      ) : null}
    </div>
  )
}
