import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Crosshair,
  Loader2,
  Map as MapIcon,
  MapPin,
  Minus,
  Navigation,
  Plus,
  X,
} from 'lucide-react';
import {
  GEORGIA_CITIES,
  GEORGIA_DISTRICTS,
  TBILISI_CENTER,
} from '../data/georgiaLocations';
import {
  PlaceSuggestion,
  extractCityDistrictFromSuggestion,
  fetchPlaceAutocomplete,
  resolvePlaceAddressComponents,
  reverseGeocodeCoords,
} from '../services/routing';
import {
  formatCompactPlusCodeForCoords,
  parsePlusCodeFromText,
  resolveGeorgiaCityFromText,
} from '../utils/plusCode';
import { filterCities, filterDistricts, filterStreets, resolveLocationCoords } from '../utils/scheduling';
import { LocationAutocompleteInput } from './CommonUI';

export interface SmartAddressValue {
  address: string;
  city: string;
  district: string;
  lat?: number;
  lng?: number;
}

export interface SmartAddressPickerProps {
  address: string;
  city: string;
  district: string;
  onChange: (next: SmartAddressValue) => void;
  variant?: 'admin' | 'public';
  compact?: boolean;
  disabled?: boolean;
  required?: boolean;
  addressLabel?: string;
  addressPlaceholder?: string;
  cityLabel?: string;
  districtLabel?: string;
  showCityDistrict?: boolean;
  extraLocalSuggestions?: PlaceSuggestion[];
}

const TILE_SIZE = 256;

const QUICK_MAP_CHIPS: Array<{ label: string; city: string; district: string; lat: number; lng: number }> = [
  { label: 'ვაკე', city: 'თბილისი', district: 'ვაკე', lat: 41.7099, lng: 44.7568 },
  { label: 'საბურთალო', city: 'თბილისი', district: 'საბურთალო', lat: 41.7275, lng: 44.7564 },
  { label: 'ვერა', city: 'თბილისი', district: 'ვერა', lat: 41.7064, lng: 44.7848 },
  { label: 'დიდუბე', city: 'თბილისი', district: 'დიდუბე', lat: 41.7463, lng: 44.7824 },
  { label: 'გლდანი', city: 'თბილისი', district: 'გლდანი', lat: 41.7972, lng: 44.8152 },
  { label: 'ისანი', city: 'თბილისი', district: 'ისანი', lat: 41.6865, lng: 44.8414 },
  { label: 'დიდი დიღომი', city: 'თბილისი', district: 'დიდი დიღომი', lat: 41.7924, lng: 44.7495 },
  { label: 'რუსთავი', city: 'რუსთავი', district: 'ახალი რუსთავი', lat: 41.5535, lng: 44.9912 },
  { label: 'ბათუმი', city: 'ბათუმი', district: 'ძველი ბათუმი', lat: 41.6489, lng: 41.6378 },
];

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -85 &&
    lat <= 85 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Extracts latitude/longitude from raw coordinate text (`41.7151, 44.8271`)
 * or Google Maps / Apple Maps / OSM share links (`@lat,lng`, `!3dlat!4dlng`, `q=lat,lng`, `ll=lat,lng`).
 */
export function extractCoordsFromText(raw: string): { lat: number; lng: number } | null {
  const text = (raw || '').trim();
  if (!text) return null;

  // 1. Google Maps precise pin markers: !3d41.7151!4d44.8271
  const bangMatch = text.match(/!3d(-?\d{1,2}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/);
  if (bangMatch) {
    const lat = Number(bangMatch[1]);
    const lng = Number(bangMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 2. Google Maps @lat,lng
  const atMatch = text.match(/@(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 3. Query params: q=lat,lng / query=lat,lng / ll=lat,lng / destination=lat,lng
  const paramMatch = text.match(
    /(?:[?&](?:q|query|ll|destination|center)=)[^&]*?(-?\d{1,2}\.\d{3,})(?:,|%2C)\s*(-?\d{1,3}\.\d{3,})/i
  );
  if (paramMatch) {
    const lat = Number(paramMatch[1]);
    const lng = Number(paramMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 4. Plain coordinate pair: "41.7151, 44.8271" or "41.7151 44.8271"
  const plainMatch = text.match(/^\s*(-?\d{1,2}\.\d{3,})[\s,;]+(-?\d{1,3}\.\d{3,})\s*$/);
  if (plainMatch) {
    const lat = Number(plainMatch[1]);
    const lng = Number(plainMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 5. Offline Google Plus Code (full or short + city, e.g. "8HH6PRJH+WC2", "PRJH+WC2 თბილისი")
  const plusCode = parsePlusCodeFromText(text);
  if (plusCode && isValidLatLng(plusCode.lat, plusCode.lng)) {
    return { lat: plusCode.lat, lng: plusCode.lng };
  }

  return null;
}

function latLngToWorldPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldPxToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Math.max(-85.0511, Math.min(85.0511, lat)),
    lng: ((lng + 540) % 360) - 180,
  };
}

interface MapPinModalProps {
  open: boolean;
  initialLat: number;
  initialLng: number;
  variant: 'admin' | 'public';
  onClose: () => void;
  onConfirm: (result: SmartAddressValue) => void;
}

const MapPinModal: React.FC<MapPinModalProps> = ({
  open,
  initialLat,
  initialLng,
  variant,
  onClose,
  onConfirm,
}) => {
  const [center, setCenter] = useState<{ lat: number; lng: number }>({
    lat: initialLat,
    lng: initialLng,
  });
  const [zoom, setZoom] = useState<number>(15);
  const [resolving, setResolving] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [coordInput, setCoordInput] = useState('');
  const [preview, setPreview] = useState<{
    address: string;
    city: string;
    district: string;
  }>({ address: '', city: '', district: '' });

  const mapBoxRef = useRef<HTMLDivElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 520, h: 320 });
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startWorldX: number;
    startWorldY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setCenter({ lat: initialLat, lng: initialLng });
    setZoom(15);
    setGeoError(null);
    setCoordInput('');
  }, [open, initialLat, initialLng]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const el = mapBoxRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBoxSize({ w: rect.width, h: rect.height });
      }
    };
    updateSize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
    ro?.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [open]);

  // Debounced reverse geocode whenever pin moves
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setResolving(true);
    const timer = window.setTimeout(() => {
      void reverseGeocodeCoords(center.lat, center.lng)
        .then((res) => {
          if (cancelled) return;
          setPreview({
            address: res.address || `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`,
            city: res.city || 'თბილისი',
            district: res.district || '',
          });
        })
        .catch(() => {
          if (cancelled) return;
          setPreview({
            address: `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`,
            city: 'თბილისი',
            district: '',
          });
        })
        .finally(() => {
          if (!cancelled) setResolving(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, center.lat, center.lng]);

  const tiles = useMemo(() => {
    const worldCenter = latLngToWorldPx(center.lat, center.lng, zoom);
    const maxTile = Math.pow(2, zoom);
    const leftPx = worldCenter.x - boxSize.w / 2;
    const topPx = worldCenter.y - boxSize.h / 2;
    const minTileX = Math.floor(leftPx / TILE_SIZE) - 1;
    const maxTileX = Math.floor((leftPx + boxSize.w) / TILE_SIZE) + 1;
    const minTileY = Math.floor(topPx / TILE_SIZE) - 1;
    const maxTileY = Math.floor((topPx + boxSize.h) / TILE_SIZE) + 1;

    const list: Array<{ key: string; url: string; left: number; top: number }> = [];
    for (let ty = minTileY; ty <= maxTileY; ty += 1) {
      if (ty < 0 || ty >= maxTile) continue;
      for (let tx = minTileX; tx <= maxTileX; tx += 1) {
        const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
        const left = tx * TILE_SIZE - leftPx;
        const top = ty * TILE_SIZE - topPx;
        list.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`,
          left,
          top,
        });
      }
    }
    return list;
  }, [center.lat, center.lng, zoom, boxSize.w, boxSize.h]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const worldCenter = latLngToWorldPx(center.lat, center.lng, zoom);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startWorldX: worldCenter.x,
      startWorldY: worldCenter.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    const next = worldPxToLatLng(drag.startWorldX - dx, drag.startWorldY - dy, zoom);
    setCenter(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore release errors
    }

    // If it was a tap/click without drag, move pin directly to the clicked point
    if (!drag.moved && mapBoxRef.current) {
      const rect = mapBoxRef.current.getBoundingClientRect();
      const offsetX = e.clientX - rect.left - rect.width / 2;
      const offsetY = e.clientY - rect.top - rect.height / 2;
      const worldCenter = latLngToWorldPx(center.lat, center.lng, zoom);
      const tapped = worldPxToLatLng(worldCenter.x + offsetX, worldCenter.y + offsetY, zoom);
      setCenter(tapped);
    }
  };

  const handleLocateMe = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError('თქვენს მოწყობილობაზე GPS ლოკაცია მიუწვდომელია.');
      return;
    }
    setGeoBusy(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoBusy(false);
        setCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setZoom(16);
      },
      () => {
        setGeoBusy(false);
        setGeoError('ლოკაციაზე წვდომა ვერ მოხერხდა — გადაადგილეთ რუკა ხელით.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const [copiedPlusCode, setCopiedPlusCode] = useState(false);

  const handleApplyCoordPaste = () => {
    const parsed = extractCoordsFromText(coordInput);
    if (!parsed) {
      setGeoError(
        'კოორდინატები ან Plus Code ვერ ამოიცნო. მაგ.: 41.7151, 44.8271, PRJH+WC2 თბილისი ან Google Maps ბმული.'
      );
      return;
    }
    setGeoError(null);
    setCenter(parsed);
    setZoom(16);
    setCoordInput('');
  };

  const centerPlusCode = useMemo(
    () => formatCompactPlusCodeForCoords(center.lat, center.lng, preview.city),
    [center.lat, center.lng, preview.city]
  );

  const handleCopyModalPlusCode = () => {
    if (!centerPlusCode || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard
      .writeText(centerPlusCode.label)
      .then(() => {
        setCopiedPlusCode(true);
        window.setTimeout(() => setCopiedPlusCode(false), 1600);
      })
      .catch(() => {
        // Ignore clipboard permission errors
      });
  };

  if (!open || typeof document === 'undefined') return null;

  const isPublic = variant === 'public';

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="რუკიდან მისამართის არჩევა"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden rounded-3xl border shadow-2xl ${
          isPublic
            ? 'bg-white dark:bg-[#1B1614] border-[#E8D5DB] dark:border-[#3D332E] text-[#1E1B1E] dark:text-[#F5EFEA]'
            : 'bg-surface-card border-outline text-on-surface'
        }`}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between gap-2 px-4 py-3.5 border-b ${
            isPublic
              ? 'border-[#EFE5E1] dark:border-[#322A26] bg-[#FAF6F4] dark:bg-[#231B18]'
              : 'border-outline bg-surface-variant/60'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                isPublic
                  ? 'bg-[#9E2A4A] text-white'
                  : 'bg-primary-deep text-on-primary-deep'
              }`}
            >
              <MapPin className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">🗺️ რუკიდან მისამართის არჩევა</h3>
              <p
                className={`text-[11px] truncate ${
                  isPublic ? 'text-[#6E5660] dark:text-[#C2B3AA]' : 'text-on-surface-variant'
                }`}
              >
                შეეხეთ ან გადაადგილეთ რუკა — წერტილი ავტომატურად განსაზღვრავს მისამართს
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="დახურვა"
            className="p-2 rounded-xl hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* Coordinate / Plus Code / Google Maps link paste bar */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={coordInput}
              onChange={(e) => {
                const v = e.target.value;
                setCoordInput(v);
                const auto = extractCoordsFromText(v);
                if (auto) {
                  setGeoError(null);
                  setCenter(auto);
                  setZoom(16);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyCoordPaste();
                }
              }}
              placeholder="კოორდინატები, Plus Code (PRJH+WC2) ან Maps ბმული..."
              className={`flex-1 min-w-0 h-10 px-3 rounded-xl border text-xs outline-none ${
                isPublic
                  ? 'border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] text-[#1E1B1E] dark:text-[#F5EFEA] focus:border-[#9E2A4A]'
                  : 'border-outline bg-surface-variant text-on-surface focus:ring-2 focus:ring-primary/40'
              }`}
            />
            <button
              type="button"
              onClick={handleApplyCoordPaste}
              className={`h-10 px-3 rounded-xl text-xs font-bold shrink-0 cursor-pointer ${
                isPublic
                  ? 'bg-[#F8EAEF] dark:bg-[#3A202B] text-[#6B1D3A] dark:text-[#F4B6C9]'
                  : 'bg-primary-container text-on-primary-container'
              }`}
            >
              პოვნა
            </button>
          </div>

          {/* Quick district chips */}
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {QUICK_MAP_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  setCenter({ lat: chip.lat, lng: chip.lng });
                  setZoom(15);
                }}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                  isPublic
                    ? 'border-[#E8D5DB] dark:border-[#4A2E38] bg-[#FCF7F8] dark:bg-[#251F1C] text-[#5C3A45] dark:text-[#E5C9D1] hover:border-[#9E2A4A]'
                    : 'border-outline bg-surface-variant text-on-surface hover:border-primary'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Interactive OSM Tile Map */}
          <div
            ref={mapBoxRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative w-full h-[270px] sm:h-[310px] rounded-2xl overflow-hidden border border-black/15 dark:border-white/15 bg-[#E6E2D8] dark:bg-[#24201E] select-none touch-none cursor-grab active:cursor-grabbing"
          >
            {tiles.map((t) => (
              <img
                key={t.key}
                src={t.url}
                alt=""
                draggable={false}
                style={{
                  position: 'absolute',
                  left: `${t.left}px`,
                  top: `${t.top}px`,
                  width: `${TILE_SIZE}px`,
                  height: `${TILE_SIZE}px`,
                  maxWidth: 'none',
                }}
                className="pointer-events-none select-none"
              />
            ))}

            {/* Center Pin */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="-translate-y-4 flex flex-col items-center drop-shadow-lg">
                <div className="w-9 h-9 rounded-full bg-[#9E2A4A] text-white border-2 border-white flex items-center justify-center shadow-lg">
                  <MapPin className="w-5 h-5" />
                </div>
                <div className="w-2.5 h-2.5 rounded-full bg-[#9E2A4A]/40 -mt-0.5 ring-2 ring-white" />
              </div>
            </div>

            {/* Map Controls: Zoom + GPS */}
            <div
              className="absolute right-2.5 top-2.5 flex flex-col gap-1.5 z-10"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(18, z + 1))}
                aria-label="გადიდება"
                className="w-9 h-9 rounded-xl bg-white/95 dark:bg-[#1B1614]/95 text-[#1E1B1E] dark:text-[#F5EFEA] border border-black/15 shadow-md flex items-center justify-center cursor-pointer hover:bg-white"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(7, z - 1))}
                aria-label="დაპატარავება"
                className="w-9 h-9 rounded-xl bg-white/95 dark:bg-[#1B1614]/95 text-[#1E1B1E] dark:text-[#F5EFEA] border border-black/15 shadow-md flex items-center justify-center cursor-pointer hover:bg-white"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleLocateMe}
                disabled={geoBusy}
                title="ჩემი მდებარეობა"
                aria-label="ჩემი მდებარეობა"
                className="w-9 h-9 rounded-xl bg-[#9E2A4A] text-white border border-white/25 shadow-md flex items-center justify-center cursor-pointer hover:bg-[#84203C] disabled:opacity-60"
              >
                {geoBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Crosshair className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Coords readout pill positioned top-left so it never overlaps © OpenStreetMap on 360px screens */}
            <div className="pointer-events-none absolute left-2 top-2 max-w-[calc(100%-60px)] truncate rounded-lg bg-black/75 px-2.5 py-1 text-[10px] font-mono text-white shadow-xs">
              {center.lat.toFixed(5)}, {center.lng.toFixed(5)}
            </div>
            <div className="pointer-events-none absolute right-2 bottom-2 rounded-md bg-white/85 dark:bg-black/65 px-1.5 py-0.5 text-[9px] text-slate-700 dark:text-slate-200">
              © OpenStreetMap
            </div>
          </div>

          {geoError && (
            <p className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-200">
              {geoError}
            </p>
          )}

          {/* Resolved address preview */}
          <div
            className={`rounded-2xl border p-3 ${
              isPublic
                ? 'border-[#E8D5DB] dark:border-[#3D332E] bg-[#FAF6F4] dark:bg-[#231B18]'
                : 'border-outline bg-surface-variant/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wide opacity-75 mb-1">
              <span className="inline-flex items-center gap-1">
                <Navigation className="w-3 h-3" />
                ამოცნობილი მისამართი
              </span>
              {resolving && (
                <span className="inline-flex items-center gap-1 text-[#9E2A4A] dark:text-[#F4B6C9]">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  იძებნება...
                </span>
              )}
            </div>
            <div className="text-sm font-bold leading-snug break-words">
              {preview.address || `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`}
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs opacity-80">
              <span>
                {[preview.city, preview.district].filter(Boolean).join(', ') || 'საქართველო'}
              </span>
              {centerPlusCode && (
                <button
                  type="button"
                  onClick={handleCopyModalPlusCode}
                  title="Plus Code-ის კოპირება"
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-mono font-semibold border cursor-pointer transition-colors ${
                    isPublic
                      ? 'border-[#E8D5DB] dark:border-[#4A2E38] bg-white/80 dark:bg-[#1B1614] text-[#6B1D3A] dark:text-[#F4B6C9]'
                      : 'border-outline bg-surface-card text-on-surface'
                  }`}
                >
                  <span>{centerPlusCode.shortCode}</span>
                  {copiedPlusCode ? (
                    <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-70 shrink-0" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Footer — 360px-safe single-line buttons without fixed height overflow */}
        <div
          className={`flex items-center gap-2 px-4 py-3 border-t ${
            isPublic ? 'border-[#EFE5E1] dark:border-[#322A26]' : 'border-outline'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`min-h-[44px] h-auto px-3.5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              isPublic
                ? 'border border-[#DED5D0] dark:border-[#3D332E] text-[#574E52] dark:text-[#C2B3AA]'
                : 'bg-surface-variant text-on-surface'
            }`}
          >
            გაუქმება
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm({
                address: preview.address || `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`,
                city: preview.city || 'თბილისი',
                district: preview.district || '',
                lat: center.lat,
                lng: center.lng,
              });
              onClose();
            }}
            className={`flex-1 min-w-0 min-h-[44px] h-auto px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-sm ${
              isPublic
                ? 'bg-[#9E2A4A] hover:bg-[#84203C] text-white'
                : 'bg-primary-deep text-on-primary-deep hover:opacity-95'
            }`}
          >
            <Check className="w-4 h-4 shrink-0" />
            <span className="sm:hidden">წერტილის არჩევა</span>
            <span className="hidden sm:inline">ამ წერტილის არჩევა</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export const SmartAddressPicker: React.FC<SmartAddressPickerProps> = ({
  address,
  city,
  district,
  onChange,
  variant = 'public',
  compact = false,
  disabled = false,
  required = false,
  addressLabel = 'ქუჩა / მისამართი',
  addressPlaceholder = 'ჩაწერეთ ქუჩა და ნომერი (მაგ: წერეთლის 45)',
  cityLabel = 'ქალაქი',
  districtLabel = 'უბანი',
  showCityDistrict = true,
  extraLocalSuggestions = [],
}) => {
  const sessionTokenRef = useRef<string>(`smart-addr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  const [mapOpen, setMapOpen] = useState(false);
  const [resolvingPaste, setResolvingPaste] = useState(false);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [activeCoords, setActiveCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [copiedInlinePlusCode, setCopiedInlinePlusCode] = useState(false);
  const lastCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  const plusCodeFallbackRef = useMemo(() => {
    const matchedCity = resolveGeorgiaCityFromText(city);
    if (matchedCity) {
      return { lat: matchedCity.lat, lng: matchedCity.lng, cityName: matchedCity.name };
    }
    return { lat: TBILISI_CENTER.lat, lng: TBILISI_CENTER.lng, cityName: 'თბილისი' };
  }, [city]);

  const localStreetSuggestions = useMemo<PlaceSuggestion[]>(() => {
    const primary = filterStreets(city, district, address);
    const catalog =
      primary.length > 0 || !address.trim() ? primary : filterStreets('', '', address);
    const seen = new Set<string>();
    const combined: PlaceSuggestion[] = [];

    const parsedPlusCode = parsePlusCodeFromText(address, plusCodeFallbackRef);
    if (parsedPlusCode && isValidLatLng(parsedPlusCode.lat, parsedPlusCode.lng)) {
      seen.add(parsedPlusCode.displayLabel.toLowerCase());
      combined.push({
        id: `pluscode-${parsedPlusCode.fullCode}`,
        mainText: parsedPlusCode.displayLabel,
        secondaryText: `${parsedPlusCode.lat.toFixed(5)}, ${parsedPlusCode.lng.toFixed(5)} · Plus Code`,
        source: 'offline' as const,
        city: parsedPlusCode.cityName || plusCodeFallbackRef.cityName || 'თბილისი',
        district: '',
        lat: parsedPlusCode.lat,
        lng: parsedPlusCode.lng,
      });
    }

    for (const extra of extraLocalSuggestions) {
      const key = extra.mainText.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      combined.push(extra);
    }

    for (const s of catalog) {
      const key = s.name.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push({
        id: `local-${s.city}-${s.district}-${s.name}`,
        mainText: s.name,
        secondaryText: `${s.city}, ${s.district}`,
        source: 'offline' as const,
        city: s.city,
        district: s.district,
        lat: s.lat,
        lng: s.lng,
      });
    }

    return combined.slice(0, 14);
  }, [address, city, district, extraLocalSuggestions, plusCodeFallbackRef]);

  const citySuggestions = useMemo<PlaceSuggestion[]>(
    () =>
      filterCities(city).map((c) => ({
        id: `city-${c.name}`,
        mainText: c.name,
        secondaryText: c.region,
        source: 'offline',
        city: c.name,
        lat: c.lat,
        lng: c.lng,
      })),
    [city]
  );

  const districtSuggestions = useMemo<PlaceSuggestion[]>(
    () =>
      filterDistricts(city, district).map((d) => ({
        id: `dist-${d.city}-${d.name}`,
        mainText: d.name,
        secondaryText: d.city,
        source: 'offline',
        city: d.city,
        district: d.name,
        lat: d.lat,
        lng: d.lng,
      })),
    [city, district]
  );

  const handleCoordResolution = useCallback(
    async (
      coords: { lat: number; lng: number },
      opts?: { fallbackAddress?: string; fallbackCity?: string }
    ) => {
      setResolvingPaste(true);
      setStatusHint(null);
      try {
        const res = await reverseGeocodeCoords(coords.lat, coords.lng);
        lastCoordsRef.current = coords;
        setActiveCoords(coords);
        const resolvedCity = res.city || opts?.fallbackCity || city || 'თბილისი';
        const resolvedDistrict = res.district || district;
        const resolvedAddress =
          res.address ||
          opts?.fallbackAddress ||
          `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
        onChange({
          address: resolvedAddress,
          city: resolvedCity,
          district: resolvedDistrict,
          lat: coords.lat,
          lng: coords.lng,
        });
        setStatusHint(
          resolvedCity || resolvedDistrict
            ? `📍 ამოიცნო: ${[resolvedCity, resolvedDistrict].filter(Boolean).join(', ')}`
            : '📍 კოორდინატები ჩასმულია'
        );
      } finally {
        setResolvingPaste(false);
      }
    },
    [city, district, onChange]
  );

  const handleAddressTextChange = (nextVal: string) => {
    setStatusHint(null);
    const parsedPlusCode = parsePlusCodeFromText(nextVal, plusCodeFallbackRef);
    if (parsedPlusCode && isValidLatLng(parsedPlusCode.lat, parsedPlusCode.lng)) {
      const coords = { lat: parsedPlusCode.lat, lng: parsedPlusCode.lng };
      lastCoordsRef.current = coords;
      setActiveCoords(coords);
      onChange({
        address: nextVal,
        city: parsedPlusCode.cityName || city || 'თბილისი',
        district,
        lat: coords.lat,
        lng: coords.lng,
      });
      setStatusHint(
        `📍 Plus Code: ${parsedPlusCode.displayLabel} (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)})`
      );
      return;
    }

    const detected = extractCoordsFromText(nextVal);
    if (detected) {
      // Immediately keep text responsive while reverse geocoding fills clean Georgian street/city/district
      lastCoordsRef.current = detected;
      setActiveCoords(detected);
      onChange({
        address: nextVal,
        city,
        district,
        lat: detected.lat,
        lng: detected.lng,
      });
      void handleCoordResolution(detected);
      return;
    }
    lastCoordsRef.current = null;
    setActiveCoords(null);
    onChange({
      address: nextVal,
      city,
      district,
      lat: undefined,
      lng: undefined,
    });
  };

  const handleSelectSuggestion = async (item: PlaceSuggestion) => {
    setStatusHint(null);
    // Clear previous coordinates immediately so stale coords never survive a new address selection
    lastCoordsRef.current = null;
    setActiveCoords(null);

    if (
      item.id.startsWith('pluscode-') &&
      typeof item.lat === 'number' &&
      typeof item.lng === 'number' &&
      isValidLatLng(item.lat, item.lng)
    ) {
      const coords = { lat: item.lat, lng: item.lng };
      lastCoordsRef.current = coords;
      setActiveCoords(coords);
      onChange({
        address: item.mainText,
        city: item.city || city || 'თბილისი',
        district: '',
        lat: coords.lat,
        lng: coords.lng,
      });
      await handleCoordResolution(coords, {
        fallbackAddress: item.mainText,
        fallbackCity: item.city,
      });
      return;
    }

    const immediate = extractCityDistrictFromSuggestion(item, address);
    const hasImmediateCoords =
      typeof immediate.lat === 'number' &&
      typeof immediate.lng === 'number' &&
      isValidLatLng(immediate.lat, immediate.lng);
    if (hasImmediateCoords) {
      lastCoordsRef.current = { lat: immediate.lat!, lng: immediate.lng! };
      setActiveCoords({ lat: immediate.lat!, lng: immediate.lng! });
    }

    const nextImmediateCity = immediate.city || city || 'თბილისი';
    const prevDistValidForImmediateCity =
      Boolean(district.trim()) &&
      GEORGIA_DISTRICTS.some(
        (d) =>
          d.city.toLowerCase() === nextImmediateCity.trim().toLowerCase() &&
          d.name.toLowerCase() === district.trim().toLowerCase()
      );
    const nextImmediateDistrict =
      immediate.district || (prevDistValidForImmediateCity ? district : '');

    onChange({
      address: immediate.street,
      city: nextImmediateCity,
      district: nextImmediateDistrict,
      lat: hasImmediateCoords ? immediate.lat : undefined,
      lng: hasImmediateCoords ? immediate.lng : undefined,
    });

    if (item.source === 'live') {
      const resolved = await resolvePlaceAddressComponents(
        item,
        sessionTokenRef.current,
        address
      );
      sessionTokenRef.current = `smart-addr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const hasResolvedCoords =
        typeof resolved.lat === 'number' &&
        typeof resolved.lng === 'number' &&
        isValidLatLng(resolved.lat, resolved.lng);
      if (hasResolvedCoords) {
        lastCoordsRef.current = { lat: resolved.lat!, lng: resolved.lng! };
      } else if (hasImmediateCoords) {
        lastCoordsRef.current = { lat: immediate.lat!, lng: immediate.lng! };
      } else {
        lastCoordsRef.current = null;
      }

      const nextResolvedCity = resolved.city || immediate.city || city || 'თბილისი';
      const prevDistValidForResolvedCity =
        Boolean(district.trim()) &&
        GEORGIA_DISTRICTS.some(
          (d) =>
            d.city.toLowerCase() === nextResolvedCity.trim().toLowerCase() &&
            d.name.toLowerCase() === district.trim().toLowerCase()
        );
      const nextResolvedDistrict =
        resolved.district ||
        immediate.district ||
        (prevDistValidForResolvedCity ? district : '');

      onChange({
        address: resolved.street || immediate.street,
        city: nextResolvedCity,
        district: nextResolvedDistrict,
        lat: hasResolvedCoords ? resolved.lat : hasImmediateCoords ? immediate.lat : undefined,
        lng: hasResolvedCoords ? resolved.lng : hasImmediateCoords ? immediate.lng : undefined,
      });
      if (resolved.city || nextResolvedDistrict) {
        setStatusHint(
          `✓ ავტომატურად შეივსო: ${[resolved.city || immediate.city, nextResolvedDistrict].filter(Boolean).join(', ')}`
        );
      }
    } else if (immediate.city || nextImmediateDistrict) {
      setStatusHint(
        `✓ ${[immediate.city, nextImmediateDistrict].filter(Boolean).join(', ')}`
      );
    }
  };

  const initialMapCoords = useMemo(() => {
    if (lastCoordsRef.current) return lastCoordsRef.current;
    const fromText = extractCoordsFromText(address);
    if (fromText) return fromText;
    const resolved = resolveLocationCoords(city || 'თბილისი', district, address);
    if (resolved && isValidLatLng(resolved.lat, resolved.lng)) {
      return { lat: resolved.lat, lng: resolved.lng };
    }
    return TBILISI_CENTER;
  }, [address, city, district]);

  const isPublic = variant === 'public';

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
      {/* 1. City & District Autocomplete Inputs */}
      {showCityDistrict && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <LocationAutocompleteInput
              label={cityLabel}
              value={city}
              placeholder="მაგ: თბილისი"
              localSuggestions={citySuggestions}
              onChange={(nextCity) => {
                lastCoordsRef.current = null;
                const trimmed = nextCity.trim();
                const currentDistMatches =
                  !district.trim() ||
                  GEORGIA_DISTRICTS.some(
                    (d) =>
                      d.city.toLowerCase() === trimmed.toLowerCase() &&
                      d.name.toLowerCase() === district.trim().toLowerCase()
                  );
                onChange({
                  address,
                  city: nextCity,
                  district: currentDistMatches ? district : '',
                  lat: undefined,
                  lng: undefined,
                });
              }}
              onSelect={(item) => {
                lastCoordsRef.current = null;
                const nextCity = item.mainText;
                const currentDistMatches =
                  !district.trim() ||
                  GEORGIA_DISTRICTS.some(
                    (d) =>
                      d.city.toLowerCase() === nextCity.trim().toLowerCase() &&
                      d.name.toLowerCase() === district.trim().toLowerCase()
                  );
                onChange({
                  address,
                  city: nextCity,
                  district: currentDistMatches ? district : '',
                  lat: undefined,
                  lng: undefined,
                });
              }}
              disabled={disabled}
              variant={variant}
            />
          </div>
          <div>
            <LocationAutocompleteInput
              label={districtLabel}
              value={district}
              placeholder="მაგ: დიდუბე"
              localSuggestions={districtSuggestions}
              onChange={(nextDistrict) => {
                lastCoordsRef.current = null;
                const owner = GEORGIA_DISTRICTS.find(
                  (d) => d.name.toLowerCase() === nextDistrict.trim().toLowerCase()
                );
                onChange({
                  address,
                  city: owner?.city || city || 'თბილისი',
                  district: nextDistrict,
                  lat: undefined,
                  lng: undefined,
                });
              }}
              onSelect={(item) => {
                lastCoordsRef.current = null;
                const nextDistrict = item.mainText;
                const owner = GEORGIA_DISTRICTS.find(
                  (d) => d.name.toLowerCase() === nextDistrict.trim().toLowerCase()
                );
                onChange({
                  address,
                  city: item.city || owner?.city || city || 'თბილისი',
                  district: nextDistrict,
                  lat: undefined,
                  lng: undefined,
                });
              }}
              disabled={disabled}
              variant={variant}
            />
          </div>
        </div>
      )}

      {/* 2. Street / Address Autocomplete + Map Pin Button */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`font-semibold ${
              compact ? 'text-[11px]' : 'text-xs'
            } ${
              isPublic
                ? 'text-[#574E52] dark:text-[#C2B3AA]'
                : 'text-on-surface-variant'
            }`}
          >
            {addressLabel}
            {required ? ' *' : ''}
          </span>
          {!disabled && (
            <button
              type="button"
              onClick={() => setMapOpen(true)}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                isPublic
                  ? 'bg-[#F8EAEF] dark:bg-[#3A202B] text-[#6B1D3A] dark:text-[#F4B6C9] hover:bg-[#F1DCE4] dark:hover:bg-[#4B2938]'
                  : 'bg-primary-container text-on-primary-container hover:opacity-90'
              }`}
            >
              <MapIcon className="w-3 h-3 shrink-0" />
              <span>🗺️ რუკიდან არჩევა</span>
            </button>
          )}
        </div>

        <LocationAutocompleteInput
          label=""
          value={address}
          placeholder={addressPlaceholder}
          localSuggestions={localStreetSuggestions}
          debounceMs={280}
          remoteFetcher={(q, signal) =>
            fetchPlaceAutocomplete({
              input: q,
              city: city || 'თბილისი',
              district,
              type: 'street',
              sessionToken: sessionTokenRef.current,
              signal,
            })
          }
          onChange={handleAddressTextChange}
          onSelect={(item) => void handleSelectSuggestion(item)}
          required={required}
          disabled={disabled}
          variant={variant}
        />

        {(resolvingPaste || statusHint || activeCoords) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
            <div className="flex items-center gap-1.5 min-w-0">
              {resolvingPaste ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                  <span>მისამართის ამოცნობა კოორდინატებით...</span>
                </>
              ) : statusHint ? (
                <span className="truncate">{statusHint}</span>
              ) : null}
            </div>
            {activeCoords &&
              (() => {
                const compactPlus = formatCompactPlusCodeForCoords(
                  activeCoords.lat,
                  activeCoords.lng,
                  city
                );
                if (!compactPlus) return null;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof navigator === 'undefined' || !navigator.clipboard) return;
                      void navigator.clipboard
                        .writeText(compactPlus.label)
                        .then(() => {
                          setCopiedInlinePlusCode(true);
                          window.setTimeout(() => setCopiedInlinePlusCode(false), 1600);
                        })
                        .catch(() => {
                          // Ignore clipboard errors
                        });
                    }}
                    title="Plus Code-ის კოპირება"
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-mono font-semibold border cursor-pointer shrink-0 transition-colors ${
                      isPublic
                        ? 'border-[#E8D5DB] dark:border-[#4A2E38] bg-[#FCF7F8] dark:bg-[#251F1C] text-[#6B1D3A] dark:text-[#F4B6C9]'
                        : 'border-outline bg-surface-variant text-on-surface'
                    }`}
                  >
                    <span>{compactPlus.shortCode}</span>
                    {copiedInlinePlusCode ? (
                      <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 opacity-70 shrink-0" />
                    )}
                  </button>
                );
              })()}
          </div>
        )}
      </div>

      <MapPinModal
        open={mapOpen}
        initialLat={initialMapCoords.lat}
        initialLng={initialMapCoords.lng}
        variant={variant}
        onClose={() => setMapOpen(false)}
        onConfirm={(picked) => {
          if (typeof picked.lat === 'number' && typeof picked.lng === 'number') {
            lastCoordsRef.current = { lat: picked.lat, lng: picked.lng };
            setActiveCoords({ lat: picked.lat, lng: picked.lng });
          }
          onChange(picked);
          setStatusHint(
            `📍 რუკიდან არჩეულია: ${[picked.city, picked.district].filter(Boolean).join(', ') || 'საქართველო'}`
          );
        }}
      />
    </div>
  );
};
