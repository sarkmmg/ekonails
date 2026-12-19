import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ServiceItem } from '../types';
import { ka } from '../locales/ka';

interface ServicesSettingsViewProps {
  services: ServiceItem[];
  ownerId: string;
  onAddServiceAtTop: (service: ServiceItem) => void;
  onUpdateService: (service: ServiceItem) => void;
  onDeleteService: (serviceId: string) => void;
}

export const ServicesSettingsView: React.FC<ServicesSettingsViewProps> = ({
  services,
  ownerId,
  onAddServiceAtTop,
  onUpdateService,
  onDeleteService,
}) => {
  const [focusId, setFocusId] = useState<string | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (focusId && inputRefs.current[focusId]) {
      inputRefs.current[focusId]?.focus();
      inputRefs.current[focusId]?.select();
      setFocusId(null);
    }
  }, [focusId, services]);

  const handleAddTop = () => {
    const minOrder = services.reduce((min, s) => Math.min(min, s.sortOrder), 0);
    const id = `srv-${Date.now()}`;
    const created: ServiceItem = {
      id,
      ownerId,
      name: '',
      durationMinutes: 60,
      bufferMinutes: 10,
      price: 50,
      sortOrder: minOrder - 1,
    };
    onAddServiceAtTop(created);
    setFocusId(id);
  };

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-on-surface-variant">
          {ka.settings.servicesActiveCount(services.length)}
        </span>
        <button
          type="button"
          onClick={handleAddTop}
          className="h-10 px-4 rounded-2xl bg-primary-deep text-on-primary-deep text-sm font-bold inline-flex items-center gap-1.5 shadow-xs hover:opacity-95 transition-opacity"
        >
          <Plus className="w-4 h-4" />
          <span>{ka.services.addServiceBtn}</span>
        </button>
      </div>

      <div className="space-y-3">
        {services.map((srv) => (
          <div
            key={srv.id}
            className="rounded-3xl bg-surface-card border border-outline p-4 space-y-3 shadow-[0_1px_2px_rgba(44,34,30,0.04)]"
          >
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <label className="sr-only">{ka.services.nameLabel}</label>
                <input
                  ref={(el) => {
                    inputRefs.current[srv.id] = el;
                  }}
                  type="text"
                  value={srv.name}
                  placeholder={ka.services.namePlaceholder}
                  onChange={(e) => onUpdateService({ ...srv, name: e.target.value })}
                  className="w-full h-11 px-3.5 rounded-2xl bg-surface-variant text-sm font-bold text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <button
                type="button"
                onClick={() => onDeleteService(srv.id)}
                aria-label={ka.services.deleteServiceAria(srv.name || ka.services.nameLabel)}
                className="w-11 h-11 rounded-2xl bg-conflict-container text-conflict flex items-center justify-center shrink-0 hover:opacity-90 transition-opacity"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  {ka.services.durationLabel}
                </label>
                <input
                  type="number"
                  min={5}
                  max={600}
                  step={5}
                  value={srv.durationMinutes}
                  onChange={(e) =>
                    onUpdateService({
                      ...srv,
                      durationMinutes: Math.max(5, Number(e.target.value) || 5),
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-surface-variant text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  {ka.services.bufferLabel}
                </label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  step={5}
                  value={srv.bufferMinutes}
                  onChange={(e) =>
                    onUpdateService({
                      ...srv,
                      bufferMinutes: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-surface-variant text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
                  {ka.services.priceLabel}
                </label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={5}
                  value={srv.price}
                  onChange={(e) =>
                    onUpdateService({
                      ...srv,
                      price: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-surface-variant text-sm font-bold text-primary-deep tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
