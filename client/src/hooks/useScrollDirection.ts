import { useCallback, useEffect, useRef, useState } from 'react';

const TOP_ALWAYS_EXPANDED_PX = 28;
const MIN_HIDE_SCROLL_PX = 52;
const HYSTERESIS_PX = 12;

/**
 * Mobil alt tab bar için kaydırma yönüne duyarlı kompakt mod kancası.
 * - Passive scroll + requestAnimationFrame throttle
 * - 14px histerezis (küçük kıpırdamalarda titremeyi önler)
 * - Üst/alt elastik overscroll (bounce) değerlerini yok sayar
 * - prefers-reduced-motion açıksa kompakt modu devre dışı bırakır
 */
export function useScrollCompact(enabled: boolean, resetKey: string) {
  const [compact, setCompact] = useState(false);
  const anchorYRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  const expand = useCallback(() => {
    setCompact(false);
    anchorYRef.current = typeof window !== 'undefined' ? Math.max(0, window.scrollY) : 0;
  }, []);

  useEffect(() => {
    setCompact(false);
    anchorYRef.current = typeof window !== 'undefined' ? Math.max(0, window.scrollY) : 0;
  }, [resetKey, enabled]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setCompact(false);
      return;
    }

    anchorYRef.current = Math.max(0, window.scrollY);

    const evaluate = () => {
      rafRef.current = null;
      const y = window.scrollY;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

      // Elastik overscroll (negatif veya sayfa sonu aşımı) değerlerini yok say
      if (y < 0 || (maxScroll > 0 && y > maxScroll + 2)) return;

      // Sayfanın en üstünde her zaman genişlemiş kal
      if (y < TOP_ALWAYS_EXPANDED_PX) {
        anchorYRef.current = y;
        setCompact(false);
        return;
      }

      const delta = y - anchorYRef.current;
      if (delta >= HYSTERESIS_PX && y > MIN_HIDE_SCROLL_PX) {
        anchorYRef.current = y;
        setCompact(true);
      } else if (delta <= -HYSTERESIS_PX) {
        anchorYRef.current = y;
        setCompact(false);
      }
    };

    const onScroll = () => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(evaluate);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, [enabled]);

  return { compact, expand };
}
