import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { validCoordinates } from '@/lib/geofence';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const address = typeof body?.address === 'string' ? body.address.trim() : '';
    const category = typeof body?.category === 'string' && body.category.trim() ? body.category.trim() : 'Healthcare';
    const lat = Number(body?.lat);
    const lng = Number(body?.lng);
    const radius = Number(body?.geofence_radius_m);
    const avgServiceMins = Number(body?.avg_service_time_minutes);

    if (!name || !address) {
      return NextResponse.json(
        { error: 'Venue name and physical address are required.' },
        { status: 400 }
      );
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !validCoordinates(lat, lng)) {
      return NextResponse.json(
        { error: 'Valid latitude and longitude coordinates are required.' },
        { status: 400 }
      );
    }

    const geofenceRadius = Number.isFinite(radius) && radius >= 25 && radius <= 5000 ? Math.round(radius) : 150;
    const serviceMinutes = Number.isFinite(avgServiceMins) && avgServiceMins >= 1 && avgServiceMins <= 120 ? Math.round(avgServiceMins) : 5;

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        { error: 'Server missing SUPABASE_SERVICE_ROLE_KEY. Add your Supabase sb_secret_... key and restart the server.' },
        { status: 503 }
      );
    }

    const id = typeof body?.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : randomUUID();

    const { data, error } = await admin
      .from('locations')
      .insert({
        id,
        name,
        category,
        address,
        lat,
        lng,
        geofence_radius_m: geofenceRadius,
        avg_service_time_minutes: serviceMinutes,
      })
      .select()
      .single();

    if (error) {
      if (error.code === '42P01' || /relation .* does not exist/i.test(error.message)) {
        return NextResponse.json(
          { error: 'Database tables are not set up yet. Run supabase_schema.sql in your Supabase SQL Editor.' },
          { status: 503 }
        );
      }
      return NextResponse.json(
        { error: error.message || 'Venue registration failed.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ venue: data });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Venue registration failed.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
