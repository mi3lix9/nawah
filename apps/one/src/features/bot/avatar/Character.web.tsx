// A Bot's character on the web: a still one is a single image, a live one a canvas that all share one clock.
import type { BotAvatar } from "@nawah/contracts"
import { renderAvatarSvg } from "open-bot-avatar"
import { type MountedAvatar, mountAvatar } from "open-bot-avatar/dom"
import { useEffect, useRef } from "react"
import { type CharacterProps, inkOn } from "./draw.ts"

const urls = new Map<string, string>()
const urlOf = ({ definition, color }: BotAvatar) => {
  const key = `${color}${JSON.stringify(definition)}`
  let url = urls.get(key)
  if (url === undefined) {
    url = `data:image/svg+xml,${encodeURIComponent(renderAvatarSvg(definition, { color, eyeColor: inkOn(color) }))}`
    urls.set(key, url)
  }
  return url
}

export const Character = (p: CharacterProps) =>
  p.state === null ? (
    <img src={urlOf(p.avatar)} alt="" width={p.size} height={p.size} draggable={false} />
  ) : (
    <Live {...p} state={p.state} />
  )

const Live = ({ avatar, size, state, follow }: CharacterProps & { state: NonNullable<CharacterProps["state"]> }) => {
  const host = useRef<HTMLSpanElement>(null)
  const mounted = useRef<MountedAvatar | null>(null)
  const options = {
    definition: avatar.definition,
    color: avatar.color,
    eyeColor: inkOn(avatar.color),
    state,
    followPointer: follow,
    label: "",
  }
  useEffect(() => {
    mounted.current = mountAvatar(host.current!, options)
    return () => mounted.current?.destroy()
  }, [])
  useEffect(() => mounted.current?.update(options))
  return <span ref={host} data-character={state} className="block" style={{ width: size, height: size }} />
}
