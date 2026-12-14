import { init } from "./0001_init.ts"
import { ticketSession } from "./0002_ticket_session.ts"

export const migrations = { "0001_init": init, "0002_ticket_session": ticketSession }
