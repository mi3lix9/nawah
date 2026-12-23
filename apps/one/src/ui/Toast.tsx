import { tUi } from "@nawah/ui/messages"
import { Toast } from "one/ui"
import type { ReactNode } from "react"
import { Icon } from "./Icon.tsx"
import { useThemeScope } from "./theme.ts"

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
  // Native draws the viewport outside the app's root: the theme and direction come along.
  const theme = useThemeScope()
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
            {...theme.attrs}
            style={theme.style}
            className="flex items-center gap-3 rounded-lg bg-[var(--ink)] px-4 py-2 text-sm text-[var(--bg)] shadow-[var(--shadow)]"
          >
            <span>{t.title}</span>
            {t.actionProps?.onClick ? (
              <button
                type="button"
                className="shrink-0 font-semibold whitespace-nowrap underline-offset-2 hover:underline"
                onClick={() => {
                  t.actionProps?.onClick?.()
                  manager.close(t.id)
                }}
              >
                {(t.data as { label?: string } | undefined)?.label}
              </button>
            ) : null}
            <button
              type="button"
              aria-label={tUi("dismiss")}
              className="-my-3 -me-4 flex h-11 w-11 shrink-0 items-center justify-center text-[var(--bg)] opacity-70 hover:opacity-100"
              onClick={() => manager.close(t.id)}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
    </Toast.Viewport>
  )
}

/** `toast("Copied")`; with `action`, a button in the toast (it then stays until dismissed). */
export function useToast() {
  const manager = Toast.useToastManager()
  return (text: string, action?: { readonly label: string; readonly onClick: () => void }) =>
    manager.add(
      action
        ? { title: text, timeout: 0, data: { label: action.label }, actionProps: { onClick: action.onClick } }
        : { title: text },
    )
}
