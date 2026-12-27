/**
 * Offline Google Plus Code (Open Location Code) encoder, decoder, shortener, and recovery utility.
 * Based on the official Open Location Code specification (Apache-2.0, zero external API calls).
 */
import { GEORGIA_CITIES, TBILISI_CENTER } from '../data/georgiaLocations';

const SEPARATOR = '+';
const SEPARATOR_POSITION = 8;
const PADDING_CHARACTER = '0';
const CODE_ALPHABET = '23456789CFGHJMPQRVWX';
const ENCODING_BASE = CODE_ALPHABET.length; // 20
const LATITUDE_MAX = 90;
const LONGITUDE_MAX = 180;
const MAX_DIGIT_COUNT = 15;
const PAIR_CODE_LENGTH = 10;
const PAIR_FIRST_PLACE_VALUE = Math.pow(ENCODING_BASE, PAIR_CODE_LENGTH / 2 - 1);
const PAIR_PRECISION = Math.pow(ENCODING_BASE, 3); // 8000
const PAIR_RESOLUTIONS = [20.0, 1.0, 0.05, 0.0025, 0.000125];
const GRID_CODE_LENGTH = MAX_DIGIT_COUNT - PAIR_CODE_LENGTH; // 5
const GRID_COLUMNS = 4;
const GRID_ROWS = 5;
const GRID_LAT_FIRST_PLACE_VALUE = Math.pow(GRID_ROWS, GRID_CODE_LENGTH - 1);
const GRID_LNG_FIRST_PLACE_VALUE = Math.pow(GRID_COLUMNS, GRID_CODE_LENGTH - 1);
const FINAL_LAT_PRECISION = PAIR_PRECISION * Math.pow(GRID_ROWS, MAX_DIGIT_COUNT - PAIR_CODE_LENGTH);
const FINAL_LNG_PRECISION = PAIR_PRECISION * Math.pow(GRID_COLUMNS, MAX_DIGIT_COUNT - PAIR_CODE_LENGTH);
const MIN_TRIMMABLE_CODE_LEN = 6;

export interface PlusCodeArea {
  lat: number;
  lng: number;
  latLo: number;
  lngLo: number;
  latHi: number;
  lngHi: number;
  codeLength: number;
}

export interface ParsedPlusCodeResult {
  rawCode: string;
  fullCode: string;
  shortCode: string;
  lat: number;
  lng: number;
  cityName: string;
  displayLabel: string;
}

function clipLatitude(lat: number): number {
  return Math.min(LATITUDE_MAX, Math.max(-LATITUDE_MAX, lat));
}

function normalizeLongitude(lng: number): number {
  let result = lng;
  while (result < -LONGITUDE_MAX) result += 360;
  while (result >= LONGITUDE_MAX) result -= 360;
  return result;
}

function computeLatitudePrecision(codeLength: number): number {
  if (codeLength <= PAIR_CODE_LENGTH) {
    return Math.pow(ENCODING_BASE, Math.floor(codeLength / -2 + 2));
  }
  return Math.pow(ENCODING_BASE, -3) / Math.pow(GRID_ROWS, codeLength - PAIR_CODE_LENGTH);
}

/**
 * Checks whether a string is a syntactically valid Open Location Code (full or short).
 */
export function isValidPlusCode(rawCode: string): boolean {
  if (!rawCode || typeof rawCode !== 'string') return false;
  const code = rawCode.trim().toUpperCase();
  const sepIdx = code.indexOf(SEPARATOR);

  if (sepIdx === -1) return false;
  if (sepIdx !== code.lastIndexOf(SEPARATOR)) return false;
  if (code.length === 1) return false;
  if (sepIdx > SEPARATOR_POSITION || sepIdx % 2 === 1) return false;

  // Padding characters ('0') can only appear before separator, in even-length blocks
  const padIdx = code.indexOf(PADDING_CHARACTER);
  if (padIdx !== -1) {
    if (sepIdx < SEPARATOR_POSITION) return false;
    if (padIdx === 0 || padIdx % 2 === 1) return false;
    if (code.length > sepIdx + 1) return false;
    const padSection = code.slice(padIdx, sepIdx);
    if (!/^0+$/.test(padSection)) return false;
  }

  // Must have 0 or >= 2 characters after '+'
  if (code.length - sepIdx - 1 === 1) return false;

  for (let i = 0; i < code.length; i++) {
    const ch = code.charAt(i);
    if (ch !== SEPARATOR && ch !== PADDING_CHARACTER && CODE_ALPHABET.indexOf(ch) === -1) {
      return false;
    }
  }

  return true;
}

export function isShortPlusCode(rawCode: string): boolean {
  if (!isValidPlusCode(rawCode)) return false;
  const code = rawCode.trim().toUpperCase();
  const sepIdx = code.indexOf(SEPARATOR);
  return sepIdx >= 0 && sepIdx < SEPARATOR_POSITION;
}

export function isFullPlusCode(rawCode: string): boolean {
  if (!isValidPlusCode(rawCode)) return false;
  if (isShortPlusCode(rawCode)) return false;
  const code = rawCode.trim().toUpperCase();
  const firstLatValue = CODE_ALPHABET.indexOf(code.charAt(0)) * ENCODING_BASE;
  if (firstLatValue >= LATITUDE_MAX * 2) return false;
  if (code.length > 1) {
    const firstLngValue = CODE_ALPHABET.indexOf(code.charAt(1)) * ENCODING_BASE;
    if (firstLngValue >= LONGITUDE_MAX * 2) return false;
  }
  return true;
}

/**
 * Encodes latitude & longitude into a full Open Location Code (default 11 chars ≈ 3m×3m precision).
 */
export function encodePlusCode(
  latitude: number,
  longitude: number,
  codeLength = 11
): string {
  const safeLen = Math.max(2, Math.min(MAX_DIGIT_COUNT, Math.round(codeLength)));
  const effectiveLen = safeLen < PAIR_CODE_LENGTH && safeLen % 2 === 1 ? safeLen + 1 : safeLen;

  let lat = clipLatitude(latitude);
  const lng = normalizeLongitude(longitude);
  if (lat === LATITUDE_MAX) {
    lat -= computeLatitudePrecision(effectiveLen);
  }

  let latVal = Math.floor(Math.round((lat + LATITUDE_MAX) * FINAL_LAT_PRECISION * 1e6) / 1e6);
  let lngVal = Math.floor(Math.round((lng + LONGITUDE_MAX) * FINAL_LNG_PRECISION * 1e6) / 1e6);

  let code = '';

  if (effectiveLen > PAIR_CODE_LENGTH) {
    for (let i = 0; i < MAX_DIGIT_COUNT - PAIR_CODE_LENGTH; i++) {
      const latDigit = latVal % GRID_ROWS;
      const lngDigit = lngVal % GRID_COLUMNS;
      const ndx = latDigit * GRID_COLUMNS + lngDigit;
      code = CODE_ALPHABET.charAt(ndx) + code;
      latVal = Math.floor(latVal / GRID_ROWS);
      lngVal = Math.floor(lngVal / GRID_COLUMNS);
    }
  } else {
    latVal = Math.floor(latVal / Math.pow(GRID_ROWS, GRID_CODE_LENGTH));
    lngVal = Math.floor(lngVal / Math.pow(GRID_COLUMNS, GRID_CODE_LENGTH));
  }

  for (let i = 0; i < PAIR_CODE_LENGTH / 2; i++) {
    code = CODE_ALPHABET.charAt(lngVal % ENCODING_BASE) + code;
    code = CODE_ALPHABET.charAt(latVal % ENCODING_BASE) + code;
    latVal = Math.floor(latVal / ENCODING_BASE);
    lngVal = Math.floor(lngVal / ENCODING_BASE);
  }

  code = code.slice(0, SEPARATOR_POSITION) + SEPARATOR + code.slice(SEPARATOR_POSITION);

  if (effectiveLen >= SEPARATOR_POSITION) {
    return code.slice(0, effectiveLen + 1);
  }
  return (
    code.slice(0, effectiveLen) +
    PADDING_CHARACTER.repeat(SEPARATOR_POSITION - effectiveLen) +
    SEPARATOR
  );
}

/**
 * Decodes a full Open Location Code into its center coordinates and bounding box.
 */
export function decodePlusCode(rawCode: string): PlusCodeArea | null {
  if (!isFullPlusCode(rawCode)) return null;
  const clean = rawCode.trim().toUpperCase().replace(SEPARATOR, '').replace(/0+$/, '');
  const codeLength = Math.min(clean.length, MAX_DIGIT_COUNT);

  let normalLat = -LATITUDE_MAX * PAIR_PRECISION;
  let normalLng = -LONGITUDE_MAX * PAIR_PRECISION;
  let gridLat = 0;
  let gridLng = 0;

  let digits = Math.min(codeLength, PAIR_CODE_LENGTH);
  let pv = PAIR_FIRST_PLACE_VALUE;
  for (let i = 0; i < digits; i += 2) {
    normalLat += CODE_ALPHABET.indexOf(clean.charAt(i)) * pv;
    normalLng += CODE_ALPHABET.indexOf(clean.charAt(i + 1)) * pv;
    if (i < digits - 2) {
      pv /= ENCODING_BASE;
    }
  }

  let latPrecision = pv / PAIR_PRECISION;
  let lngPrecision = pv / PAIR_PRECISION;

  if (codeLength > PAIR_CODE_LENGTH) {
    let rowPv = GRID_LAT_FIRST_PLACE_VALUE;
    let colPv = GRID_LNG_FIRST_PLACE_VALUE;
    digits = Math.min(codeLength, MAX_DIGIT_COUNT);
    for (let i = PAIR_CODE_LENGTH; i < digits; i++) {
      const digitVal = CODE_ALPHABET.indexOf(clean.charAt(i));
      const row = Math.floor(digitVal / GRID_COLUMNS);
      const col = digitVal % GRID_COLUMNS;
      gridLat += row * rowPv;
      gridLng += col * colPv;
      if (i < digits - 1) {
        rowPv /= GRID_ROWS;
        colPv /= GRID_COLUMNS;
      }
    }
    latPrecision = rowPv / FINAL_LAT_PRECISION;
    lngPrecision = colPv / FINAL_LNG_PRECISION;
  }

  const latLo = normalLat / PAIR_PRECISION + gridLat / FINAL_LAT_PRECISION;
  const lngLo = normalLng / PAIR_PRECISION + gridLng / FINAL_LNG_PRECISION;
  const latHi = Math.min(LATITUDE_MAX, latLo + latPrecision);
  const lngHi = Math.min(LONGITUDE_MAX, lngLo + lngPrecision);

  return {
    lat: (latLo + latHi) / 2,
    lng: (lngLo + lngHi) / 2,
    latLo,
    lngLo,
    latHi,
    lngHi,
    codeLength,
  };
}

/**
 * Recovers the full Open Location Code nearest to `(referenceLat, referenceLng)` from a short code.
 */
export function recoverNearestPlusCode(
  rawShortCode: string,
  referenceLat: number,
  referenceLng: number
): string | null {
  const code = (rawShortCode || '').trim().toUpperCase();
  if (isFullPlusCode(code)) return code;
  if (!isShortPlusCode(code)) return null;

  const refLat = clipLatitude(referenceLat);
  const refLng = normalizeLongitude(referenceLng);

  const paddingLength = SEPARATOR_POSITION - code.indexOf(SEPARATOR);
  const resolution = Math.pow(ENCODING_BASE, 2 - paddingLength / 2);
  const halfResolution = resolution / 2;

  const refFull = encodePlusCode(refLat, refLng, PAIR_CODE_LENGTH);
  const candidate = refFull.slice(0, paddingLength) + code;
  const area = decodePlusCode(candidate);
  if (!area) return null;

  let centerLat = area.lat;
  let centerLng = area.lng;

  if (refLat + halfResolution < centerLat && centerLat - resolution >= -LATITUDE_MAX) {
    centerLat -= resolution;
  } else if (refLat - halfResolution > centerLat && centerLat + resolution <= LATITUDE_MAX) {
    centerLat += resolution;
  }

  if (refLng + halfResolution < centerLng) {
    centerLng -= resolution;
  } else if (refLng - halfResolution > centerLng) {
    centerLng += resolution;
  }

  return encodePlusCode(centerLat, centerLng, area.codeLength);
}

/**
 * Shortens a full Plus Code relative to a reference city/point (e.g. `8HH6PRJH+WC2` → `PRJH+WC2`).
 */
export function shortenPlusCode(
  rawFullCode: string,
  referenceLat: number,
  referenceLng: number
): string {
  const code = (rawFullCode || '').trim().toUpperCase();
  if (!isFullPlusCode(code)) return code;
  if (code.includes(PADDING_CHARACTER)) return code;

  const area = decodePlusCode(code);
  if (!area || area.codeLength < MIN_TRIMMABLE_CODE_LEN) return code;

  const refLat = clipLatitude(referenceLat);
  const refLng = normalizeLongitude(referenceLng);
  const range = Math.max(Math.abs(area.lat - refLat), Math.abs(area.lng - refLng));

  for (let i = PAIR_RESOLUTIONS.length - 2; i >= 1; i--) {
    if (range < PAIR_RESOLUTIONS[i] * 0.3) {
      return code.slice((i + 1) * 2);
    }
  }
  return code;
}

// Multilingual aliases (Georgian, Russian, English) for Georgian cities
const CITY_ALIASES: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: 'თბილისი', aliases: ['თბილისი', 'თბილისში', 'tbilisi', 'тбилиси', 'тб'] },
  { canonical: 'ბათუმი', aliases: ['ბათუმი', 'ბათუმში', 'batumi', 'батуми'] },
  { canonical: 'ქუთაისი', aliases: ['ქუთაისი', 'ქუთაისში', 'kutaisi', 'кутаиси'] },
  { canonical: 'რუსთავი', aliases: ['რუსთავი', 'რუსთავში', 'rustavi', 'рустави'] },
  { canonical: 'გორი', aliases: ['გორი', 'გორში', 'gori', 'гори'] },
  { canonical: 'ზუგდიდი', aliases: ['ზუგდიდი', 'ზუგდიდში', 'zugdidi', 'зугдиди'] },
  { canonical: 'თელავი', aliases: ['თელავი', 'თელავში', 'telavi', 'телави'] },
  { canonical: 'მცხეთა', aliases: ['მცხეთა', 'მცხეთაში', 'mtskheta', 'мцхета'] },
  { canonical: 'ფოთი', aliases: ['ფოთი', 'ფოთში', 'poti', 'поти'] },
  { canonical: 'ქობულეთი', aliases: ['ქობულეთი', 'ქობულეთში', 'kobuleti', 'кобулети'] },
  { canonical: 'ბორჯომი', aliases: ['ბორჯომი', 'ბორჯომში', 'borjomi', 'боржоми'] },
  { canonical: 'ხაშური', aliases: ['ხაშური', 'ხაშურში', 'khashuri', 'хашури'] },
  { canonical: 'მარნეული', aliases: ['მარნეული', 'მარნეულში', 'marneuli', 'марнеули'] },
  { canonical: 'გარდაბანი', aliases: ['გარდაბანი', 'gardabani', 'гардабани'] },
  { canonical: 'სამტრედია', aliases: ['სამტრედია', 'samtredia', 'самтредиа'] },
  { canonical: 'ზესტაფონი', aliases: ['ზესტაფონი', 'zestaponi', 'zestafoni', 'зестафони'] },
  { canonical: 'სენაკი', aliases: ['სენაკი', 'senaki', 'сенаки'] },
  { canonical: 'ოზურგეთი', aliases: ['ოზურგეთი', 'ozurgeti', 'озургети'] },
  { canonical: 'ახალციხე', aliases: ['ახალციხე', 'akhaltsikhe', 'ахалцихе'] },
  { canonical: 'წყალტუბო', aliases: ['წყალტუბო', 'tskaltubo', 'tsqaltubo', 'цхалтубо'] },
  { canonical: 'კასპი', aliases: ['კასპი', 'kaspi', 'каспи'] },
  { canonical: 'საგარეჯო', aliases: ['საგარეჯო', 'sagarejo', 'сагареджо'] },
  { canonical: 'გურჯაანი', aliases: ['გურჯაანი', 'gurjaani', 'гурджаани'] },
  { canonical: 'სიღნაღი', aliases: ['სიღნაღი', 'sighnaghi', 'signagi', 'сигнахи'] },
  { canonical: 'ყვარელი', aliases: ['ყვარელი', 'kvareli', 'кварели'] },
  { canonical: 'ლაგოდეხი', aliases: ['ლაგოდეხი', 'lagodekhi', 'лагодехи'] },
  { canonical: 'დუშეთი', aliases: ['დუშეთი', 'dusheti', 'душети'] },
  { canonical: 'ბაკურიანი', aliases: ['ბაკურიანი', 'bakuriani', 'бакуриани'] },
  { canonical: 'გუდაური', aliases: ['გუდაური', 'gudauri', 'гудаури'] },
  { canonical: 'მესტია', aliases: ['მესტია', 'mestia', 'местиа'] },
  { canonical: 'ბოლნისი', aliases: ['ბოლნისი', 'bolnisi', 'болниси'] },
  { canonical: 'თეთრიწყარო', aliases: ['თეთრიწყარო', 'tetritskaro', 'тетрицкаро'] },
];

export function resolveGeorgiaCityFromText(
  text: string
): { name: string; lat: number; lng: number } | null {
  const normalized = (text || '').trim().toLowerCase();
  if (!normalized) return null;

  for (const entry of CITY_ALIASES) {
    for (const alias of entry.aliases) {
      if (normalized.includes(alias)) {
        const city = GEORGIA_CITIES.find((c) => c.name === entry.canonical);
        if (city) {
          return { name: city.name, lat: city.lat, lng: city.lng };
        }
      }
    }
  }

  for (const city of GEORGIA_CITIES) {
    if (normalized.includes(city.name.toLowerCase())) {
      return { name: city.name, lat: city.lat, lng: city.lng };
    }
  }

  return null;
}

function findNearestGeorgiaCity(lat: number, lng: number): { name: string; lat: number; lng: number } {
  let best = GEORGIA_CITIES[0];
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const city of GEORGIA_CITIES) {
    const dLat = city.lat - lat;
    const dLng = city.lng - lng;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = city;
    }
  }
  return { name: best.name, lat: best.lat, lng: best.lng };
}

// Candidate Plus Code token inside free-form text (full or short, e.g. "8HH6PRJH+WC2" or "PRJH+WC2")
const PLUS_CODE_TOKEN_REGEX =
  /(?:^|[\s,;(|/=?&])([23456789CFGHJMPQRVWX0]{2,8}\+[23456789CFGHJMPQRVWX]{0,5})(?=$|[\s,;)|/&#.!?])/gi;

/**
 * Extracts and offline-decodes a Google Plus Code from user input or pasted text:
 * - Full Plus Code (`8HH6PRJH+WC2` / `8HJVPRJH+WC2`) → decoded directly
 * - Short Plus Code + city (`PRJH+WC2 Тбилиси`, `PRJH+WC2 თბილისი`, `PRJH+WC2 Tbilisi`, Batumi, Kutaisi, ...)
 * - Short Plus Code alone (`PRJH+WC2`) → recovered relative to `fallbackRef` or Tbilisi center
 */
export function parsePlusCodeFromText(
  rawText: string,
  fallbackRef?: { lat: number; lng: number; cityName?: string } | null
): ParsedPlusCodeResult | null {
  const text = (rawText || '').trim();
  if (!text || !text.includes('+')) return null;

  // Reject URLs/plain text without a valid OLC token
  PLUS_CODE_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  let foundToken = '';
  while ((match = PLUS_CODE_TOKEN_REGEX.exec(text)) !== null) {
    const candidate = match[1].toUpperCase();
    if (isValidPlusCode(candidate)) {
      foundToken = candidate;
      break;
    }
  }

  if (!foundToken) return null;

  const textWithoutCode = text.replace(new RegExp(foundToken.replace('+', '\\+'), 'i'), ' ');
  const detectedCity = resolveGeorgiaCityFromText(textWithoutCode);

  let fullCode: string | null = null;
  let refLat = fallbackRef?.lat ?? TBILISI_CENTER.lat;
  let refLng = fallbackRef?.lng ?? TBILISI_CENTER.lng;
  let cityName = detectedCity?.name || fallbackRef?.cityName || 'თბილისი';

  if (isFullPlusCode(foundToken)) {
    fullCode = foundToken;
  } else if (isShortPlusCode(foundToken)) {
    if (detectedCity) {
      refLat = detectedCity.lat;
      refLng = detectedCity.lng;
      cityName = detectedCity.name;
    }
    fullCode = recoverNearestPlusCode(foundToken, refLat, refLng);
  }

  if (!fullCode) return null;
  const decoded = decodePlusCode(fullCode);
  if (!decoded) return null;

  // If full code had no explicit city in text, infer nearest Georgia city when within Georgia bounds
  if (!detectedCity && isFullPlusCode(foundToken)) {
    if (decoded.lat >= 40.5 && decoded.lat <= 44.0 && decoded.lng >= 39.5 && decoded.lng <= 47.0) {
      const nearest = findNearestGeorgiaCity(decoded.lat, decoded.lng);
      cityName = nearest.name;
      refLat = nearest.lat;
      refLng = nearest.lng;
    } else {
      cityName = '';
    }
  }

  const shortCode = isShortPlusCode(foundToken)
    ? foundToken
    : shortenPlusCode(fullCode, refLat, refLng);

  const displayLabel = cityName ? `${shortCode} · ${cityName}` : fullCode;

  return {
    rawCode: foundToken,
    fullCode,
    shortCode,
    lat: decoded.lat,
    lng: decoded.lng,
    cityName,
    displayLabel,
  };
}

/**
 * Formats a compact Plus Code (e.g. `PRJH+WC2 · თბილისი` or full code) for saved lat/lng coordinates.
 */
export function formatCompactPlusCodeForCoords(
  lat: number,
  lng: number,
  cityName?: string
): { fullCode: string; shortCode: string; label: string } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  const fullCode = encodePlusCode(lat, lng, 11);
  const cityRef =
    (cityName ? resolveGeorgiaCityFromText(cityName) : null) ||
    (lat >= 40.5 && lat <= 44.0 && lng >= 39.5 && lng <= 47.0
      ? findNearestGeorgiaCity(lat, lng)
      : null);

  if (cityRef) {
    const shortCode = shortenPlusCode(fullCode, cityRef.lat, cityRef.lng);
    return {
      fullCode,
      shortCode,
      label: `${shortCode} · ${cityRef.name}`,
    };
  }

  return {
    fullCode,
    shortCode: fullCode,
    label: fullCode,
  };
}
