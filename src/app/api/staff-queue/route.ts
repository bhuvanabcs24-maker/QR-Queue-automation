import { NextResponse } from 'next/server';
import { authenticatePatient } from '@/lib/patientApi';
import { closeStaleTicket, isTicketStale } from '@/lib/staleTickets';
import { createHash } from 'node:crypto';

export const dynamic = 'force-dynamic';

async function staffQueue(request: Request, complete: boolean) {
  const auth = await authenticatePatient(request);
  if (auth.response) return auth.response;
  const clinic = new URL(request.url).searchParams.get('clinic');
  const assigned = auth.user.app_metadata.clinic_ids;
  if (!clinic || !Array.isArray(assigned) || !assigned.includes(clinic)) {
    return NextResponse.json({ error: 'This account is not assigned to the clinic.' }, { status: 403 });
  }
  const latest = new Map<string, { id: string; event_type: string; created_at: string; gps_verified: boolean }>();
  const cutoff = new Date().toISOString();
  for (let offset = 0; ; offset += 500) {
    const page = await auth.db.from('queue_events').select('id,user_id,event_type,created_at,gps_verified')
      .eq('location_id', clinic).lte('created_at', cutoff).order('created_at').order('id').range(offset, offset + 499);
    if (page.error) return NextResponse.json({ error: 'Unable to load queue.' }, { status: 503 });
    for (const row of page.data) {
      latest.delete(row.user_id);
      latest.set(row.user_id, row);
    }
    if (page.data.length < 500) break;
  }
  const allCheckIns = Array.from(latest.entries()).filter(([, row]) => row.event_type === 'check_in');
  const tickets: typeof allCheckIns = [];
  const staleClosures: Promise<unknown>[] = [];
  for (const entry of allCheckIns) {
    if (isTicketStale(entry[1].created_at)) {
      staleClosures.push(closeStaleTicket(auth.db, { id: entry[1].id, location_id: clinic, user_id: entry[0] }).catch(() => {}));
    } else {
      tickets.push(entry);
    }
  }
  if (staleClosures.length > 0) await Promise.all(staleClosures);
  if (complete) {
    const body = await request.json().catch(() => null);
    const first = tickets[0];
    if (!first || first[1].id !== body?.ticket) return NextResponse.json({ error: 'Queue changed. Refresh and try again.' }, { status: 409 });
    const { error } = await auth.db.from('queue_events').insert({
      id: createHash('sha256').update('close:' + first[1].id).digest('hex').slice(0, 32),
      location_id: clinic, user_id: first[0], event_type: 'check_out',
    });
    if (error) return NextResponse.json({ error: 'Unable to complete ticket. Refresh the queue.' }, { status: 409 });
    tickets.shift();
  }
  return NextResponse.json({ tickets: tickets.map(([, row]) => ({ id: row.id, arrived: row.created_at, verified: row.gps_verified })) },
    { headers: { 'Cache-Control': 'private, no-store' } });
}

export const GET = (request: Request) => staffQueue(request, false);
export const POST = (request: Request) => staffQueue(request, true);
