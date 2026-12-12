'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { MapPin, Navigation, ArrowLeft, PlusCircle, QrCode, ShieldCheck, Clock, Search } from 'lucide-react';
import { validCoordinates } from '@/lib/geofence';
import { registerNewVenue } from '@/lib/venueStore';

const VenuePickerMap = dynamic(() => import('@/components/VenuePickerMap'), { ssr: false });

export default function RegisterVenuePage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Healthcare');
  const [address, setAddress] = useState('');
  const [lat, setLat] = useState<number | ''>('');
  const [lng, setLng] = useState<number | ''>('');
  const [radius, setRadius] = useState(150);
  const [avgServiceMins, setAvgServiceMins] = useState(5);
  const [loadingGps, setLoadingGps] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('📍 Use your location at the venue, search the address, or enter coordinates.');

  const geocodeAddress = async (queryAddress: string) => {
    if (!queryAddress.trim()) return false;
    setGeocoding(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(queryAddress)}`);
      const data = await res.json();

      if (data && data.length > 0) {
        const foundLat = Number(parseFloat(data[0].lat).toFixed(6));
        const foundLng = Number(parseFloat(data[0].lon).toFixed(6));
        setLat(foundLat);
        setLng(foundLng);
        const label = typeof data[0].display_name === 'string' ? data[0].display_name : `${foundLat}, ${foundLng}`;
        setInfoMsg(`📍 Matched "${label}". Check the map pin below and adjust if needed.`);
        setGeocoding(false);
        return true;
      }
      setErrorMsg('Address not found. Tap "Use My Location" or click your clinic on the map below.');
    } catch (err) {
      console.warn('Geocoding error:', err);
      setErrorMsg('Could not look up that address. Tap "Use My Location" or click your clinic on the map.');
    }

    setGeocoding(false);
    return false;
  };

  const handleGetCurrentLocation = () => {
    setLoadingGps(true);
    setErrorMsg('');
    setInfoMsg('');

    const success = (pos: GeolocationPosition) => {
      if (!Number.isFinite(pos.coords.accuracy) || pos.coords.accuracy > 500) {
        setLoadingGps(false);
        setErrorMsg(`GPS accuracy (±${Math.round(pos.coords.accuracy || 0)} m) is too coarse (likely desktop/IP location). Register from your phone at the clinic or tap your building on the map below.`);
        return;
      }
      const nextLat = Number(pos.coords.latitude.toFixed(6));
      const nextLng = Number(pos.coords.longitude.toFixed(6));
      setLat(nextLat);
      setLng(nextLng);
      setLoadingGps(false);
      if (pos.coords.accuracy > radius / 2) {
        setInfoMsg(`📍 Approximate location set (±${Math.ceil(pos.coords.accuracy)} m). Drag the map pin onto your exact building if needed.`);
      } else {
        setInfoMsg(`📍 GPS coordinates acquired (±${Math.ceil(pos.coords.accuracy)} m).`);
      }
    };

    const failure = () => {
      setLoadingGps(false);
      setErrorMsg('GPS unavailable. Allow precise location access, search the address, or enter coordinates.');
    };
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(success, failure, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    } else {
      failure();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lat === '' || lng === '' || !validCoordinates(lat, lng)) {
      setErrorMsg('Enter a valid venue latitude and longitude before saving.');
      return;
    }

    if (!name.trim() || !address.trim()) {
      setErrorMsg('Please enter the Venue Name and Physical Address.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');

    try {
      const newVenue = await registerNewVenue({
        name: name.trim(),
        category,
        address: address.trim(),
        lat,
        lng,
        geofence_radius_m: Number(radius),
        avg_service_time_minutes: Number(avgServiceMins),
      });

      router.push(`/location/${newVenue.id}/qr`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Registration failed';
      setErrorMsg(msg);
      setSubmitting(false);
    }
  };

  return (
    <>
      <header className="app-header glass" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px' }}>
        <Link href="/" className="btn btn-secondary" style={{ width: 'auto', padding: '8px 12px', fontSize: '0.85rem', textDecoration: 'none' }}>
          <ArrowLeft size={16} /> Home
        </Link>
        <span className="badge badge-success">Register Venue</span>
      </header>

      <div className="app-content" style={{ maxWidth: '520px', margin: '0 auto' }}>
        <div style={{ textAlign: 'center', margin: '12px 0 20px 0' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '16px',
              background: 'rgba(8, 119, 107, 0.15)',
              border: '1px solid rgba(8, 119, 107, 0.3)',
              margin: '0 auto 12px auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#08776b',
            }}
          >
            <PlusCircle size={28} />
          </div>
          <h1 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)' }}>Register New Venue</h1>
          <p style={{ color: 'var(--text-secondary, #516672)', fontSize: '0.85rem', marginTop: '4px' }}>
            Map a clinic, hospital desk, or service counter and generate an instant check-in QR poster.
          </p>
        </div>

        {errorMsg && (
          <div style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '12px', borderRadius: '8px', fontSize: '0.85rem', color: '#b03737', marginBottom: '16px', textAlign: 'center' }}>
            {errorMsg}
          </div>
        )}

        {infoMsg && (
          <div style={{ background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '12px', borderRadius: '8px', fontSize: '0.85rem', color: '#08776b', marginBottom: '16px', textAlign: 'center' }}>
            {infoMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="card glass" style={{ padding: '24px', gap: '20px' }}>
          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px' }}>
              Venue / Counter Name *
            </label>
            <input
              type="text"
              placeholder="e.g. Sarvodaya Clinic - Counter 1"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ width: '100%', padding: '12px 14px', background: '#f4f7f6', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', outline: 'none' }}
              required
            />
          </div>

          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px' }}>
              Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              style={{ width: '100%', padding: '12px 14px', background: '#fff', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', outline: 'none' }}
            >
              <option value="Healthcare">Healthcare / Clinic</option>
              <option value="Laboratory">Diagnostic Laboratory</option>
              <option value="Pharmacy">Pharmacy Counter</option>
              <option value="Education">Campus / College Desk</option>
              <option value="Public Service">Government / Public Counter</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px' }}>
              Physical Address *
            </label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                placeholder="e.g. Main Road, Basavanagudi, Bengaluru"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                style={{ flex: 1, padding: '12px 14px', background: '#f4f7f6', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', outline: 'none' }}
                required
              />
              <button
                type="button"
                onClick={() => geocodeAddress(address)}
                className="btn btn-secondary"
                style={{ width: 'auto', padding: '10px 14px', fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                disabled={geocoding || !address.trim()}
              >
                {geocoding ? 'Finding...' : <><Search size={14} /> Find Lat/Lng</>}
              </button>
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px dashed var(--border-color)', padding: '16px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <MapPin size={16} color="#08776b" /> GPS Coordinates
              </span>
              <button
                type="button"
                onClick={handleGetCurrentLocation}
                className="btn btn-secondary"
                style={{ width: 'auto', padding: '6px 12px', fontSize: '0.75rem', border: '1px solid rgba(8,119,107,0.4)', color: '#176962' }}
                disabled={loadingGps}
              >
                {loadingGps ? 'Detecting GPS...' : <><Navigation size={14} /> Use My Location</>}
              </button>
            </div>

            <div style={{ display: 'flex', gap: '12px' }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '0.75rem', color: '#516672', display: 'block', marginBottom: '4px' }}>Latitude</label>
                <input
                  type="number"
                  step="any"
                  placeholder="e.g. 14.5492"
                  value={lat}
                  onChange={(e) => setLat(e.target.value === '' ? '' : Number(e.target.value))}
                  style={{ width: '100%', padding: '10px', background: '#fff', border: '1px solid var(--border-color)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '0.75rem', color: '#516672', display: 'block', marginBottom: '4px' }}>Longitude</label>
                <input
                  type="number"
                  step="any"
                  placeholder="e.g. 75.1481"
                  value={lng}
                  onChange={(e) => setLng(e.target.value === '' ? '' : Number(e.target.value))}
                  style={{ width: '100%', padding: '10px', background: '#fff', border: '1px solid var(--border-color)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                />
              </div>
            </div>

            <p style={{ fontSize: '0.75rem', color: '#516672', margin: 0 }}>
              Click anywhere on the map or drag the pin to set the exact clinic entrance & geofence circle:
            </p>
            <VenuePickerMap
              lat={lat}
              lng={lng}
              radius={Number(radius)}
              onSelect={(pickedLat, pickedLng) => {
                setLat(pickedLat);
                setLng(pickedLng);
                setErrorMsg('');
                setInfoMsg(`📍 Pin set on map: (${pickedLat}, ${pickedLng})`);
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: '12px' }}>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px' }}>
                Geofence Radius (m)
              </label>
              <select
                value={radius}
                onChange={(e) => setRadius(Number(e.target.value))}
                style={{ width: '100%', padding: '12px 10px', background: '#fff', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.85rem' }}
              >
                <option value={50}>50m (Strict Room)</option>
                <option value={150}>150m (Standard Clinic)</option>
                <option value={300}>300m (Hospital Building)</option>
                <option value={500}>500m (Campus Wide)</option>
              </select>
            </div>

            <div style={{ flex: 1 }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #516672)', display: 'block', marginBottom: '6px' }}>
                Avg Service Mins/pt
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={avgServiceMins}
                onChange={(e) => setAvgServiceMins(Number(e.target.value))}
                style={{ width: '100%', padding: '12px 10px', background: '#fff', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                required
              />
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ padding: '14px', fontSize: '1rem', marginTop: '8px', background: 'linear-gradient(135deg, #08776b 0%, #059669 100%)' }}
            disabled={submitting}
          >
            {submitting ? 'Saving Venue...' : 'Save Venue & Generate QR Poster 🚀'}
          </button>
        </form>
      </div>
    </>
  );
}
