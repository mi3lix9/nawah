import { tUi } from "@nawah/ui/messages"
import { Toast } from "one/ui"
import type { ReactNode } from "react"
import { Icon } from "./Icon.tsx"

/** Mount once near the root; `useToast()` below it shows a toast. Drawn like the web's dark pill. */
export function ToastHost({ children }: { children: ReactNode }) {
  return (
    <Toast.Provider position="bottom-center">
      {children}
      <Toasts />
    </Toast.Provider>
  )
}

// Our own pills in one/ui's viewport (top layer, live region, timeouts): `Toast.List` always draws its own card.
function Toasts() {
  const manager = Toast.useToastManager()
  return (
    <Toast.Viewport
      unstyled
      className="fixed inset-x-0 top-auto bottom-24 m-0 flex w-full flex-col items-center gap-2 border-0 bg-transparent p-0"
    >
      {manager.toasts
        .filter((t) => t.transitionStatus !== "ending")
        .map((t) => (
          <div
            key={t.id}
            className="flex items-center gap-3 rounded-lg bg-[var(--ink)] px-4 py-2 text-sm text-[var(--bg)] shadow-[var(--shadow)]"
          >
            <span>{t.title}</span>
            <button
              type="button"
              aria-label={tUi("dismiss")}
              className="flex text-[var(--bg)] opacity-70 hover:opacity-100"
              onClick={() => manager.close(t.id)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
    </Toast.Viewport>
  )
}

/** `toast("Copied")` */
export function useToast() {
  const manager = Toast.useToastManager()
  return (text: string) => manager.add({ title: text })
}
