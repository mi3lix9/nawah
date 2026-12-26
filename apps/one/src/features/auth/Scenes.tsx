// The welcome's four scenes, made of the app's own pieces: bubbles, a Group's Rooms, a Bot's question. Nobody presses
// anything in them, so they are pictures to a screen reader.
import { colorFor } from "@nawah/ui/names"
import { nameColor } from "@nawah/ui/theme"
import { Values } from "one/values"
import { type ReactNode, useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { smooth, spring, useReducedMotion } from "../../motion/index.ts"
import { Badge, Button, cn, Photo } from "../../ui/index.ts"

/** Comes up into its place, one after the other. */
const STEP_MS = 420
const Rise = ({ at, className, children }: { at: number; className?: string; children: ReactNode }) => {
  const still = useReducedMotion()
  const [v] = useState(() => ({ y: Values.value(still ? 0 : 14), shown: Values.value(still ? 1 : 0) }))
  useEffect(() => {
    const timer = setTimeout(() => {
      void spring(v.y, 0, smooth)
      void spring(v.shown, 1, smooth)
    }, at * STEP_MS)
    return () => clearTimeout(timer)
  }, [v, at])
  return (
    <div className={cn("flex", className)} motion={{ translateY: v.y, opacity: v.shown }}>
      {children}
    </div>
  )
}

const Said = ({ at, by, text }: { at: number; by: { name: string; bot?: boolean } | null; text: string }) => (
  <Rise at={at} className={cn("items-end gap-2", by ? "pe-10" : "justify-end ps-10")}>
    {by ? (
      <Photo
        kind={by.bot ? "bot" : "person"}
        name={by.name}
        color={by.bot ? "var(--bot)" : colorFor(by.name)}
        size={32}
      />
    ) : null}
    <div className={cn("min-w-0 rounded-bubble px-3 py-2", by ? "bg-bubble text-bubble-ink" : "bubble-me")}>
      {by ? (
        <span className="block text-sub font-semibold" style={{ color: nameColor(colorFor(by.name)) }}>
          {by.name}
        </span>
      ) : null}
      <span className="block text-body wrap-anywhere">{text}</span>
    </div>
  </Rise>
)

const ROOMS = [
  ["💬", "general", 0],
  ["🎨", "design", 2],
  ["🚀", "releases", 1],
] as const

const Chat = () => {
  const mama = { name: t("start.demo.mama") }
  return (
    <>
      <Said at={0} by={mama} text={t("start.demo.dinner")} />
      <Said at={1} by={null} text={t("start.demo.there")} />
      <Said at={2} by={mama} text={t("start.demo.hungry")} />
    </>
  )
}
const Rooms = () => {
  const team = t("start.demo.team")
  return (
    <>
      <Rise at={0} className="items-center gap-3 pb-1">
        <Photo kind="group" name={team} color={colorFor(team)} size={40} />
        <span className="text-name font-bold">{team}</span>
      </Rise>
      {ROOMS.map(([emoji, name, unread], i) => (
        <Rise key={name} at={i + 1} className="min-h-12 items-center gap-3 rounded-control bg-bubble px-3">
          <span>{emoji}</span>
          <span className={cn("flex-1 text-body", unread > 0 && "font-semibold")}>{name}</span>
          {unread > 0 ? <Badge count={unread} label="" /> : null}
        </Rise>
      ))}
    </>
  )
}
const Bot = () => (
  <>
    <Said at={0} by={null} text={t("start.demo.missed")} />
    <Said at={1} by={{ name: "Atlas", bot: true }} text={t("start.demo.two")} />
  </>
)
const Approval = () => (
  <Rise at={0} className="flex-col gap-3 rounded-card bg-bubble p-4">
    <span className="flex items-center gap-3">
      <Photo kind="bot" name="Atlas" color="var(--bot)" size={36} />
      <span className="min-w-0 flex-1 text-name font-semibold">{t("start.demo.ask")}</span>
    </span>
    <span className="flex gap-2">
      <Button tabIndex={-1} variant="main" className="flex-1">
        {t("start.demo.once")}
      </Button>
      <Button tabIndex={-1}>{t("start.demo.deny")}</Button>
    </span>
  </Rise>
)

export const SCENES = [Chat, Rooms, Bot, Approval] as const
