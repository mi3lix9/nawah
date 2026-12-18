import { Redirect } from "one"

// The old Me page shows Settings.
export default function Me() {
  return <Redirect href="/settings" />
}
