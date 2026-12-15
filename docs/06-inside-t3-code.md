# Inside T3 Code

The Nawah web app is a static build. T3 Code desktop can load it as a **custom frontend**, so Nawah opens in a T3 window.

## 🏗️ Build and load

1. Start the Nawah server (`bun run db:up`, then `bun run dev`, or `bun --watch src/main.ts` in `apps/server`).
2. Build the web app:

   ```sh
   cd apps/web
   bunx vite build      # same as `bun run build`
   ```

3. In T3 desktop, choose **View → Use Custom Frontend…**, pick the `apps/web/dist` folder, then **Trust and Use**.
4. To go back, choose **View → Restore Bundled Frontend**.

> A custom frontend replaces T3's whole window until you restore it.

## 🔌 How it finds the server

| Where the app runs | Server it uses |
|---|---|
| Browser | `VITE_NAWAH_URL` if set when the app was built, else the page's own origin |
| T3 desktop | `VITE_NAWAH_URL` if set, else `http://localhost:4410` |

The app detects T3 desktop by `window.desktopBridge`, or by the `t3code://app` origin. For another server address, build with it:

```sh
VITE_NAWAH_URL=http://localhost:4410 bunx vite build
```

## 🌐 CORS

The server allows the origins in `WEB_ORIGINS` (default `http://localhost:4411`) and always allows `t3code://app`, so the T3 window can call the server. See [Self-hosting](07-self-hosting.md).

## 🧭 Routing

Routing is hash-based in the browser and in T3, so the same build works in both.

## 🧪 Try it without a server

Open the app with `?fake` in the URL, or build with `VITE_FAKE=1`, to use an in-memory fake of the server. The Playwright tests use it.

Next: [Self-hosting](07-self-hosting.md)
