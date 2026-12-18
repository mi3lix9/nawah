// The attach tabs that are forms: Poll, To-do list, Location and Contact. The phone sheet shows them inline, the
// desktop popover in a dialog; each calls `onSend` with the content to send.
import { contactOf, directory, parseCoords, pollOf, type Row, rowId, todoOf, type Who } from "@nawah/client"
import { MAX_POLL_OPTIONS, MAX_TODO_ITEMS, type NewContent } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, Icon, IconButton, Input, Switch } from "../../../ui/index.ts"
import { WhoAvatar } from "../../shell/avatars.tsx"
import { currentPosition } from "./pick.ts"

type Send = (content: NewContent) => void

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1.5">
    <span className="text-xs font-semibold tracking-wide text-[var(--accent)]">{label}</span>
    {children}
  </div>
)

const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <div className="flex items-center justify-between gap-3 py-1 text-sm">
    <span>{label}</span>
    <Switch label={label} checked={checked} onCheckedChange={onChange} />
  </div>
)

/** Rows of text inputs: type into the last to get a new one, ✕ to remove (down to `min`). */
const Items = ({
  items,
  set,
  min,
  max,
  name,
  remove,
  add,
}: {
  items: ReadonlyArray<Row>
  set: (items: ReadonlyArray<Row>) => void
  min: number
  max: number
  name: (n: number) => string
  remove: (n: number) => string
  add: string
}) => (
  <div className="flex flex-col gap-1.5">
    {items.map((item, i) => (
      <div key={item.id} className="flex items-center gap-1">
        <Input
          aria-label={name(i + 1)}
          placeholder={name(i + 1)}
          maxLength={200}
          value={item.text}
          dir="auto"
          onChange={(e) => set(items.map((x) => (x.id === item.id ? { ...x, text: e.currentTarget.value } : x)))}
        />
        {items.length > min ? (
          <IconButton
            label={remove(i + 1)}
            icon="close"
            size={16}
            className="shrink-0"
            onClick={() => set(items.filter((x) => x.id !== item.id))}
          />
        ) : null}
      </div>
    ))}
    {items.length < max ? (
      <button
        type="button"
        className="flex items-center gap-2 self-start rounded-md px-1 py-1.5 text-sm font-medium text-[var(--accent)]"
        onClick={() => set([...items, { id: rowId(), text: "" }])}
      >
        <Icon name="plus" size={16} />
        {add}
      </button>
    ) : null}
  </div>
)

const blank = (n: number) => Array.from({ length: n }, () => ({ id: rowId(), text: "" }))

export const PollForm = ({ onSend }: { onSend: Send }) => {
  const [question, setQuestion] = useState("")
  const [options, setOptions] = useState<ReadonlyArray<Row>>(() => blank(2))
  const [multiple, setMultiple] = useState(false)
  const [anonymous, setAnonymous] = useState(true)
  const poll = pollOf({ question, options, multiple, anonymous })
  return (
    <form
      aria-label={t("poll.new")}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (poll) onSend({ _tag: "poll", poll })
      }}
    >
      <Field label={t("poll.question")}>
        <Input
          placeholder={t("poll.questionPlaceholder")}
          maxLength={300}
          dir="auto"
          value={question}
          onChange={(e) => setQuestion(e.currentTarget.value)}
        />
      </Field>
      <Field label={t("poll.options")}>
        <Items
          items={options}
          set={setOptions}
          min={2}
          max={MAX_POLL_OPTIONS}
          name={(n) => t("poll.option", { n })}
          remove={(n) => t("poll.removeOption", { n })}
          add={t("poll.addOption")}
        />
      </Field>
      <div className="flex flex-col">
        <Toggle label={t("poll.anonymous")} checked={anonymous} onChange={setAnonymous} />
        <Toggle label={t("poll.multiple")} checked={multiple} onChange={setMultiple} />
      </div>
      <Button type="submit" variant="primary" disabled={!poll}>
        {t("poll.create")}
      </Button>
    </form>
  )
}

export const TodoForm = ({ onSend }: { onSend: Send }) => {
  const [title, setTitle] = useState("")
  const [items, setItems] = useState<ReadonlyArray<Row>>(() => blank(2))
  const [othersCanMark, setOthers] = useState(true)
  const todo = todoOf({ title, items, othersCanMark })
  return (
    <form
      aria-label={t("todo.new")}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (todo) onSend({ _tag: "todo", todo })
      }}
    >
      <Field label={t("todo.title")}>
        <Input
          placeholder={t("todo.titlePlaceholder")}
          maxLength={200}
          dir="auto"
          value={title}
          onChange={(e) => setTitle(e.currentTarget.value)}
        />
      </Field>
      <Field label={t("todo.items")}>
        <Items
          items={items}
          set={setItems}
          min={1}
          max={MAX_TODO_ITEMS}
          name={(n) => t("todo.item", { n })}
          remove={(n) => t("todo.removeItem", { n })}
          add={t("todo.addItem")}
        />
      </Field>
      <Toggle label={t("todo.othersCanMark")} checked={othersCanMark} onChange={setOthers} />
      <Button type="submit" variant="primary" disabled={!todo}>
        {t("todo.create")}
      </Button>
    </form>
  )
}

export const LocationForm = ({ onSend }: { onSend: Send }) => {
  const [point, setPoint] = useState("")
  const [title, setTitle] = useState("")
  const [state, setState] = useState<"idle" | "locating" | "unavailable">("idle")
  const coords = parseCoords(point)
  const send = (c: { latitude: number; longitude: number }) =>
    onSend({ _tag: "location", location: { ...c, title: title.trim().slice(0, 120) || null, address: null } })
  const here = () => {
    setState("locating")
    currentPosition().then(
      (c) => (c ? (setState("idle"), send(c)) : setState("unavailable")),
      () => setState("unavailable"),
    )
  }
  return (
    <form
      aria-label={t("attach.tab.location")}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (coords) send(coords)
      }}
    >
      <button
        type="button"
        disabled={state === "locating"}
        className="flex items-center gap-3 rounded-lg bg-[var(--surface-2)] p-3 text-start text-sm font-medium disabled:opacity-60"
        onClick={here}
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-ink)]">
          <Icon name="locate" size={20} />
        </span>
        {state === "locating" ? t("location.locating") : t("location.current")}
      </button>
      {state === "unavailable" ? (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {t("location.unavailable")}
        </p>
      ) : null}
      <Field label={t("location.manual")}>
        <Input
          placeholder="24.7136, 46.6753"
          dir="ltr"
          value={point}
          aria-invalid={point.trim() !== "" && !coords}
          onChange={(e) => setPoint(e.currentTarget.value)}
        />
        {point.trim() !== "" && !coords ? (
          <span className="text-xs text-[var(--danger)]">{t("location.bad")}</span>
        ) : null}
      </Field>
      <Field label={t("location.title")}>
        <Input maxLength={120} dir="auto" value={title} onChange={(e) => setTitle(e.currentTarget.value)} />
      </Field>
      <Button type="submit" variant="primary" disabled={!coords}>
        {t("location.send")}
      </Button>
    </form>
  )
}

export const ContactForm = ({ onSend }: { onSend: Send }) => {
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const [name, setName] = useState("")
  const [reach, setReach] = useState("")
  const me = store.me?.person.id
  const q = query.trim().toLowerCase()
  const people = [...directory(store).values()]
    .filter((w: Who) => !w.bot && w.id !== me && (q === "" || w.name.toLowerCase().includes(q) || w.handle.includes(q)))
    .slice(0, 30)
  const typed = contactOf(name, reach)
  return (
    <div className="flex flex-col gap-4">
      <Field label={t("contact.members")}>
        <Input
          placeholder={t("contact.search")}
          value={query}
          dir="auto"
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
        <ul className="flex flex-col">
          {people.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-md px-1 py-1.5 text-start text-sm hover:bg-[var(--hover)]"
                onClick={() =>
                  onSend({
                    _tag: "contact",
                    contact: { name: w.name, phone: null, email: null, memberId: w.id as never },
                  })
                }
              >
                <WhoAvatar who={w} size={32} />
                <span className="flex min-w-0 flex-col">
                  <span dir="auto" className="truncate font-medium">
                    {w.name}
                  </span>
                  <span dir="ltr" className="truncate text-xs text-[var(--muted)]">
                    @{w.handle}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Field>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (typed) onSend({ _tag: "contact", contact: typed })
        }}
      >
        <span className="text-xs font-semibold tracking-wide text-[var(--accent)]">{t("contact.orType")}</span>
        <Input
          aria-label={t("contact.name")}
          placeholder={t("contact.name")}
          maxLength={120}
          dir="auto"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <Input
          aria-label={t("contact.reach")}
          placeholder={t("contact.reach")}
          maxLength={200}
          dir="ltr"
          value={reach}
          onChange={(e) => setReach(e.currentTarget.value)}
        />
        <Button type="submit" variant="primary" disabled={!typed}>
          {t("contact.send")}
        </Button>
      </form>
    </div>
  )
}
