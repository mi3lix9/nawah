// The long message window: the same draft with room to write, and every format by name.
import type { Format } from "@nawah/client"
import type { ReactNode } from "react"
import { t } from "../../../i18n.ts"
import { Button, cn, Icon, type IconName, press, Sheet } from "../../../ui/index.ts"
import { keepFocus } from "./Over.tsx"

type Tool = {
  readonly format: Format
  readonly label: Parameters<typeof t>[0]
  readonly icon: IconName
  readonly key?: string
}
/** What the selected text can become, over the composer. */
export const INLINE: ReadonlyArray<Tool> = [
  { format: "bold", label: "format.bold", icon: "bold", key: "B" },
  { format: "italic", label: "format.italic", icon: "italic", key: "I" },
  { format: "strike", label: "strike", icon: "strike", key: "Shift+X" },
  { format: "link", label: "format.link", icon: "link", key: "K" },
  { format: "code", label: "format.code", icon: "code", key: "E" },
]
const ALL: ReadonlyArray<Tool> = [
  ...INLINE.slice(0, 4),
  { format: "bullet", label: "write.list", icon: "bullets" },
  { format: "numbered", label: "numbers", icon: "numbers" },
  { format: "quote", label: "format.quote", icon: "quote" },
  INLINE[4]!,
  { format: "codeblock", label: "format.codeblock", icon: "codeBlock" },
]

const web = process.env.ONE_PLATFORM === "web"
const apple = web && /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "")
/** A shortcut as this computer's keyboard has it. */
export const shortcut = (key: string) => (apple ? `⌘${key.replace("Shift+", "⇧")}` : `Ctrl+${key}`)

export const FormatBar = ({
  tools = INLINE,
  onFormat,
  className,
}: {
  tools?: ReadonlyArray<Tool>
  onFormat: (f: Format) => void
  className?: string
}) => (
  <div
    role="toolbar"
    aria-label={t("format.bar")}
    className={cn("flex w-fit max-w-full overflow-x-auto rounded-card bg-bg p-1 [scrollbar-width:none]", className)}
  >
    {tools.map((x) => (
      <button
        key={x.format}
        type="button"
        {...(web ? { title: x.key ? `${t(x.label)} (${shortcut(x.key)})` : t(x.label) } : {})}
        className={cn(
          "flex min-h-13 min-w-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-control px-1 text-label font-medium hover:bg-selected",
          press,
        )}
        onMouseDown={keepFocus}
        onClick={() => onFormat(x.format)}
      >
        <Icon name={x.icon} size={20} />
        {t(x.label)}
      </button>
    ))}
  </div>
)

export const WriteSheet = ({
  open,
  onClose,
  onFormat,
  onSubmit,
  save,
  disabled,
  note,
  children,
}: {
  open: boolean
  onClose: () => void
  onFormat: (f: Format) => void
  onSubmit: () => void
  /** It changes a message that is there already. */
  save: boolean
  disabled: boolean
  /** Too long, few characters left. */
  note: ReactNode
  /** The editor. */
  children: ReactNode
}) => (
  <Sheet
    label={t("write.long")}
    title={t("write.long")}
    open={open}
    onCancel={onClose}
    foot={
      <>
        {note}
        <Button variant="main" wide disabled={disabled} onClick={onSubmit}>
          <Icon name={save ? "check" : "send"} size={20} />
          {t(save ? "common.save" : "composer.send")}
        </Button>
        {web ? (
          <p className="m-0 text-center text-meta text-muted max-md:hidden">
            {t("write.longHint", { keys: shortcut("Enter") })}
          </p>
        ) : null}
      </>
    }
  >
    <FormatBar
      tools={ALL}
      onFormat={onFormat}
      className="w-auto content-start flex-wrap items-start overflow-visible px-2"
    />
    <div className="flex flex-auto flex-col px-2 pb-2">{children}</div>
  </Sheet>
)
