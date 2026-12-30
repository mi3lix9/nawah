// A name on a page: it saves when I leave the field or press Enter, and says so beside its label. Escape takes back
// what I typed.
import { useEffect, useRef, useState } from "react"
import { t } from "../../../i18n.ts"
import { Field } from "../../../ui/index.ts"

export const SavedField = ({
  label,
  value,
  save,
  bad,
  clean = (v) => v,
  ok = (v) => v.trim() !== "",
  disabled = false,
  ...field
}: {
  label: string
  /** What is saved now. */
  value: string
  /** Resolves to false when the server refused it; to why, when what I typed should stay to be changed. */
  save: (value: string) => Promise<boolean | string>
  /** Said when what I leave there can't be saved. */
  bad?: string
  /** What typing turns into. */
  clean?: (value: string) => string
  ok?: (value: string) => boolean
  disabled?: boolean
  placeholder?: string
  maxLength?: number
  rows?: number
}) => {
  const [text, setText] = useState(value)
  const [state, setState] = useState<"saved" | "bad" | { readonly why: string } | null>(null)
  const from = useRef(value)
  // Changed elsewhere: shown, unless I'm in the middle of typing.
  if (from.current !== value) {
    if (text === from.current) setText(value)
    from.current = value
  }
  useEffect(() => {
    if (state !== "saved") return
    const id = setTimeout(() => setState(null), 2500)
    return () => clearTimeout(id)
  }, [state])
  const leave = () => {
    const next = text.trim()
    if (next === value) return setText(value)
    if (!ok(next)) {
      setText(value)
      return setState("bad")
    }
    void save(next).then((done) => {
      if (typeof done === "string") return setState({ why: done })
      if (!done) setText(from.current)
      setState(done ? "saved" : null)
    })
  }
  return (
    <Field
      {...field}
      label={label}
      value={text}
      disabled={disabled}
      error={state === "bad" ? (bad ?? null) : typeof state === "object" ? (state?.why ?? null) : null}
      hint={state === "saved" ? <span role="status">{`✓ ${t("gs.saved")}`}</span> : undefined}
      onChange={(v) => {
        setState(null)
        setText(clean(v))
      }}
      onBlur={leave}
      onKeyDown={(e) => {
        if (e.key === "Enter" && field.rows === undefined)
          (e.currentTarget as unknown as { blur?: () => void }).blur?.()
        else if (e.key === "Escape" && text !== value) {
          e.preventDefault()
          e.stopPropagation()
          setText(value)
        }
      }}
    />
  )
}
