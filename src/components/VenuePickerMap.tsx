'use client';

import { useEffect, useRef } from 'react';

interface VenuePickerMapProps {
  lat: number | '';
  lng: number | '';
  radius: number;
  onSelect: (lat: number, lng: number) => void;
}

export default function VenuePickerMap({ lat, lng, radius, onSelect }: VenuePickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('leaflet').Map | null>(null);
  const markerRef = useRef<import('leaflet').Marker | null>(null);
  const circleRef = useRef<import('leaflet').Circle | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const hasCoords = typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng);

  useEffect(() => {
    if (typeof window === 'undefined' || !containerRef.current) return;
    let active = true;

    import('leaflet').then((L) => {
      if (!active || !containerRef.current) return;

      delete (L.Icon.Default.prototype as unknown as { _getIconUrl?: unknown })._getIconUrl;
      L.Icon.Default.mergeOptions({
        iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
        shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
      });

      if (!mapRef.current) {
        const initial: [number, number] = hasCoords ? [lat, lng] : [12.9716, 77.5946];
        const map = L.map(containerRef.current, {
          center: initial,
          zoom: hasCoords ? 17 : 12,
          zoomControl: true,
        });

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        }).addTo(map);

        map.on('click', (e: import('leaflet').LeafletMouseEvent) => {
          onSelectRef.current(
            Number(e.latlng.lat.toFixed(6)),
            Number(e.latlng.lng.toFixed(6))
          );
        });

        mapRef.current = map;
      }

      const map = mapRef.current;
      if (hasCoords) {
        const pos: [number, number] = [lat, lng];
        if (!markerRef.current) {
          const marker = L.marker(pos, { draggable: true }).addTo(map);
          marker.on('dragend', () => {
            const p = marker.getLatLng();
            onSelectRef.current(Number(p.lat.toFixed(6)), Number(p.lng.toFixed(6)));
          });
          markerRef.current = marker;
        } else {
          markerRef.current.setLatLng(pos);
        }

        if (!circleRef.current) {
          circleRef.current = L.circle(pos, {
            radius,
            color: '#08776b',
            fillColor: '#08776b',
            fillOpacity: 0.15,
            weight: 2,
          }).addTo(map);
        } else {
          circleRef.current.setLatLng(pos);
          circleRef.current.setRadius(radius);
        }

        map.setView(pos, Math.max(map.getZoom(), 16));
      }
    });

    return () => {
      active = false;
    };
  }, [hasCoords, lat, lng, radius]);

  useEffect(() => () => {
    mapRef.current?.remove();
    mapRef.current = null;
    markerRef.current = null;
    circleRef.current = null;
  }, []);

  return (
    <div style={{ position: 'relative', width: '100%', height: '220px', borderRadius: '10px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      <div ref={containerRef} style={{ width: '100%', height: '100%', zIndex: 1 }} />
    </div>
  );
}
