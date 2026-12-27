// Looking for anyone on the server by name or handle: from two letters, after a short pause.
import type { PersonWithStatus } from "@nawah/contracts"
import { useRef, useState } from "react"
import { useSession } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"

export const usePeopleSearch = () => {
  const session = useSession()
  const toast = useToast()
  const [find, setFind] = useState("")
  const [found, setFound] = useState<ReadonlyArray<PersonWithStatus>>([])
  // A late answer to an older question is dropped.
  const latest = useRef("")
  const search = (value: string) => {
    setFind(value)
    const q = value.trim()
    latest.current = q
    if (q.length < 2) return setFound([])
    setTimeout(() => {
      if (latest.current !== q) return
      session.call("people.search", { query: q, limit: 20 }).then(
        (people) => latest.current === q && setFound(people),
        (e: Error) => toast(e.message),
      )
    }, 150)
  }
  return { find, search, found, asked: find.trim().length >= 2 }
}
