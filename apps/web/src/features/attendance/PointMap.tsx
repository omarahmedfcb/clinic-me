// ATTENDANCE-DESIGN v2 §1 (the v2 preview ruling): the attendance point on an OpenStreetMap map, a draggable pin and the radius as a
// circle. Leaflet and its tiles load only when this mounts, which is only on the branch-settings tab; no API key, no account.
import { useEffect, useRef } from "react";
import type { Circle, Map as LeafletMap, Marker } from "leaflet";

interface Props { latitude: number | null; longitude: number | null; radiusM: number; onMove: (latitude: number, longitude: number) => void }

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export function PointMap({ latitude, longitude, radiusM, onMove }: Props) {
  const host = useRef<HTMLDivElement | null>(null);
  const map = useRef<{ map: LeafletMap; marker: Marker; circle: Circle } | null>(null);
  const moved = useRef(onMove);
  moved.current = onMove;
  const has = latitude !== null && longitude !== null && Number.isFinite(latitude) && Number.isFinite(longitude);
  const latest = useRef({ has, latitude, longitude, radiusM });
  latest.current = { has, latitude, longitude, radiusM };

  useEffect(() => {
    let live = true;
    void (async () => {
      const L = (await import("leaflet")).default;
      await import("leaflet/dist/leaflet.css");
      if (!live || host.current === null) return;
      const now = latest.current;
      const centre: [number, number] = now.has ? [now.latitude!, now.longitude!] : [0, 0];
      const created = L.map(host.current, { center: centre, zoom: now.has ? 17 : 2, attributionControl: true });
      L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(created);
      const icon = L.divIcon({ className: "", html: '<span style="display:block;width:22px;height:22px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--color-primary);border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)"></span>', iconSize: [22, 22], iconAnchor: [11, 22] });
      const marker = L.marker(centre, { draggable: true, icon }).addTo(created);
      const circle = L.circle(centre, { radius: now.radiusM, color: "var(--color-primary)", weight: 2, fillOpacity: 0.12 }).addTo(created);
      marker.on("dragend", () => { const at = marker.getLatLng(); circle.setLatLng(at); moved.current(Number(at.lat.toFixed(6)), Number(at.lng.toFixed(6))); });
      created.on("click", (event: { latlng: { lat: number; lng: number } }) => { marker.setLatLng(event.latlng); circle.setLatLng(event.latlng); moved.current(Number(event.latlng.lat.toFixed(6)), Number(event.latlng.lng.toFixed(6))); });
      map.current = { map: created, marker, circle };
    })();
    return () => { live = false; map.current?.map.remove(); map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (map.current === null || !has) return;
    map.current.marker.setLatLng([latitude!, longitude!]);
    map.current.circle.setLatLng([latitude!, longitude!]);
    map.current.map.setView([latitude!, longitude!], Math.max(map.current.map.getZoom(), 16));
  }, [has, latitude, longitude]);

  useEffect(() => { map.current?.circle.setRadius(radiusM); }, [radiusM]);

  return <div ref={host} className="h-72 w-full overflow-hidden rounded-xl border border-border" data-testid="point-map" />;
}
