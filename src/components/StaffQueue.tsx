'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { patientHeaders } from '@/lib/queueRequest';
import { supabase } from '@/lib/supabase';

type Ticket = { id: string; arrived: string; verified: boolean };

export function StaffLogin() {
  const [venues, setVenues] = useState<{ id: string; name: string }[]>([]);
  const [message, setMessage] = useState('Loading assigned clinics…');
  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      const ids = user?.app_metadata.clinic_ids;
      if (!Array.isArray(ids) || !ids.length) {
        setMessage(user ? 'Your account has no assigned clinics.' : 'Sign in with your assigned staff account.');
        return;
      }
      const { data, error } = await supabase.from('locations').select('id,name').in('id', ids);
      setVenues(data || []);
      setMessage(error ? 'Unable to load assigned clinics.' : 'Select your clinic.');
    }
    void load();
  }, []);
  return <section className="app-content"><h1>Staff portal</h1><p>{message}</p>
    {venues.map(v => <Link className="card glass" key={v.id} href={`/admin/${v.id}`}>{v.name}</Link>)}
    {!venues.length && <Link href="/login?redirect=/doctor">Staff sign-in</Link>}</section>;
}

export function StaffQueue({ clinic }: { clinic: string }) {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const update = useCallback(async (ticket?: string) => {
    const version = ++generation.current;
    try {
      const res = await fetch(`/api/staff-queue?clinic=${encodeURIComponent(clinic)}`, {
        method: ticket ? 'POST' : 'GET', headers: await patientHeaders(), cache: 'no-store',
        body: ticket ? JSON.stringify({ ticket }) : undefined,
      });
      const result = await res.json();
      if (version !== generation.current) return;
      if (!res.ok) throw new Error(result.error);
      setTickets(result.tickets);
      setMessage('');
    } catch (err) {
      if (version === generation.current) {
        setTickets(null);
        setMessage(err instanceof Error ? err.message : 'Queue unavailable.');
      }
    }
  }, [clinic]);
  useEffect(() => {
    if (busy) return;
    void update();
    const timer = setInterval(() => void update(), 5000);
    return () => { clearInterval(timer); generation.current++; };
  }, [update, busy]);
  return <section className="app-content"><Link href="/doctor">← Assigned clinics</Link><h1>Patient queue</h1>
    {message && <p role="alert">{message}</p>}
    {tickets === null && !message && <p>Loading tickets…</p>}
    {tickets?.length === 0 && <p>No patients waiting.</p>}
    {tickets?.map((t, i) => <div key={t.id} className="card glass"><strong>{i + 1}. Ticket {t.id.slice(0, 8)}</strong>
      <span>Arrived {new Date(t.arrived).toLocaleTimeString()} · {t.verified ? 'GPS verified' : 'QR only'}</span>
      {i === 0 && <button className="btn btn-primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await update(t.id); } finally { setBusy(false); }
      }}>Complete consultation</button>}</div>)}
    <Link href={`/location/${clinic}/qr`}>Print clinic QR poster</Link></section>;
}
