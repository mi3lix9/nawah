import { parse, read, type ScanRequest } from "./Scanner.ts"

/** The thread behind `Scanner`. It gets text and answers what was found in it; it reads no files and no network. */
self.onmessage = (event: MessageEvent<ScanRequest>) => {
  const request = event.data
  if ("hang" in request) for (;;);
  self.postMessage("parse" in request ? parse(request.parse) : read(request.read))
}
