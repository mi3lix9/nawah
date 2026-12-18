// Stand-in for a screen a feature agent hasn't ported yet: its name and props, so the shell layout is visible.
// Delete the import when the real view lands.
export const Placeholder = ({ name, props = {} }: { name: string; props?: Record<string, unknown> }) => (
  <div
    data-placeholder={name}
    className="m-2 flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--rule-strong)] p-3 text-center text-[var(--muted)]"
  >
    <span className="text-sm font-semibold text-[var(--ink-2)]">{name}</span>
    {Object.entries(props).map(([k, v]) => (
      <span key={k} className="max-w-full truncate text-xs">
        {k}: {String(v)}
      </span>
    ))}
  </div>
)
