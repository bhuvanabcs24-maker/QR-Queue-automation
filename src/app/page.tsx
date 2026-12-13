'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { calculateDistance } from '@/lib/geofence';
import { getAllVenues } from '@/lib/venueStore';
import { getWaitModelBenchmark, predictQueueWait } from '@/lib/waitTimeModel';
import { isTicketStale } from '@/lib/ticketExpiry';
import dynamic from 'next/dynamic';
import { ArrowRight, BarChart3, Building2, Search, ScanLine, MapPin, Plus } from 'lucide-react';

const VenueMap = dynamic(() => import('@/components/VenueMap'), { ssr: false });

interface LocationEstimate {
  current_queue_length: number;
  avg_wait_minutes: number;
  range_label: string;
}

interface Location {
  id: string;
  name: string;
  address: string;
  category: string;
  lat: number;
  lng: number;
  distance?: number; // Calculated dynamic distance in meters
  estimate?: LocationEstimate;
}

export default function LandingPage() {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState('nearest');
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [activeCheckIn, setActiveCheckIn] = useState<any>(null);
  const [userPhone, setUserPhone] = useState<string | null>(null);

  useEffect(() => {
    // Determine if user is logged in
    const checkUserSession = async () => {
      // Check local storage for demo auth
      const demoPhone = localStorage.getItem('demo_authenticated_phone');
      if (demoPhone && !isSupabaseConfigured) {
        setUserPhone(demoPhone);
        // Check if there is an active checkin in local storage
        const demoCheckIn = localStorage.getItem('demo_active_check_in');
        if (demoCheckIn) {
          const parsed = JSON.parse(demoCheckIn);
          if (isTicketStale(parsed.created_at)) {
            localStorage.removeItem('demo_active_check_in');
          } else {
            setActiveCheckIn(parsed);
          }
        }
      } else {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          setUserPhone(
            session.user.user_metadata?.phone_number ||
            session.user.phone ||
            session.user.email ||
            'Verified User'
          );
          // Query active checkin for this user
          const { data } = await supabase
            .from('queue_events')
            .select('*, locations(*)')
            .eq('user_id', session.user.id)
            .order('created_at', { ascending: false })
            .limit(1);

          if (data && data.length > 0 && data[0].event_type === 'check_in' && !isTicketStale(data[0].created_at)) {
            setActiveCheckIn(data[0]);
          }
        }
      }
    };

    checkUserSession();
    fetchLocations();
    // Auto request GPS position on mount
    requestGPS();
  }, []);

  const fetchLocations = async () => {
    const local = getAllVenues().map(v => {
      const queueLen = v.current_queue_length ?? 0;
      const pred = predictQueueWait({
        peopleAhead: queueLen,
        clinicBaseMinutes: v.avg_service_time_minutes,
      });
      return {
        ...v,
        estimate: {
          current_queue_length: queueLen,
          avg_wait_minutes: pred.expectedMinutes,
          range_label: pred.rangeLabel,
        },
      };
    });
    if (!isSupabaseConfigured) {
      setLocations(local);
      setLoading(false);
      return;
    }
    try {
      // Fetch official locations from database
      const { data: locData, error: locError } = await supabase
        .from('locations')
        .select('*');

      if (locError) throw locError;

      // Fetch corresponding estimates
      const { data: estData } = await supabase
        .from('location_estimates')
        .select('*');

      const mappedLocations: Location[] = (locData || []).map((loc) => {
        const est = estData?.find((e) => e.location_id === loc.id);
        const queueLen = est?.current_queue_length || 0;
        const pred = predictQueueWait({
          peopleAhead: queueLen,
          clinicBaseMinutes: loc.avg_service_time_minutes || undefined,
        });
        return {
          id: loc.id,
          name: loc.name,
          address: loc.address || '',
          category: loc.category || '',
          lat: loc.lat,
          lng: loc.lng,
          estimate: {
            current_queue_length: queueLen,
            avg_wait_minutes: queueLen > 0 ? pred.expectedMinutes : 0,
            range_label: queueLen > 0 ? pred.rangeLabel : '0–2 min',
          },
        };
      });

      const remoteIds = new Set(mappedLocations.map(v => v.id));
      setLocations([...mappedLocations, ...local.filter(v => v.is_custom && !remoteIds.has(v.id))]);
    } catch (err) {
      console.error('Error fetching locations, using mock data:', err);
      setLocations(local);
    } finally {
      setLoading(false);
    }
  };

  // Ask for GPS coordinates to calculate proximity
  const requestGPS = () => {
    if (!navigator.geolocation) {
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setUserLocation({ lat: latitude, lng: longitude });
        setGpsLoading(false);
      },
      (error) => {
        console.warn('GPS location unavailable:', error.message || error);
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Recalculate distances and sort when GPS coordinates are retrieved
  const getProcessedLocations = () => {
    let list = [...locations];

    if (userLocation) {
      list = list.map((loc) => {
        const distM = calculateDistance(userLocation.lat, userLocation.lng, loc.lat, loc.lng);
        return { ...loc, distance: distM };
      });
      // Sort by proximity
      list.sort((a, b) => (a.distance || 0) - (b.distance || 0));
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (loc) => 
          loc.name.toLowerCase().includes(q) || 
          loc.address.toLowerCase().includes(q) ||
          loc.category.toLowerCase().includes(q)
      );
    }

    if (sort === 'wait') list.sort((a, b) => (a.estimate?.avg_wait_minutes ?? Infinity) - (b.estimate?.avg_wait_minutes ?? Infinity));
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  };

  const handleLogout = async () => {
    localStorage.removeItem('demo_authenticated_phone');
    localStorage.removeItem('demo_active_check_in');
    await supabase.auth.signOut();
    window.location.reload();
  };

  const getWaitBadge = (minutes: number, rangeLabel?: string) => {
    if (minutes === 0) return <span className="badge badge-success">No Queue</span>;
    const text = rangeLabel ? `${rangeLabel} wait` : `~${minutes} min wait`;
    if (minutes < 20) return <span className="badge badge-success">{text}</span>;
    if (minutes < 45) return <span className="badge badge-warning">{text}</span>;
    return <span className="badge badge-danger">{text}</span>;
  };

  const benchmark = getWaitModelBenchmark();
  const filteredLocations = getProcessedLocations();

  return (
    <>
      <div className="directory">
        <section className="discovery-hero">
          <div><h1>Find your clinic.</h1><p>Compare wait times and choose where to check in.</p></div>
          <Link href="/scan" className="scan-action" id="scan-qr-cta"><ScanLine size={20} /> Scan to check in <ArrowRight size={17}/></Link>
        </section>
        {/* Active Queue Tracker Header Card */}
        {activeCheckIn && (
          <Link href="/my-queue" className="card glass card-interactive" style={{ border: '1px solid var(--accent)', background: 'var(--accent-glow)', textDecoration: 'none' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span className="badge badge-success" style={{ marginBottom: '8px' }}>Active Check-In</span>
                <h3 style={{ fontSize: '1.1rem', fontWeight: '700', color: 'var(--text-primary)' }}>
                  {activeCheckIn.locations?.name || activeCheckIn.location_name || 'Clinic Queue'}
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  Tap to open live tracker countdown
                </p>
              </div>
              <div style={{ marginLeft: 'auto', fontSize: '1.5rem' }}>→</div>
            </div>
          </Link>
        )}

        <div className="directory-grid">
        <aside className="map-panel">
          <h2><MapPin size={19}/> Clinic map</h2>
          <VenueMap venues={filteredLocations} userLat={userLocation?.lat} userLng={userLocation?.lng} />
          <Link className="register-link" href="/venue/register"><Plus size={16}/> Register a venue</Link>
          <div style={{ marginTop: '14px', padding: '12px', borderRadius: '10px', background: '#f0f5f3', border: '1px solid var(--border-color)', fontSize: '0.82rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, color: 'var(--accent)' }}>
              <BarChart3 size={15} /> ML Wait Model ({benchmark.maeImprovementPct}% lower MAE)
            </div>
            <p style={{ marginTop: '4px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              MAE: <strong>{benchmark.ml.maeMinutes} min</strong> vs <strong>{benchmark.naive.maeMinutes} min</strong> naive baseline ({benchmark.ml.withinFiveMinPct}% within ±5m).
            </p>
            <Link href="/analytics" style={{ display: 'inline-block', marginTop: '6px', fontWeight: 650, fontSize: '0.8rem' }}>
              View model accuracy &amp; simulator →
            </Link>
          </div>
        </aside>
        <section className="directory-list">
          <div className="section-title"><h2>Clinic directory</h2><span>{loading ? 'Loading…' : `${filteredLocations.length} locations`}</span></div>
          <label className="search-box"><Search size={18}/><input aria-label="Search clinics" id="search-input" type="search" placeholder="Search by clinic, address or specialty" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} /></label>
          <div className="directory-tools"><label>Sort by <select value={sort} onChange={e => setSort(e.target.value)}>
            <option value="nearest">{userLocation ? 'Nearest first' : 'Directory order'}</option><option value="wait">Shortest wait</option><option value="name">Clinic name</option>
          </select></label>
          {!userLocation && <button type="button" disabled={gpsLoading} onClick={requestGPS}>{gpsLoading ? 'Locating…' : 'Use my location'}</button>}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {loading ? (
              // Skeletal loaders
              [1, 2, 3].map((n) => (
                <div key={n} className="card glass" style={{ height: '110px' }}>
                  <div className="skeleton" style={{ width: '60%', height: '18px', marginBottom: '8px' }} />
                  <div className="skeleton" style={{ width: '40%', height: '14px', marginBottom: '8px' }} />
                  <div className="skeleton" style={{ width: '25%', height: '20px' }} />
                </div>
              ))
            ) : filteredLocations.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-secondary)' }}>
                No locations match &quot;{searchQuery}&quot;
              </div>
            ) : (
              filteredLocations.map((loc) => (
                <Link 
                  key={loc.id} 
                  href={`/location/${loc.id}`}
                  className="card glass card-interactive clinic-row"
                  style={{ textDecoration: 'none' }}
                >
                  <span className="clinic-symbol"><Building2 size={21}/></span><div className="clinic-details">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '12px' }}>
                      <h4 style={{ fontSize: '1.05rem', fontWeight: '700', color: 'var(--text-primary)' }}>{loc.name}</h4>
                      <span className="badge" style={{ background: '#f4f7f6', color: 'var(--text-secondary)' }}>
                        {loc.category}
                      </span>
                    </div>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                      {loc.address}
                    </p>
                    
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px' }}>
                      {getWaitBadge(loc.estimate?.avg_wait_minutes || 0, loc.estimate?.range_label)}
                      
                      {loc.distance !== undefined && (
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          {loc.distance < 1000 
                            ? `${Math.round(loc.distance)}m away` 
                            : `${(loc.distance / 1000).toFixed(1)}km away`}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>
        </div>
      </div>
    </>
  );
}
