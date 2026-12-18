// Android draws menus and confirms in overlays (./Floating.android.tsx); elsewhere they present themselves.
import type { ReactNode } from "react"

export const OverlayHost = () => null

export const OverlayScope = ({ children }: { children: ReactNode }) => children
