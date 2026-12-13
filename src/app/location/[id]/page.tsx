'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { patientHeaders } from '@/lib/queueRequest';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { calculateDistance, classifyFix, validCoordinates } from '@/lib/geofence';
import { findVenueById } from '@/lib/venueStore';
import { DOCTORS, VISIT_TYPES, VisitType, getWaitModelBenchmark, predictQueueWait } from '@/lib/waitTimeModel';
import { isTicketStale } from '@/lib/ticketExpiry';

interface Location {
  id: string;
  name: string;
  address: string;
  category: string;
  lat: number;
  lng: number;
  geofence_radius_m: number;
  avg_service_time_minutes: number;
}

interface LocationEstimate {
  current_queue_length: number;
  avg_wait_minutes: number;
}

export default function LocationDetailPage() {
  const params = useParams();
  const router = useRouter();
  const locationId = params.id as string;

  const [location, setLocation] = useState<Location | null>(null);
  const [estimate, setEstimate] = useState<LocationEstimate>({ current_queue_length: 0, avg_wait_minutes: 0 });
  const [loading, setLoading] = useState(true);
  
  // Auth state
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userPhone, setUserPhone] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  
  // Geolocation state
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number; accuracy: number; timestamp: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'loading' | 'success' | 'uncertain' | 'denied' | 'error'>('idle');
  const [distanceToLocation, setDistanceToLocation] = useState<number | null>(null);
  const [withinGeofence, setWithinGeofence] = useState(false);
  
  const [submittingCheckIn, setSubmittingCheckIn] = useState(false);
  const [error, setError] = useState('');
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [doctorId, setDoctorId] = useState(DOCTORS[0].id);
  const [visitType, setVisitType] = useState<VisitType>('routine');

  useEffect(() => {
    setIsDemoMode(!isSupabaseConfigured);

    // Initialize Auth & Location details
    checkAuthAndLoad();
  }, [locationId]);

  const checkAuthAndLoad = async () => {
    setLoading(true);
    setError('');

    // Check auth
    const demoPhone = localStorage.getItem('demo_authenticated_phone');
    if (demoPhone && !isSupabaseConfigured) {
      setIsLoggedIn(true);
      setUserPhone(demoPhone);
      setUserId('demo-user-id');
    } else {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        setIsLoggedIn(true);
        setUserPhone(
          session.user.user_metadata?.phone_number ||
          session.user.phone ||
          session.user.email ||
          'Verified User'
        );
        setUserId(session.user.id);
      }
    }

    // Load Location Details
    try {
      if (!isSupabaseConfigured) {
        const matchedLoc = findVenueById(locationId);
        setLocation(matchedLoc ?? null);
        if (!matchedLoc) return;
        
        // Dynamic estimate calculation based on real queue and average service time
        const storedDemoCheckIn = localStorage.getItem('demo_active_check_in');
        let currentQueue = matchedLoc.current_queue_length ?? 3;
        
        if (storedDemoCheckIn) {
          const checkIn = JSON.parse(storedDemoCheckIn);
          if (isTicketStale(checkIn.created_at)) {
            localStorage.removeItem('demo_active_check_in');
          } else if (checkIn.location_id === matchedLoc.id) {
            currentQueue += 1;
          }
        }
        
        const queuePred = predictQueueWait({
          peopleAhead: currentQueue,
          doctorId,
          visitType,
          clinicBaseMinutes: matchedLoc.avg_service_time_minutes,
        });
        setEstimate({
          current_queue_length: currentQueue,
          avg_wait_minutes: queuePred.expectedMinutes,
        });
        
        setLoading(false);
        // Start GPS tracking
        return;
      }

      // Fetch location details from Supabase
      const { data: locData, error: locError } = await supabase
        .from('locations')
        .select('*')
        .eq('id', locationId)
        .single();

      if (locError) {
        const matchedLoc = findVenueById(locationId);
        setLocation(matchedLoc ?? null);
        if (!matchedLoc) return;
        const fallbackLen = matchedLoc.current_queue_length ?? 2;
        const fallbackPred = predictQueueWait({
          peopleAhead: fallbackLen,
          doctorId,
          visitType,
          clinicBaseMinutes: matchedLoc.avg_service_time_minutes,
        });
        setEstimate({
          current_queue_length: fallbackLen,
          avg_wait_minutes: fallbackPred.expectedMinutes,
        });
        setLoading(false);
        return;
      }

      setLocation(locData);

      // Fetch active estimates
      const { data: estData } = await supabase
        .from('location_estimates')
        .select('*')
        .eq('location_id', locationId)
        .single();

      if (estData) {
        const qLen = estData.current_queue_length || 0;
        const estPred = predictQueueWait({
          peopleAhead: qLen,
          doctorId,
          visitType,
          clinicBaseMinutes: locData.avg_service_time_minutes,
        });
        setEstimate({
          current_queue_length: qLen,
          avg_wait_minutes: qLen > 0 ? estPred.expectedMinutes : 0,
        });
      } else {
        setEstimate({ current_queue_length: 0, avg_wait_minutes: 0 });
      }

      // Start GPS checking for this location
    } catch (err: any) {
      console.error('Error loading location:', err);
      setLocation(null);
    } finally {
      setLoading(false);
    }
  };

  const [gpsAttempt, setGpsAttempt] = useState(0);
  useEffect(() => {
    if (!location || location.id.toLowerCase() !== locationId.toLowerCase()) return;
    setUserCoords(null);
    setDistanceToLocation(null);
    setWithinGeofence(false);
    if (!navigator.geolocation) {
      setGpsStatus('error');
      return;
    }
    let active = true;
    let receivedFix = false;
    setGpsStatus('loading');
    const watch = navigator.geolocation.watchPosition(position => {
      if (!active) return;
      const { latitude, longitude, accuracy } = position.coords;
      if (!validCoordinates(latitude, longitude) || Date.now() - position.timestamp > 30000) return;
      const distance = calculateDistance(latitude, longitude, location.lat, location.lng);
      const verdict = classifyFix(distance, accuracy, location.geofence_radius_m);
      receivedFix = true;
      setUserCoords({ lat: latitude, lng: longitude, accuracy, timestamp: position.timestamp });
      setDistanceToLocation(distance);
      setWithinGeofence(verdict === 'inside');
      setGpsStatus(verdict === 'uncertain' ? 'uncertain' : 'success');
    }, error => {
      if (!active || (receivedFix && error.code !== 1)) return;
      setUserCoords(null);
      setWithinGeofence(false);
      setGpsStatus(error.code === 1 ? 'denied' : 'error');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    return () => {
      active = false;
      navigator.geolocation.clearWatch(watch);
    };
  }, [location, locationId, gpsAttempt]);

  const handleCheckIn = async () => {
    if (!isLoggedIn) {
      router.push(`/login?redirect=/location/${locationId}`);
      return;
    }

    if (!location) return;

    if (userCoords && Date.now() - userCoords.timestamp > 30000) {
      setGpsAttempt(value => value + 1);
      setError('Refreshing your location. Check in again after the new reading.');
      return;
    }
    setSubmittingCheckIn(true);
    setError('');

    try {
      // Geofence check: if gps is success and user is outside, prevent check-in
      const isGpsSuccess = gpsStatus === 'success';
      const gpsVerified = isGpsSuccess && withinGeofence;

      if (isGpsSuccess && !withinGeofence) {
        throw new Error(`Geofence validation failed. You are ${Math.round(distanceToLocation || 0)}m away, but must be within ${location.geofence_radius_m}m.`);
      }

      if (!isSupabaseConfigured || locationId.startsWith('mock-')) {
        const existingDemo = localStorage.getItem('demo_active_check_in');
        if (existingDemo) {
          const parsedDemo = JSON.parse(existingDemo);
          if (isTicketStale(parsedDemo.created_at)) {
            localStorage.removeItem('demo_active_check_in');
          } else {
            router.push('/my-queue');
            return;
          }
        }
        const checkInPred = predictQueueWait({
          peopleAhead: estimate.current_queue_length,
          doctorId,
          visitType,
          clinicBaseMinutes: location.avg_service_time_minutes,
        });
        localStorage.setItem('preferred_wait_context', JSON.stringify({ doctorId, visitType }));
        const newCheckIn = {
          id: 'demo-checkin-id-' + Math.random().toString(36).substr(2, 9),
          location_id: location.id,
          location_name: location.name,
          created_at: new Date().toISOString(),
          event_type: 'check_in',
          gps_verified: gpsVerified,
          lat: location.lat,
          lng: location.lng,
          geofence_radius_m: location.geofence_radius_m,
          position: estimate.current_queue_length + 1,
          service_minutes: location.avg_service_time_minutes,
          avg_wait_minutes: checkInPred.expectedMinutes,
          wait_range: checkInPred.rangeLabel,
          doctor_id: doctorId,
          visit_type: visitType,
        };
        localStorage.setItem('demo_active_check_in', JSON.stringify(newCheckIn));
        setSubmittingCheckIn(false);
        router.push('/my-queue');
        return;
      }

      localStorage.setItem('preferred_wait_context', JSON.stringify({ doctorId, visitType }));
      // Secure Server Check-In API Route trigger
      const response = await fetch('/api/checkin', {
        method: 'POST',
        headers: await patientHeaders(),
        body: JSON.stringify({
          location_id: location.id,
          lat: userCoords?.lat ?? null,
          lng: userCoords?.lng ?? null,
          accuracy: userCoords?.accuracy ?? null,
          gps_bypass: gpsStatus === 'denied' || gpsStatus === 'error' // QR bypass fallback
        }),
      });

      const resData = await response.json();

      if (!response.ok) {
        throw new Error(resData.error || 'Server rejected check-in.');
      }

      router.push('/my-queue');
    } catch (err: any) {
      console.error('Check-in failed:', err);
      setError(err.message || 'Check-in failed. Please try again.');
    } finally {
      setSubmittingCheckIn(false);
    }
  };

  if (loading) {
    return (
      <div className="app-content" style={{ justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
        <div className="skeleton" style={{ width: '80px', height: '80px', borderRadius: '50%', marginBottom: '16px' }} />
        <div className="skeleton" style={{ width: '200px', height: '24px', marginBottom: '8px' }} />
        <div className="skeleton" style={{ width: '150px', height: '16px' }} />
      </div>
    );
  }

  if (!location) {
    return (
      <div className="app-content" style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
        <p style={{ fontWeight: 700, fontSize: '1.1rem' }}>Location not found.</p>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', maxWidth: '340px' }}>
          {!isSupabaseConfigured
            ? `This deployment is in Demo Mode (local storage only), so clinic "${locationId}" created on another device is not available here.`
            : `Clinic "${locationId}" could not be found in the connected database.`}
        </p>
        <Link href="/" className="btn btn-secondary" style={{ marginTop: '16px', width: 'auto' }}>Back to Home</Link>
      </div>
    );
  }

  const mlPrediction = predictQueueWait({
    peopleAhead: estimate.current_queue_length,
    doctorId,
    visitType,
    clinicBaseMinutes: location.avg_service_time_minutes,
  });
  const benchmark = getWaitModelBenchmark();

  // Determine button state and label
  const isGpsRestricted = gpsStatus === 'success' && !withinGeofence;
  const isGpsLoading = ['idle', 'loading', 'uncertain'].includes(gpsStatus);
  const isGpsDenied = gpsStatus === 'denied' || gpsStatus === 'error';

  let ctaText = 'Check In Here';
  if (!isLoggedIn) ctaText = 'Log In to Check In';
  else if (submittingCheckIn) ctaText = 'Checking In...';
  else if (isGpsLoading) ctaText = 'Locating via GPS...';
  else if (isGpsRestricted) ctaText = 'Out of GPS Geofence Range';
  else if (isGpsDenied) ctaText = 'Check In (QR Fallback Mode)';

  return (
    <>
      {/* Header */}
      <header className="app-header glass">
        <Link href="/" className="brand" style={{ textDecoration: 'none' }}>
          <span aria-hidden="true">←</span>
          <span>Back</span>
        </Link>
        <span className="badge" style={{ background: '#f4f7f6', color: 'var(--text-secondary)' }}>
          {location.category}
        </span>
      </header>

      {/* Main Content */}
      <div className="app-content">
        <div style={{ textAlign: 'center', marginTop: '8px' }}>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.025em' }}>{location.name}</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '6px', lineHeight: '1.4' }}>
            📍 {location.address}
          </p>
        </div>

        {/* Wait Estimate Hero Display */}
        <div className="card glass estimate-display">
          <span className="form-label" style={{ fontSize: '0.8rem' }}>
            ML Predicted Wait ({mlPrediction.confidencePercent}% confidence range)
          </span>
          <div className="estimate-number" style={{ fontSize: 'clamp(2.4rem, 7vw, 3.8rem)' }}>
            {mlPrediction.rangeLabel}
          </div>
          <span className="estimate-unit" style={{ display: 'block', fontSize: '0.9rem', marginTop: '6px' }}>
            ~{mlPrediction.expectedMinutes} min expected · {mlPrediction.perPatientMinutes} min/pt ({mlPrediction.timeWindowLabel}, {mlPrediction.dayLabel})
          </span>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <span className="badge badge-success">
              👥 {estimate.current_queue_length} {estimate.current_queue_length === 1 ? 'person' : 'people'} in queue
            </span>
            <span className="badge" style={{ background: '#fff', color: 'var(--text-secondary)', border: '1px solid var(--border-color)' }}>
              ML MAE {benchmark.ml.maeMinutes}m vs {benchmark.naive.maeMinutes}m naive ({benchmark.maeImprovementPct}% better)
            </span>
          </div>
        </div>

        {/* Doctor & Visit Type Personalization */}
        <div className="card glass" style={{ padding: '16px', gap: '12px', fontSize: '0.85rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ fontSize: '0.9rem', fontWeight: '700', color: 'var(--text-primary)' }}>Customize Prediction</h3>
            <Link href="/analytics" style={{ fontSize: '0.78rem', fontWeight: 650 }}>Accuracy report →</Link>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
            <label className="form-group">
              <span className="form-label" style={{ fontSize: '0.78rem' }}>Doctor</span>
              <select className="input-field" style={{ padding: '9px 10px' }} value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                {DOCTORS.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </label>
            <label className="form-group">
              <span className="form-label" style={{ fontSize: '0.78rem' }}>Visit Type</span>
              <select className="input-field" style={{ padding: '9px 10px' }} value={visitType} onChange={(e) => setVisitType(e.target.value as VisitType)}>
                {VISIT_TYPES.map((v) => (
                  <option key={v.type} value={v.type}>{v.label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* GPS Verification Status Card */}
        <div className="card glass" style={{ padding: '16px', gap: '10px', fontSize: '0.85rem' }}>
          <h3 style={{ fontSize: '0.9rem', fontWeight: '700', color: 'var(--text-primary)' }}>Check-in location</h3>
          
          {gpsStatus === 'loading' && (
            <div style={{ color: 'var(--text-secondary)' }}>
              🛰️ Accessing device location...
            </div>
          )}

          {userCoords && <p>Reported GPS accuracy: ±{Math.ceil(userCoords.accuracy)} m</p>}
          {gpsStatus === 'uncertain' && <p>Your location estimate overlaps the clinic boundary. Move closer or wait for a more precise reading.</p>}
          {gpsStatus !== 'loading' && <button className="btn btn-secondary" onClick={() => setGpsAttempt(value => value + 1)}>Refresh GPS</button>}
          {gpsStatus === 'success' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Distance to Clinic:</span>
                <strong style={{ marginLeft: 'auto' }}>{Math.round(distanceToLocation || 0)} meters</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Allowed Boundary:</span>
                <strong style={{ marginLeft: 'auto' }}>{location.geofence_radius_m} meters</strong>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px', color: withinGeofence ? 'var(--accent)' : 'var(--danger)' }}>
                {withinGeofence ? '✅ Position verified! Within boundary.' : '❌ You are outside the check-in geofence boundary.'}
              </div>
            </div>
          )}

          {isGpsDenied && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ color: 'var(--warning)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                ⚠️ GPS location access blocked or unavailable.
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', lineHeight: '1.3' }}>
                Since you scanned the QR code, we will allow you to bypass GPS checking using <strong>QR-Only Fallback</strong>. Your check-in will be marked as unverified but you will not be blocked.
              </p>
            </div>
          )}
        </div>

        {error && (
          <div 
            style={{ 
              background: 'var(--danger-glow)', 
              border: '1px solid rgba(248, 113, 113, 0.2)', 
              padding: '12px', 
              borderRadius: 'var(--radius-sm)', 
              fontSize: '0.85rem', 
              color: 'var(--danger)', 
              textAlign: 'center' 
            }}
          >
            {error}
          </div>
        )}

        {/* Check In Action Button */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
          <button
            id="checkin-btn"
            onClick={handleCheckIn}
            className="btn btn-primary"
            disabled={
              submittingCheckIn ||
              (isLoggedIn && (isGpsLoading || isGpsRestricted))
            }
          >
            {ctaText}
          </button>

          {isGpsRestricted && (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', textAlign: 'center', lineHeight: '1.4' }}>
              ⚠️ To check in, you must walk closer to the facility. If you are already at the clinic, tap Refresh GPS.
            </p>
          )}

          <Link href="/" className="btn btn-secondary">
            Cancel
          </Link>

          <Link href={`/location/${locationId}/qr`} className="btn btn-secondary" style={{ marginTop: '4px', borderColor: 'var(--border-color, var(--border-color))' }}>
            🖨️ Printable QR Poster
          </Link>
        </div>
      </div>
    </>
  );
}
