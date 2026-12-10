'use client';

import { useEffect, useRef } from 'react';
import type { Venue } from '@/lib/venueStore';

interface VenueMapProps {
  venues: (Pick<Venue, 'id' | 'name' | 'address' | 'category' | 'lat' | 'lng'> & { estimate?: { avg_wait_minutes: number; current_queue_length: number } })[];
  userLat?: number;
  userLng?: number;
}

export default function VenueMap({ venues, userLat, userLng }: VenueMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);

  const lastCenter = useRef<string>();

  useEffect(() => {
    if (typeof window === 'undefined' || !mapContainerRef.current) return;
    const container = mapContainerRef.current;

    let active = true;
    let markers: import('leaflet').LayerGroup | undefined;

    // Dynamically import Leaflet to avoid SSR issues
    import('leaflet').then((L) => {
      if (!active) return;

      // Fix default Leaflet icon paths
      delete (L.Icon.Default.prototype as any)._getIconUrl;
      L.Icon.Default.mergeOptions({
        iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
        shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
      });

      const initialCenter: [number, number] = userLat != null && userLng != null ? [userLat, userLng] : [venues[0]?.lat ?? 12.9716, venues[0]?.lng ?? 77.5946];

      if (!mapInstanceRef.current) {
        const map = L.map(container, {
          center: initialCenter,
          zoom: 13,
          zoomControl: true,
        });

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        }).addTo(map);

        mapInstanceRef.current = map;
      }

      const map = mapInstanceRef.current;

      const layer = L.layerGroup().addTo(map);
      markers = layer;

      // Add user location marker if available
      if (userLat != null && userLng != null) {
        const key = `${userLat},${userLng}`;
        if (lastCenter.current !== key) map.panTo([userLat, userLng]);
        lastCenter.current = key;
        const userIcon = L.divIcon({
          className: 'user-gps-marker',
          html: `<div style="width: 16px; height: 16px; background: #6366f1; border: 3px solid #fff; border-radius: 50%; box-shadow: 0 0 12px #6366f1;"></div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        });
        L.marker([userLat, userLng], { icon: userIcon }).addTo(layer).bindPopup('<b>Your Current Location</b>');
      }

      // Add venue pin markers
      venues.forEach((v) => {
        const popup = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = v.name;
        const address = document.createElement('p');
        address.textContent = [v.category, v.address].filter(Boolean).join(' · ');
        const wait = document.createElement('p');
        wait.textContent = v.estimate ? `${v.estimate.avg_wait_minutes} min wait · ${v.estimate.current_queue_length} in line` : 'Wait estimate unavailable';
        const link = document.createElement('a');
        link.href = `/location/${encodeURIComponent(v.id)}`;
        link.textContent = 'Open clinic →';
        popup.append(title, address, wait, link);
        L.marker([v.lat, v.lng]).addTo(layer).bindPopup(popup);
      });
    });
    useEffect(() => () => {
    mapInstanceRef.current?.remove();
    mapInstanceRef.current = null;
  }, []);

  return () => { active = false; markers?.remove(); };
  }, [venues, userLat, userLng]);

  useEffect(() => () => {
    mapInstanceRef.current?.remove();
    mapInstanceRef.current = null;
  }, []);

  return (
    <div style={{ position: 'relative', width: '100%', height: '280px', borderRadius: '16px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.1)' }}>
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      <div ref={mapContainerRef} style={{ width: '100%', height: '100%', zIndex: 1 }} />
    </div>
  );
}
