import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  ArrowRight,
  ParkingCircle,
  CalendarArrowUp,
  UserX,
  AlertOctagon,
  Sparkles,
  MapPin,
} from 'lucide-react';
import {
  AiBookingPrefill,
  Appointment,
  CascadeShiftItem,
  Client,
  RouteEstimate,
  ServiceItem,
  UserSettings,
} from '../types';
import { ka } from '../locales/ka';
import {
  addDaysToIso,
  analyzeBidirectionalFit,
  calculateHourlyParking,
  calculateTravelCost,
  computeCascadeShifts,
  formatDurationKa,
  isGenericCityCenterCoords,
  minutesToTime,
  resolveLocationCoords,
  timeToMinutes,
} from '../utils/scheduling';
import {
  checkWorkingHoursViolation,
  findDistrictSmartSuggestions,
} from '../utils/smartScheduling';
import {
  isPriceUnknown,
  isServiceUnknown,
  isTimeUnknown,
  TBD_BADGE_LABELS,
} from '../utils/flexibleBooking';
import { getLocalIsoDate } from '../data/sampleData';
import { computeRouteWithFallback, PlaceSuggestion } from '../services/routing';
import {
  ClientAvatar,
  ClientAvatarUploader,
  NumericInput,
} from './CommonUI';
import { SmartAddressPicker } from './SmartAddressPicker';
import { TouchDatePicker, TouchTimePicker } from './TouchDateTimePickers';
import { matchGeorgianOrTranslitRank } from '../utils/georgianKeyboard';

export interface BookingResolutionPayload {
  appointment: Appointment;
  isEdit: boolean;
  newClient?: Client;
  cascadeShifts?: CascadeShiftItem[];
  moveNextToDate?: { appointmentId: string; newDate: string };
  unscheduleNextId?: string;
}

interface BookingSheetModalProps {
  isOpen: boolean;
  initialDate: string;
  initialStartMinutes?: number | null;
  editingAppointment: Appointment | null;
  prefillClient: Client | null;
  aiPrefill?: AiBookingPrefill | null;
  dockedBesideAssistant?: boolean;
  clients: Client[];
  services: ServiceItem[];
  appointments: Appointment[];
  settings: UserSettings;
  onClose: () => void;
  onConfirmSave: (payload: BookingResolutionPayload) => void;
}

export const BookingSheetModal: React.FC<BookingSheetModalProps> = ({
  isOpen,
  initialDate,
  initialStartMinutes,
  editingAppointment,
  prefillClient,
  aiPrefill = null,
  dockedBesideAssistant = false,
  clients,
  services,
  appointments,
  settings,
  onClose,
  onConfirmSave,
}) => {
  const timeInputRef = useRef<HTMLDivElement>(null);

  const [clientMode, setClientMode] = useState<'existing' | 'new'>('existing');
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientAvatar64, setClientAvatar64] = useState('');
  const [clientAvatar128, setClientAvatar128] = useState('');
  const [city, setCity] = useState('თბილისი');
  const [district, setDistrict] = useState('საბურთალო');
  const [street, setStreet] = useState('');
  const [explicitCoords, setExplicitCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [apartment, setApartment] = useState('');
  const [accessNotes, setAccessNotes] = useState('');
  const [date, setDate] = useState(initialDate);
  const [timeStr, setTimeStr] = useState('12:00');
  const [timeUnknown, setTimeUnknown] = useState(false);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [serviceUnknown, setServiceUnknown] = useState(false);
  const [autoFilledServices, setAutoFilledServices] = useState(false);
  const [useBuffer, setUseBuffer] = useState(false);
  const [paidParking, setPaidParking] = useState(settings.transportMode === 'car');
  const [notes, setNotes] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [allowOutsideHoursOverride, setAllowOutsideHoursOverride] = useState(false);
  const [pendingOffHoursPayload, setPendingOffHoursPayload] =
    useState<BookingResolutionPayload | null>(null);

  // Live Google Maps route overrides for A -> New and New -> B
  const [liveRouteFromPrev, setLiveRouteFromPrev] = useState<RouteEstimate | null>(null);
  const [liveRouteToNext, setLiveRouteToNext] = useState<RouteEstimate | null>(null);

  // Interactive Resolution Card custom shift inputs
  const [shiftHours, setShiftHours] = useState(0);
  const [shiftMins, setShiftMins] = useState(0);

  const resolveRegularServiceIds = (client: Client | undefined | null): string[] | null => {
    if (!client?.hasRegularServices || !client.regularServiceIds?.length) return null;
    const valid = client.regularServiceIds.filter((id) => services.some((s) => s.id === id));
    return valid.length > 0 ? valid : null;
  };

  const lastInitKeyRef = useRef<string | null>(null);
  const clientsLatestRef = useRef(clients);
  clientsLatestRef.current = clients;
  const servicesLatestRef = useRef(services);
  servicesLatestRef.current = services;

  // Reset form ONLY when modal opens or switches target record (never when background clients/services arrays refresh)
  useEffect(() => {
    if (!isOpen) {
      lastInitKeyRef.current = null;
      return;
    }
    const initKey = [
      editingAppointment?.id || '',
      prefillClient?.id || '',
      aiPrefill ? `${aiPrefill.clientName || ''}|${aiPrefill.district || ''}` : '',
      initialDate,
      String(initialStartMinutes ?? ''),
    ].join('::');
    if (lastInitKeyRef.current === initKey) return;
    lastInitKeyRef.current = initKey;

    const currentClients = clientsLatestRef.current;
    const currentServices = servicesLatestRef.current;

    setValidationError(null);
    setPendingOffHoursPayload(null);
    setClientAvatar64('');
    setClientAvatar128('');
    setAllowOutsideHoursOverride(Boolean(aiPrefill?.allowOutsideHours));

    const aiServiceIds =
      aiPrefill?.serviceIds && aiPrefill.serviceIds.length > 0
        ? aiPrefill.serviceIds.filter((id) => currentServices.some((s) => s.id === id))
        : [];

    if (editingAppointment) {
      const editTimeTbd = isTimeUnknown(editingAppointment);
      const editServiceTbd = isServiceUnknown(editingAppointment);
      setClientMode(editingAppointment.clientId ? 'existing' : 'new');
      setSelectedClientId(editingAppointment.clientId || '');
      setClientName(editingAppointment.clientName);
      setClientPhone(editingAppointment.clientPhone);
      setCity(editingAppointment.city || 'თბილისი');
      setDistrict(editingAppointment.district);
      setStreet(editingAppointment.street);
      const hasPreciseExistingCoords =
        typeof editingAppointment.lat === 'number' &&
        typeof editingAppointment.lng === 'number' &&
        !isGenericCityCenterCoords(editingAppointment.lat, editingAppointment.lng, editingAppointment.city);
      setExplicitCoords(
        hasPreciseExistingCoords
          ? { lat: editingAppointment.lat, lng: editingAppointment.lng }
          : null
      );
      setApartment(editingAppointment.apartment);
      setAccessNotes(editingAppointment.accessNotes);
      setDate(editingAppointment.date);
      setTimeUnknown(editTimeTbd);
      setTimeStr(editTimeTbd ? '' : minutesToTime(editingAppointment.startMinutes));
      setServiceUnknown(editServiceTbd);
      setSelectedServiceIds(editServiceTbd ? [] : editingAppointment.serviceIds);
      setAutoFilledServices(false);
      setUseBuffer(editingAppointment.useBuffer);
      setPaidParking(editingAppointment.paidParking);
      setNotes(editingAppointment.notes);
    } else if (prefillClient) {
      const aiTimeTbd = Boolean(aiPrefill?.timeUnknown);
      const aiServiceTbd = Boolean(aiPrefill?.serviceUnknown);
      setClientMode('existing');
      setSelectedClientId(prefillClient.id);
      setClientName(prefillClient.name);
      setClientPhone(prefillClient.phone);
      setCity(prefillClient.city || 'თბილისი');
      setDistrict(aiPrefill?.district || prefillClient.district);
      setStreet(prefillClient.street);
      const hasPrecisePrefill =
        typeof prefillClient.lat === 'number' &&
        typeof prefillClient.lng === 'number' &&
        !isGenericCityCenterCoords(prefillClient.lat, prefillClient.lng, prefillClient.city);
      setExplicitCoords(
        hasPrecisePrefill ? { lat: prefillClient.lat, lng: prefillClient.lng } : null
      );
      setApartment(prefillClient.apartment);
      setAccessNotes(prefillClient.accessNotes);
      setDate(initialDate);
      setTimeUnknown(aiTimeTbd);
      setTimeStr(aiTimeTbd ? '' : minutesToTime(initialStartMinutes ?? 720));
      setServiceUnknown(aiServiceTbd);
      const regIds = resolveRegularServiceIds(prefillClient);
      setSelectedServiceIds(
        aiServiceTbd
          ? []
          : aiServiceIds.length > 0
            ? aiServiceIds
            : regIds || (currentServices[0] ? [currentServices[0].id] : [])
      );
      setAutoFilledServices(!aiServiceTbd && aiServiceIds.length === 0 && Boolean(regIds));
      setUseBuffer(false);
      setPaidParking(settings.transportMode === 'car');
      setNotes('');
    } else if (
      aiPrefill &&
      (aiPrefill.clientName || aiPrefill.district || aiPrefill.timeUnknown || aiPrefill.serviceUnknown)
    ) {
      const aiTimeTbd = Boolean(aiPrefill.timeUnknown);
      const aiServiceTbd = Boolean(aiPrefill.serviceUnknown);
      setClientMode('new');
      setSelectedClientId('');
      setClientName(aiPrefill.clientName || '');
      setClientPhone('');
      setCity('თბილისი');
      setDistrict(aiPrefill.district || '');
      setStreet('');
      setExplicitCoords(null);
      setApartment('');
      setAccessNotes('');
      setDate(initialDate);
      setTimeUnknown(aiTimeTbd);
      setTimeStr(aiTimeTbd ? '' : minutesToTime(initialStartMinutes ?? 710));
      setServiceUnknown(aiServiceTbd);
      setSelectedServiceIds(
        aiServiceTbd
          ? []
          : aiServiceIds.length > 0
            ? aiServiceIds
            : currentServices[0]
              ? [currentServices[0].id]
              : []
      );
      setAutoFilledServices(false);
      setUseBuffer(false);
      setPaidParking(settings.transportMode === 'car');
      setNotes('');
    } else {
      const firstClient = currentClients[0];
      setClientMode(firstClient ? 'existing' : 'new');
      setSelectedClientId(firstClient?.id || '');
      setClientName(firstClient?.name || '');
      setClientPhone(firstClient?.phone || '');
      setCity(firstClient?.city || 'თბილისი');
      setDistrict(firstClient?.district || '');
      setStreet(firstClient?.street || '');
      const hasPreciseFirst =
        firstClient &&
        typeof firstClient.lat === 'number' &&
        typeof firstClient.lng === 'number' &&
        !isGenericCityCenterCoords(firstClient.lat, firstClient.lng, firstClient.city);
      setExplicitCoords(
        hasPreciseFirst && firstClient ? { lat: firstClient.lat, lng: firstClient.lng } : null
      );
      setApartment(firstClient?.apartment || '');
      setAccessNotes(firstClient?.accessNotes || '');
      setDate(initialDate);
      setTimeUnknown(false);
      setTimeStr(minutesToTime(initialStartMinutes ?? 710));
      const regIds = resolveRegularServiceIds(firstClient);
      setServiceUnknown(false);
      setSelectedServiceIds(
        aiServiceIds.length > 0
          ? aiServiceIds
          : regIds || (currentServices[0] ? [currentServices[0].id] : [])
      );
      setAutoFilledServices(aiServiceIds.length === 0 && Boolean(regIds));
      setUseBuffer(false);
      setPaidParking(settings.transportMode === 'car');
      setNotes('');
    }
  }, [
    isOpen,
    editingAppointment,
    prefillClient,
    aiPrefill,
    initialDate,
    initialStartMinutes,
    settings.transportMode,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleSelectExistingClient = (id: string) => {
    setSelectedClientId(id);
    const found = clients.find((c) => c.id === id);
    if (found) {
      setClientName(found.name);
      setClientPhone(found.phone);
      setCity(found.city);
      setDistrict(found.district);
      setStreet(found.street);
      const hasPreciseFound =
        typeof found.lat === 'number' &&
        typeof found.lng === 'number' &&
        !isGenericCityCenterCoords(found.lat, found.lng, found.city);
      setExplicitCoords(hasPreciseFound ? { lat: found.lat, lng: found.lng } : null);
      setApartment(found.apartment);
      setAccessNotes(found.accessNotes);
      const regIds = resolveRegularServiceIds(found);
      if (regIds) {
        setSelectedServiceIds(regIds);
        setAutoFilledServices(true);
      } else {
        setAutoFilledServices(false);
      }
    }
  };

  const toggleService = (serviceId: string) => {
    setAutoFilledServices(false);
    if (serviceUnknown) {
      setServiceUnknown(false);
      setSelectedServiceIds([serviceId]);
      return;
    }
    setSelectedServiceIds((prev) => {
      const next = prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [...prev, serviceId];
      setServiceUnknown(next.length === 0);
      return next;
    });
  };

  const handleToggleTimeUnknown = () => {
    setTimeUnknown((prev) => {
      const next = !prev;
      if (next) {
        setTimeStr('');
      } else {
        window.setTimeout(() => {
          timeInputRef.current?.focus();
        }, 0);
      }
      return next;
    });
  };

  const handleToggleServiceUnknown = () => {
    setAutoFilledServices(false);
    setServiceUnknown((prev) => {
      const next = !prev;
      if (next) {
        setSelectedServiceIds([]);
      } else if (selectedServiceIds.length === 0 && services[0]) {
        setSelectedServiceIds([services[0].id]);
      }
      return next;
    });
  };

  const effectiveTimeUnknown = timeUnknown || !timeStr.trim();

  const selectedServices = useMemo(
    () => (serviceUnknown ? [] : services.filter((s) => selectedServiceIds.includes(s.id))),
    [services, selectedServiceIds, serviceUnknown]
  );

  const effectiveServiceUnknown = serviceUnknown || selectedServices.length === 0;

  const baseDuration = useMemo(
    () => (effectiveServiceUnknown ? 0 : selectedServices.reduce((sum, s) => sum + s.durationMinutes, 0)),
    [selectedServices, effectiveServiceUnknown]
  );

  const bufferDuration = useMemo(
    () => (effectiveServiceUnknown ? 0 : selectedServices.reduce((sum, s) => sum + s.bufferMinutes, 0)),
    [selectedServices, effectiveServiceUnknown]
  );

  const totalDuration = effectiveServiceUnknown ? 0 : baseDuration + (useBuffer ? bufferDuration : 0);

  const totalPrice = useMemo(
    () => (effectiveServiceUnknown ? 0 : selectedServices.reduce((sum, s) => sum + s.price, 0)),
    [selectedServices, effectiveServiceUnknown]
  );

  const parkingCost = useMemo(
    () =>
      effectiveServiceUnknown || effectiveTimeUnknown
        ? 0
        : calculateHourlyParking(
            totalDuration,
            settings.parkingRatePerHour,
            settings.transportMode,
            paidParking
          ),
    [
      totalDuration,
      settings.parkingRatePerHour,
      settings.transportMode,
      paidParking,
      effectiveServiceUnknown,
      effectiveTimeUnknown,
    ]
  );

  const targetCoords = useMemo(
    () => explicitCoords || resolveLocationCoords(city || 'თბილისი', district, street),
    [explicitCoords, city, district, street]
  );

  const proposedStartMinutes = useMemo(
    () => (effectiveTimeUnknown ? 0 : timeToMinutes(timeStr)),
    [timeStr, effectiveTimeUnknown]
  );

  // Working hours validation (skipped when time is TBD)
  const workingHoursCheck = useMemo(() => {
    if (effectiveTimeUnknown) {
      return {
        isOutside: false,
        workStartMinutes: timeToMinutes(settings.workStartTime || '09:00'),
        workEndMinutes: timeToMinutes(settings.workEndTime || '21:00'),
        workStartLabel: settings.workStartTime || '09:00',
        workEndLabel: settings.workEndTime || '21:00',
      };
    }
    return checkWorkingHoursViolation(
      proposedStartMinutes,
      Math.max(30, totalDuration),
      settings
    );
  }, [proposedStartMinutes, totalDuration, settings, effectiveTimeUnknown]);

  // District-aware smart time suggestions (strictly within working hours)
  const todayIso = getLocalIsoDate(0);
  const tomorrowIso = getLocalIsoDate(1);
  const dayAfterIso = getLocalIsoDate(2);
  const smartSuggestions = useMemo(
    () =>
      findDistrictSmartSuggestions({
        city: city || 'თბილისი',
        district,
        targetCoords,
        totalDurationMinutes: Math.max(60, totalDuration),
        appointments,
        settings,
        baseDateIso: todayIso,
        editingAppointmentId: editingAppointment?.id || null,
        horizonDays: 10,
        maxResults: 3,
      }),
    [city, district, targetCoords, totalDuration, appointments, settings, todayIso, editingAppointment?.id]
  );

  const formatSuggestionDate = (iso: string): string => {
    if (iso === todayIso) return ka.days.today;
    if (iso === tomorrowIso) return ka.days.tomorrow;
    if (iso === dayAfterIso) return ka.days.dayAfterTomorrow;
    const [, m, d] = iso.split('-').map(Number);
    return `${d} ${ka.days.monthsShort[(m || 1) - 1] || ''}`;
  };

  // Preliminary analysis to identify Prev (A) and Next (B)
  const baseAnalysis = useMemo(
    () =>
      analyzeBidirectionalFit({
        date,
        proposedStartMinutes,
        totalDurationMinutes: totalDuration,
        targetCoords,
        dayAppointments: appointments,
        settings,
        editingAppointmentId: editingAppointment?.id || null,
      }),
    [date, proposedStartMinutes, totalDuration, targetCoords, appointments, settings, editingAppointment]
  );

  // Fetch live Routes API estimates for Prev -> New and New -> Next (debounced & deduplicated)
  useEffect(() => {
    if (!isOpen || effectiveTimeUnknown) {
      setLiveRouteFromPrev(null);
      setLiveRouteToNext(null);
      return;
    }
    let active = true;

    const timer = window.setTimeout(() => {
      if (baseAnalysis.prevAppointment) {
        void computeRouteWithFallback(
          { lat: baseAnalysis.prevAppointment.lat, lng: baseAnalysis.prevAppointment.lng },
          targetCoords,
          settings.transportMode
        ).then((est) => {
          if (active) setLiveRouteFromPrev(est);
        });
      } else {
        setLiveRouteFromPrev(null);
      }

      if (baseAnalysis.nextAppointment) {
        void computeRouteWithFallback(
          targetCoords,
          { lat: baseAnalysis.nextAppointment.lat, lng: baseAnalysis.nextAppointment.lng },
          settings.transportMode
        ).then((est) => {
          if (active) setLiveRouteToNext(est);
        });
      } else {
        setLiveRouteToNext(null);
      }
    }, 220);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    effectiveTimeUnknown,
    baseAnalysis.prevAppointment?.id,
    baseAnalysis.nextAppointment?.id,
    targetCoords.lat,
    targetCoords.lng,
    settings.transportMode,
  ]);

  // Final bidirectional fit analysis with live route overrides
  const analysis = useMemo(
    () =>
      analyzeBidirectionalFit({
        date,
        proposedStartMinutes,
        totalDurationMinutes: Math.max(30, totalDuration),
        targetCoords,
        dayAppointments: appointments,
        settings,
        editingAppointmentId: editingAppointment?.id || null,
        routeOverrideFromPrev: liveRouteFromPrev,
        routeOverrideToNext: liveRouteToNext,
      }),
    [
      date,
      proposedStartMinutes,
      totalDuration,
      targetCoords,
      appointments,
      settings,
      editingAppointment,
      liveRouteFromPrev,
      liveRouteToNext,
    ]
  );

  // Pre-fill custom shift inputs ONLY when requiredShiftBMinutes > 0
  useEffect(() => {
    if (analysis.requiredShiftBMinutes > 0) {
      setShiftHours(Math.floor(analysis.requiredShiftBMinutes / 60));
      setShiftMins(analysis.requiredShiftBMinutes % 60);
    } else {
      setShiftHours(0);
      setShiftMins(0);
    }
  }, [analysis.requiredShiftBMinutes, analysis.nextAppointment?.id]);

  const customShiftTotal = Math.max(0, shiftHours * 60 + shiftMins);

  // Real-time cascade detection for shifting Next Client (B)
  const cascadeShifts = useMemo(() => {
    if (!analysis.nextAppointment || analysis.requiredShiftBMinutes <= 0 || customShiftTotal <= 0) {
      return [];
    }
    return computeCascadeShifts(
      analysis.nextAppointment,
      customShiftTotal,
      appointments,
      settings,
      editingAppointment?.id || null
    );
  }, [
    analysis.nextAppointment,
    analysis.requiredShiftBMinutes,
    customShiftTotal,
    appointments,
    settings,
    editingAppointment,
  ]);

  const savedAddressSuggestions = useMemo<PlaceSuggestion[]>(() => {
    const q = street.trim();
    const seen = new Set<string>();
    const results: PlaceSuggestion[] = [];

    const savedCandidates: Array<{ street: string; city: string; district: string }> = [];
    for (const c of clients) {
      if (c.street?.trim()) {
        savedCandidates.push({ street: c.street.trim(), city: c.city || '', district: c.district || '' });
      }
    }
    for (const a of appointments) {
      if (a.street?.trim()) {
        savedCandidates.push({ street: a.street.trim(), city: a.city || '', district: a.district || '' });
      }
    }
    for (const cand of savedCandidates) {
      const key = cand.street.toLowerCase();
      if (seen.has(key)) continue;
      if (city.trim() && cand.city && cand.city.toLowerCase() !== city.trim().toLowerCase()) continue;
      if (q && matchGeorgianOrTranslitRank(cand.street, q) === 0) continue;
      seen.add(key);
      results.push({
        id: `saved-${key}`,
        mainText: cand.street,
        secondaryText: [cand.city, cand.district, 'შენახული'].filter(Boolean).join(', '),
        source: 'offline',
        city: cand.city,
        district: cand.district,
      });
      if (results.length >= 6) break;
    }

    return results;
  }, [city, street, clients, appointments]);

  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);

  const filteredClientsForPicker = useMemo(() => {
    const q = clientName.trim();
    if (!q) return clients.slice(0, 14);
    const ranked = clients
      .map((c) => {
        const nameRank = matchGeorgianOrTranslitRank(c.name, q);
        const extraRank = matchGeorgianOrTranslitRank(
          `${c.phone} ${c.city} ${c.district} ${c.street}`,
          q
        );
        const rank = Math.max(nameRank * 2, extraRank);
        return { client: c, rank };
      })
      .filter((item) => item.rank > 0)
      .sort((a, b) => b.rank - a.rank);
    return ranked.slice(0, 14).map((item) => item.client);
  }, [clients, clientName]);

  if (!isOpen) return null;

  const buildPayload = (extra?: Partial<BookingResolutionPayload>): BookingResolutionPayload | null => {
    if (!clientName.trim()) {
      setValidationError(ka.booking.validationNameRequired);
      return null;
    }
    if (!date.trim()) {
      setValidationError('მიუთითე ვიზიტის თარიღი');
      return null;
    }

    setValidationError(null);
    const resolvedCity = city.trim() || 'თბილისი';
    const travel = effectiveTimeUnknown
      ? { distanceKm: 0, durationMinutes: 0, source: 'offline' as const }
      : analysis.travelFromPrev || { distanceKm: 4.0, durationMinutes: 14, source: 'offline' as const };
    const travelCost = effectiveTimeUnknown
      ? 0
      : calculateTravelCost(travel.distanceKm, settings.transportMode, settings);

    let newClient: Client | undefined;
    let resolvedClientId = (selectedClientId || '').trim();

    if (!resolvedClientId && editingAppointment?.clientId?.trim()) {
      resolvedClientId = editingAppointment.clientId.trim();
    }

    if (!resolvedClientId && clientMode === 'existing') {
      const cleanPhoneDigits = clientPhone.replace(/\D/g, '').slice(-9);
      const cleanNameLower = clientName.trim().toLowerCase();
      const matchedExisting =
        (cleanPhoneDigits.length >= 9
          ? clients.find((c) => c.phone.replace(/\D/g, '').slice(-9) === cleanPhoneDigits)
          : undefined) ||
        clients.find((c) => c.name.trim().toLowerCase() === cleanNameLower && !cleanPhoneDigits);
      if (matchedExisting) {
        resolvedClientId = matchedExisting.id;
      }
    }

    if ((clientMode === 'new' && !editingAppointment) || !resolvedClientId) {
      resolvedClientId = `cli-${Date.now()}`;
      newClient = {
        id: resolvedClientId,
        ownerId: settings.ownerId,
        name: clientName.trim(),
        phone: clientPhone.trim(),
        city: resolvedCity,
        district: district.trim(),
        street: street.trim(),
        apartment: apartment.trim(),
        accessNotes: accessNotes.trim(),
        nailNotes: notes.trim(),
        lat: targetCoords.lat,
        lng: targetCoords.lng,
        status: 'scheduled',
        lastVisitDate: '',
        avatar64: clientAvatar64,
        avatar128: clientAvatar128,
      };
    }

    const keepExistingPrice =
      effectiveServiceUnknown &&
      editingAppointment &&
      !isPriceUnknown(editingAppointment) &&
      editingAppointment.price > 0;

    const finalPrice = effectiveServiceUnknown
      ? keepExistingPrice
        ? editingAppointment.price
        : 0
      : totalPrice;

    const effectivePriceUnknown =
      (effectiveServiceUnknown && !keepExistingPrice) ||
      (!effectiveServiceUnknown &&
        Boolean(editingAppointment?.priceUnknown) &&
        (!Number.isFinite(finalPrice) || finalPrice <= 0));

    const appointment: Appointment = {
      id: editingAppointment?.id || `apt-${Date.now()}`,
      ownerId: editingAppointment?.ownerId || settings.ownerId,
      clientId: resolvedClientId,
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim(),
      city: resolvedCity,
      district: district.trim(),
      street: street.trim(),
      apartment: apartment.trim(),
      accessNotes: accessNotes.trim(),
      lat: targetCoords.lat,
      lng: targetCoords.lng,
      date,
      time: effectiveTimeUnknown ? '' : timeStr,
      timeUnknown: effectiveTimeUnknown,
      startMinutes: effectiveTimeUnknown ? 0 : proposedStartMinutes,
      serviceIds: effectiveServiceUnknown ? [] : selectedServices.map((s) => s.id),
      serviceNames: effectiveServiceUnknown ? [] : selectedServices.map((s) => s.name),
      serviceUnknown: effectiveServiceUnknown,
      priceUnknown: effectivePriceUnknown,
      baseDurationMinutes: effectiveServiceUnknown ? 0 : baseDuration,
      bufferMinutes: effectiveServiceUnknown ? 0 : bufferDuration,
      useBuffer: effectiveServiceUnknown ? false : useBuffer,
      totalDurationMinutes: effectiveServiceUnknown ? 0 : totalDuration,
      paidParking:
        !effectiveTimeUnknown && !effectiveServiceUnknown && settings.transportMode === 'car'
          ? paidParking
          : false,
      parkingCost,
      price: finalPrice,
      travelKm: travel.distanceKm,
      travelMinutes: travel.durationMinutes,
      travelCost,
      travelSource: travel.source,
      transportMode: settings.transportMode,
      calendarEventId: editingAppointment?.calendarEventId || '',
      ...(editingAppointment?.sourcePublicBookingId
        ? { sourcePublicBookingId: editingAppointment.sourcePublicBookingId }
        : {}),
      notes: notes.trim(),
      status: editingAppointment?.status || 'scheduled',
    };

    return {
      appointment,
      isEdit: Boolean(editingAppointment),
      newClient,
      ...extra,
    };
  };

  const submitOrWarnOffHours = (payload: BookingResolutionPayload | null) => {
    if (!payload) return;
    if (workingHoursCheck.isOutside && !allowOutsideHoursOverride) {
      setPendingOffHoursPayload(payload);
      return;
    }
    onConfirmSave(payload);
  };

  const handleSaveDirect = (e: React.FormEvent) => {
    e.preventDefault();
    submitOrWarnOffHours(buildPayload());
  };

  const handleShiftAndSave = () => {
    submitOrWarnOffHours(buildPayload({ cascadeShifts }));
  };

  const handleMoveNextToTomorrow = () => {
    if (!analysis.nextAppointment) return;
    submitOrWarnOffHours(
      buildPayload({
        moveNextToDate: {
          appointmentId: analysis.nextAppointment.id,
          newDate: addDaysToIso(date, 1),
        },
      })
    );
  };

  const handleUnscheduleNext = () => {
    if (!analysis.nextAppointment) return;
    submitOrWarnOffHours(
      buildPayload({
        unscheduleNextId: analysis.nextAppointment.id,
      })
    );
  };

  const handleFocusTimePicker = () => {
    setPendingOffHoursPayload(null);
    window.setTimeout(() => {
      timeInputRef.current?.focus();
      timeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  };

  const verdictStyle =
    analysis.verdict === 'fits'
      ? {
          box: 'bg-fits-container border-fits/30 text-on-fits-container',
          icon: CheckCircle2,
          label: ka.booking.verdictFits,
        }
      : analysis.verdict === 'tight'
        ? {
            box: 'bg-tight-container border-tight/30 text-on-tight-container',
            icon: AlertTriangle,
            label: ka.booking.verdictTight,
          }
        : {
            box: 'bg-conflict-container border-conflict/30 text-on-conflict-container',
            icon: XCircle,
            label: ka.booking.verdictConflict,
          };
  const VerdictIcon = verdictStyle.icon;

  return (
    <div
      className={
        dockedBesideAssistant
          ? 'fixed inset-0 min-[1380px]:left-[248px] min-[1380px]:right-[390px] z-50 min-[1380px]:z-30 bg-black/55 min-[1380px]:bg-black/25 backdrop-blur-xs min-[1380px]:backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4'
          : 'fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4'
      }
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-sheet-title"
    >
      <div
        className={`w-full max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl md:rounded-2xl bg-surface-card border border-outline shadow-2xl ${
          dockedBesideAssistant
            ? 'max-w-xl md:max-w-full lg:max-w-4xl'
            : 'max-w-xl md:max-w-3xl lg:max-w-5xl'
        }`}
      >
        {/* Sticky Sheet Header */}
        <div className="sticky top-0 z-20 bg-surface-card/95 backdrop-blur-md border-b border-outline px-5 md:px-6 py-4 flex items-center justify-between">
          <div>
            <h2 id="booking-sheet-title" className="text-lg font-bold text-on-surface">
              {editingAppointment ? ka.booking.editTitle : ka.booking.newTitle}
            </h2>
            <p className="hidden md:block text-xs text-on-surface-variant mt-0.5">
              ახალი ჩაწერა და შუალედის ორმხრივი შემოწმება
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={ka.common.close}
            className="w-9 h-9 rounded-xl bg-surface-variant hover:bg-outline/50 flex items-center justify-center text-on-surface cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveDirect} className="p-5 md:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5">
          {validationError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-conflict-container text-on-conflict-container text-xs font-semibold"
            >
              {validationError}
            </div>
          )}

          {allowOutsideHoursOverride && workingHoursCheck.isOutside && (
            <div className="p-3 rounded-xl bg-tight-container border border-tight/30 text-on-tight-container text-xs font-medium flex items-center gap-2">
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                სამუშაო საათების ({settings.workStartTime}–{settings.workEndTime}) გარეთ შენახვა დაშვებულია ეკოს მოთხოვნით.
              </span>
            </div>
          )}

          <div
            className={
              dockedBesideAssistant
                ? 'space-y-5 xl:space-y-0 xl:grid xl:grid-cols-12 xl:gap-5 xl:items-start'
                : 'space-y-5 md:space-y-0 md:grid md:grid-cols-12 md:gap-4 lg:gap-5 md:items-start'
            }
          >
            {/* LEFT COLUMN: Client, Address, Date/Time, Parking/Buffer, Services, Notes */}
            <div className={`${dockedBesideAssistant ? 'xl:col-span-7' : 'md:col-span-7'} min-w-0 space-y-5`}>
              {/* Client Selector / New Client Tabs */}
              <div className="space-y-3">
                {!editingAppointment && (
                  <div className="p-1 rounded-2xl bg-surface-variant grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setClientMode('existing')}
                      className={`h-9 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        clientMode === 'existing'
                          ? 'bg-surface-card text-on-surface shadow-xs'
                          : 'text-on-surface-variant'
                      }`}
                    >
                      {ka.booking.existingClientTab}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setClientMode('new');
                        setSelectedClientId('');
                        setClientName('');
                        setClientPhone('');
                        setClientAvatar64('');
                        setClientAvatar128('');
                        setStreet('');
                        setApartment('');
                        setAccessNotes('');
                      }}
                      className={`h-9 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        clientMode === 'new'
                          ? 'bg-surface-card text-on-surface shadow-xs'
                          : 'text-on-surface-variant'
                      }`}
                    >
                      {ka.booking.newClientTab}
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
                      {ka.booking.clientNameLabel} *
                    </label>
                    {!editingAppointment ? (
                      <div className="relative">
                        <input
                          type="text"
                          value={clientName}
                          aria-label={ka.booking.clientNameLabel}
                          autoComplete="off"
                          onFocus={() => setClientDropdownOpen(true)}
                          onBlur={() => {
                            window.setTimeout(() => setClientDropdownOpen(false), 160);
                          }}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setClientName(nextVal);
                            setClientDropdownOpen(true);
                            if (selectedClientId) {
                              const current = clients.find((c) => c.id === selectedClientId);
                              if (current && current.name !== nextVal) {
                                setSelectedClientId('');
                              }
                            }
                          }}
                          placeholder="მოძებნეთ ან შეიყვანეთ მომხმარებელი..."
                          className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
                        />
                        {clientDropdownOpen && (filteredClientsForPicker.length > 0 || clientName.trim()) && (
                          <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-60 overflow-y-auto rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1A18] border border-outline shadow-xl py-1">
                            {filteredClientsForPicker.map((c) => {
                              const subtitle = [
                                c.phone,
                                [c.city, c.district].filter(Boolean).join(', '),
                              ]
                                .filter(Boolean)
                                .join(' · ');
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    setClientMode('existing');
                                    handleSelectExistingClient(c.id);
                                    setClientDropdownOpen(false);
                                  }}
                                  className="w-full text-left px-3 py-2 flex items-center gap-2.5 hover:bg-surface-variant/80 transition-colors cursor-pointer"
                                >
                                  <ClientAvatar client={c} name={c.name} size="sm" />
                                  <div className="min-w-0 flex-1">
                                    <div className="text-sm font-semibold text-on-surface truncate">
                                      {c.name}
                                    </div>
                                    {subtitle && (
                                      <div className="text-[11px] text-on-surface-variant truncate">
                                        {subtitle}
                                      </div>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                            {clientName.trim() &&
                              !filteredClientsForPicker.some(
                                (c) => c.name.trim().toLowerCase() === clientName.trim().toLowerCase()
                              ) && (
                                <button
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    setClientMode('new');
                                    setSelectedClientId('');
                                    setClientDropdownOpen(false);
                                  }}
                                  className="w-full text-left px-3 py-2 text-xs font-semibold text-primary-deep hover:bg-primary-container/50 border-t border-outline/60 cursor-pointer"
                                >
                                  + ახალი მომხმარებელი: „{clientName.trim()}“
                                </button>
                              )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        placeholder={ka.booking.clientNamePlaceholder}
                        className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
                      {ka.booking.phoneLabel}
                    </label>
                    <input
                      type="tel"
                      value={clientPhone}
                      onChange={(e) => setClientPhone(e.target.value)}
                      placeholder={ka.booking.phonePlaceholder}
                      className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </div>
                </div>

                {clientMode === 'new' && !editingAppointment && (
                  <ClientAvatarUploader
                    compact
                    name={clientName}
                    avatar64={clientAvatar64}
                    avatar128={clientAvatar128}
                    onChange={({ avatar64: next64, avatar128: next128 }) => {
                      setClientAvatar64(next64);
                      setClientAvatar128(next128);
                    }}
                  />
                )}
              </div>

              {/* All-Georgia Live Location Autocomplete */}
              <div className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-wide text-on-surface-variant">
                  {ka.booking.addressSection}
                </div>
                <SmartAddressPicker
                  variant="admin"
                  address={street}
                  city={city}
                  district={district}
                  addressLabel={ka.booking.streetLabel}
                  addressPlaceholder={ka.booking.streetPlaceholder}
                  cityLabel={ka.booking.cityLabel}
                  districtLabel={ka.booking.districtLabel}
                  extraLocalSuggestions={savedAddressSuggestions}
                  onChange={({ address, city: nextCity, district: nextDistrict, lat, lng }) => {
                    setStreet(address);
                    setCity(nextCity);
                    setDistrict(nextDistrict);
                    if (
                      typeof lat === 'number' &&
                      typeof lng === 'number' &&
                      Number.isFinite(lat) &&
                      Number.isFinite(lng)
                    ) {
                      setExplicitCoords({ lat, lng });
                    } else {
                      setExplicitCoords(null);
                    }
                  }}
                />

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
                    {ka.booking.apartmentLabel}
                  </label>
                  <input
                    type="text"
                    value={apartment}
                    onChange={(e) => setApartment(e.target.value)}
                    placeholder={ka.booking.apartmentPlaceholder}
                    className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
                    {ka.booking.accessLabel}
                  </label>
                  <input
                    type="text"
                    value={accessNotes}
                    onChange={(e) => setAccessNotes(e.target.value)}
                    placeholder={ka.booking.accessPlaceholder}
                    className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
              </div>

              {/* District-Aware Smart Time Suggestions */}
              {smartSuggestions.length > 0 && (
                <section
                  aria-label={ka.booking.smartSuggestionsTitle}
                  className="rounded-2xl bg-primary-container/45 border border-primary/30 p-3.5 space-y-2.5"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-primary-deep">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>{ka.booking.smartSuggestionsTitle}</span>
                    </div>
                    <p className="text-[11px] text-on-surface-variant leading-snug">
                      {ka.booking.smartSuggestionsSubtitle}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    {smartSuggestions.map((sug) => {
                      const isActive =
                        date === sug.date && proposedStartMinutes === sug.startMinutes;
                      return (
                        <button
                          key={sug.id}
                          type="button"
                          onClick={() => {
                            setDate(sug.date);
                            setTimeUnknown(false);
                            setTimeStr(minutesToTime(sug.startMinutes));
                          }}
                          className={`w-full px-3 py-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer ${
                            isActive
                              ? 'bg-primary-deep text-on-primary-deep border-primary-deep shadow-xs'
                              : 'bg-surface-card text-on-surface border-outline hover:border-primary/60 hover:bg-surface-variant/60'
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold tabular-nums">
                                {formatSuggestionDate(sug.date)} · {minutesToTime(sug.startMinutes)}–
                                {minutesToTime(sug.endMinutes)}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                  isActive
                                    ? 'bg-white/20 text-on-primary-deep'
                                    : sug.proximity === 'same_district'
                                      ? 'bg-fits-container text-on-fits-container'
                                      : 'bg-tight-container text-on-tight-container'
                                }`}
                              >
                                {sug.proximity === 'same_district'
                                  ? ka.booking.smartSameDistrict
                                  : ka.booking.smartNeighborDistrict}
                              </span>
                            </div>
                            <div
                              className={`text-[11px] flex items-center gap-1 truncate ${
                                isActive ? 'opacity-90' : 'text-on-surface-variant'
                              }`}
                            >
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                {sug.anchorDistrict} ·{' '}
                                {sug.placement === 'after'
                                  ? ka.booking.smartAfterAnchor(sug.anchorClientName)
                                  : ka.booking.smartBeforeAnchor(sug.anchorClientName)}{' '}
                                (~{sug.travelMinutes} {ka.units.min})
                              </span>
                            </div>
                          </div>
                          <Clock className="w-4 h-4 shrink-0 opacity-80" />
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Date & Start Time (Universal Touch-Friendly Georgian Pickers) */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                  <div className="min-w-0">
                    <label className="block text-xs leading-snug font-semibold text-on-surface-variant mb-1.5">
                      {ka.booking.dateLabel} *
                    </label>
                    <TouchDatePicker
                      value={date}
                      onChange={setDate}
                      showQuickChips
                      variant="admin"
                    />
                  </div>
                  <div ref={timeInputRef} className="min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs leading-snug font-semibold text-on-surface-variant">
                        {ka.booking.startTimeLabel}
                      </label>
                      <button
                        type="button"
                        onClick={handleToggleTimeUnknown}
                        aria-pressed={timeUnknown}
                        className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                          timeUnknown
                            ? 'bg-[#9E5242] text-white border-[#9E5242]'
                            : 'bg-surface-variant text-on-surface-variant border-outline hover:text-on-surface'
                        }`}
                      >
                        ⏰ დრო ჯერ უცნობია
                      </button>
                    </div>
                    <TouchTimePicker
                      value={timeStr}
                      selectedDate={date}
                      isUnknown={timeUnknown}
                      onClearUnknown={() => setTimeUnknown(false)}
                      onChange={(val) => {
                        setTimeStr(val);
                        if (val.trim()) {
                          setTimeUnknown(false);
                        }
                      }}
                      variant="admin"
                    />
                  </div>
                </div>

                {effectiveTimeUnknown && (
                  <div className="px-3 py-2 rounded-xl bg-tight-container/60 border border-tight/30 text-on-tight-container text-xs font-semibold">
                    {TBD_BADGE_LABELS.time} — თარიღზე შეინახება და საათს მოგვიანებით დააზუსტებ.
                  </div>
                )}

                {/* Inline Off-Hours Warning */}
                {!effectiveTimeUnknown && workingHoursCheck.isOutside && (
                  <div
                    role="alert"
                    className="rounded-2xl bg-tight-container border border-tight/40 p-3.5 text-on-tight-container space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <p className="text-xs font-semibold leading-relaxed">
                        {ka.booking.offHoursWarning(
                          workingHoursCheck.workStartLabel,
                          workingHoursCheck.workEndLabel
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 pl-6">
                      <button
                        type="button"
                        onClick={handleFocusTimePicker}
                        className="h-8 px-3 rounded-xl bg-surface-card text-on-surface border border-outline text-[11.5px] font-bold hover:bg-surface-variant transition-colors"
                      >
                        {ka.booking.offHoursChooseAnother}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Parking & Buffer Toggles + Multi-Select Services */}
              <div className="space-y-3">
                {/* Hourly Paid Parking + Buffer Toggles side-by-side */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label
                    className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-surface-variant ${
                      settings.transportMode !== 'car' ? 'opacity-60' : 'cursor-pointer'
                    }`}
                  >
                    <span className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
                      <ParkingCircle className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                      <span>
                        {ka.booking.paidParkingLabel} ({settings.parkingRatePerHour} {ka.units.gelPerHour})
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      disabled={settings.transportMode !== 'car'}
                      checked={settings.transportMode === 'car' && paidParking}
                      onChange={(e) => setPaidParking(e.target.checked)}
                      className="w-4 h-4 accent-primary-deep rounded"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-surface-variant cursor-pointer">
                    <span className="text-xs font-semibold text-on-surface">
                      {ka.booking.useBufferLabel} (± {bufferDuration} {ka.units.min})
                    </span>
                    <input
                      type="checkbox"
                      checked={useBuffer}
                      onChange={(e) => setUseBuffer(e.target.checked)}
                      className="w-4 h-4 accent-primary-deep rounded"
                    />
                  </label>
                </div>
                {settings.transportMode !== 'car' && (
                  <p className="text-[11px] text-on-surface-variant">{ka.booking.parkingFreeHint}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-bold uppercase tracking-wide text-on-surface-variant">
                      {ka.booking.servicesSection}
                    </span>
                    {autoFilledServices && (
                      <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container text-[10px] font-bold">
                        {ka.booking.autoFilledRegularBadge}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleToggleServiceUnknown}
                      aria-pressed={effectiveServiceUnknown}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                        effectiveServiceUnknown
                          ? 'bg-[#9E5242] text-white border-[#9E5242]'
                          : 'bg-surface-variant text-on-surface-variant border-outline hover:text-on-surface'
                      }`}
                    >
                      💅 სერვისი და თანხა ჯერ უცნობია
                    </button>
                    <span className="text-xs font-bold text-primary-deep tabular-nums shrink-0 md:hidden">
                      {effectiveServiceUnknown
                        ? 'დასაზუსტებელი'
                        : `${formatDurationKa(totalDuration)} · ${totalPrice} ${ka.units.gel}`}
                    </span>
                  </div>
                </div>

                {effectiveServiceUnknown && (
                  <div className="px-3 py-2 rounded-xl bg-surface-variant/80 border border-outline text-xs font-medium text-on-surface-variant">
                    {TBD_BADGE_LABELS.service} · {TBD_BADGE_LABELS.price}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {services.map((srv) => {
                    const selected = selectedServiceIds.includes(srv.id);
                    return (
                      <button
                        key={srv.id}
                        type="button"
                        onClick={() => toggleService(srv.id)}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all text-left cursor-pointer ${
                          selected
                            ? 'bg-[#9E5242] text-white border-[#9E5242] shadow-xs'
                            : 'bg-surface-variant text-on-surface border-transparent hover:border-outline'
                        }`}
                      >
                        <span>{srv.name}</span>
                        <span
                          className={`ml-1.5 tabular-nums ${
                            selected ? 'opacity-85' : 'text-on-surface-variant'
                          }`}
                        >
                          {srv.durationMinutes}წთ · {srv.price}₾
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-on-surface-variant mb-1.5">
                  {ka.booking.notesLabel}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={ka.booking.notesPlaceholder}
                  className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
            </div>

            {/* RIGHT COLUMN: Summary Strip + Live Bidirectional Checker + Save CTA */}
            <div
              className={`${
                dockedBesideAssistant ? 'xl:col-span-5 xl:sticky xl:top-20' : 'md:col-span-5 md:sticky md:top-20'
              } min-w-0 space-y-4`}
            >
              {/* Desktop Top Summary Strip (ხანგრძლივობა | პარკინგი | ჯამი) */}
              <div className="hidden md:grid grid-cols-3 gap-2 rounded-2xl bg-surface-variant/85 border border-outline p-3.5">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-on-surface-variant">ხანგრძლივობა</div>
                  <div className="text-sm font-bold text-on-surface tabular-nums mt-0.5 truncate">
                    {effectiveServiceUnknown ? 'დასაზუსტებელი' : formatDurationKa(totalDuration)}
                  </div>
                </div>
                <div className="min-w-0 border-l border-outline/80 pl-2.5">
                  <div className="text-[11px] font-medium text-on-surface-variant">
                    {ka.booking.parkingEstimate}
                  </div>
                  <div className="text-sm font-bold text-on-surface tabular-nums mt-0.5">
                    {effectiveServiceUnknown || effectiveTimeUnknown
                      ? '—'
                      : `${parkingCost} ${ka.units.gel}`}
                  </div>
                </div>
                <div className="min-w-0 border-l border-outline/80 pl-2.5">
                  <div className="text-[11px] font-medium text-on-surface-variant">ჯამი</div>
                  <div className="text-base font-bold text-[#9E5242] dark:text-[#F2B5A7] tabular-nums mt-0.5 truncate">
                    {effectiveServiceUnknown ? 'დასაზუსტებელი' : `${totalPrice} ${ka.units.gel}`}
                  </div>
                </div>
              </div>

              {/* Bidirectional Smart Squeeze-In Feasibility Engine (or TBD Time Info Card) */}
              {effectiveTimeUnknown ? (
                <section
                  aria-label="დრო დასაზუსტებელია"
                  className="rounded-2xl border border-tight/35 bg-tight-container/50 p-4 space-y-2 text-on-tight-container"
                >
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>{TBD_BADGE_LABELS.time}</span>
                  </div>
                  <p className="text-xs leading-relaxed opacity-90">
                    ჩაწერის შესანახად მხოლოდ თარიღი და მომხმარებელი საკმარისია. როგორც კი ზუსტ საათსა და სერვისს დააზუსტებ, 1 დაჭერით (✏️) შეძლებ შევსებას და ავტომატურ დროის შემოწმებას.
                  </p>
                </section>
              ) : (
                <section
                  aria-label={ka.booking.gapEngineTitle}
                  className={`rounded-2xl border p-4 space-y-3 ${verdictStyle.box}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <VerdictIcon className="w-5 h-5 shrink-0" />
                      <span className="text-sm font-bold truncate">{ka.booking.gapEngineTitle}</span>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-surface-card/85 text-on-surface shrink-0">
                      {verdictStyle.label}
                    </span>
                  </div>

                  <p className="text-xs font-semibold leading-relaxed">{analysis.recommendation}</p>

                  {/* Step-by-step Georgian Math */}
                  <ul className="space-y-1 text-[11.5px] opacity-90 list-disc pl-4">
                    {analysis.mathSteps.map((step, i) => (
                      <li key={i} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ul>

                  {/* 1-tap Shift Start when Previous Client (A) conflicts */}
                  {analysis.prevConflict && analysis.suggestedStartMinutes !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setTimeUnknown(false);
                        setTimeStr(minutesToTime(analysis.suggestedStartMinutes!));
                      }}
                      className="w-full h-10 px-4 rounded-xl bg-surface-card text-on-surface border border-outline font-bold text-xs flex items-center justify-center gap-2 hover:bg-surface-variant transition-colors cursor-pointer"
                    >
                      <Clock className="w-4 h-4 text-primary-deep" />
                      <span>{ka.booking.shiftStartTo(minutesToTime(analysis.suggestedStartMinutes))}</span>
                    </button>
                  )}
                </section>
              )}

              {/* Interactive Resolution Card — ONLY when time is known and requiredShiftBMinutes > 0 */}
              {!effectiveTimeUnknown && analysis.requiredShiftBMinutes > 0 && analysis.nextAppointment && (
                <section
                  aria-label={ka.booking.resolutionTitle}
                  className="rounded-2xl bg-surface-variant/80 border border-conflict/35 p-4 space-y-3.5"
                >
                  <div>
                    <h3 className="text-sm font-bold text-on-surface">
                      {ka.booking.resolutionTitle}
                    </h3>
                    <p className="text-xs text-on-surface-variant mt-0.5">
                      {ka.booking.resolutionSubtitle(
                        analysis.nextAppointment.clientName,
                        minutesToTime(analysis.nextAppointment.startMinutes)
                      )}
                    </p>
                  </div>

                  {/* Quick 1-click +15 min shift pill + Custom Hours & Minutes Shift Inputs */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const targetShift = Math.max(15, analysis.requiredShiftBMinutes);
                        setShiftHours(Math.floor(targetShift / 60));
                        setShiftMins(targetShift % 60);
                      }}
                      className="h-8 px-3 rounded-lg bg-surface-card border border-outline text-[11.5px] font-semibold text-primary-deep hover:bg-primary-container/60 transition-colors cursor-pointer"
                    >
                      +15 წთ გადაწევა
                    </button>
                    <button
                      type="button"
                      onClick={handleMoveNextToTomorrow}
                      className="h-8 px-3 rounded-lg bg-surface-card border border-outline text-[11.5px] font-semibold text-on-surface hover:bg-surface-variant transition-colors cursor-pointer"
                    >
                      {ka.booking.moveNextDayBtn}
                    </button>
                    <button
                      type="button"
                      onClick={handleUnscheduleNext}
                      className="h-8 px-3 rounded-lg bg-surface-card border border-outline text-[11.5px] font-semibold text-conflict hover:bg-conflict-container/50 transition-colors cursor-pointer"
                    >
                      რიგში დაბრუნება
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3 items-end">
                    <div>
                      <label
                        htmlFor="shift-hours"
                        className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                      >
                        {ka.booking.shiftHoursLabel}
                      </label>
                      <NumericInput
                        id="shift-hours"
                        min={0}
                        max={8}
                        fallback={0}
                        value={shiftHours}
                        onChange={setShiftHours}
                        className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="shift-mins"
                        className="block text-[11px] font-semibold text-on-surface-variant mb-1"
                      >
                        {ka.booking.shiftMinsLabel}
                      </label>
                      <NumericInput
                        id="shift-mins"
                        min={0}
                        max={55}
                        fallback={0}
                        value={shiftMins}
                        onChange={setShiftMins}
                        className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                      />
                    </div>
                  </div>

                  {/* Cascade Warning when shifting B collides with C / D */}
                  {cascadeShifts.length > 1 && (
                    <div className="rounded-xl bg-tight-container border border-tight/30 p-3 space-y-1.5 text-on-tight-container">
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <AlertOctagon className="w-4 h-4 shrink-0" />
                        <span>{ka.booking.cascadeWarningTitle}</span>
                      </div>
                      <p className="text-xs leading-relaxed">
                        {ka.booking.cascadeWarningText(
                          cascadeShifts
                            .slice(1)
                            .map(
                              (item) =>
                                `${item.clientName} (${minutesToTime(item.oldStartMinutes)} → ${minutesToTime(item.newStartMinutes)})`
                            )
                            .join(', ')
                        )}
                      </p>
                    </div>
                  )}

                  {/* Resolution Action Buttons */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={customShiftTotal <= 0}
                      onClick={handleShiftAndSave}
                      className="w-full h-11 px-4 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>
                        {ka.booking.applyShiftBtn} (+{formatDurationKa(customShiftTotal)})
                      </span>
                    </button>
                    <div className="grid grid-cols-2 gap-2 md:hidden">
                      <button
                        type="button"
                        onClick={handleMoveNextToTomorrow}
                        className="h-10 px-3 rounded-xl bg-surface-card border border-outline text-xs font-semibold text-on-surface flex items-center justify-center gap-1.5 hover:bg-surface-variant"
                      >
                        <CalendarArrowUp className="w-3.5 h-3.5 text-primary-deep" />
                        <span>{ka.booking.moveNextDayBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleUnscheduleNext}
                        className="h-10 px-3 rounded-xl bg-surface-card border border-outline text-xs font-semibold text-on-surface flex items-center justify-center gap-1.5 hover:bg-surface-variant"
                      >
                        <UserX className="w-3.5 h-3.5 text-conflict" />
                        <span>{ka.booking.unscheduleNextBtn}</span>
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {/* Mobile Live Summary + Primary Save Button (Desktop Save CTA lives right here too!) */}
              <div className="pt-2 md:pt-0 border-t md:border-t-0 border-outline space-y-3">
                <div className="flex md:hidden items-center justify-between text-xs text-on-surface-variant tabular-nums">
                  <span>
                    {ka.booking.totalDuration}:{' '}
                    <strong className="text-on-surface">
                      {effectiveServiceUnknown ? 'დასაზუსტებელი' : formatDurationKa(totalDuration)}
                    </strong>
                  </span>
                  <span>
                    {ka.booking.parkingEstimate}:{' '}
                    <strong className="text-on-surface">
                      {effectiveServiceUnknown || effectiveTimeUnknown
                        ? '—'
                        : `${parkingCost} ${ka.units.gel}`}
                    </strong>
                  </span>
                  <span>
                    {ka.booking.totalPrice}:{' '}
                    <strong className="text-primary-deep text-sm">
                      {effectiveServiceUnknown ? 'დასაზუსტებელი' : `${totalPrice} ${ka.units.gel}`}
                    </strong>
                  </span>
                </div>

                <button
                  type="submit"
                  className="w-full h-12 rounded-2xl md:rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white font-bold text-sm transition-colors shadow-sm cursor-pointer"
                >
                  {editingAppointment ? ka.booking.updateBooking : 'ვიზიტის შენახვა'}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* Off-Hours Confirmation Dialog */}
      {pendingOffHoursPayload && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="off-hours-dialog-title"
        >
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl bg-surface-card border border-outline p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-tight">
              <div className="w-10 h-10 rounded-2xl bg-tight-container text-on-tight-container flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 id="off-hours-dialog-title" className="text-base font-bold text-on-surface">
                {ka.booking.offHoursTitle}
              </h3>
            </div>
            <p className="text-sm text-on-surface-variant leading-relaxed">
              {ka.booking.offHoursWarning(
                workingHoursCheck.workStartLabel,
                workingHoursCheck.workEndLabel
              )}
            </p>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleFocusTimePicker}
                className="h-11 px-3 rounded-2xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-bold transition-colors"
              >
                {ka.booking.offHoursChooseAnother}
              </button>
              <button
                type="button"
                onClick={() => {
                  const confirmedPayload = pendingOffHoursPayload;
                  setPendingOffHoursPayload(null);
                  onConfirmSave(confirmedPayload);
                }}
                className="h-11 px-3 rounded-2xl bg-primary-deep text-on-primary-deep text-xs font-bold hover:opacity-95 transition-opacity"
              >
                {ka.booking.offHoursBookAnyway}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
