// A Bot's character on the web: a still one is a single image, a live one a canvas that all share one clock.
import type { MountedAvatar } from "open-bot-avatar/dom"
import { useEffect, useRef } from "react"
import { type CharacterProps, inkOn } from "./draw.ts"
import { library, useStill } from "./stills.web.ts"

export const Character = (p: CharacterProps) => (p.state === null ? <Still {...p} /> : <Live {...p} state={p.state} />)

/** Its circle stands there first; the character comes into it a moment later. */
const Still = ({ avatar, size }: CharacterProps) => {
  const url = useStill(avatar)
  return url ? (
    <img src={url} alt="" width={size} height={size} draggable={false} />
  ) : (
    <span className="block" style={{ width: size, height: size }} />
  )
}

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
  const latest = useRef(options)
  latest.current = options
  useEffect(() => {
    let live = true
    void library().then(
      ({ mountAvatar }) => {
        if (live && host.current) mounted.current = mountAvatar(host.current, latest.current)
      },
      () => {},
    )
    return () => {
      live = false
      mounted.current?.destroy()
      mounted.current = null
    }
  }, [])
  useEffect(() => mounted.current?.update(options))
  return <span ref={host} data-character={state} className="block" style={{ width: size, height: size }} />
}
