import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { api, type TicketDetail } from '../api.js';
import { OmrScannerModal, type ScannedStudentRow } from '../components/OmrScannerModal.js';
import { BtnSpinner, ChevronRight } from '../components/IosControls.js';
import {
  formatCell,
  gridToResponses,
  isMultiPaste,
  moveCell,
  parseCell,
  parseRow,
  responsesToGrid,
  summarizeGrid,
  type NavKey,
} from '../../../shared/entryParser.js';

interface Props {
  ticketId: number;
  navigate: (hash: string) => void;
}

interface EntryRowProps {
  rowIndex: number;
  row: string[];
  cols: number;
  registerInput: (r: number, c: number, el: HTMLInputElement | null) => void;
  onCellChange: (r: number, c: number, raw: string) => void;
  onCellKeyDown: (e: KeyboardEvent<HTMLInputElement>, r: number, c: number) => void;
  onCellPaste: (e: ClipboardEvent<HTMLInputElement>, r: number, c: number) => void;
}

/**
 * Memoize edilmiş öğrenci satırı: 30×6 (180 hücre) ızgarada yazarken
 * yalnızca değişen satır yeniden render edilir.
 */
const EntryRow = memo(function EntryRow({
  rowIndex,
  row,
  cols,
  registerInput,
  onCellChange,
  onCellKeyDown,
  onCellPaste,
}: EntryRowProps) {
  const parsed = row.map(parseCell);
  const okCount = parsed.filter((p) => p.kind === 'ok').length;
  const hasBad = parsed.some((p) => p.kind === 'error' || p.kind === 'partial');

  return (
    <tr className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
      <td className="sticky left-0 z-10 border-r border-black/5 bg-white px-3 py-1.5 font-mono font-semibold text-slate-700 dark:border-white/10 dark:bg-[#111827] dark:text-slate-200">
        #{rowIndex + 1}
      </td>
      {row.map((val, c) => {
        const p = parsed[c];
        const cls =
          p.kind === 'ok'
            ? 'border-emerald-400/70 bg-emerald-50/50 text-slate-900 dark:border-emerald-500/40 dark:bg-emerald-950/30 dark:text-emerald-100'
            : p.kind === 'partial'
              ? 'border-amber-400 bg-amber-50 text-amber-950 dark:border-amber-500/60 dark:bg-amber-950/40 dark:text-amber-200'
              : p.kind === 'error'
                ? 'border-rose-500 bg-rose-50 text-rose-950 dark:border-rose-500/70 dark:bg-rose-950/40 dark:text-rose-200'
                : 'border-slate-200 bg-white text-slate-900 dark:border-white/10 dark:bg-slate-900/70 dark:text-slate-100';
        const title =
          p.kind === 'error'
            ? p.message
            : p.kind === 'partial'
              ? 'Güven düzeyi girin (1, 2 veya 3)'
              : 'Örn. A3';
        return (
          <td key={c} className="px-1.5 py-1 text-center">
            <input
              ref={(el) => registerInput(rowIndex, c, el)}
              type="text"
              inputMode="text"
              maxLength={3}
              value={val}
              title={title}
              aria-label={`Öğrenci ${rowIndex + 1}, Soru ${c + 1}`}
              placeholder="—"
              onChange={(e) => onCellChange(rowIndex, c, e.target.value)}
              onKeyDown={(e) => onCellKeyDown(e, rowIndex, c)}
              onPaste={(e) => onCellPaste(e, rowIndex, c)}
              className={`w-14 rounded-md border px-2 py-1 text-center font-mono text-sm font-semibold uppercase transition-colors focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 sm:w-16 dark:focus:border-white/60 dark:focus:ring-white/15 ${cls}`}
            />
          </td>
        );
      })}
      <td className="px-3 py-1.5 text-right font-mono text-[11px] whitespace-nowrap">
        {hasBad ? (
          <span className="font-semibold text-rose-600 dark:text-rose-400">Hata</span>
        ) : okCount === cols ? (
          <span className="font-semibold text-emerald-700 dark:text-emerald-400">Tamam</span>
        ) : (
          <span className="text-slate-400 dark:text-slate-500">
            {okCount}/{cols}
          </span>
        )}
      </td>
    </tr>
  );
});

export function EntryPage({ ticketId, navigate }: Props) {
  const [data, setData] = useState<TicketDetail | null>(null);
  const [grid, setGrid] = useState<string[][]>([]);
  const [saving, setSaving] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [omrOpen, setOmrOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRefs = useRef<(HTMLInputElement | null)[][]>([]);
  const dimsRef = useRef({ rows: 0, cols: 0 });

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setNotice(null);
    api
      .getTicket(ticketId)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        const initial = responsesToGrid(
          d.responses,
          d.ticket.studentCount,
          d.items.map((i) => i.id)
        );
        dimsRef.current = { rows: initial.length, cols: d.items.length };
        setGrid(initial);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Quiz yüklenemedi.');
      });
    return () => {
      cancelled = true;
    };
  }, [ticketId]);

  const summary = useMemo(() => summarizeGrid(grid), [grid]);
  const rows = grid.length;
  const cols = data?.items.length ?? 0;

  const registerInput = useCallback((r: number, c: number, el: HTMLInputElement | null) => {
    if (!inputRefs.current[r]) inputRefs.current[r] = [];
    inputRefs.current[r][c] = el;
  }, []);

  const focusCell = useCallback((r: number, c: number) => {
    const el = inputRefs.current[r]?.[c];
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  const handleCellChange = useCallback(
    (r: number, c: number, raw: string) => {
      setNotice(null);
      const parsed = parseCell(raw);
      const display = parsed.kind === 'ok' ? formatCell(parsed.option, parsed.confidence) : raw.toLocaleUpperCase('tr-TR');
      setGrid((prev) => {
        if (prev[r]?.[c] === display) return prev;
        const next = [...prev];
        const nextRow = [...prev[r]];
        nextRow[c] = display;
        next[r] = nextRow;
        return next;
      });
      if (parsed.kind === 'ok') {
        const { rows: rCount, cols: cCount } = dimsRef.current;
        const [nr, nc] = moveCell(r, c, rCount, cCount, 'next');
        if (nr !== r || nc !== c) focusCell(nr, nc);
      }
    },
    [focusCell]
  );

  const handleCellKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
      let nav: NavKey | null = null;
      if (e.key === 'Enter' || e.key === 'Tab') nav = e.shiftKey ? 'prev' : 'next';
      else if (e.key === 'ArrowUp') nav = 'up';
      else if (e.key === 'ArrowDown') nav = 'down';
      else if (e.key === 'ArrowLeft') nav = 'left';
      else if (e.key === 'ArrowRight') nav = 'right';
      else if (e.key === 'Backspace' && e.currentTarget.value === '') nav = 'prev';

      if (nav) {
        e.preventDefault();
        const { rows: rCount, cols: cCount } = dimsRef.current;
        const [nr, nc] = moveCell(r, c, rCount, cCount, nav);
        focusCell(nr, nc);
      }
    },
    [focusCell]
  );

  const handleCellPaste = useCallback((e: ClipboardEvent<HTMLInputElement>, r: number, c: number) => {
    const text = e.clipboardData.getData('text');
    if (!isMultiPaste(text)) return;
    e.preventDefault();
    const tokens = parseRow(text);
    const { rows: rCount, cols: cCount } = dimsRef.current;
    setGrid((prev) => {
      const next = prev.map((row) => [...row]);
      let rr = r;
      let cc = c;
      for (const tok of tokens) {
        if (rr >= rCount) break;
        next[rr][cc] = tok.kind === 'ok' ? formatCell(tok.option, tok.confidence) : tok.kind === 'empty' ? '' : '?';
        const [nr, nc] = moveCell(rr, cc, rCount, cCount, 'next');
        if (nr === rr && nc === cc) break;
        rr = nr;
        cc = nc;
      }
      return next;
    });
  }, []);

  async function save(goToDashboard: boolean) {
    if (!data) return;
    setError(null);
    setNotice(null);
    const { responses, invalid } = gridToResponses(
      grid,
      data.items.map((i) => i.id)
    );
    if (invalid > 0) {
      setError(`${invalid} hücrede hatalı veya eksik giriş var. Önce kırmızı/sarı hücreleri düzeltin.`);
      const first = summary.errorCells[0];
      if (first) focusCell(first[0], first[1]);
      return;
    }
    setSaving(true);
    try {
      const res = await api.saveResponses(ticketId, responses, true);
      if (goToDashboard) {
        navigate(`#/tickets/${ticketId}/dashboard`);
      } else {
        setNotice(`Kaydedildi (${res.total} yanıt).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıt başarısız.');
    } finally {
      setSaving(false);
    }
  }

  async function applyOmrRows(scanned: ScannedStudentRow[]) {
    if (!data) return;
    setError(null);
    setNotice(null);

    const nextGrid = grid.map((row) => [...row]);
    let appliedCells = 0;
    const appliedNums: number[] = [];
    let firstUpdatedRowIdx: number | null = null;

    for (const s of scanned) {
      const rIdx = s.studentNo - 1;
      if (rIdx < 0 || rIdx >= nextGrid.length) continue;
      let studentFilled = 0;
      s.codes.forEach((rawCode, cIdx) => {
        const clean = rawCode.trim().toLocaleUpperCase('tr-TR');
        if (clean && cIdx < nextGrid[rIdx].length) {
          nextGrid[rIdx][cIdx] = clean;
          studentFilled++;
          appliedCells++;
        }
      });
      if (studentFilled > 0) {
        if (!appliedNums.includes(s.studentNo)) appliedNums.push(s.studentNo);
        if (firstUpdatedRowIdx === null) firstUpdatedRowIdx = rIdx;
      }
    }

    setOmrOpen(false);

    if (appliedCells === 0) {
      setError('Taranan kâğıtlarda tabloya aktarılacak işaretli cevap bulunamadı. Tekrar tarayın veya yanıtları elle girin.');
      return;
    }

    setGrid(nextGrid);

    if (firstUpdatedRowIdx !== null) {
      const targetRow = firstUpdatedRowIdx;
      requestAnimationFrame(() => {
        const el = inputRefs.current[targetRow]?.[0];
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }

    const nums = appliedNums.map((n) => `#${n}`).join(', ');
    const itemIds = data.items.map((i) => i.id);
    const { responses, invalid } = gridToResponses(nextGrid, itemIds);

    if (invalid === 0 && responses.length > 0) {
      setSaving(true);
      try {
        await api.saveResponses(ticketId, responses, true);
        setNotice(
          `Tarama aktarıldı ve kaydedildi: ${appliedNums.length} öğrenci (${nums} · ${appliedCells} yanıt) tabloya eklendi.`
        );
      } catch (err) {
        setNotice(
          `Tarama tabloya eklendi (${nums} · ${appliedCells} yanıt), ancak otomatik kayıt yapılamadı — Kaydet'e basın.`
        );
        setError(err instanceof Error ? err.message : 'Otomatik kayıt başarısız.');
      } finally {
        setSaving(false);
      }
    } else {
      setNotice(
        `Tarama tabloya eklendi: ${appliedNums.length} öğrenci (${nums} · ${appliedCells} hücre). Eksik/sarı hücreleri tamamlayıp Kaydet'e basın.`
      );
    }
  }

  async function loadDemoClass() {
    if (!data) return;
    setError(null);
    setNotice(null);
    setLoadingDemo(true);
    try {
      const demo = await api.getDemoClass(data.objective.id);
      const validForTicket = demo.responses.filter((r) => r.studentNo <= data.ticket.studentCount);
      const itemIds = data.items.map((i) => i.id);
      const newGrid = responsesToGrid(validForTicket, data.ticket.studentCount, itemIds);
      setGrid(newGrid);
      const { responses } = gridToResponses(newGrid, itemIds);
      await api.saveResponses(ticketId, responses, true);
      setNotice(`Demo sınıfı yüklendi ve kaydedildi (${validForTicket.length} yanıt). Karar Paneline geçebilirsiniz.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo verisi yüklenemedi.');
    } finally {
      setLoadingDemo(false);
    }
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
        {error}
      </div>
    );
  }
  if (!data) {
    return <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Veri giriş ekranı hazırlanıyor...</div>;
  }

  const totalCells = rows * cols;
  const pct = totalCells ? Math.round((summary.filled / totalCells) * 100) : 0;
  const invalidTotal = summary.errors + summary.partial;

  return (
    <div className="space-y-4">
      {/* Üst kontrol ve kısayol rehberi */}
      <section className="ios-card">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              {data.ticket.classLabel} — Hızlı Veri Girişi
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Klavyeden{' '}
              <kbd className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-800 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200">
                A3
              </kbd>
              ,{' '}
              <kbd className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-800 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200">
                B1
              </kbd>
              ,{' '}
              <kbd className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-800 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200">
                C2
              </kbd>{' '}
              yazın — otomatik sonraki hücreye geçer. (1: Emin değilim, 2: Kısmen, 3: Eminim)
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={() => setOmrOpen(true)}
              disabled={saving}
              className="btn-tinted w-full sm:w-auto"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
                <rect x="7" y="7" width="10" height="10" rx="1" />
              </svg>
              <span>Anında Tara (Kamera / AI)</span>
            </button>
            <button
              type="button"
              onClick={loadDemoClass}
              disabled={loadingDemo || saving}
              data-loading={loadingDemo ? 'true' : undefined}
              className="btn-glass btn-sm w-full sm:w-auto"
            >
              {loadingDemo && <BtnSpinner />}
              <span className="btn-label">Demo Sınıfını Yükle</span>
            </button>
            <button
              type="button"
              onClick={() => save(false)}
              disabled={saving || invalidTotal > 0}
              className="btn-glass btn-sm w-full sm:w-auto"
            >
              Kaydet
            </button>
            <button
              type="button"
              onClick={() => save(true)}
              disabled={saving || invalidTotal > 0}
              data-loading={saving ? 'true' : undefined}
              className="btn-primary w-full sm:w-auto"
            >
              {saving && <BtnSpinner />}
              <span className="btn-label">Kaydet ve Sonuçlara Geç</span>
              {!saving && <ChevronRight />}
            </button>
          </div>
        </div>

        {/* İlerleme ve durum özeti */}
        <div className="mt-4 flex flex-wrap items-center gap-4 text-xs">
          <div className="flex min-w-[180px] flex-1 items-center gap-2.5">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-slate-900 transition-all dark:bg-white"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
              {summary.filled}/{totalCells} ({pct}%)
            </span>
          </div>
          <span className="text-slate-600 dark:text-slate-400">
            Tamamlanan öğrenci: <strong className="text-slate-900 dark:text-white">{summary.completeStudents}/{rows}</strong>
          </span>
          {invalidTotal > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = summary.errorCells[0];
                if (first) focusCell(first[0], first[1]);
              }}
              className="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-800 hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-200"
            >
              {invalidTotal} hatalı/eksik hücreye git →
            </button>
          )}
        </div>

        {notice && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200">
            {notice}
          </div>
        )}
        {error && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
            {error}
          </div>
        )}
      </section>

      {/* Izgara tablosu — mobilde yatay kaydırılabilir, Yoklama No sola sabit */}
      <section className="overflow-x-auto rounded-3xl border border-slate-900/6 bg-white shadow-[0_6px_26px_rgba(15,23,42,0.05)] dark:border-white/10 dark:bg-[#111827]">
        <table className="w-full min-w-[520px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-black/5 bg-slate-50/90 text-slate-700 dark:border-white/10 dark:bg-slate-900/90 dark:text-slate-300">
              <th className="sticky left-0 z-10 w-24 border-r border-black/5 bg-slate-50 px-3 py-2.5 font-semibold dark:border-white/10 dark:bg-slate-900">
                Yoklama No
              </th>
              {data.items.map((item, idx) => (
                <th key={item.id} className="px-2 py-2.5 text-center font-semibold" title={item.stem}>
                  <div>S{idx + 1}</div>
                  <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">{item.context}</div>
                </th>
              ))}
              <th className="w-20 px-3 py-2.5 text-right font-semibold">Durum</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/5 dark:divide-white/5">
            {grid.map((row, r) => (
              <EntryRow
                key={r}
                rowIndex={r}
                row={row}
                cols={cols}
                registerInput={registerInput}
                onCellChange={handleCellChange}
                onCellKeyDown={handleCellKeyDown}
                onCellPaste={handleCellPaste}
              />
            ))}
          </tbody>
        </table>
      </section>

      {omrOpen && (
        <OmrScannerModal
          itemCount={cols}
          studentCount={rows}
          onApply={applyOmrRows}
          onClose={() => setOmrOpen(false)}
        />
      )}
    </div>
  );
}
