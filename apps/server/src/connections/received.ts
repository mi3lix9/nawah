import type { SqlClient } from "effect/sql"

/** Of a message `m`: the outside person `contactId` wrote it, or it went out to them. All that a turn for them may read. */
export const receivedBy = (sql: SqlClient.SqlClient, contactId: string) => sql`
  (m.author_id = ${contactId} OR EXISTS (
    SELECT 1 FROM outside_deliveries od WHERE od.message_id = m.id AND od.contact_id = ${contactId}))`
