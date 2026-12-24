import { Appointment, Client, ServiceItem, UserSettings } from '../types';
import { DEFAULT_DAYS_OFF } from '../utils/flexibleBooking';

export function getLocalIsoDate(offsetDays = 0, baseDate = new Date()): string {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const DEFAULT_WA_AVATAR_API_URL = 'https://ekonails-app.onrender.com';
export const DEFAULT_WA_AVATAR_API_KEY = 'Basibasi';

function readEnvString(
  key: 'VITE_WA_AVATAR_API_URL' | 'VITE_WA_AVATAR_API_KEY',
  fallback: string
): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const raw = env?.[key];
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return trimmed || fallback;
  } catch {
    return fallback;
  }
}

export function createDefaultSettings(ownerId = 'local-user'): UserSettings {
  return {
    ownerId,
    theme: 'light',
    transportMode: 'car',
    activeCarId: 'car-prius-2008',
    cars: [
      {
        id: 'car-prius-2008',
        name: 'Toyota Prius (2008)',
        consumptionPer100Km: 5.5,
        fuelPricePerLiter: 3.2,
      },
    ],
    taxiAvgFare: 12,
    transitFare: 1,
    parkingRatePerHour: 1,
    setupBufferMinutes: 10,
    googleCalendarSync: false,
    autoReminders: true,
    recurringMinDays: 20,
    recurringMaxDays: 25,
    workStartTime: '09:00',
    workEndTime: '21:00',
    backupFrequency: '1m',
    lastBackupAt: '',
    gpsTrackingEnabled: false,
    waAvatarApiUrl: readEnvString('VITE_WA_AVATAR_API_URL', DEFAULT_WA_AVATAR_API_URL),
    waAvatarApiKey: readEnvString('VITE_WA_AVATAR_API_KEY', DEFAULT_WA_AVATAR_API_KEY),
    emailNotificationsEnabled: true,
    adminNotificationEmails: [],
    daysOff: [...DEFAULT_DAYS_OFF],
  };
}

export function createDefaultServices(ownerId = 'local-user'): ServiceItem[] {
  return [
    {
      id: 'srv-gel-removal',
      ownerId,
      name: 'გელ-ლაქი + მოხსნა',
      durationMinutes: 60,
      bufferMinutes: 15,
      price: 55,
      sortOrder: 0,
    },
    {
      id: 'srv-pedicure-full',
      ownerId,
      name: 'პედიკური (სრული + გელ-ლაქი)',
      durationMinutes: 75,
      bufferMinutes: 15,
      price: 75,
      sortOrder: 1,
    },
    {
      id: 'srv-classic-manicure',
      ownerId,
      name: 'კლასიკური მანიკური',
      durationMinutes: 45,
      bufferMinutes: 10,
      price: 35,
      sortOrder: 2,
    },
    {
      id: 'srv-extensions',
      ownerId,
      name: 'ფრჩხილების დაგრძელება',
      durationMinutes: 110,
      bufferMinutes: 20,
      price: 95,
      sortOrder: 3,
    },
    {
      id: 'srv-correction',
      ownerId,
      name: 'კორექცია + გამაგრება',
      durationMinutes: 90,
      bufferMinutes: 15,
      price: 70,
      sortOrder: 4,
    },
    {
      id: 'srv-design',
      ownerId,
      name: 'ფრენჩი / დიზაინი',
      durationMinutes: 20,
      bufferMinutes: 5,
      price: 15,
      sortOrder: 5,
    },
  ];
}

interface RealClientSeed {
  id: string;
  name: string;
  district: string;
  street: string;
  nailNotes: string;
  lat: number;
  lng: number;
}

const TBILISI_CENTER = { lat: 41.7151, lng: 44.8271 };

const REAL_CLIENTS_SEED: readonly RealClientSeed[] = [
  { id: 'cli-tamo-vikasi', name: 'თამო (ვიკასი)', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-vika', name: 'ვიკა', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-lika', name: 'ლიკა', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-sali-qavtaradze', name: 'სალი (ქავთარაძე)', district: 'საბურთალო', street: 'ქავთარაძე', nailNotes: '', lat: 41.7219, lng: 44.7368 },
  { id: 'cli-qeti-dolidze', name: 'ქეთი (დოლიძე)', district: 'საბურთალო', street: 'დოლიძე', nailNotes: '', lat: 41.7176, lng: 44.7782 },
  { id: 'cli-qeti-mukhiani', name: 'ქეთი (მუხიანი)', district: 'მუხიანი', street: '', nailNotes: '', lat: 41.7897, lng: 44.8429 },
  { id: 'cli-kato-kl', name: 'კატო კლ.', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-ani-zur', name: 'ანი ზურ.', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-tako-mukhiani', name: 'თაკო (მუხიანი)', district: 'მუხიანი', street: '', nailNotes: '', lat: 41.7897, lng: 44.8429 },
  { id: 'cli-salo-nakhalovka', name: 'სალო (ნახალოვკა)', district: 'ნახალოვკა', street: '', nailNotes: '', lat: 41.7461, lng: 44.8025 },
  { id: 'cli-nana-infeqciuri', name: 'ნანა (ინფექციური)', district: 'საბურთალო', street: 'ინფექციური', nailNotes: '', lat: 41.7266, lng: 44.7582 },
  { id: 'cli-nino-jan', name: 'ნინო ჯან.', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-nia', name: 'ნია', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-dika', name: 'დიკა', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-marinka', name: 'მარინკა', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-nini-tsiklauri', name: 'ნინი წიკლაური', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-mata', name: 'მატა', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-mari-dighomi', name: 'მარი (დიღომი)', district: 'დიღომი', street: '', nailNotes: '', lat: 41.7662, lng: 44.7745 },
  { id: 'cli-maka', name: 'მაკა', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
  { id: 'cli-tamo-lotkini', name: 'თამო (ლოტკინი)', district: 'ლოტკინი', street: '', nailNotes: '', lat: 41.7374, lng: 44.8195 },
  { id: 'cli-lika-da-lile', name: 'ლიკა და ლილე', district: '', street: '', nailNotes: 'ერთობლივი ვიზიტი', ...TBILISI_CENTER },
  { id: 'cli-gogadze', name: 'გოგაძე', district: '', street: '', nailNotes: '', ...TBILISI_CENTER },
];

interface RealVisitSeed {
  date: string;
  clientId: string;
  time: string; // 'HH:MM' or ''
}

const REAL_VISITS_SEED: readonly RealVisitSeed[] = [
  // Completed (< 2026-12-21) — 17 visits
  { date: '2026-12-01', clientId: 'cli-tamo-vikasi', time: '14:00' },
  { date: '2026-12-01', clientId: 'cli-vika', time: '' },
  { date: '2026-12-02', clientId: 'cli-lika', time: '' },
  { date: '2026-12-02', clientId: 'cli-sali-qavtaradze', time: '' },
  { date: '2026-12-10', clientId: 'cli-qeti-dolidze', time: '' },
  { date: '2026-12-10', clientId: 'cli-sali-qavtaradze', time: '' },
  { date: '2026-12-13', clientId: 'cli-qeti-dolidze', time: '14:00' },
  { date: '2026-12-13', clientId: 'cli-qeti-mukhiani', time: '' },
  { date: '2026-12-14', clientId: 'cli-kato-kl', time: '' },
  { date: '2026-12-14', clientId: 'cli-ani-zur', time: '19:00' },
  { date: '2026-12-15', clientId: 'cli-vika', time: '16:00' },
  { date: '2026-12-16', clientId: 'cli-tako-mukhiani', time: '' },
  { date: '2026-12-16', clientId: 'cli-salo-nakhalovka', time: '16:00' },
  { date: '2026-12-16', clientId: 'cli-sali-qavtaradze', time: '' },
  { date: '2026-12-18', clientId: 'cli-nana-infeqciuri', time: '19:00' },
  { date: '2026-12-19', clientId: 'cli-nino-jan', time: '' },
  { date: '2026-12-19', clientId: 'cli-nia', time: '' },
  // Scheduled (>= 2026-12-21) — 21 visits
  { date: '2026-12-21', clientId: 'cli-dika', time: '' },
  { date: '2026-12-21', clientId: 'cli-marinka', time: '' },
  { date: '2026-12-21', clientId: 'cli-vika', time: '' },
  { date: '2026-12-22', clientId: 'cli-nini-tsiklauri', time: '' },
  { date: '2026-12-22', clientId: 'cli-salo-nakhalovka', time: '' },
  { date: '2026-12-24', clientId: 'cli-mata', time: '' },
  { date: '2026-12-25', clientId: 'cli-tamo-vikasi', time: '14:00' },
  { date: '2026-12-25', clientId: 'cli-mari-dighomi', time: '' },
  { date: '2026-12-26', clientId: 'cli-maka', time: '' },
  { date: '2026-12-26', clientId: 'cli-tamo-lotkini', time: '19:00' },
  { date: '2026-12-27', clientId: 'cli-tako-mukhiani', time: '' },
  { date: '2026-12-27', clientId: 'cli-lika-da-lile', time: '' },
  { date: '2026-12-28', clientId: 'cli-gogadze', time: '' },
  { date: '2026-12-29', clientId: 'cli-qeti-dolidze', time: '' },
  { date: '2026-12-29', clientId: 'cli-ani-zur', time: '' },
  { date: '2026-12-29', clientId: 'cli-qeti-mukhiani', time: '' },
  { date: '2026-12-30', clientId: 'cli-kato-kl', time: '' },
  { date: '2026-12-30', clientId: 'cli-vika', time: '16:00' },
  { date: '2027-01-05', clientId: 'cli-mata', time: '09:00' },
  { date: '2027-01-09', clientId: 'cli-nia', time: '' },
  { date: '2027-01-17', clientId: 'cli-vika', time: '' },
];

const SEED_COMPLETED_CUTOFF = '2026-12-21';

function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function createDefaultClients(ownerId = 'local-user'): Client[] {
  return REAL_CLIENTS_SEED.map((c) => {
    const completedDates = REAL_VISITS_SEED.filter(
      (v) => v.clientId === c.id && v.date < SEED_COMPLETED_CUTOFF
    )
      .map((v) => v.date)
      .sort();
    const hasUpcoming = REAL_VISITS_SEED.some(
      (v) => v.clientId === c.id && v.date >= SEED_COMPLETED_CUTOFF
    );

    return {
      id: c.id,
      ownerId,
      name: c.name,
      phone: '',
      city: 'თბილისი',
      district: c.district,
      street: c.street,
      apartment: '',
      accessNotes: '',
      nailNotes: c.nailNotes,
      lat: c.lat,
      lng: c.lng,
      status: hasUpcoming ? 'scheduled' : 'active',
      lastVisitDate: completedDates.length > 0 ? completedDates[completedDates.length - 1] : '',
    };
  });
}

export function createDefaultAppointments(ownerId = 'local-user'): Appointment[] {
  const clientMap = new Map(REAL_CLIENTS_SEED.map((c) => [c.id, c]));

  return REAL_VISITS_SEED.map((v, idx) => {
    const client = clientMap.get(v.clientId)!;
    const hasTime = v.time.trim().length > 0;
    const startMinutes = hasTime ? parseHHMM(v.time) : 0;
    const status = v.date < SEED_COMPLETED_CUTOFF ? 'completed' : 'scheduled';

    return {
      id: `apt-real-${String(idx + 1).padStart(2, '0')}`,
      ownerId,
      clientId: client.id,
      clientName: client.name,
      clientPhone: '',
      city: 'თბილისი',
      district: client.district,
      street: client.street,
      apartment: '',
      accessNotes: '',
      lat: client.lat,
      lng: client.lng,
      date: v.date,
      time: hasTime ? v.time : '',
      timeUnknown: !hasTime,
      startMinutes,
      serviceIds: [],
      serviceNames: [],
      serviceUnknown: true,
      priceUnknown: true,
      baseDurationMinutes: 0,
      bufferMinutes: 0,
      useBuffer: false,
      totalDurationMinutes: 0,
      paidParking: false,
      parkingCost: 0,
      price: 0,
      travelKm: 0,
      travelMinutes: 0,
      travelCost: 0,
      travelSource: 'offline',
      transportMode: 'car',
      calendarEventId: '',
      notes: client.nailNotes || '',
      status,
    };
  });
}
