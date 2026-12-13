import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
export { STALE_TICKET_MAX_AGE_MS, isTicketStale } from './ticketExpiry';

/**
 * Idempotently closes an expired check_in ticket so stale visits do not block
 * future check-ins or inflate active queue estimates.
 */
export async function closeStaleTicket(
  db: SupabaseClient,
  ticket: { id: string; location_id: string; user_id: string }
): Promise<string> {
  const terminalId = createHash('sha256').update('close:' + ticket.id).digest('hex').slice(0, 32);
  const { error } = await db.from('queue_events').insert({
    id: terminalId,
    location_id: ticket.location_id,
    user_id: ticket.user_id,
    event_type: 'check_out',
  });
  if (error && error.code !== '23505') {
    throw error;
  }
  return terminalId;
}
