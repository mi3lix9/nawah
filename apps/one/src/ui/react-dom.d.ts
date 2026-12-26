/** One ships react-dom without its types; this is all the app uses of it (Layer.web.tsx). */
declare module "react-dom" {
  import type { ReactNode, ReactPortal } from "react"
  export const createPortal: (children: ReactNode, container: Element) => ReactPortal
}
