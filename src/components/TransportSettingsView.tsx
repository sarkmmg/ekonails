import React, { useEffect, useState } from 'react';
import { Car, Check, Pencil, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { CarProfile, TransportMode, UserSettings } from '../types';
import { ka } from '../locales/ka';
import { NumericInput } from './CommonUI';

interface TransportSettingsViewProps {
  settings: UserSettings;
  onSaveSettings: (next: UserSettings) => void;
}

export const TransportSettingsView: React.FC<TransportSettingsViewProps> = ({
  settings,
  onSaveSettings,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [addingCar, setAddingCar] = useState(false);
  const [newCarName, setNewCarName] = useState('');
  const [confirmDeleteCar, setConfirmDeleteCar] = useState(false);

  useEffect(() => {
    if (!isEditing) {
      setDraft(settings);
    }
  }, [settings, isEditing]);

  const displayed = isEditing ? draft : settings;
  const activeCar =
    displayed.cars.find((c) => c.id === displayed.activeCarId) || displayed.cars[0];

  const modes: Array<{ id: TransportMode; label: string }> = [
    { id: 'car', label: ka.transport.modeCar },
    { id: 'taxi', label: ka.transport.modeTaxi },
    { id: 'transit', label: ka.transport.modeTransit },
  ];

  const activeModeLabel =
    modes.find((m) => m.id === displayed.transportMode)?.label || ka.transport.modeCar;

  const updateActiveCar = (patch: Partial<CarProfile>) => {
    setDraft((prev) => ({
      ...prev,
      cars: prev.cars.map((c) => (c.id === activeCar.id ? { ...c, ...patch } : c)),
    }));
  };

  const handleStartEdit = () => {
    setDraft(settings);
    setAddingCar(false);
    setNewCarName('');
    setConfirmDeleteCar(false);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setDraft(settings);
    setAddingCar(false);
    setNewCarName('');
    setConfirmDeleteCar(false);
    setIsEditing(false);
  };

  const handleAddCar = () => {
    const clean = newCarName.trim();
    if (!clean) return;
    const created: CarProfile = {
      id: `car-${Date.now()}`,
      name: clean,
      consumptionPer100Km: 6.5,
      fuelPricePerLiter: activeCar?.fuelPricePerLiter || 3.2,
    };
    setDraft((prev) => ({
      ...prev,
      cars: [...prev.cars, created].slice(0, 10),
      activeCarId: created.id,
    }));
    setNewCarName('');
    setAddingCar(false);
  };

  const handleDeleteActiveCar = () => {
    if (draft.cars.length <= 1) return;
    const remaining = draft.cars.filter((c) => c.id !== activeCar.id);
    setDraft((prev) => ({
      ...prev,
      cars: remaining,
      activeCarId: remaining[0].id,
    }));
    setConfirmDeleteCar(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(draft);
    setAddingCar(false);
    setNewCarName('');
    setConfirmDeleteCar(false);
    setIsEditing(false);
  };

  // STRICT READ-ONLY VIEW BY DEFAULT — zero open <input> fields
  if (!isEditing) {
    return (
      <div className="space-y-4 max-w-2xl mx-auto">
        <div className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
                <Car className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-on-surface truncate">
                  {ka.transport.modeLabel}: {activeModeLabel}
                </div>
                {displayed.transportMode === 'car' && (
                  <div className="text-xs text-on-surface-variant truncate">
                    {activeCar.name}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleStartEdit}
              className="h-9 px-3 rounded-xl bg-surface-variant hover:bg-primary-container hover:text-primary-deep text-on-surface text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" />
              <span>{ka.common.edit}</span>
            </button>
          </div>

          {displayed.transportMode === 'car' && (
            <>
              {displayed.cars.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {displayed.cars.map((car) => {
                    const active = car.id === activeCar.id;
                    return (
                      <span
                        key={car.id}
                        className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                          active
                            ? 'bg-primary-container text-primary-deep border-primary/35'
                            : 'bg-surface-variant/70 text-on-surface-variant border-outline/60'
                        }`}
                      >
                        {car.name}
                      </span>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-surface-variant/75 border border-outline/60 px-3.5 py-3">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.transport.consumptionLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-1">
                    {activeCar.consumptionPer100Km} {ka.units.per100Km}
                  </div>
                </div>

                <div className="rounded-2xl bg-surface-variant/75 border border-outline/60 px-3.5 py-3">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.transport.fuelPriceLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-1">
                    {activeCar.fuelPricePerLiter} {ka.units.gelPerLiter}
                  </div>
                </div>

                <div className="rounded-2xl bg-surface-variant/75 border border-outline/60 px-3.5 py-3">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.transport.parkingRateLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-1">
                    {displayed.parkingRatePerHour} {ka.units.gelPerHour}
                  </div>
                </div>

                <div className="rounded-2xl bg-surface-variant/75 border border-outline/60 px-3.5 py-3">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.transport.setupBufferLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-1">
                    {displayed.setupBufferMinutes} {ka.units.min}
                  </div>
                </div>
              </div>
            </>
          )}

          {displayed.transportMode === 'taxi' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-surface-variant/75 border border-outline/60 px-3.5 py-3">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.transport.taxiAvgFareLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-1">
                    {displayed.taxiAvgFare} {ka.units.gel}
                  </div>
                </div>
                <div className="rounded-2xl bg-surface-variant/75 border border-outline/60 px-3.5 py-3">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.transport.setupBufferLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-1">
                    {displayed.setupBufferMinutes} {ka.units.min}
                  </div>
                </div>
              </div>
              <p className="text-xs text-on-fits-container bg-fits-container px-3.5 py-2.5 rounded-xl font-medium">
                {ka.transport.taxiHint}
              </p>
            </div>
          )}

          {displayed.transportMode === 'transit' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-surface-variant/75 border border-outline/60 px-3.5 py-3">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.transport.transitFareLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-1">
                    {displayed.transitFare} {ka.units.gel}
                  </div>
                </div>
                <div className="rounded-2xl bg-surface-variant/75 border border-outline/60 px-3.5 py-3">
                  <div className="text-[11px] font-semibold text-on-surface-variant">
                    {ka.transport.setupBufferLabel}
                  </div>
                  <div className="text-base font-bold text-on-surface tabular-nums mt-1">
                    {displayed.setupBufferMinutes} {ka.units.min}
                  </div>
                </div>
              </div>
              <p className="text-xs text-on-tight-container bg-tight-container px-3.5 py-2.5 rounded-xl font-medium">
                {ka.transport.transitHint}
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  // UNLOCKED EDIT MODE (only after explicitly clicking ✏️ რედაქტირება)
  return (
    <form onSubmit={handleSubmit} className="space-y-5 max-w-2xl mx-auto">
      {/* 3-Way Transport Mode Switcher */}
      <div className="space-y-2">
        <span className="text-sm font-bold text-on-surface">{ka.transport.modeLabel}</span>
        <div
          role="tablist"
          aria-label={ka.transport.modeLabel}
          className="p-1 rounded-2xl bg-surface-variant border border-outline/60 grid grid-cols-3 gap-1"
        >
          {modes.map((m) => {
            const active = draft.transportMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setDraft((prev) => ({ ...prev, transportMode: m.id }))}
                className={`h-10 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-surface-card text-on-surface shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {draft.transportMode === 'car' && (
        <>
          {/* Multi-Car Pills */}
          <div className="space-y-2.5">
            <span className="text-sm font-bold text-on-surface">{ka.transport.activeCarLabel}</span>
            <div className="flex flex-wrap items-center gap-2">
              {draft.cars.map((car) => {
                const active = car.id === activeCar.id;
                return (
                  <button
                    key={car.id}
                    type="button"
                    onClick={() => {
                      setConfirmDeleteCar(false);
                      setDraft((prev) => ({ ...prev, activeCarId: car.id }));
                    }}
                    className={`h-10 px-4 rounded-full text-sm font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-primary-deep text-on-primary-deep border-primary-deep'
                        : 'bg-surface-card text-on-surface border-outline hover:bg-surface-variant'
                    }`}
                  >
                    {car.name}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setAddingCar((v) => !v)}
                className="h-10 px-4 rounded-full bg-surface-card text-on-surface border border-outline text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-surface-variant transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 text-primary-deep" />
                <span>{ka.transport.addCarBtn}</span>
              </button>
            </div>

            {addingCar && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  autoFocus
                  value={newCarName}
                  onChange={(e) => setNewCarName(e.target.value)}
                  placeholder={ka.transport.newCarNamePlaceholder}
                  className="flex-1 h-11 px-3.5 rounded-xl bg-surface-card border border-outline text-sm text-on-surface focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCar}
                  className="h-11 px-4 rounded-xl bg-primary-deep text-on-primary-deep text-sm font-semibold cursor-pointer"
                >
                  {ka.common.save}
                </button>
              </div>
            )}
          </div>

          {/* 2x2 Car Metrics Card */}
          <div className="rounded-3xl bg-surface-card border-2 border-primary/40 p-4 sm:p-5 space-y-4 shadow-sm">
            <div className="grid grid-cols-2 gap-3.5 items-end">
              <div>
                <label
                  htmlFor="car-consumption"
                  className="block text-xs font-semibold text-on-surface-variant mb-1.5"
                >
                  {ka.transport.consumptionLabel}
                </label>
                <NumericInput
                  id="car-consumption"
                  allowDecimal
                  min={0}
                  max={40}
                  fallback={5.2}
                  value={activeCar.consumptionPer100Km}
                  onChange={(val) => updateActiveCar({ consumptionPer100Km: val })}
                  className="w-full h-12 px-3.5 rounded-2xl bg-surface-variant text-base font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div>
                <label
                  htmlFor="car-fuel-price"
                  className="block text-xs font-semibold text-on-surface-variant mb-1.5"
                >
                  {ka.transport.fuelPriceLabel}
                </label>
                <NumericInput
                  id="car-fuel-price"
                  allowDecimal
                  min={0}
                  max={20}
                  fallback={3.15}
                  value={activeCar.fuelPricePerLiter}
                  onChange={(val) => updateActiveCar({ fuelPricePerLiter: val })}
                  className="w-full h-12 px-3.5 rounded-2xl bg-surface-variant text-base font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div>
                <label
                  htmlFor="parking-rate"
                  className="block text-xs font-semibold text-on-surface-variant mb-1.5"
                >
                  {ka.transport.parkingRateLabel}
                </label>
                <NumericInput
                  id="parking-rate"
                  allowDecimal
                  min={0}
                  max={50}
                  fallback={1}
                  value={draft.parkingRatePerHour}
                  onChange={(val) =>
                    setDraft((prev) => ({
                      ...prev,
                      parkingRatePerHour: val,
                    }))
                  }
                  className="w-full h-12 px-3.5 rounded-2xl bg-surface-variant text-base font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-buffer"
                  className="block text-xs font-semibold text-on-surface-variant mb-1.5"
                >
                  {ka.transport.setupBufferLabel}
                </label>
                <NumericInput
                  id="setup-buffer"
                  min={0}
                  max={60}
                  fallback={0}
                  value={draft.setupBufferMinutes}
                  onChange={(val) =>
                    setDraft((prev) => ({
                      ...prev,
                      setupBufferMinutes: val,
                    }))
                  }
                  className="w-full h-12 px-3.5 rounded-2xl bg-surface-variant text-base font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
            </div>

            {draft.cars.length > 1 && (
              <div className="pt-2 border-t border-outline space-y-2">
                {!confirmDeleteCar ? (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteCar(true)}
                      className="h-9 px-3 rounded-xl text-xs font-semibold text-conflict hover:bg-conflict-container inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{ka.transport.deleteCarBtn}</span>
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl bg-conflict-container/60 border border-conflict/30 p-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-on-conflict-container">
                      <ShieldAlert className="w-4 h-4 text-conflict shrink-0" />
                      <span>წაიშალოს მანქანა „{activeCar.name}“?</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleDeleteActiveCar}
                        className="h-9 rounded-xl bg-conflict text-white text-xs font-bold cursor-pointer"
                      >
                        {ka.common.delete}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCar(false)}
                        className="h-9 rounded-xl bg-surface-card border border-outline text-on-surface text-xs font-semibold cursor-pointer"
                      >
                        {ka.common.cancel}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {draft.transportMode === 'taxi' && (
        <div className="rounded-3xl bg-surface-card border-2 border-primary/40 p-5 space-y-4 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
            <div>
              <label
                htmlFor="taxi-fare"
                className="block text-xs font-semibold text-on-surface-variant mb-1.5"
              >
                {ka.transport.taxiAvgFareLabel}
              </label>
              <NumericInput
                id="taxi-fare"
                allowDecimal
                min={0}
                max={500}
                fallback={10}
                value={draft.taxiAvgFare}
                onChange={(val) => setDraft((prev) => ({ ...prev, taxiAvgFare: val }))}
                className="w-full h-12 px-3.5 rounded-2xl bg-surface-variant text-base font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <div>
              <label
                htmlFor="taxi-setup-buffer"
                className="block text-xs font-semibold text-on-surface-variant mb-1.5"
              >
                {ka.transport.setupBufferLabel}
              </label>
              <NumericInput
                id="taxi-setup-buffer"
                min={0}
                max={60}
                fallback={0}
                value={draft.setupBufferMinutes}
                onChange={(val) =>
                  setDraft((prev) => ({
                    ...prev,
                    setupBufferMinutes: val,
                  }))
                }
                className="w-full h-12 px-3.5 rounded-2xl bg-surface-variant text-base font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
          </div>
          <p className="text-xs text-on-fits-container bg-fits-container px-3.5 py-2.5 rounded-xl font-medium">
            {ka.transport.taxiHint}
          </p>
        </div>
      )}

      {draft.transportMode === 'transit' && (
        <div className="rounded-3xl bg-surface-card border-2 border-primary/40 p-5 space-y-4 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
            <div>
              <label
                htmlFor="transit-fare"
                className="block text-xs font-semibold text-on-surface-variant mb-1.5"
              >
                {ka.transport.transitFareLabel}
              </label>
              <NumericInput
                id="transit-fare"
                allowDecimal
                min={0}
                max={50}
                fallback={1}
                value={draft.transitFare}
                onChange={(val) => setDraft((prev) => ({ ...prev, transitFare: val }))}
                className="w-full h-12 px-3.5 rounded-2xl bg-surface-variant text-base font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <div>
              <label
                htmlFor="transit-setup-buffer"
                className="block text-xs font-semibold text-on-surface-variant mb-1.5"
              >
                {ka.transport.setupBufferLabel}
              </label>
              <NumericInput
                id="transit-setup-buffer"
                min={0}
                max={60}
                fallback={0}
                value={draft.setupBufferMinutes}
                onChange={(val) =>
                  setDraft((prev) => ({
                    ...prev,
                    setupBufferMinutes: val,
                  }))
                }
                className="w-full h-12 px-3.5 rounded-2xl bg-surface-variant text-base font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
          </div>
          <p className="text-xs text-on-tight-container bg-tight-container px-3.5 py-2.5 rounded-xl font-medium">
            {ka.transport.transitHint}
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="submit"
          className="h-12 rounded-2xl bg-[#9E5242] hover:bg-[#8A4436] text-white font-bold text-sm inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{ka.common.save}</span>
        </button>
        <button
          type="button"
          onClick={handleCancelEdit}
          className="h-12 rounded-2xl bg-surface-variant hover:bg-outline/60 text-on-surface font-semibold text-sm inline-flex items-center justify-center gap-1.5 border border-outline transition-colors cursor-pointer"
        >
          <X className="w-4 h-4 shrink-0" />
          <span>{ka.common.cancel}</span>
        </button>
      </div>
    </form>
  );
};
