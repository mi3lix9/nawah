import { useParams } from "one"
import { JoinView } from "../../src/features/join/JoinView.tsx"

export default function JoinRoute() {
  const code = useParams<{ code: string }>().code ?? ""
  return <JoinView code={code} />
}
