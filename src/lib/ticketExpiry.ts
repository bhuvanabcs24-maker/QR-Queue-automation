export const STALE_TICKET_MAX_AGE_MS = 4 * 60 * 60 * 1000; // 4 hours

export function isTicketStale(createdAt: string | number, nowMs = Date.now()): boolean {
  const createdMs = typeof createdAt === 'number' ? createdAt : new Date(createdAt).getTime();
  if (!Number.isFinite(createdMs)) return false;
  return nowMs - createdMs >= STALE_TICKET_MAX_AGE_MS;
}
