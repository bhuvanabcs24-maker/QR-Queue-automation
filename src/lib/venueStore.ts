import { supabase, isSupabaseConfigured } from './supabase';
import { calculateDistance } from './geofence';

export interface Venue {
  id: string;
  name: string;
  category: string;
  address: string;
  lat: number;
  lng: number;
  geofence_radius_m: number;
  avg_service_time_minutes: number;
  current_queue_length?: number;
  total_served?: number;
  created_at?: string;
  distance_meters?: number;
  is_custom?: boolean;
}

export const INITIAL_VENUES: Venue[] = [
  {
    id: 'mock-clinic-a',
    name: 'General Medicine Clinic A',
    category: 'Clinic',
    address: 'Medical Plaza, Counter A',
    lat: 37.7749,
    lng: -122.4194,
    geofence_radius_m: 200,
    avg_service_time_minutes: 10,
    current_queue_length: 3,
  },
  {
    id: 'mock-lab-b',
    name: 'Express Lab Services',
    category: 'Laboratory',
    address: 'Diagnostic Wing, Counter 12',
    lat: 37.7752,
    lng: -122.4189,
    geofence_radius_m: 150,
    avg_service_time_minutes: 6,
    current_queue_length: 1,
  },
  {
    id: 'mock-peds-c',
    name: 'Pediatric Outpatient Clinic',
    category: 'Pediatrics',
    address: 'Children Block, Floor 2',
    lat: 37.7745,
    lng: -122.4201,
    geofence_radius_m: 150,
    avg_service_time_minutes: 12,
    current_queue_length: 5,
  },
  {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'City Health Clinic - Counter 1',
    category: 'Healthcare',
    address: '123 Main St, Central City',
    lat: 12.9716,
    lng: 77.5946,
    geofence_radius_m: 200,
    avg_service_time_minutes: 5,
    current_queue_length: 4,
  },
  {
    id: '22222222-2222-2222-2222-222222222222',
    name: 'Campus Administrative Desk',
    category: 'Education',
    address: 'Block B, University Center',
    lat: 12.972,
    lng: 77.595,
    geofence_radius_m: 150,
    avg_service_time_minutes: 4,
    current_queue_length: 2,
  },
];

const STORAGE_KEY = 'registered_venues_v1';

export function getAllVenues(): Venue[] {
  let custom: Venue[] = [];
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) custom = JSON.parse(raw);
    } catch (e) {
      console.error(e);
    }
  }

  const map = new Map<string, Venue>();
  INITIAL_VENUES.forEach((v) => map.set(v.id, v));
  custom.forEach((v) => map.set(v.id, { ...v, is_custom: true }));

  return Array.from(map.values());
}

/**
 * Dynamically resolves all venues relative to user's real-time GPS coordinates
 * using the stored venue coordinates
 */
export function getVenuesNearGps(userLat?: number, userLng?: number): Venue[] {
  const all = getAllVenues();

  if (typeof userLat !== 'number' || typeof userLng !== 'number') {
    return all;
  }

  const processed = all.map(venue => ({
    ...venue,
    distance_meters: Math.round(calculateDistance(userLat, userLng, venue.lat, venue.lng)),
  }));

  return processed.sort((a, b) => (a.distance_meters || 0) - (b.distance_meters || 0));
}

export function findVenueById(id: string, userLat?: number, userLng?: number) {
  return getVenuesNearGps(userLat, userLng).find(venue => venue.id.toLowerCase() === id.toLowerCase());
}

export function getVenueById(id: string, userLat?: number, userLng?: number): Venue {
  const found = findVenueById(id, userLat, userLng);
  if (found) return found;

  const formattedTitle = id
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (l) => l.toUpperCase());

  const fallbackLat = typeof userLat === 'number' ? userLat : 12.9716;
  const fallbackLng = typeof userLng === 'number' ? userLng : 77.5946;

  return {
    id,
    name: formattedTitle.length > 20 ? `Venue (${id.substring(0, 8)})` : formattedTitle,
    category: 'Venue Counter',
    address: 'Mapped QR Location Site',
    lat: fallbackLat,
    lng: fallbackLng,
    geofence_radius_m: 150,
    avg_service_time_minutes: 5,
    current_queue_length: 2,
  };
}

export async function registerNewVenue(venue: Omit<Venue, 'id'> & { id?: string }): Promise<Venue> {
  const newId = venue.id || (isSupabaseConfigured ? crypto.randomUUID() : `venue_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`);
  const fullVenue: Venue = {
    ...venue,
    id: newId,
    current_queue_length: 0,
    total_served: 0,
    created_at: new Date().toISOString(),
    is_custom: true,
  };

  if (isSupabaseConfigured) {
    const response = await fetch('/api/venues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: fullVenue.id,
        name: fullVenue.name,
        category: fullVenue.category,
        address: fullVenue.address,
        lat: fullVenue.lat,
        lng: fullVenue.lng,
        geofence_radius_m: fullVenue.geofence_radius_m,
        avg_service_time_minutes: fullVenue.avg_service_time_minutes,
      }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(payload?.error || 'Venue registration failed. Check your connection and server configuration.');
    }
  }

  if (typeof window !== 'undefined') {
    const existing = getAllVenues().filter((v) => v.is_custom);
    existing.push(fullVenue);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
  }

  return fullVenue;
}

export function recordUserServed(locationId: string, durationMinutes: number) {
  if (typeof window === 'undefined') return;
  const venues = getAllVenues();
  const index = venues.findIndex((v) => v.id === locationId);
  if (index !== -1) {
    const v = venues[index];
    const totalServed = (v.total_served || 0) + 1;
    const updatedAvg = Math.round(((v.avg_service_time_minutes * (totalServed - 1) + durationMinutes) / totalServed) * 10) / 10;

    v.avg_service_time_minutes = Math.max(1, updatedAvg);
    v.total_served = totalServed;
    v.current_queue_length = Math.max(0, (v.current_queue_length || 1) - 1);

    venues[index] = v;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(venues));
  }
}
