import { Button } from "./Button.tsx"
import { Empty } from "./Empty.tsx"
import { word } from "./words.ts"

/** It didn't load: what happened, and Try again. */
export const Failed = ({ title, text, onRetry }: { title?: string; text?: string; onRetry: () => void }) => (
  <Empty
    alert
    icon="offline"
    title={title ?? word("failedTitle")}
    text={text ?? word("failedText")}
    action={
      <Button variant="main" onClick={onRetry}>
        {word("tryAgain")}
      </Button>
    }
  />
)
