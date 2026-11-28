import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { decodeOmrImage, type OmrResult, type RgbaImage } from '../../../shared/omrEngine.js';
import { renderSyntheticOmr, type SyntheticAnswer } from '../../../shared/omrSynthetic.js';
import { formatCell } from '../../../shared/entryParser.js';
import { OPTION_LABELS, type Confidence, type OptionLabel } from '../../../shared/types.js';

export interface ScannedStudentRow {
  studentNo: number;
  codes: string[];
}

interface Props {
  itemCount: number;
  studentCount: number;
  onApply: (rows: ScannedStudentRow[]) => void;
  onClose: () => void;
}

interface ScanEntry {
  id: string;
  label: string;
  image: RgbaImage;
  result: OmrResult;
  studentNo: string;
  codes: string[];
}

const MAX_DIM = 1400;

function captureToRgba(source: HTMLImageElement | HTMLVideoElement, srcW: number, srcH: number): RgbaImage {
  const scale = Math.min(1, MAX_DIM / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(source, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  return { width, height, data: imgData.data };
}

function fileToImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`"${file.name}" okunamadı.`));
    };
    img.src = url;
  });
}

function buildScanEntry(id: string, label: string, image: RgbaImage, itemCount: number): ScanEntry {
  const result = decodeOmrImage(image, itemCount);
  const codes = result.questions.map((q) => {
    if (q.option && q.confidence) return formatCell(q.option, q.confidence);
    if (q.option) return q.option;
    return '';
  });
  return {
    id,
    label,
    image,
    result,
    studentNo: result.studentNo !== null ? String(result.studentNo) : '',
    codes,
  };
}

function drawOverlay(canvas: HTMLCanvasElement, entry: ScanEntry) {
  const { image, result } = entry;
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const imgData = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
  ctx.putImageData(imgData, 0, 0);

  const { tl, tr, br, bl } = result.corners;
  ctx.strokeStyle = result.fiducialsFound ? '#10b981' : '#f59e0b';
  ctx.lineWidth = Math.max(2, image.width / 320);
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.stroke();

  for (const pt of [tl, tr, br, bl]) {
    ctx.fillStyle = result.fiducialsFound ? '#10b981' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(4, image.width / 150), 0, Math.PI * 2);
    ctx.fill();
  }

  const allSamples = [
    ...result.tensSamples.map((s) => ({ s, amb: result.studentNoStatus === 'ambiguous' })),
    ...result.onesSamples.map((s) => ({ s, amb: result.studentNoStatus === 'ambiguous' })),
    ...result.questions.flatMap((q) => [
      ...q.optionSamples.map((s) => ({ s, amb: q.optionStatus === 'ambiguous' })),
      ...q.confidenceSamples.map((s) => ({ s, amb: q.confidenceStatus === 'ambiguous' })),
    ]),
  ];

  const r = Math.max(5, image.width / 100);
  for (const { s, amb } of allSamples) {
    if (!s.marked) continue;
    ctx.strokeStyle = amb ? '#f59e0b' : '#059669';
    ctx.fillStyle = amb ? 'rgba(245,158,11,0.28)' : 'rgba(16,185,129,0.28)';
    ctx.lineWidth = Math.max(2, image.width / 360);
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

export function OmrScannerModal({ itemCount, studentCount, onApply, onClose }: Props) {
  const [scans, setScans] = useState<ScanEntry[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [simStudentNo, setSimStudentNo] = useState(1);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);

  const active = scans[activeIdx] ?? null;

  useEffect(() => {
    if (active && overlayRef.current) drawOverlay(overlayRef.current, active);
  }, [active]);

  useEffect(() => {
    return () => stopCamera();
  }, []);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOn(false);
  }

  async function startCamera() {
    setCameraError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Tarayıcı kamera erişimini desteklemiyor; fotoğraf yükleyebilirsiniz.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError('Kamera açılamadı (izin reddedildi veya cihazda kamera yok). Fotoğraf yükleyebilirsiniz.');
    }
  }

  function captureFromCamera() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const rgba = captureToRgba(v, v.videoWidth, v.videoHeight);
    const entry = buildScanEntry(`cam-${Date.now()}`, `Kamera #${scans.length + 1}`, rgba, itemCount);
    setScans((prev) => {
      const next = [...prev, entry];
      setActiveIdx(next.length - 1);
      return next;
    });
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setBusy(true);
    setCameraError(null);
    try {
      const added: ScanEntry[] = [];
      for (const file of files) {
        const img = await fileToImage(file);
        const rgba = captureToRgba(img, img.naturalWidth, img.naturalHeight);
        added.push(buildScanEntry(`file-${Date.now()}-${Math.random()}`, file.name, rgba, itemCount));
      }
      setScans((prev) => {
        const next = [...prev, ...added];
        setActiveIdx(prev.length);
        return next;
      });
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Görsel işlenemedi.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  function runSimulatedScan() {
    const no = Math.max(1, Math.min(studentCount, simStudentNo));
    const answers: SyntheticAnswer[] = Array.from({ length: itemCount }, (_, i) => ({
      option: OPTION_LABELS[(no + i * 2) % 4] as OptionLabel,
      confidence: (((no + i) % 3) + 1) as Confidence,
    }));
    const rgba = renderSyntheticOmr({
      studentNo: no,
      answers,
      rotateDeg: ((no % 5) - 2) * 1.1,
      skewX: 0.02,
      padding: 24,
    });
    const entry = buildScanEntry(`sim-${Date.now()}`, `Örnek Optik (#${no})`, rgba, itemCount);
    setScans((prev) => {
      const next = [...prev, entry];
      setActiveIdx(next.length - 1);
      return next;
    });
    setSimStudentNo((prev) => (prev >= studentCount ? 1 : prev + 1));
  }

  function updateActive(patch: Partial<Pick<ScanEntry, 'studentNo' | 'codes'>>) {
    setScans((prev) => prev.map((s, i) => (i === activeIdx ? { ...s, ...patch } : s)));
  }

  function removeScan(idx: number) {
    setScans((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setActiveIdx(Math.max(0, Math.min(activeIdx, next.length - 1)));
      return next;
    });
  }

  function commitAll() {
    const valid: ScannedStudentRow[] = [];
    for (const s of scans) {
      const n = Number(s.studentNo);
      if (Number.isInteger(n) && n >= 1 && n <= studentCount) {
        valid.push({ studentNo: n, codes: s.codes });
      }
    }
    if (valid.length === 0) {
      setCameraError(`Aktarılacak geçerli Yoklama No (1–${studentCount}) bulunamadı.`);
      return;
    }
    stopCamera();
    onApply(valid);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-xl dark:border-white/10 dark:bg-[#111827]">
        {/* Başlık */}
        <header className="flex items-center justify-between border-b border-black/5 px-5 py-3.5 dark:border-white/10">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Optik Form Tarayıcı (OMR)</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tamamen tarayıcınızda deterministik çalışır; fotoğraflar sunucuya gönderilmez.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            Kapat
          </button>
        </header>

        {/* Gövde */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200">
              {busy ? 'Okunuyor...' : 'Fotoğraf Yükle (Tekli / Çoklu)'}
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={busy}
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            {!cameraOn ? (
              <button
                type="button"
                onClick={startCamera}
                className="rounded-lg border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Kameradan Tara
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-200"
              >
                Kamerayı Kapat
              </button>
            )}

            <button
              type="button"
              onClick={runSimulatedScan}
              className="rounded-lg border border-black/10 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Örnek Optik Kâğıt Tara (No #{simStudentNo})
            </button>
          </div>

          {cameraError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
              {cameraError}
            </div>
          )}

          {cameraOn && (
            <div className="rounded-xl border border-black/10 bg-slate-950 p-3 dark:border-white/10">
              <div className="relative mx-auto max-w-xl overflow-hidden rounded-lg">
                <video ref={videoRef} playsInline muted className="block w-full rounded-lg" />
                <div className="pointer-events-none absolute inset-4 rounded-lg border-2 border-dashed border-emerald-400/80" />
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                <span>Optik formun 4 siyah köşe karesini yeşil çerçeve içine alın.</span>
                <button
                  type="button"
                  onClick={captureFromCamera}
                  className="rounded-lg bg-emerald-500 px-4 py-1.5 font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Fotoğraf Çek ve Oku
                </button>
              </div>
            </div>
          )}

          {scans.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center text-xs text-slate-500 dark:border-white/15 dark:bg-slate-900/60 dark:text-slate-400">
              <p className="font-semibold text-slate-700 dark:text-slate-200">Henüz optik kâğıt taranmadı.</p>
              <p className="mt-1">
                A4 kâğıdın altındaki optik formun fotoğrafını yükleyin, kameradan çekin veya motoru test etmek için{' '}
                <strong>Örnek Optik Kâğıt Tara</strong> düğmesini kullanın.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {scans.map((s, idx) => (
                  <div
                    key={s.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      idx === activeIdx
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950'
                        : 'border-black/10 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <button type="button" onClick={() => setActiveIdx(idx)}>
                      {s.studentNo ? `#${s.studentNo}` : 'No?'} · {s.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeScan(idx)}
                      aria-label="Kaldır"
                      className="opacity-70 hover:opacity-100"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>

              {active && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
                  <div className="rounded-xl border border-black/5 bg-slate-50 p-2 lg:col-span-3 dark:border-white/10 dark:bg-slate-900">
                    <canvas ref={overlayRef} className="block h-auto w-full rounded-lg border border-black/10 bg-white" />
                    <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        Hizalama kareleri:{' '}
                        <strong className={active.result.fiducialsFound ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                          {active.result.fiducialsFound ? '4/4 Bulundu' : 'Yaklaşık'}
                        </strong>
                      </span>
                      <span>Yeşil: okunan · Sarı: çift işaret</span>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-black/5 bg-white p-3.5 lg:col-span-2 dark:border-white/10 dark:bg-slate-900/70">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Okunan Yoklama No (1–{studentCount})
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={studentCount}
                        value={active.studentNo}
                        onChange={(e) => updateActive({ studentNo: e.target.value })}
                        className="mt-1 w-28 rounded-lg border border-black/15 bg-white px-2.5 py-1.5 font-mono text-sm font-bold text-slate-900 focus:border-slate-900 focus:outline-none dark:border-white/15 dark:bg-slate-800 dark:text-white"
                      />
                    </div>

                    <div>
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Okunan Yanıtlar (Düzenlenebilir)
                      </div>
                      <div className="mt-1.5 grid grid-cols-3 gap-2">
                        {active.codes.map((code, qIdx) => {
                          const qRes = active.result.questions[qIdx];
                          const warn = qRes?.optionStatus === 'ambiguous' || qRes?.confidenceStatus === 'ambiguous';
                          return (
                            <label key={qIdx} className="block text-[11px] text-slate-600 dark:text-slate-400">
                              <span className="font-semibold">S{qIdx + 1}</span>
                              <input
                                type="text"
                                maxLength={3}
                                value={code}
                                onChange={(e) => {
                                  const next = [...active.codes];
                                  next[qIdx] = e.target.value.toLocaleUpperCase('tr-TR');
                                  updateActive({ codes: next });
                                }}
                                className={`mt-0.5 w-full rounded-md border px-2 py-1 text-center font-mono text-xs font-bold uppercase ${
                                  warn
                                    ? 'border-amber-400 bg-amber-50 text-amber-950 dark:border-amber-500/60 dark:bg-amber-950/40 dark:text-amber-200'
                                    : 'border-black/15 bg-white text-slate-900 dark:border-white/15 dark:bg-slate-800 dark:text-white'
                                }`}
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {active.result.warnings.length > 0 && (
                      <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
                        {active.result.warnings.map((w, i) => (
                          <li key={i}>• {w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Alt çubuk */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-black/5 bg-slate-50/80 px-5 py-3 dark:border-white/10 dark:bg-slate-900/80">
          <span className="text-xs text-slate-600 dark:text-slate-400">
            Taranan kâğıt: <strong className="text-slate-900 dark:text-white">{scans.length}</strong>
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="rounded-lg border border-black/10 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              İptal
            </button>
            <button
              type="button"
              disabled={scans.length === 0}
              onClick={commitAll}
              className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
            >
              {scans.length > 1 ? `Tümünü Izgaraya Aktar (${scans.length} kâğıt)` : 'Izgaraya Aktar'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
