import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { closeStaleTicket, isTicketStale } from '@/lib/staleTickets';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const clinic = new URL(request.url).searchParams.get('clinic');
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!clinic || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(clinic)) {
    return NextResponse.json({ error: 'Invalid clinic.' }, { status: 400 });
  }

  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Queue unavailable.' }, { status: 503 });
  const { data: { user }, error: authError } = await db.auth.getUser(token);
  if (!user || authError) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });

  const { data: own, error } = await db.from('queue_events')
    .select('id,event_type,created_at').eq('location_id', clinic).eq('user_id', user.id)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
  if (error) return NextResponse.json({ error: 'Queue unavailable.' }, { status: 503 });
  if (own?.event_type !== 'check_in') return NextResponse.json({ position: null });
  if (isTicketStale(own.created_at)) {
    await closeStaleTicket(db, { id: own.id, location_id: clinic, user_id: user.id }).catch(() => {});
    return NextResponse.json({ position: null, auto_closed: 'expired' });
  }

  const latest = new Map<string, { id: string; user_id: string; created_at: string; event_type: string }>();
  const pageSize = 500;
  const cutoff = new Date().toISOString();
  for (let offset = 0; ; offset += pageSize) {
    const page = await db.from('queue_events').select('id,user_id,event_type,created_at')
      .eq('location_id', clinic).lte('created_at', cutoff)
      .order('created_at').order('id').range(offset, offset + pageSize - 1);
    if (page.error) return NextResponse.json({ error: 'Queue unavailable.' }, { status: 503 });
    for (const event of page.data) latest.set(event.user_id, event);
    if (page.data.length < pageSize) break;
  }

  // Expire any stale check_in tickets from earlier in the day so they don't inflate position
  const stalePromises: Promise<unknown>[] = [];
  for (const event of Array.from(latest.values())) {
    if (event.event_type === 'check_in' && isTicketStale(event.created_at)) {
      latest.delete(event.user_id);
      stalePromises.push(closeStaleTicket(db, { id: event.id, location_id: clinic, user_id: event.user_id }).catch(() => {}));
    }
  }
  if (stalePromises.length > 0) await Promise.all(stalePromises);

  const ticket = latest.get(user.id);
  let position: number | null = null;
  if (ticket?.event_type === 'check_in') {
    position = 1;
    for (const event of Array.from(latest.values())) {
      if (event.event_type === 'check_in' && (event.created_at < ticket.created_at ||
          (event.created_at === ticket.created_at && event.id < ticket.id))) position++;
    }
  }
  return NextResponse.json({ position }, { headers: { 'Cache-Control': 'private, no-store' } });
}
