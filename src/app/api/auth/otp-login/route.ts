import { randomBytes, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createStatelessSupabaseClient, getSupabaseAdmin } from '@/lib/supabase';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const fullName = typeof body?.full_name === 'string' ? body.full_name.trim() : '';
    const phoneNumber = typeof body?.phone_number === 'string' ? body.phone_number.trim() : '';

    if (!fullName || !phoneNumber) {
      return NextResponse.json(
        { error: 'Full name and mobile phone number are required.' },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();
    const anonClient = createStatelessSupabaseClient();
    if (!admin || !anonClient) {
      return NextResponse.json(
        { error: 'Supabase service role key is missing or invalid on the server.' },
        { status: 503 }
      );
    }

    const email = `patient-${randomUUID()}@qwait.local`;
    const password = randomBytes(24).toString('hex');

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        phone_number: phoneNumber,
      },
    });

    if (createError || !created.user) {
      return NextResponse.json(
        { error: createError?.message || 'Unable to create Supabase user session.' },
        { status: 503 }
      );
    }

    // Best-effort sync of phone_number into public.profiles if the table exists
    await admin
      .from('profiles')
      .update({ phone_number: phoneNumber })
      .eq('id', created.user.id);

    const { data: signedIn, error: signInError } = await anonClient.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError || !signedIn.session) {
      return NextResponse.json(
        { error: signInError?.message || 'Unable to start Supabase session.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      access_token: signedIn.session.access_token,
      refresh_token: signedIn.session.refresh_token,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to sign in.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
