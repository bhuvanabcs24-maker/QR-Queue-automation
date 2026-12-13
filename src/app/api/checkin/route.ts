import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { authenticatePatient } from '@/lib/patientApi';
import { calculateDistance, classifyFix, validCoordinates } from '@/lib/geofence';
import { closeStaleTicket, isTicketStale } from '@/lib/staleTickets';

export async function POST(request: Request) {
  try {
    const { location_id, lat, lng, gps_bypass, accuracy } = await request.json();

    if (!location_id) {
      return NextResponse.json(
        { error: 'Missing clinic ID.' },
        { status: 400 }
      );
    }

    const auth = await authenticatePatient(request);
    if (auth.response) return auth.response;
    const { db: supabaseAdmin, user } = auth;
    const previous = await supabaseAdmin.from('queue_events').select('id,event_type,location_id,created_at')
      .eq('user_id', user.id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
    if (previous.error) throw previous.error;
    let activePreviousId = previous.data?.id;
    if (previous.data?.event_type === 'check_in') {
      if (isTicketStale(previous.data.created_at)) {
        activePreviousId = await closeStaleTicket(supabaseAdmin, {
          id: previous.data.id,
          location_id: previous.data.location_id,
          user_id: user.id,
        });
      } else {
        if (previous.data.location_id === location_id) return NextResponse.json({ success: true, event_id: previous.data.id });
        return NextResponse.json({ error: 'Leave your active queue before joining another clinic.' }, { status: 409 });
      }
    }

    // 1. Fetch location coordinates and geofence boundary from DB
    const { data: location, error: locError } = await supabaseAdmin
      .from('locations')
      .select('lat, lng, geofence_radius_m')
      .eq('id', location_id)
      .single();

    if (locError || !location) {
      return NextResponse.json(
        { error: 'Target location not found.' },
        { status: 404 }
      );
    }

    let gpsVerified = false;
    const unavailable = lat === null && lng === null && gps_bypass === true;
    if (!unavailable) {
      if (!validCoordinates(lat, lng) || !Number.isFinite(accuracy) || accuracy < 0) {
        return NextResponse.json({ error: 'A valid GPS reading and accuracy are required.' }, { status: 400 });
      }
      const distance = calculateDistance(lat, lng, location.lat, location.lng);
      const verdict = classifyFix(distance, accuracy, location.geofence_radius_m);
      if (verdict !== 'inside') {
        const error = verdict === 'outside' ? 'Outside the clinic boundary.' : 'GPS accuracy is insufficient. Refresh your location.';
        return NextResponse.json({ error, distance: Math.round(distance), allowed: location.geofence_radius_m }, { status: 400 });
      }
      gpsVerified = true;
    }

    // 3. Write check_in event using admin credentials
    const { data: event, error: eventError } = await supabaseAdmin
      .from('queue_events')
      .insert({
        location_id,
        id: createHash('sha256').update(`join:${user.id}:${activePreviousId ?? previous.data?.id ?? 'first'}`).digest('hex').slice(0, 32),
        user_id: user.id,
        event_type: 'check_in',
        gps_lat: lat,
        gps_lng: lng,
        gps_verified: gpsVerified
      })
      .select()
      .single();

    if (eventError) {
      if (eventError.code === '23505') return NextResponse.json({ error: 'Your queue changed. Open My queue to see your ticket.' }, { status: 409 });
      throw eventError;
    }

    return NextResponse.json({
      success: true,
      event_id: event.id,
      gps_verified: event.gps_verified
    });
  } catch (err: any) {
    console.error('Checkin api route error:', err);
    return NextResponse.json(
      { error: err.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
