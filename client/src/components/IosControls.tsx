import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SelectHTMLAttributes } from 'react';

export function ChevronRight({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

export function ChevronLeft({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

export function ChevronDown({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function BtnSpinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

/**
 * iOS 26 Switch bileşeni: 51×31px hap + 27px yaylanan beyaz düğme.
 * Etiket solda, tüm satır en az 44px dokunma alanına sahiptir.
 */
export function IosSwitch({
  label,
  checked,
  onChange,
  className = '',
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  className?: string;
}) {
  return (
    <div
      onClick={() => onChange(!checked)}
      className={`inline-flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-full px-3.5 py-1.5 select-none ${className}`}
    >
      <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          onChange(!checked);
        }}
        className="ios-switch-track"
      >
        <span className="ios-switch-knob" />
      </button>
    </div>
  );
}

/** İnce chevron ok ikonuyla iOS tarzı select sarmalayıcı */
export function IosSelect({ className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select {...props} className={`ios-select appearance-none py-0 leading-normal ${className}`}>
        {children}
      </select>
      <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-slate-500 dark:text-slate-400">
        <ChevronDown className="h-4 w-4" />
      </span>
    </div>
  );
}

/**
 * iOS Liquid Glass Segmented Control — kayan cam kapsüllü segment seçici.
 */
export function IosSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [ind, setInd] = useState({ x: 0, w: 0, ready: false });

  const measure = useCallback(() => {
    const idx = options.findIndex((o) => o.value === value);
    const btn = btnRefs.current[idx];
    if (!btn) return;
    setInd({ x: btn.offsetLeft, w: btn.offsetWidth, ready: btn.offsetWidth > 0 });
  }, [options, value]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(track);
    btnRefs.current.forEach((b) => b && ro.observe(b));
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  return (
    <div className={`no-scrollbar max-w-full overflow-x-auto ${className}`}>
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        className="liquid-glass-surface inline-flex rounded-full p-1"
      >
        <div ref={trackRef} className="relative flex items-center gap-0.5">
          <span
            aria-hidden="true"
            className="liquid-glass-capsule liquid-glass-capsule-desktop pointer-events-none absolute inset-y-0 left-0 rounded-full"
            style={{
              transform: `translateX(${ind.x}px)`,
              width: `${ind.w}px`,
              opacity: ind.ready ? 1 : 0,
            }}
          />
          {options.map((opt, idx) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                ref={(el) => {
                  btnRefs.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange(opt.value)}
                className={`relative z-10 rounded-full px-3 py-1.5 text-xs whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 ${
                  active
                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                    : 'font-medium text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
