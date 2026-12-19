# Inside T3 Code

The Nawah app (`apps/one`) has a static web build. T3 Code desktop can load it as a **custom frontend**, so Nawah opens in a T3 window.

## 🏗️ Build and load

1. Start the Nawah server (`bun run db:up`, then `bun run dev`, or `bun --watch src/main.ts` in `apps/server`).
2. Build the app with the server's address:

   ```sh
   cd apps/one
   ONE_PUBLIC_NAWAH_URL=http://localhost:4410 one build
   ```

3. In T3 desktop, choose **View → Use Custom Frontend…**, pick the `apps/one/dist/assets` folder, then **Trust and Use**.
4. To go back, choose **View → Restore Bundled Frontend**.

> A custom frontend replaces T3's whole window until you restore it.

## 🔌 How it finds the server

| Where the app runs | Server it uses |
|---|---|
| Browser | `ONE_PUBLIC_NAWAH_URL` if set when the app was built, else the page's own origin |
| T3 desktop | `ONE_PUBLIC_NAWAH_URL`, so set it when you build for T3 |

The app detects T3 desktop by `window.desktopBridge`, or by the `t3code://app` origin.

## 🌐 CORS

The server allows the origins in `WEB_ORIGINS` (default `http://localhost:4411`) and always allows `t3code://app`, so the T3 window can call the server. See [Self-hosting](07-self-hosting.md).

## 🧪 Try it without a server

Open the app with `?fake=1` in the URL, or build with `ONE_PUBLIC_NAWAH_FAKE=1`, to use an in-memory fake of the server.

Next: [Self-hosting](07-self-hosting.md)
