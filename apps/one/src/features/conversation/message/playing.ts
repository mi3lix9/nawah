// One thing plays at a time: starting a voice message, a song or a video pauses the one before it.
import { useEffect, useRef } from "react"

let current: { readonly pause: () => void } | null = null

export const usePlaying = (playing: boolean, pause: () => void) => {
  const latest = useRef(pause)
  latest.current = pause
  useEffect(() => {
    if (!playing) return
    const me = { pause: () => latest.current() }
    current?.pause()
    current = me
    return () => {
      if (current === me) current = null
    }
  }, [playing])
}

const SPEEDS = [1, 1.5, 2]
export const nextSpeed = (speed: number) => SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!
export const speedWords = (speed: number) => `${speed}×`
