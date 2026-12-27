/** What to do, or what to know, one line each with its number. */
export const Steps = ({ steps }: { steps: ReadonlyArray<string> }) => (
  <ol className="m-0 flex list-none flex-col gap-3 p-0">
    {steps.map((step, i) => (
      <li key={step} className="flex items-start gap-3 text-body">
        <span
          aria-hidden="true"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-pill bg-accent-soft text-meta font-semibold text-accent-text"
        >
          {i + 1}
        </span>
        <span className="min-w-0 flex-1">{step}</span>
      </li>
    ))}
  </ol>
)
