'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { patientHeaders } from '@/lib/queueRequest';
import { calculateDistance } from '@/lib/geofence';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { recordUserServed } from '@/lib/venueStore';
import { VisitType, predictQueueWait } from '@/lib/waitTimeModel';
import { isTicketStale } from '@/lib/ticketExpiry';
import { Bell, CheckCircle2, AlertTriangle, Navigation, MapPin } from 'lucide-react';

interface ActiveCheckIn {
  id: string;
  location_id: string;
  location_name: string;
  created_at: string;
  gps_verified: boolean;
  position: number;
  avg_wait_minutes: number;
  wait_range?: string;
  doctor_id?: string;
  visit_type?: VisitType;
  service_minutes?: number;
  lat?: number;
  lng?: number;
  geofence_radius_m?: number;
}

export default function MyQueuePage() {
  const router = useRouter();
  const [checkIn, setCheckIn] = useState<ActiveCheckIn | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [secondsSinceUpdate, setSecondsSinceUpdate] = useState(0);
  const [isNextNotified, setIsNextNotified] = useState(false);
  const [userDistance, setUserDistance] = useState<number | null>(null);
  const [autoClosedReason, setAutoClosedReason] = useState<string | null>(null);
  const farReadingsRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const autoCheckoutTriggeredRef = useRef(false);

  useEffect(() => {
    setIsDemoMode(!isSupabaseConfigured);

    // Request Notification permission for push alerts
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        Notification.requestPermission();
      }
    }

    let active = true;
    let busy = false;
    const reload = async () => {
      if (busy) return;
      busy = true;
      try { await loadActiveQueue(() => active); }
      finally { busy = false; }
    };
    void reload();
    const syncTicket = (event: StorageEvent) => {
      if (event.key === 'demo_active_check_in') {
        setCheckIn(event.newValue ? JSON.parse(event.newValue) : null);
        setSecondsSinceUpdate(0);
      }
    };
    window.addEventListener('storage', syncTicket);

    // 5-second real-time polling refresh for live multi-user wait times
    const refreshInterval = setInterval(() => {
      void reload();
    }, 5000);

    const timerInterval = setInterval(() => {
      setSecondsSinceUpdate((prev) => prev + 1);
    }, 1000);

    return () => {
      active = false;
      window.removeEventListener('storage', syncTicket);
      clearInterval(refreshInterval);
      clearInterval(timerInterval);

    };
  }, []);

  // Trigger notification when user becomes #1 in line or arrives near venue
  useEffect(() => {
    if (checkIn && checkIn.position <= 1 && !isNextNotified) {
      sendNextPatientNotification(checkIn.location_name);
      setIsNextNotified(true);
    }
  }, [checkIn?.position, isNextNotified]);

  const handleQueueAction = useCallback(async (actionType: 'check_out' | 'cancel', options?: { silent?: boolean; autoMessage?: string }) => {
    if (!checkIn) return;
    setActionError('');
    setSubmittingAction(true);

    try {
      if (!isSupabaseConfigured || checkIn.id.startsWith('demo-')) {
        if (actionType === 'check_out' && checkIn.created_at) {
          const elapsedMs = Date.now() - new Date(checkIn.created_at).getTime();
          const elapsedMins = Math.max(1, Math.round(elapsedMs / 60000));
          recordUserServed(checkIn.location_id, elapsedMins);
        }

        localStorage.removeItem('demo_active_check_in');
        setCheckIn(null);
        setSubmittingAction(false);
        if (options?.autoMessage) {
          setAutoClosedReason(options.autoMessage);
        } else if (!options?.silent) {
          router.push('/');
        }
        return;
      }

      const endpoint = actionType === 'check_out' ? '/api/checkout' : '/api/cancel';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: await patientHeaders(),
        body: JSON.stringify({
          queue_event_id: checkIn.id,
          location_id: checkIn.location_id,
        }),
      });

      if (!response.ok) throw new Error((await response.json()).error || 'Queue update failed.');

      setCheckIn(null);
      if (options?.autoMessage) {
        setAutoClosedReason(options.autoMessage);
      } else if (!options?.silent) {
        router.push('/');
      }
    } catch (err) {
      if (!options?.silent) {
        setActionError(err instanceof Error ? err.message : 'Queue update failed.');
      }
      autoCheckoutTriggeredRef.current = false;
      console.error(`Error performing ${actionType}:`, err);
    } finally {
      setSubmittingAction(false);
    }
  }, [checkIn, router]);

  const lat = checkIn?.lat;
  const lng = checkIn?.lng;
  const geofenceRadius = checkIn?.geofence_radius_m ?? 150;
  const gpsVerifiedTicket = checkIn?.gps_verified ?? false;
  const checkInCreatedAt = checkIn?.created_at;

  useEffect(() => {
    setUserDistance(null);
    farReadingsRef.current = { count: 0, lastAt: 0 };
    autoCheckoutTriggeredRef.current = false;
    if (lat == null || lng == null || !navigator.geolocation) return;

    const exitThreshold = Math.max(geofenceRadius * 2, 300);
    const watch = navigator.geolocation.watchPosition(pos => {
      const dist = Math.round(calculateDistance(pos.coords.latitude, pos.coords.longitude, lat, lng));
      setUserDistance(dist);

      // GPS-exit auto-checkout: only for GPS-verified tickets, >= 60s after check-in,
      // with accurate GPS (<= 60m) and 2 consecutive far readings >= 10s apart.
      const elapsedSinceCheckIn = checkInCreatedAt ? Date.now() - new Date(checkInCreatedAt).getTime() : 0;
      if (
        gpsVerifiedTicket &&
        !autoCheckoutTriggeredRef.current &&
        elapsedSinceCheckIn >= 60000 &&
        Number.isFinite(pos.coords.accuracy) &&
        pos.coords.accuracy <= 60
      ) {
        if (dist > exitThreshold) {
          const now = Date.now();
          if (farReadingsRef.current.count === 0 || now - farReadingsRef.current.lastAt >= 10000) {
            farReadingsRef.current = { count: farReadingsRef.current.count + 1, lastAt: now };
          }
          if (farReadingsRef.current.count >= 2) {
            autoCheckoutTriggeredRef.current = true;
            void handleQueueAction('check_out', {
              silent: true,
              autoMessage: `You were automatically checked out after leaving the clinic area (${dist}m away).`,
            });
          }
        } else {
          farReadingsRef.current = { count: 0, lastAt: 0 };
        }
      }
    }, () => setUserDistance(null), { enableHighAccuracy: true, maximumAge: 0 });
    return () => navigator.geolocation.clearWatch(watch);
  }, [lat, lng, geofenceRadius, gpsVerifiedTicket, checkInCreatedAt, handleQueueAction]);

  const sendNextPatientNotification = (locationName: string) => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        new Notification('🚨 You’re next in line', {
          body: `It is your turn at ${locationName}. Please proceed directly to the consultation room!`,
          icon: '/icons/icon-192.png',
          tag: 'next-patient-alert',
        });
      }
    }

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([300, 150, 300, 150, 300]);
    }
  };

  const loadActiveQueue = async (active: () => boolean) => {

    const demoCheckIn = localStorage.getItem('demo_active_check_in');
    if (demoCheckIn) {
      const parsed = JSON.parse(demoCheckIn);
      if (isTicketStale(parsed.created_at)) {
        localStorage.removeItem('demo_active_check_in');
        setCheckIn(null);
        setAutoClosedReason('Your previous check-in expired automatically after 4 hours.');
        setLoading(false);
        return;
      }
      setCheckIn(parsed);
      setSecondsSinceUpdate(0);
      setLoading(false);
      return;
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!active()) return;
      if (!session?.user) {
        setCheckIn(null);
        return;
      }

      const { data, error } = await supabase
        .from('queue_events')
        .select('*, locations(name, avg_service_time_minutes, lat, lng, geofence_radius_m)')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(1);

      if (!active()) return;
      if (error) throw error;

      if (data && data.length > 0 && data[0].event_type === 'check_in') {
        const event = data[0];

        const response = await fetch(`/api/queue-position?clinic=${encodeURIComponent(event.location_id)}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('Queue position unavailable.');
        const posData = await response.json();
        const { position } = posData;
        if (!active()) return;
        if (position == null) {
          setCheckIn(null);
          if (posData.auto_closed === 'expired') {
            setAutoClosedReason('Your previous check-in expired automatically after 4 hours.');
          }
          return;
        }
        const avgServiceTime = event.locations?.avg_service_time_minutes || 10;
        let doctorId: string | undefined;
        let visitType: VisitType | undefined;
        try {
          const ctx = JSON.parse(localStorage.getItem('preferred_wait_context') || 'null');
          if (ctx) {
            doctorId = ctx.doctorId;
            visitType = ctx.visitType;
          }
        } catch {}

        const pred = predictQueueWait({
          peopleAhead: Math.max(0, position - 1),
          doctorId,
          visitType,
          clinicBaseMinutes: avgServiceTime,
        });

        setCheckIn({
          id: event.id,
          location_id: event.location_id,
          location_name: event.locations?.name || 'Clinic Queue',
          created_at: event.created_at,
          gps_verified: event.gps_verified || false,
          position: position,
          avg_wait_minutes: pred.expectedMinutes,
          wait_range: pred.rangeLabel,
          doctor_id: doctorId,
          visit_type: visitType,
          service_minutes: avgServiceTime,
          lat: event.locations?.lat,
          lng: event.locations?.lng,
          geofence_radius_m: event.locations?.geofence_radius_m,
        });
      } else {
        setCheckIn(null);
      }
      setRefreshError('');
      setSecondsSinceUpdate(0);
    } catch (err) {
      if (active()) setRefreshError('Queue updates are unavailable. Retrying in five seconds.');
      console.error('Error loading active queue:', err);
    } finally {
      if (active()) setLoading(false);
    }
  };

  const simulateQueueAdvance = () => {
    if (!checkIn) return;

    if (checkIn.position <= 1) {
      alert('🎉 You have been served by the doctor! Checking out...');
      handleQueueAction('check_out');
    } else {
      const newPos = checkIn.position - 1;
      const pred = predictQueueWait({
        peopleAhead: Math.max(0, newPos - 1),
        doctorId: checkIn.doctor_id,
        visitType: checkIn.visit_type,
        clinicBaseMinutes: checkIn.service_minutes,
      });
      const updatedCheckIn = {
        ...checkIn,
        position: newPos,
        avg_wait_minutes: pred.expectedMinutes,
        wait_range: pred.rangeLabel,
      };
      localStorage.setItem('demo_active_check_in', JSON.stringify(updatedCheckIn));
      setCheckIn(updatedCheckIn);
      setSecondsSinceUpdate(0);
    }
  };

  if (loading) {
    return (
      <div className="app-content" style={{ justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
        <div className="skeleton" style={{ width: '120px', height: '120px', borderRadius: '50%', marginBottom: '16px' }} />
        <div className="skeleton" style={{ width: '220px', height: '24px', marginBottom: '8px' }} />
      </div>
    );
  }

  if (!checkIn) {
    return (
      <>
        <div className="queue-empty card glass">
          <span className="empty-icon">{autoClosedReason ? <CheckCircle2 size={27}/> : <Navigation size={27}/>}</span>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800 }}>
            {autoClosedReason ? 'Checked Out Automatically' : refreshError ? 'Queue status unavailable' : 'No Active Check-In'}
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '6px', maxWidth: '300px', lineHeight: '1.4' }}>
            {autoClosedReason || refreshError || 'Scan a clinic QR code to get started.'}
          </p>
          <Link href="/" className="btn btn-primary" style={{ marginTop: '24px', width: 'auto' }}>
            Browse clinics
          </Link>
        </div>
      </>
    );
  }

  const isNextInLine = checkIn.position <= 1;

  return (
    <>
      <header className="app-header glass">
        <Link href="/" className="brand" style={{ textDecoration: 'none' }}>
          <Navigation size={18}/>
          <span>My Active Queue</span>
        </Link>
        <span className="badge badge-success">Live queue</span>
      </header>

      <div className="app-content">
        {actionError && <p role="alert">{actionError}</p>}
        {refreshError && <p role="status">{refreshError}</p>}
        {/* Next Patient Urgent Alert Banner */}
        {isNextInLine && (
          <div style={{ background: 'var(--accent)', padding: '16px', borderRadius: '16px', color: '#fff', textAlign: 'center', boxShadow: '0 8px 24px rgba(16, 185, 129, 0.4)', animation: 'pulse 2s infinite' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '1.1rem', fontWeight: 800 }}>
              <Bell size={24} /> You’re next in line
            </div>
            <p style={{ fontSize: '0.85rem', marginTop: '4px', opacity: 0.95 }}>
              Please head directly to the consultation room now. The doctor is calling your number!
            </p>
          </div>
        )}

        <div style={{ textAlign: 'center', marginTop: '4px' }}>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginBottom: '8px' }}>
            <span className="badge" style={{ background: 'rgba(16, 185, 129, 0.1)', color: 'var(--accent)', border: '1px solid rgba(16,185,129,0.2)' }}>
              {checkIn.gps_verified ? '🛡️ GPS Verified' : '⚠️ QR Only'}
            </span>
            {userDistance !== null && (
              <span className="badge" style={{ background: 'rgba(8, 119, 107, 0.15)', color: '#176962', border: '1px solid rgba(8, 119, 107, 0.3)' }}>
                📍 {userDistance}m from clinic
              </span>
            )}
          </div>
          <h1 style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>{checkIn.location_name}</h1>
          {!checkIn.id.startsWith('demo-') && <p>Ticket {checkIn.id.slice(0, 8)}</p>}
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', marginTop: '4px' }}>
            Checked in at {new Date(checkIn.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>

        {/* Live Wait Countdown Hero */}
        <div className="card glass estimate-display" style={{ border: isNextInLine ? '2px solid #08776b' : '1px solid var(--border-color)' }}>
          <span className="form-label" style={{ fontSize: '0.8rem' }}>ML Estimated Remaining Wait</span>
          <div className="estimate-number" style={{ fontSize: 'clamp(2.4rem, 7vw, 3.8rem)' }}>
            {checkIn.wait_range || `${checkIn.avg_wait_minutes} min`}
          </div>
          <span className="estimate-unit" style={{ display: 'block', fontSize: '0.95rem', marginTop: '6px' }}>
            ~{checkIn.avg_wait_minutes} min expected (85% confidence range)
          </span>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <span className="badge" style={{ fontSize: '0.9rem', padding: '6px 14px', background: isNextInLine ? '#08776b' : 'var(--accent)', color: 'var(--text-primary)', fontWeight: 800 }}>
              👤 Queue Position: #{checkIn.position} {isNextInLine ? '(NEXT UP!)' : ''}
            </span>
          </div>
          <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '16px' }}>
            Auto-refreshing live position. (Updated {secondsSinceUpdate}s ago)
          </p>
        </div>

        {/* Action Options */}
        <div className="card glass" style={{ gap: '12px', padding: '20px' }}>
          <h3 style={{ fontSize: '0.95rem', fontWeight: '700' }}>Queue Actions</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
            <button
              onClick={() => handleQueueAction('check_out')}
              className="btn btn-primary"
              disabled={submittingAction}
            >
              ✅ I&apos;ve Been Served (Check Out)
            </button>
            <button
              onClick={() => handleQueueAction('cancel')}
              className="btn btn-secondary"
              style={{ color: 'var(--danger)', borderColor: 'rgba(248, 113, 113, 0.2)' }}
              disabled={submittingAction}
            >
              🛑 Leave Queue (Cancel Check-In)
            </button>
          </div>
        </div>

        {/* Pilot Sandbox Controls */}
        {isDemoMode && (
          <div className="card glass" style={{ border: '1px dashed var(--warning)', background: 'rgba(251, 191, 36, 0.03)', gap: '8px' }}>
            <h4 style={{ fontSize: '0.85rem', fontWeight: '700', color: 'var(--warning)' }}>🛠️ Simulation Demo Controls</h4>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: '1.3' }}>
              Test doctor calling next patient. Tapping below advances your queue position.
            </p>
            <button
              onClick={simulateQueueAdvance}
              className="btn btn-secondary"
              style={{ padding: '8px 12px', fontSize: '0.8rem', width: 'auto', border: '1px solid var(--warning)', color: 'var(--warning)', background: 'rgba(251, 191, 36, 0.05)' }}
            >
              👤 Advance Queue (Call Next Number)
            </button>
          </div>
        )}
      </div>
    </>
  );
}
