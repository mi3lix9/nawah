import { init } from "./0001_init.ts"
import { ticketSession } from "./0002_ticket_session.ts"
import { sessionsPersonIndex } from "./0003_sessions_person_index.ts"

export const migrations = {
  "0001_init": init,
  "0002_ticket_session": ticketSession,
  "0003_sessions_person_index": sessionsPersonIndex,
}
