import { useParams } from "one"
import { BotTemplateRoute } from "../../../src/features/new/NewBot.tsx"

// A Bot template's link: its preview, with "Create my Bot from it".
export default function BotTemplateLink() {
  return <BotTemplateRoute id={useParams<{ templateId: string }>().templateId ?? ""} />
}
