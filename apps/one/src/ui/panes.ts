/** Whether the window has room for two panes (specs/ui/SPEC.md §2). `useLayout()` of src/app/layout.ts answers the same;
 *  use it instead, here and in ./useTwoPanes.ts, once it is in. */
export const twoPanes = (width: number, height: number) => (height < 480 ? width >= 840 : width >= 640)
