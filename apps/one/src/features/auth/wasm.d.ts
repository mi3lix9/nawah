// Vite's `?url` import of the Lottie player's WASM (Lottie.web.tsx).
declare module "*.wasm?url" {
  const url: string
  export default url
}
