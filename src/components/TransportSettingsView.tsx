import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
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
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [addingCar, setAddingCar] = useState(false);
  const [newCarName, setNewCarName] = useState('');

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const activeCar =
    draft.cars.find((c) => c.id === draft.activeCarId) || draft.cars[0];

  const updateActiveCar = (patch: Partial<CarProfile>) => {
    setDraft((prev) => ({
      ...prev,
      cars: prev.cars.map((c) => (c.id === activeCar.id ? { ...c, ...patch } : c)),
    }));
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
  };

  const modes: Array<{ id: TransportMode; label: string }> = [
    { id: 'car', label: ka.transport.modeCar },
    { id: 'taxi', label: ka.transport.modeTaxi },
    { id: 'transit', label: ka.transport.modeTransit },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(draft);
  };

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
                className={`h-10 rounded-xl text-sm font-semibold transition-all ${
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
          {/* Multi-Car Pills (Single '+' icon — never '+ +') */}
          <div className="space-y-2.5">
            <span className="text-sm font-bold text-on-surface">{ka.transport.activeCarLabel}</span>
            <div className="flex flex-wrap items-center gap-2">
              {draft.cars.map((car) => {
                const active = car.id === activeCar.id;
                return (
                  <button
                    key={car.id}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, activeCarId: car.id }))}
                    className={`h-10 px-4 rounded-full text-sm font-semibold border transition-colors ${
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
                className="h-10 px-4 rounded-full bg-surface-card text-on-surface border border-outline text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-surface-variant transition-colors"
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
                  className="h-11 px-4 rounded-xl bg-primary-deep text-on-primary-deep text-sm font-semibold"
                >
                  {ka.common.save}
                </button>
              </div>
            )}
          </div>

          {/* 2x2 Car Metrics Card matching Stitch screenshot */}
          <div className="rounded-3xl bg-surface-card border border-outline p-4 sm:p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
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
              <div className="pt-2 border-t border-outline flex justify-end">
                <button
                  type="button"
                  onClick={handleDeleteActiveCar}
                  className="h-9 px-3 rounded-xl text-xs font-semibold text-conflict hover:bg-conflict-container inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{ka.transport.deleteCarBtn}</span>
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {draft.transportMode === 'taxi' && (
        <div className="rounded-3xl bg-surface-card border border-outline p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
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
        <div className="rounded-3xl bg-surface-card border border-outline p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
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

      <button
        type="submit"
        className="w-full h-13 rounded-2xl bg-primary-deep text-on-primary-deep font-bold text-base shadow-sm hover:opacity-95 transition-opacity"
      >
        {ka.transport.saveChangesBtn}
      </button>
    </form>
  );
};
