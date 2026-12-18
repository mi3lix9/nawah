/** T3 desktop loads this build as a custom frontend (apps/web platform/t3.ts). */
export const isT3Desktop = () =>
  "desktopBridge" in window || location.origin === "t3code://app" || location.protocol === "t3code:"
