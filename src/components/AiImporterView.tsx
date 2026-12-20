import React, { useState } from 'react';
import { Sparkles, ClipboardPaste, Trash2, Check, Calendar, Building2, Loader2 } from 'lucide-react';
import { ParsedNoteItem, ServiceItem } from '../types';
import { ka } from '../locales/ka';
import { getLocalIsoDate } from '../data/sampleData';
import { NumericInput } from './CommonUI';

interface AiImporterViewProps {
  services: ServiceItem[];
  onImportItems: (items: ParsedNoteItem[]) => void;
}

export const AiImporterView: React.FC<AiImporterViewProps> = ({ services, onImportItems }) => {
  const [rawText, setRawText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ParsedNoteItem[]>([]);

  const handleParse = async () => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError(ka.importer.emptyInputError);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/parse-notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          todayIso: getLocalIsoDate(0),
          serviceCatalog: services.map((s) => s.name),
        }),
      });

      const data = (await res.json()) as {
        items?: Array<Partial<ParsedNoteItem>>;
        error?: string;
      };

      if (!res.ok) {
        setError(`${ka.importer.apiErrorPrefix} ${data.error || res.statusText}`);
        return;
      }

      const mapped: ParsedNoteItem[] = (data.items || []).map((it, idx) => ({
        id: `parsed-${Date.now()}-${idx}`,
        clientName: it.clientName || 'უცნობი კლიენტი',
        phone: it.phone || '',
        city: it.city || 'თბილისი',
        district: it.district || '',
        street: it.street || '',
        apartment: it.apartment || '',
        accessNotes: it.accessNotes || '',
        nailNotes: it.nailNotes || '',
        date: it.date || '',
        time: it.time || '',
        services: Array.isArray(it.services) && it.services.length ? it.services : [services[0]?.name || 'გელ-ლაქი + მოხსნა'],
        price: typeof it.price === 'number' && it.price > 0 ? it.price : null,
        destination: it.destination === 'schedule' && it.date && it.time ? 'schedule' : 'districts',
        selected: true,
      }));

      setItems(mapped);
    } catch (err) {
      setError(
        `${ka.importer.apiErrorPrefix} ${err instanceof Error ? err.message : 'ქსელის შეცდომა'}`
      );
    } finally {
      setLoading(false);
    }
  };

  const updateItem = (id: string, patch: Partial<ParsedNoteItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const selectedCount = items.filter((i) => i.selected).length;

  const handleSaveSelected = () => {
    const chosen = items.filter((i) => i.selected);
    if (chosen.length === 0) return;
    onImportItems(chosen);
    setItems([]);
    setRawText('');
  };

  return (
    <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-5 lg:items-start">
      {/* Left Column: Raw Notes Input + Sample & Parse Actions */}
      <div className="rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-on-surface">{ka.importer.title}</h1>
            <p className="text-xs text-on-surface-variant mt-0.5 leading-relaxed">
              {ka.importer.subtitle}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="ai-notes-input"
              className="text-xs font-semibold text-on-surface-variant"
            >
              {ka.importer.inputLabel}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRawText(ka.importer.sampleText);
                  setError(null);
                }}
                className="text-xs font-semibold text-[#9E5242] dark:text-[#F2B5A7] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>საცდელი ნოუთი</span>
              </button>
              {rawText && (
                <button
                  type="button"
                  onClick={() => {
                    setRawText('');
                    setError(null);
                  }}
                  className="text-xs font-semibold text-on-surface-variant hover:text-conflict inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{ka.importer.clearText}</span>
                </button>
              )}
            </div>
          </div>

          <textarea
            id="ai-notes-input"
            rows={7}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={ka.importer.inputPlaceholder}
            className="w-full p-3.5 rounded-2xl bg-surface-variant text-sm text-on-surface placeholder:text-on-surface-variant/65 leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-conflict-container text-on-conflict-container text-xs font-semibold"
          >
            {error}
          </div>
        )}

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setRawText(ka.importer.sampleText);
              setError(null);
            }}
            className="hidden lg:inline-flex h-11 px-4 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#9E5242] dark:text-[#F2B5A7]" />
            <span>საცდელი ნოუთი</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={handleParse}
            className="flex-1 h-12 lg:h-11 rounded-2xl lg:rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{ka.importer.parsingBtn}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>დაშლა</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Right Column: Parsed Editable Visit Preview Cards */}
      <section className="space-y-3">
        {items.length === 0 ? (
          <div className="hidden lg:flex flex-col items-center justify-center text-center rounded-2xl bg-surface-card border border-dashed border-outline p-10 min-h-[320px] space-y-2.5">
            <div className="w-11 h-11 rounded-2xl bg-primary-container text-primary-deep flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <h2 className="text-sm font-bold text-on-surface">ამოცნობილი ვიზიტები</h2>
            <p className="text-xs text-on-surface-variant max-w-xs leading-relaxed">
              ჩასვით მესიჯები ან შენიშვნები მარცხნივ და დააჭირეთ „დაშლა“ — აქ გამოჩნდება
              სარედაქტირო ბარათები განრიგში შესანახად.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-on-surface">
                ამოცნობილი ვიზიტები ({items.length})
              </h2>
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={handleSaveSelected}
                className="lg:hidden h-9 px-4 rounded-xl bg-fits text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>{ka.importer.saveSelectedBtn(selectedCount)}</span>
              </button>
            </div>

            {items.map((item) => (
              <div
                key={item.id}
                className={`rounded-2xl bg-surface-card border p-4 space-y-3 transition-opacity ${
                  item.selected ? 'border-primary/40' : 'border-outline opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={item.selected}
                      onChange={(e) => updateItem(item.id, { selected: e.target.checked })}
                      className="w-4 h-4 accent-primary-deep rounded"
                    />
                    <input
                      type="text"
                      value={item.clientName}
                      onChange={(e) => updateItem(item.id, { clientName: e.target.value })}
                      className="text-sm font-bold text-on-surface bg-transparent border-b border-transparent focus:border-primary focus:outline-none min-w-0"
                    />
                  </label>

                  <div className="flex items-center gap-1 shrink-0 bg-surface-variant p-0.5 rounded-xl">
                    <button
                      type="button"
                      onClick={() => updateItem(item.id, { destination: 'schedule' })}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        item.destination === 'schedule'
                          ? 'bg-surface-card text-primary-deep shadow-xs'
                          : 'text-on-surface-variant'
                      }`}
                    >
                      <Calendar className="w-3 h-3" />
                      <span>{ka.importer.saveToSchedule}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateItem(item.id, { destination: 'districts' })}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        item.destination === 'districts'
                          ? 'bg-surface-card text-primary-deep shadow-xs'
                          : 'text-on-surface-variant'
                      }`}
                    >
                      <Building2 className="w-3 h-3" />
                      <span>{ka.importer.saveToDistricts}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={item.phone}
                    onChange={(e) => updateItem(item.id, { phone: e.target.value })}
                    placeholder={ka.booking.phoneLabel}
                    className="h-9 px-2.5 rounded-xl bg-surface-variant text-xs text-on-surface"
                  />
                  <input
                    type="text"
                    value={item.city}
                    onChange={(e) => updateItem(item.id, { city: e.target.value })}
                    placeholder={ka.booking.cityLabel}
                    className="h-9 px-2.5 rounded-xl bg-surface-variant text-xs text-on-surface"
                  />
                  <input
                    type="text"
                    value={item.district}
                    onChange={(e) => updateItem(item.id, { district: e.target.value })}
                    placeholder={ka.booking.districtLabel}
                    className="h-9 px-2.5 rounded-xl bg-surface-variant text-xs text-on-surface"
                  />
                  <input
                    type="text"
                    value={item.street}
                    onChange={(e) => updateItem(item.id, { street: e.target.value })}
                    placeholder={ka.booking.streetLabel}
                    className="h-9 px-2.5 rounded-xl bg-surface-variant text-xs text-on-surface"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="date"
                    value={item.date}
                    onChange={(e) => updateItem(item.id, { date: e.target.value })}
                    className="h-9 px-2.5 rounded-xl bg-surface-variant text-xs text-on-surface tabular-nums"
                  />
                  <input
                    type="time"
                    value={item.time}
                    onChange={(e) => updateItem(item.id, { time: e.target.value })}
                    className="h-9 px-2.5 rounded-xl bg-surface-variant text-xs text-on-surface tabular-nums"
                  />
                  <NumericInput
                    min={0}
                    max={5000}
                    fallback={0}
                    allowEmpty
                    value={item.price}
                    onChange={() => {}}
                    onChangeNullable={(val) => updateItem(item.id, { price: val })}
                    placeholder="ფასი ₾"
                    ariaLabel="ფასი ₾"
                    className="h-9 px-2.5 rounded-xl bg-surface-variant text-xs text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {item.services.map((srv, idx) => (
                    <span
                      key={idx}
                      className="px-2.5 py-1 rounded-lg bg-primary-container text-on-primary-container text-[11px] font-semibold"
                    >
                      {srv}
                    </span>
                  ))}
                </div>
              </div>
            ))}

            {/* Full-width Desktop Save CTA */}
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={handleSaveSelected}
              className="hidden lg:flex w-full h-11 rounded-xl bg-fits hover:opacity-95 text-white text-sm font-bold items-center justify-center gap-2 disabled:opacity-50 transition-opacity cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>ყველას შენახვა განრიგში ({selectedCount})</span>
            </button>
          </>
        )}
      </section>
    </div>
  );
};
