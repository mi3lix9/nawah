/**
 * What a field with `data-autofocus` takes besides: the web's overlays look for the mark as they open (behind.web.ts),
 * and natively the field asks for the focus itself.
 */
export const firstField = (
  input: object,
  native: boolean = process.env.ONE_PLATFORM !== "web",
): { readonly autoFocus?: true } => (native && "data-autofocus" in input ? { autoFocus: true } : {})
