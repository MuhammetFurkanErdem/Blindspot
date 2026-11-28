import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { api, type TicketDetail } from '../api.js';
import { OmrScannerModal, type ScannedStudentRow } from '../components/OmrScannerModal.js';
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

export function EntryPage({ ticketId, navigate }: Props) {
  const [data, setData] = useState<TicketDetail | null>(null);
  const [grid, setGrid] = useState<string[][]>([]);
  const [saving, setSaving] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [omrOpen, setOmrOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRefs = useRef<(HTMLInputElement | null)[][]>([]);

  useEffect(() => {
    api
      .getTicket(ticketId)
      .then((d) => {
        setData(d);
        setGrid(
          responsesToGrid(
            d.responses,
            d.ticket.studentCount,
            d.items.map((i) => i.id)
          )
        );
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Bilet yüklenemedi.'));
  }, [ticketId]);

  const summary = useMemo(() => summarizeGrid(grid), [grid]);
  const rows = grid.length;
  const cols = data?.items.length ?? 0;

  function focusCell(r: number, c: number) {
    const el = inputRefs.current[r]?.[c];
    if (el) {
      el.focus();
      el.select();
    }
  }

  function updateCell(r: number, c: number, raw: string) {
    setNotice(null);
    const parsed = parseCell(raw);
    const display = parsed.kind === 'ok' ? formatCell(parsed.option, parsed.confidence) : raw.toLocaleUpperCase('tr-TR');
    setGrid((prev) => {
      const next = prev.map((row, idx) => (idx === r ? [...row] : row));
      next[r][c] = display;
      return next;
    });
    // Geçerli 2 karakterli kod girildiğinde otomatik sonraki hücreye geç
    if (parsed.kind === 'ok') {
      const [nr, nc] = moveCell(r, c, rows, cols, 'next');
      if (nr !== r || nc !== c) focusCell(nr, nc);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>, r: number, c: number) {
    let nav: NavKey | null = null;
    if (e.key === 'Enter') nav = e.shiftKey ? 'prev' : 'next';
    else if (e.key === 'Tab') nav = e.shiftKey ? 'prev' : 'next';
    else if (e.key === 'ArrowUp') nav = 'up';
    else if (e.key === 'ArrowDown') nav = 'down';
    else if (e.key === 'ArrowLeft') nav = 'left';
    else if (e.key === 'ArrowRight') nav = 'right';
    else if (e.key === 'Backspace' && grid[r][c] === '') nav = 'prev';

    if (nav) {
      e.preventDefault();
      const [nr, nc] = moveCell(r, c, rows, cols, nav);
      focusCell(nr, nc);
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>, r: number, c: number) {
    const text = e.clipboardData.getData('text');
    if (!isMultiPaste(text)) return;
    e.preventDefault();
    const tokens = parseRow(text);
    setGrid((prev) => {
      const next = prev.map((row) => [...row]);
      let rr = r;
      let cc = c;
      for (const tok of tokens) {
        if (rr >= rows) break;
        next[rr][cc] = tok.kind === 'ok' ? formatCell(tok.option, tok.confidence) : tok.kind === 'empty' ? '' : '?';
        const [nr, nc] = moveCell(rr, cc, rows, cols, 'next');
        if (nr === rr && nc === cc) break;
        rr = nr;
        cc = nc;
      }
      return next;
    });
  }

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

  function applyOmrRows(scanned: ScannedStudentRow[]) {
    setGrid((prev) => {
      const next = prev.map((row) => [...row]);
      for (const s of scanned) {
        const rIdx = s.studentNo - 1;
        if (rIdx < 0 || rIdx >= next.length) continue;
        s.codes.forEach((code, cIdx) => {
          if (cIdx < next[rIdx].length) next[rIdx][cIdx] = code;
        });
      }
      return next;
    });
    setOmrOpen(false);
    const nums = scanned.map((s) => `#${s.studentNo}`).join(', ');
    setNotice(`OMR taraması tamamlandı: ${scanned.length} öğrenci (${nums}) ızgaraya aktarıldı. Kaydetmeyi unutmayın.`);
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
    return <div className="mx-auto max-w-3xl rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>;
  }
  if (!data) return <div className="py-12 text-center text-sm text-slate-500">Veri giriş ekranı hazırlanıyor...</div>;

  const totalCells = rows * cols;
  const pct = totalCells ? Math.round((summary.filled / totalCells) * 100) : 0;
  const invalidTotal = summary.errors + summary.partial;

  return (
    <div className="space-y-4">
      {/* Üst kontrol ve kısayol rehberi */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              {data.ticket.classLabel} — Hızlı Veri Girişi
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Fare kullanmadan klavyeden <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold">A3</kbd>,{' '}
              <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold">B1</kbd>,{' '}
              <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold">C2</kbd> yazın — otomatik sonraki hücreye geçer.
              <span className="ml-1 text-slate-400">(1: Emin değilim, 2: Kısmen, 3: Eminim · Boş: cevap yok)</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOmrOpen(true)}
              disabled={saving}
              className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
            >
              📷 Optik Form Tara (OMR)
            </button>
            <button
              type="button"
              onClick={loadDemoClass}
              disabled={loadingDemo || saving}
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {loadingDemo ? 'Yükleniyor...' : '⚡ Demo Sınıfını Yükle'}
            </button>
            <button
              type="button"
              onClick={() => save(false)}
              disabled={saving || invalidTotal > 0}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              Kaydet
            </button>
            <button
              type="button"
              onClick={() => save(true)}
              disabled={saving || invalidTotal > 0}
              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Kaydediliyor...' : 'Kaydet ve Karar Paneline Geç →'}
            </button>
          </div>
        </div>

        {/* İlerleme ve durum özeti */}
        <div className="mt-4 flex flex-wrap items-center gap-4 text-xs">
          <div className="flex min-w-[200px] flex-1 items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${pct}%` }} />
            </div>
            <span className="font-semibold text-slate-700">
              {summary.filled}/{totalCells} ({pct}%)
            </span>
          </div>
          <span className="text-slate-600">
            Tamamlanan öğrenci: <strong>{summary.completeStudents}/{rows}</strong>
          </span>
          {invalidTotal > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = summary.errorCells[0];
                if (first) focusCell(first[0], first[1]);
              }}
              className="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-800 hover:bg-rose-200"
            >
              {invalidTotal} hatalı/eksik hücreye git →
            </button>
          )}
        </div>

        {notice && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
            {notice}
          </div>
        )}
        {error && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}
      </section>

      {/* Izgara tablosu */}
      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
              <th className="sticky left-0 z-10 w-24 bg-slate-50 px-3 py-2.5 font-semibold">Yoklama No</th>
              {data.items.map((item, idx) => (
                <th key={item.id} className="px-2 py-2.5 text-center font-semibold" title={item.stem}>
                  <div>S{idx + 1}</div>
                  <div className="text-[10px] font-normal text-slate-500">{item.context}</div>
                </th>
              ))}
              <th className="w-20 px-3 py-2.5 text-right font-semibold">Durum</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {grid.map((row, r) => {
              const rowParsed = row.map(parseCell);
              const rowOk = rowParsed.filter((p) => p.kind === 'ok').length;
              const rowBad = rowParsed.some((p) => p.kind === 'error' || p.kind === 'partial');
              return (
                <tr key={r} className="hover:bg-slate-50/70">
                  <td className="sticky left-0 z-10 bg-white px-3 py-1.5 font-mono font-semibold text-slate-700">
                    #{r + 1}
                  </td>
                  {row.map((val, c) => {
                    const p = rowParsed[c];
                    const cls =
                      p.kind === 'ok'
                        ? 'border-emerald-300 bg-emerald-50/40 text-slate-900'
                        : p.kind === 'partial'
                          ? 'border-amber-400 bg-amber-50 text-amber-900'
                          : p.kind === 'error'
                            ? 'border-rose-500 bg-rose-50 text-rose-900'
                            : 'border-slate-200 bg-white text-slate-900';
                    const title =
                      p.kind === 'error'
                        ? p.message
                        : p.kind === 'partial'
                          ? 'Güven düzeyi girin (1, 2 veya 3)'
                          : 'Örn. A3';
                    return (
                      <td key={c} className="px-1.5 py-1 text-center">
                        <input
                          ref={(el) => {
                            if (!inputRefs.current[r]) inputRefs.current[r] = [];
                            inputRefs.current[r][c] = el;
                          }}
                          type="text"
                          inputMode="text"
                          maxLength={3}
                          value={val}
                          title={title}
                          aria-label={`Öğrenci ${r + 1}, Soru ${c + 1}`}
                          placeholder="—"
                          onChange={(e) => updateCell(r, c, e.target.value)}
                          onKeyDown={(e) => handleKeyDown(e, r, c)}
                          onPaste={(e) => handlePaste(e, r, c)}
                          className={`w-16 rounded-md border px-2 py-1 text-center font-mono text-sm font-semibold uppercase focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 ${cls}`}
                        />
                      </td>
                    );
                  })}
                  <td className="px-3 py-1.5 text-right font-mono text-[11px]">
                    {rowBad ? (
                      <span className="font-semibold text-rose-600">Hata</span>
                    ) : rowOk === cols ? (
                      <span className="font-semibold text-emerald-700">Tamam</span>
                    ) : (
                      <span className="text-slate-400">
                        {rowOk}/{cols}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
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
