import { PortalHost } from "one/ui"

/** Where every overlay draws (./Layer.tsx). Once, last in the root layout. */
export const OverlayHost = () => <PortalHost name="overlay" style={{ position: "absolute", inset: 0 }} />
