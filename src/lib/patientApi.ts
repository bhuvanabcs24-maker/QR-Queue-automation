import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getSupabaseAdmin } from './supabase';

export async function authenticatePatient(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  const db = getSupabaseAdmin();
  if (!db) return { response: NextResponse.json({ error: 'Queue unavailable.' }, { status: 503 }) };
  const user = token && (await db.auth.getUser(token)).data.user;
  if (!user) return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  return { db, user };
}

export async function closeTicket(request: Request, action: 'cancel' | 'check_out') {
  const auth = await authenticatePatient(request);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  if (!body?.location_id || !body?.queue_event_id) return NextResponse.json({ error: 'Missing ticket details.' }, { status: 400 });
  const { db, user } = auth;
  const terminalId = createHash('sha256').update('close:' + body.queue_event_id).digest('hex').slice(0, 32);
  const { data: latest, error } = await db.from('queue_events').select('id,event_type')
    .eq('location_id', body.location_id).eq('user_id', user.id)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
  if (error) return NextResponse.json({ error: 'Queue unavailable.' }, { status: 503 });
  if (latest?.id.replace(/-/g, '') === terminalId && latest.event_type === action) return NextResponse.json({ success: true, event_id: latest.id });
  if (!latest || latest.id !== body.queue_event_id || latest.event_type !== 'check_in') {
    return NextResponse.json({ error: 'This ticket is no longer active.' }, { status: 409 });
  }
  const result = await db.from('queue_events').insert({
    id: terminalId, user_id: user.id, location_id: body.location_id, event_type: action,
  }).select('id').single();
  if (result.error) return NextResponse.json({ error: 'Unable to update ticket. Refresh its status.' }, { status: result.error.code === '23505' ? 409 : 503 });
  return NextResponse.json({ success: true, event_id: result.data.id });
}
