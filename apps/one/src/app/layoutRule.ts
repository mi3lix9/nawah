// How a window of any size is laid out (specs/ui/SPEC.md §2). Pure; ./layout.ts asks it about the real window.

export type Size = "short" | "compact" | "medium" | "expanded" | "large" | "xlarge"

/** A half-open foldable: how it is held, and where its hinge is (from the start edge, or from the top). */
export interface Fold {
  readonly posture: "book" | "tabletop"
  readonly at: number
}

export interface Layout {
  readonly width: number
  readonly height: number
  readonly size: Size
  /** How many panes stand side by side: 3 is list, conversation and side. */
  readonly panes: 1 | 2 | 3
  /** With one pane, both are the window's width. The side pane gives way where the conversation needs it (./panes.ts). */
  readonly listWidth: number
  readonly sideWidth: number
  readonly fold: Fold["posture"] | null
  readonly foldAt: number | null
}

export const MIN_LIST = 280
export const MAX_LIST = 420
/** The list's width at `large`, the only size where a person sets it. */
export const LIST = 350
export const MIN_SIDE = 320
/** The side pane's width until a person sets it. */
export const sideOf = (size: Size) => (size === "short" ? MIN_SIDE : 360)

/** Nothing to press sits closer to the hinge. A pane keeps 12 inside its own edge, so it stops 12 before the hinge. */
export const HINGE = 24

const sizeOf = (width: number, height: number): Size =>
  height < 480
    ? "short"
    : width < 600
      ? "compact"
      : width < 840
        ? "medium"
        : width < 1200
          ? "expanded"
          : width < 1600
            ? "large"
            : "xlarge"

const panesOf = (size: Size, width: number): 1 | 2 | 3 => {
  switch (size) {
    case "short":
      return width >= 840 ? 2 : 1
    case "compact":
      return 1
    case "medium":
      return width >= 640 ? 2 : 1
    case "expanded":
      return 2
    case "large":
    case "xlarge":
      return 3
  }
}

const listOf = (size: Size, chosen: number) => {
  switch (size) {
    case "short":
      return 360
    case "compact":
    case "medium":
      return 304
    case "expanded":
      return 330
    case "large":
      return Math.min(MAX_LIST, Math.max(MIN_LIST, chosen))
    case "xlarge":
      return 340
  }
}

export const layoutOf = (
  { width, height }: { readonly width: number; readonly height: number },
  /** The widths a person set; null: never. */
  chosen: { readonly list?: number; readonly side?: number | null } = {},
  fold: Fold | null = null,
): Layout => {
  const size = sizeOf(width, height)
  // Held like a book, the two halves are two panes however narrow each is.
  const panes = fold?.posture === "book" ? 2 : panesOf(size, width)
  const posture = { fold: fold?.posture ?? null, foldAt: fold?.at ?? null }
  if (panes === 1) return { width, height, size, panes, listWidth: width, sideWidth: width, ...posture }
  return {
    width,
    height,
    size,
    panes,
    listWidth: fold?.posture === "book" ? fold.at - HINGE / 2 - EDGE : listOf(size, chosen.list ?? LIST),
    sideWidth: Math.max(MIN_SIDE, chosen.side ?? sideOf(size)),
    ...posture,
  }
}

/** Around a floating pane. */
export const EDGE = 8
