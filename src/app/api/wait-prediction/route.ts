import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import {
  DOCTORS,
  VISIT_TYPES,
  VisitType,
  extractDurationsFromQueueEvents,
  getWaitModelBenchmark,
  predictQueueWait,
} from '@/lib/waitTimeModel';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const aheadParam = Number(url.searchParams.get('ahead') ?? '3');
    const peopleAhead = Number.isFinite(aheadParam) && aheadParam >= 0 ? Math.min(100, Math.round(aheadParam)) : 3;
    const doctorId = url.searchParams.get('doctor') || DOCTORS[0].id;
    const visitParam = url.searchParams.get('visitType') as VisitType | null;
    const visitType: VisitType = VISIT_TYPES.some((v) => v.type === visitParam) ? (visitParam as VisitType) : 'routine';
    const clinicId = url.searchParams.get('clinic');
    const baseParam = Number(url.searchParams.get('baseMinutes') ?? '0');

    let clinicBaseMinutes = Number.isFinite(baseParam) && baseParam > 0 ? baseParam : undefined;
    let extraRecords = undefined;

    const admin = getSupabaseAdmin();
    if (admin) {
      if (!clinicBaseMinutes && clinicId && /^[0-9a-f-]{36}$/i.test(clinicId)) {
        const { data: loc } = await admin
          .from('locations')
          .select('avg_service_time_minutes')
          .eq('id', clinicId)
          .maybeSingle();
        if (loc?.avg_service_time_minutes) {
          clinicBaseMinutes = loc.avg_service_time_minutes;
        }
      }

      const { data: events } = await admin
        .from('queue_events')
        .select('user_id,location_id,event_type,created_at')
        .order('created_at', { ascending: false })
        .limit(300);

      if (events && events.length > 0) {
        const extracted = extractDurationsFromQueueEvents(events);
        if (extracted.length > 0) extraRecords = extracted;
      }
    }

    const prediction = predictQueueWait({
      peopleAhead,
      doctorId,
      visitType,
      clinicBaseMinutes,
      extraRecords,
    });
    const benchmark = getWaitModelBenchmark(extraRecords);

    return NextResponse.json(
      {
        prediction,
        benchmark,
        doctors: DOCTORS,
        visitTypes: VISIT_TYPES,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to compute prediction.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
