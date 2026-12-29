// What a message can carry that is written here: a poll, a to-do list, a place, a contact. Each step gives the sheet its
// body and its main button.
import {
  contactOf,
  directory,
  parseCoords,
  pollOf,
  type Row as Line,
  rowId,
  sameId,
  todoOf,
  type Who,
} from "@nawah/client"
import { MAX_POLL_OPTIONS, MAX_TODO_ITEMS, type NewContent } from "@nawah/contracts"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, cn, Field, Icon, IconButton, press, pressRow, Row, RowGroup, SearchPill } from "../../../ui/index.ts"
import { Tick } from "../../../ui/Check.tsx"
import { inputBox } from "../../../ui/Field.tsx"
import { ringInside } from "../../../ui/press.ts"
import { RADIOS, useRadios } from "../../../ui/radio.ts"
import { WhoAvatar } from "../../shell/avatars.tsx"
import { Note } from "../composer/Over.tsx"
import { MapTile } from "../message/MapTile.tsx"
import { currentPosition } from "./pick.ts"
import type { StepParts } from "./step.ts"

type Send = (content: NewContent) => void

const blank = (n: number) => Array.from({ length: n }, () => ({ id: rowId(), text: "" }))

/** Lines of text, one to a choice or a task. Enter goes to the next one, and makes it. */
const Lines = ({
  title,
  lines,
  set,
  min,
  max,
  length,
  name,
  add,
  error,
}: {
  title: string
  lines: ReadonlyArray<Line>
  set: (lines: ReadonlyArray<Line>) => void
  min: number
  max: number
  length: number
  name: (n: number) => string
  add: string
  error: string | null
}) => {
  const boxes = useRef(new Map<string, { focus: () => void }>())
  const [fresh, setFresh] = useState<string | null>(null)
  // At once: the next letter is already for it.
  useLayoutEffect(() => {
    if (fresh) boxes.current.get(fresh)?.focus()
  }, [fresh])
  const more = () => {
    const line = { id: rowId(), text: "" }
    set([...lines, line])
    setFresh(line.id)
  }
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-1.5 px-4 py-1.5">
      <span aria-hidden="true" className="px-1 text-sub font-semibold">
        {title}
      </span>
      {lines.map((x, i) => (
        <div key={x.id} className="flex items-center gap-1">
          <input
            ref={(el) => {
              if (el) boxes.current.set(x.id, el)
              else boxes.current.delete(x.id)
            }}
            aria-label={name(i + 1)}
            placeholder={name(i + 1)}
            maxLength={length}
            value={x.text}
            dir={x.text === "" ? undefined : "auto"}
            className={cn(inputBox, "h-12 flex-1 border-control")}
            onChange={(e) => {
              const text = e.currentTarget.value
              set(lines.map((y) => (y.id === x.id ? { ...y, text } : y)))
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return
              e.preventDefault()
              const next = lines[i + 1]
              if (next) boxes.current.get(next.id)?.focus()
              else if (x.text.trim() !== "" && lines.length < max) more()
            }}
          />
          {lines.length > min ? (
            <IconButton
              label={t("add.removeN", { name: x.text.trim() || name(i + 1) })}
              icon="close"
              size={20}
              onClick={() => set(lines.filter((y) => y.id !== x.id))}
            />
          ) : null}
        </div>
      ))}
      {error ? (
        <p role="alert" className="m-0 px-1 text-meta text-danger">
          {error}
        </p>
      ) : null}
      {lines.length < max ? (
        <button
          type="button"
          className={cn(
            "flex min-h-hit items-center gap-3 self-start rounded-control px-2 text-body font-semibold text-accent-text",
            press,
          )}
          onClick={more}
        >
          <Icon name="plus" size={20} />
          {add}
        </button>
      ) : null}
    </div>
  )
}

const twice = (lines: ReadonlyArray<Line>) => {
  const words = lines.map((x) => x.text.trim().toLowerCase()).filter((x) => x !== "")
  return new Set(words).size < words.length
}

export const usePoll = (send: Send): StepParts => {
  const [question, setQuestion] = useState("")
  const [options, setOptions] = useState<ReadonlyArray<Line>>(() => blank(2))
  const [multiple, setMultiple] = useState(false)
  const [anonymous, setAnonymous] = useState(true)
  const poll = pollOf({ question, options, multiple, anonymous })
  return {
    title: t("add.newPoll"),
    body: (
      <>
        <div className="px-4 py-1.5">
          <Field
            label={t("add.question")}
            placeholder={t("add.questionHint")}
            maxLength={300}
            data-autofocus=""
            value={question}
            onChange={setQuestion}
          />
        </div>
        <Lines
          title={t("add.choices")}
          lines={options}
          set={setOptions}
          min={2}
          max={MAX_POLL_OPTIONS}
          length={100}
          name={(n) => t("add.choice", { n })}
          add={t("add.addChoice")}
          error={twice(options) ? t("add.sameChoice") : null}
        />
        <div className="p-2">
          <RowGroup className="bg-field">
            <Row label={t("add.hideNames")} on={anonymous} onToggle={setAnonymous} />
            <Row label={t("add.pickMany")} on={multiple} onToggle={setMultiple} />
          </RowGroup>
        </div>
      </>
    ),
    foot: (
      <Button variant="main" wide disabled={!poll} onClick={() => poll && send({ _tag: "poll", poll })}>
        {t("add.sendPoll")}
      </Button>
    ),
  }
}

export const useTodo = (send: Send): StepParts => {
  const [title, setTitle] = useState("")
  const [items, setItems] = useState<ReadonlyArray<Line>>(() => blank(2))
  const [othersCanMark, setOthers] = useState(true)
  const todo = todoOf({ title, items, othersCanMark })
  return {
    title: t("add.newTodo"),
    body: (
      <>
        <div className="px-4 py-1.5">
          <Field
            label={t("add.listTitle")}
            placeholder={t("add.listTitleHint")}
            maxLength={200}
            data-autofocus=""
            value={title}
            onChange={setTitle}
          />
        </div>
        <Lines
          title={t("add.tasks")}
          lines={items}
          set={setItems}
          min={1}
          max={MAX_TODO_ITEMS}
          length={200}
          name={(n) => t("add.task", { n })}
          add={t("add.addTask")}
          error={twice(items) ? t("add.sameTask") : null}
        />
        <div className="p-2">
          <RowGroup className="bg-field">
            <Row label={t("add.othersTick")} on={othersCanMark} onToggle={setOthers} />
          </RowGroup>
        </div>
      </>
    ),
    foot: (
      <Button variant="main" wide disabled={!todo} onClick={() => todo && send({ _tag: "todo", todo })}>
        {t("add.sendList")}
      </Button>
    ),
  }
}

/** A quiet button that opens more to fill in. */
const Opens = ({
  icon,
  label,
  open,
  onOpen,
}: {
  icon: "link" | "plus"
  label: string
  open: boolean
  onOpen: () => void
}) => (
  <button
    type="button"
    aria-expanded={open}
    className={cn(
      "mx-2 flex min-h-13 items-center gap-3 rounded-control px-3 text-start text-body text-accent-text",
      pressRow,
      ringInside,
    )}
    onClick={onOpen}
  >
    <Icon name={icon} size={22} />
    {label}
  </button>
)

/** `active`: this step is what the person has before them. A place found after that is not sent. */
export const usePlace = (send: Send, onOff: () => void, active: boolean): StepParts => {
  const [point, setPoint] = useState("")
  const [name, setName] = useState("")
  const [other, setOther] = useState(false)
  const [state, setState] = useState<"idle" | "finding" | "unknown">("idle")
  const coords = parseCoords(point)
  const asked = useRef(0)
  useEffect(() => {
    if (active) return
    asked.current++
    setState("idle")
  }, [active])
  const go = (c: { latitude: number; longitude: number }) =>
    send({ _tag: "location", location: { ...c, title: name.trim().slice(0, 120) || null, address: null } })
  const here = () => {
    setState("finding")
    const mine = ++asked.current
    const lost = () => {
      if (asked.current !== mine) return
      setState("unknown")
      setOther(true)
    }
    currentPosition().then((c) => (!c ? lost() : asked.current === mine ? go(c) : undefined), lost)
  }
  const typed = other && point.trim() !== ""
  return {
    title: t("add.location"),
    body: (
      <>
        <div className="px-2 pb-1">
          <MapTile l={coords} className="h-47 rounded-card" />
        </div>
        {state === "unknown" ? (
          <div className="px-2 pt-1">
            <Note icon="mapPin" tone="warn" title={t("add.noPlace")} text={t("add.noPlaceText")}>
              <Button className="px-4" onClick={onOff}>
                {t("add.turnOn")}
              </Button>
            </Note>
          </div>
        ) : null}
        <div className="px-4 py-1.5">
          <Field
            label={t("add.placeName")}
            placeholder={t("add.placeHint")}
            maxLength={120}
            value={name}
            onChange={setName}
          />
        </div>
        <Opens icon="link" label={t("add.otherPlace")} open={other} onOpen={() => setOther(!other)} />
        {other ? (
          <div className="px-4 pt-1 pb-2">
            <Field
              label={t("add.mapLink")}
              placeholder={t("add.pasteHere")}
              value={point}
              onChange={setPoint}
              error={typed && !coords ? t("location.bad") : null}
            />
          </div>
        ) : null}
      </>
    ),
    foot: (
      <Button
        variant="main"
        wide
        busy={state === "finding"}
        disabled={typed && !coords}
        onClick={() => (coords && typed ? go(coords) : here())}
      >
        <Icon name="mapPin" size={20} />
        {t(state === "finding" ? "add.finding" : typed ? "add.thisPlace" : "add.here")}
      </Button>
    ),
  }
}

/** Drawn at once; the search finds the rest. */
const SHOWN = 30

export const useContact = (send: Send, active: boolean): StepParts => {
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const [who, setWho] = useState<Who | null>(null)
  const [other, setOther] = useState(false)
  const [name, setName] = useState("")
  const [reach, setReach] = useState("")
  const q = query.trim().toLowerCase()
  const people = (active ? [...directory(store).values()] : [])
    .filter(
      (w) =>
        // The directory has Bots and Channels too.
        w.id.startsWith("p_") &&
        !sameId(w.id, store.me?.person.id) &&
        (q === "" || w.name.toLowerCase().includes(q) || w.handle.includes(q)),
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, SHOWN)
  const radio = useRadios(
    people.map((w) => w.id),
    other ? null : (who?.id ?? null),
    (id) => {
      setWho(people.find((w) => w.id === id) ?? null)
      setOther(false)
    },
  )
  const typed = other ? contactOf(name, reach) : null
  const contact = other ? typed : who && { name: who.name, phone: null, email: null, memberId: who.id as never }
  return {
    title: t("add.shareContact"),
    body: (
      <>
        <div className="px-2 pb-1.5">
          <SearchPill label={t("add.searchPeople")} value={query} onChange={setQuery} />
        </div>
        <div role={RADIOS} aria-label={t("add.contact")} className="flex flex-col px-1">
          {people.map((w, i) => {
            const on = !other && who?.id === w.id
            return (
              <button
                key={w.id}
                {...radio(i)}
                className={cn("flex min-h-14 items-center gap-3 rounded-control px-3 text-start", pressRow, ringInside)}
              >
                <WhoAvatar who={w} size={36} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span dir="auto" className="block truncate">
                    {w.name}
                  </span>
                  {w.handle ? (
                    <span className="truncate text-meta text-muted">
                      <bdi dir="ltr">@{w.handle}</bdi>
                    </span>
                  ) : null}
                </span>
                <Tick on={on} round />
              </button>
            )
          })}
        </div>
        {people.length === 0 && q !== "" ? (
          <p role="status" className="m-0 px-4 py-3 text-center text-sub text-muted">
            {t("add.nobody", { query: query.trim() })}
          </p>
        ) : null}
        <Opens icon="plus" label={t("add.someoneElse")} open={other} onOpen={() => setOther(!other)} />
        {other ? (
          <div className="flex flex-col gap-3 px-4 pt-1 pb-2">
            <Field label={t("add.name")} maxLength={120} value={name} onChange={setName} />
            <Field
              label={t("add.reach")}
              maxLength={200}
              value={reach}
              onChange={setReach}
              error={name.trim() !== "" && reach.trim().length > 2 && !typed ? t("add.reachBad") : null}
            />
          </div>
        ) : null}
      </>
    ),
    foot: (
      <Button variant="main" wide disabled={!contact} onClick={() => contact && send({ _tag: "contact", contact })}>
        {t("add.sendContact")}
      </Button>
    ),
  }
}
