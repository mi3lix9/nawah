import type { JSX } from "one/jsx"
import { type ReactNode, useRef } from "react"
import { cn } from "./cn.ts"
import { firstField } from "./firstField.ts"
import { Icon } from "./Icon.tsx"
import { IconButton } from "./IconButton.tsx"
import { word } from "./words.ts"

/** The app's one search field. `trailing`: a filter or menu button inside it; once something is typed, Clear. */
export function SearchPill({
  label,
  placeholder = label,
  value,
  onChange,
  trailing,
  className,
  ...input
}: Omit<JSX.IntrinsicElements["input"], "value" | "onChange" | "className" | "type" | "placeholder"> & {
  label: string
  placeholder?: string
  value: string
  onChange: (value: string) => void
  trailing?: ReactNode
  className?: string
}) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <label
      className={cn(
        "flex h-hit min-w-0 shrink-0 items-center gap-2 rounded-pill bg-field ps-3 text-muted focus-within:ring-2 focus-within:ring-accent focus-within:ring-inset",
        className,
      )}
    >
      <Icon name="search" size={20} />
      <input
        ref={field}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        // Empty, dir=auto is LTR: follow the page until something is typed.
        dir={value === "" ? undefined : "auto"}
        className="h-full w-full min-w-0 flex-1 appearance-none bg-transparent text-name text-ink outline-none placeholder:text-muted placeholder:opacity-100"
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        {...input}
        {...firstField(input)}
        onKeyDown={(e) => {
          input.onKeyDown?.(e)
          if (e.key !== "Escape" || value === "" || e.nativeEvent.isComposing) return
          // The first Escape clears it; the next one closes what it is in.
          e.preventDefault()
          onChange("")
        }}
      />
      {value === "" ? null : (
        <IconButton
          label={word("clear")}
          icon="close"
          size={18}
          className="h-full"
          onClick={() => {
            onChange("")
            field.current?.focus()
          }}
        />
      )}
      {trailing}
    </label>
  )
}
