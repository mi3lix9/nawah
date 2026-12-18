import { homeRowKey, homeRowTitle } from "@nawah/client"
import { FakeDb, layerFake } from "@nawah/client/fake"
import type { Layer } from "effect"
import { useState, useSyncExternalStore } from "react"
import { makeSession } from "../src/session/session.ts"

export default function Spike() {
  const [session] = useState(() =>
    makeSession({
      accountId: "spike",
      layer: layerFake(new FakeDb(Date.now)) as Layer.Layer<never>,
      onEnded: () => {},
    }),
  )
  const { store, connection } = useSyncExternalStore(session.subscribe, session.getState)
  return (
    <main style={{ padding: 24, paddingTop: "calc(24px + env(safe-area-inset-top, 0px))", fontFamily: "system-ui" }}>
      <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>Nawah One spike · {connection}</h1>
      <p>Me: {store.me?.person.displayName ?? "…"}</p>
      <div className="mx-auto mt-4 flex max-w-md flex-col gap-1 rounded-xl border border-[var(--rule)] bg-[var(--surface)] p-2 shadow-[var(--shadow)]">
        {store.home.map((row) => (
          <button
            type="button"
            key={homeRowKey(row)}
            className="flex h-14 items-center gap-3 rounded-lg px-3 text-start hover:bg-[var(--hover)]"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-sm font-semibold text-[var(--accent-ink)]">
              {homeRowTitle(row).slice(0, 1)}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-[15px] font-medium text-[var(--ink)]">{homeRowTitle(row)}</span>
              <span className="truncate text-[13px] text-[var(--muted)]">a preview line that is long enough to truncate here</span>
            </span>
            <span className="rounded-full bg-[var(--accent)] px-1.5 text-xs text-[var(--accent-ink)]">3</span>
          </button>
        ))}
      </div>
      <div className="mt-4 rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] px-4 py-2 text-[var(--ink-2)] backdrop-blur-xl">glass capsule</div>
    </main>
  )
}
