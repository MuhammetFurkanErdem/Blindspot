import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { api } from '../api.js';
import { BtnSpinner, IosSegmentedControl, IosSwitch } from './IosControls.js';
import { decodeOmrImage, type OmrResult, type RgbaImage } from '../../../shared/omrEngine.js';
import { renderSyntheticOmr, type SyntheticAnswer } from '../../../shared/omrSynthetic.js';
import { formatCell } from '../../../shared/entryParser.js';
import { OPTION_LABELS, type Confidence, type OptionLabel } from '../../../shared/types.js';
import type { ScanSheetResult } from '../../../server/sheetScanner.js';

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

type ScanEngineMode = 'ai' | 'optical';
type AutoStage = 'waiting_paper' | 'stabilizing' | 'captured' | 'waiting_next_sheet';

interface ScanEntry {
  id: string;
  label: string;
  mode: ScanEngineMode;
  status: 'scanning' | 'done';
  autoCaptured?: boolean;
  image: RgbaImage;
  jpegBase64: string;
  omrResult: OmrResult | null;
  aiResult: ScanSheetResult | null;
  studentNo: string;
  codes: string[];
  uncertainCols: boolean[];
  warnings: string[];
}

const MAX_DIM = 1280;
const AI_MAX_DIM = 1024;
const THUMB_W = 64;
const THUMB_H = 48;
const MAX_CONCURRENT_AI = 2;

function captureSource(
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number
): { rgba: RgbaImage; jpegBase64: string } {
  // 1. Optik önizleme / yerel OMR için RGBA
  const scale = Math.min(1, MAX_DIM / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(source, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);

  // 2. Gemini Vision için hafif JPEG (<=1024px, ~100-160 KB — telefonda çok hızlı)
  let jpegCanvas = canvas;
  if (Math.max(width, height) > AI_MAX_DIM) {
    const aiScale = AI_MAX_DIM / Math.max(width, height);
    jpegCanvas = document.createElement('canvas');
    jpegCanvas.width = Math.max(1, Math.round(width * aiScale));
    jpegCanvas.height = Math.max(1, Math.round(height * aiScale));
    jpegCanvas.getContext('2d')!.drawImage(canvas, 0, 0, jpegCanvas.width, jpegCanvas.height);
  }
  const dataUrl = jpegCanvas.toDataURL('image/jpeg', 0.82);
  const comma = dataUrl.indexOf(',');
  const jpegBase64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;

  return {
    rgba: { width, height, data: imgData.data },
    jpegBase64,
  };
}

function rgbaToJpegBase64(rgba: RgbaImage): string {
  const c = document.createElement('canvas');
  c.width = rgba.width;
  c.height = rgba.height;
  const ctx = c.getContext('2d')!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba.data), rgba.width, rgba.height), 0, 0);
  const dataUrl = c.toDataURL('image/jpeg', 0.82);
  const comma = dataUrl.indexOf(',');
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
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

function buildOpticalEntry(
  id: string,
  label: string,
  image: RgbaImage,
  jpegBase64: string,
  itemCount: number,
  extraWarning?: string
): ScanEntry {
  const result = decodeOmrImage(image, itemCount);
  const codes = result.questions.map((q) => {
    if (q.option && q.confidence) return formatCell(q.option, q.confidence);
    if (q.option) return q.option;
    return '';
  });
  const uncertainCols = result.questions.map(
    (q) => q.optionStatus === 'ambiguous' || q.confidenceStatus === 'ambiguous'
  );
  const warnings = extraWarning ? [extraWarning, ...result.warnings] : [...result.warnings];
  return {
    id,
    label,
    mode: 'optical',
    status: 'done',
    image,
    jpegBase64,
    omrResult: result,
    aiResult: null,
    studentNo: result.studentNo !== null ? String(result.studentNo) : '',
    codes,
    uncertainCols,
    warnings,
  };
}

function applyAiToEntry(entry: ScanEntry, aiRes: ScanSheetResult, itemCount: number): ScanEntry {
  const codes = Array.from({ length: itemCount }, (_, i) => {
    const a = aiRes.answers[i];
    if (!a) return '';
    if (a.option && a.confidence) return formatCell(a.option, a.confidence);
    if (a.option) return a.option;
    return '';
  });
  const uncertainCols = Array.from({ length: itemCount }, (_, i) => Boolean(aiRes.answers[i]?.uncertain));
  return {
    ...entry,
    mode: 'ai',
    status: 'done',
    aiResult: aiRes,
    omrResult: null,
    studentNo: aiRes.studentNo !== null ? String(aiRes.studentNo) : '',
    codes,
    uncertainCols,
    warnings: aiRes.warnings,
  };
}

function drawOverlay(canvas: HTMLCanvasElement, entry: ScanEntry) {
  const { image, omrResult } = entry;
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const imgData = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
  ctx.putImageData(imgData, 0, 0);

  if (!omrResult) return;

  const { tl, tr, br, bl } = omrResult.corners;
  ctx.strokeStyle = omrResult.fiducialsFound ? '#10b981' : '#f59e0b';
  ctx.lineWidth = Math.max(2, image.width / 320);
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.stroke();

  for (const pt of [tl, tr, br, bl]) {
    ctx.fillStyle = omrResult.fiducialsFound ? '#10b981' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(4, image.width / 150), 0, Math.PI * 2);
    ctx.fill();
  }

  const allSamples = [
    ...omrResult.tensSamples.map((s) => ({ s, amb: omrResult.studentNoStatus === 'ambiguous' })),
    ...omrResult.onesSamples.map((s) => ({ s, amb: omrResult.studentNoStatus === 'ambiguous' })),
    ...omrResult.questions.flatMap((q) => [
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

/** Hafif Web Audio onay / çekim sesi (sessiz/izinsiz ortamda sessizce geçer) */
function playScanTone(kind: 'capture' | 'success' | 'warn') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    if (kind === 'capture') {
      osc.frequency.setValueAtTime(660, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.start(now);
      osc.stop(now + 0.075);
    } else if (kind === 'success') {
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(1174, now + 0.06);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.17);
    } else {
      osc.frequency.setValueAtTime(340, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.13);
    }
    setTimeout(() => ctx.close().catch(() => {}), 300);
  } catch {
    // Ses desteklenmiyorsa yoksay
  }
}

/** 64×48 gri tonlamalı küçük kare çıkarır (sıfır API maliyetiyle stabilite & yeni kâğıt kontrolü için) */
function sampleLumaThumb(video: HTMLVideoElement, canvas: HTMLCanvasElement): Uint8Array {
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(video, 0, 0, THUMB_W, THUMB_H);
  const { data } = ctx.getImageData(0, 0, THUMB_W, THUMB_H);
  const out = new Uint8Array(THUMB_W * THUMB_H);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
  }
  return out;
}

function meanAbsDiff(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

function thumbStats(t: Uint8Array): { mean: number; std: number } {
  let sum = 0;
  for (let i = 0; i < t.length; i++) sum += t[i];
  const mean = sum / t.length;
  let sq = 0;
  for (let i = 0; i < t.length; i++) {
    const d = t[i] - mean;
    sq += d * d;
  }
  return { mean, std: Math.sqrt(sq / t.length) };
}

export function OmrScannerModal({ itemCount, studentCount, onApply, onClose }: Props) {
  const [engineMode, setEngineMode] = useState<ScanEngineMode>('ai');
  const [autoScan, setAutoScan] = useState(true);
  const [autoStage, setAutoStage] = useState<AutoStage>('waiting_paper');
  const [flashOn, setFlashOn] = useState(false);
  const [liveToast, setLiveToast] = useState<{ tone: 'ok' | 'info' | 'warn'; text: string } | null>(null);

  const [scans, setScans] = useState<ScanEntry[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [simStudentNo, setSimStudentNo] = useState(1);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const thumbCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Otomatik yakalama durum ref'leri (220ms döngüde sıfır React yeniden çizimiyle çalışır)
  const prevThumbRef = useRef<Uint8Array | null>(null);
  const lastCapturedThumbRef = useRef<Uint8Array | null>(null);
  const stableTicksRef = useRef(0);
  const waitingSheetChangeRef = useRef(false);
  const lastCaptureAtRef = useRef(0);
  const scanCounterRef = useRef(0);

  // Kontrollü eşzamanlı Gemini AI kuyruğu (maks. 2 eşzamanlı istek)
  const aiQueueRef = useRef<{ entryId: string; jpegBase64: string; autoCaptured: boolean }[]>([]);
  const activeAiCountRef = useRef(0);
  const unmountedRef = useRef(false);

  const active = scans[activeIdx] ?? null;
  const scanningCount = useMemo(() => scans.filter((s) => s.status === 'scanning').length, [scans]);

  // Mükerrer yoklama numaralarını tespit et
  const duplicateNumbers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of scans) {
      if (s.status === 'done' && s.studentNo.trim()) {
        counts.set(s.studentNo.trim(), (counts.get(s.studentNo.trim()) ?? 0) + 1);
      }
    }
    return new Set([...counts.entries()].filter(([, c]) => c > 1).map(([k]) => k));
  }, [scans]);

  useEffect(() => {
    if (active && overlayRef.current) drawOverlay(overlayRef.current, active);
  }, [active]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      stopCamera();
    };
  }, []);

  const showToast = useCallback((tone: 'ok' | 'info' | 'warn', text: string) => {
    setLiveToast({ tone, text });
  }, []);

  const pumpAiQueue = useCallback(() => {
    while (activeAiCountRef.current < MAX_CONCURRENT_AI && aiQueueRef.current.length > 0) {
      const job = aiQueueRef.current.shift()!;
      activeAiCountRef.current++;

      api
        .scanSheet({
          imageBase64: job.jpegBase64,
          mimeType: 'image/jpeg',
          itemCount,
          studentCount,
        })
        .then((aiRes) => {
          if (unmountedRef.current) return;

          // Eller serbest otomatik yakalamada boş masa / alakasız kare geldiyse listeyi kirletme
          if (!aiRes.sheetDetected && job.autoCaptured) {
            setScans((prev) => {
              const next = prev.filter((s) => s.id !== job.entryId);
              setActiveIdx((cur) => Math.max(0, Math.min(cur, next.length - 1)));
              return next;
            });
            waitingSheetChangeRef.current = false;
            lastCapturedThumbRef.current = null;
            playScanTone('warn');
            showToast('warn', 'Kâğıt algılanamadı — formu çerçeveye hizalayın.');
            return;
          }

          setScans((prev) => prev.map((s) => (s.id === job.entryId ? applyAiToEntry(s, aiRes, itemCount) : s)));

          const summaryCodes = aiRes.answers
            .map((a) => (a.option ? `${a.option}${a.confidence ?? ''}` : '—'))
            .join(' ');
          if (aiRes.studentNo !== null) {
            playScanTone('success');
            if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
              try {
                navigator.vibrate(45);
              } catch {}
            }
            showToast('ok', `✓ #${aiRes.studentNo} okundu · ${summaryCodes}`);
          } else {
            playScanTone('warn');
            showToast('warn', `Kâğıt okundu (Yoklama No kontrol edin) · ${summaryCodes}`);
          }
        })
        .catch((err) => {
          if (unmountedRef.current) return;
          const msg = err instanceof Error ? err.message : 'Gemini AI erişilemedi.';
          // Akıllı yedek: Gemini başarısız olursa mevcut yerel deterministik OMR ile oku
          setScans((prev) =>
            prev.map((s) =>
              s.id === job.entryId
                ? buildOpticalEntry(
                    s.id,
                    s.label,
                    s.image,
                    s.jpegBase64,
                    itemCount,
                    `${msg} Yerel optik okuyucu kullanıldı.`
                  )
                : s
            )
          );
          playScanTone('warn');
          showToast('warn', 'AI erişilemedi — yerel optik okuyucu kullanıldı.');
        })
        .finally(() => {
          activeAiCountRef.current--;
          if (!unmountedRef.current) pumpAiQueue();
        });
    }
  }, [itemCount, studentCount, showToast]);

  const enqueueCapture = useCallback(
    (label: string, rgba: RgbaImage, jpegBase64: string, mode: ScanEngineMode, autoCaptured = false) => {
      const id = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      if (mode === 'optical') {
        const entry = buildOpticalEntry(id, label, rgba, jpegBase64, itemCount);
        setScans((prev) => {
          const next = [...prev, entry];
          setActiveIdx(next.length - 1);
          return next;
        });
        playScanTone(entry.studentNo ? 'success' : 'warn');
        showToast(
          entry.studentNo ? 'ok' : 'warn',
          entry.studentNo
            ? `✓ #${entry.studentNo} okundu (Optik) · ${entry.codes.map((c) => c || '—').join(' ')}`
            : 'Optik okundu — Yoklama No alanını kontrol edin.'
        );
        return;
      }

      // Gemini AI modu: anında placeholder ekle + kuyruğa at (beklemeden sonraki kâğıda geçilebilir)
      const placeholder: ScanEntry = {
        id,
        label,
        mode: 'ai',
        status: 'scanning',
        autoCaptured,
        image: rgba,
        jpegBase64,
        omrResult: null,
        aiResult: null,
        studentNo: '',
        codes: Array.from({ length: itemCount }, () => ''),
        uncertainCols: Array.from({ length: itemCount }, () => false),
        warnings: [],
      };

      setScans((prev) => {
        const next = [...prev, placeholder];
        setActiveIdx(next.length - 1);
        return next;
      });
      playScanTone('capture');
      showToast('info', `${label} yakalandı — Gemini okuyor, sıradaki kâğıda geçebilirsiniz…`);

      aiQueueRef.current.push({ entryId: id, jpegBase64, autoCaptured });
      pumpAiQueue();
    },
    [itemCount, pumpAiQueue, showToast]
  );

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    prevThumbRef.current = null;
    lastCapturedThumbRef.current = null;
    stableTicksRef.current = 0;
    waitingSheetChangeRef.current = false;
    setCameraOn(false);
    setAutoStage('waiting_paper');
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
      prevThumbRef.current = null;
      lastCapturedThumbRef.current = null;
      stableTicksRef.current = 0;
      waitingSheetChangeRef.current = false;
      setCameraOn(true);
      setAutoStage('waiting_paper');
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

  const triggerCameraCapture = useCallback(
    (autoCaptured: boolean) => {
      const v = videoRef.current;
      if (!v || !v.videoWidth) return;
      const { rgba, jpegBase64 } = captureSource(v, v.videoWidth, v.videoHeight);
      scanCounterRef.current += 1;
      lastCaptureAtRef.current = Date.now();

      // Kısa yeşil yakalama flaşı
      setFlashOn(true);
      setTimeout(() => setFlashOn(false), 220);

      // Mevcut karenin küçük imzasını sakla ki aynı kâğıt tekrar taranmasın
      if (!thumbCanvasRef.current) thumbCanvasRef.current = document.createElement('canvas');
      lastCapturedThumbRef.current = sampleLumaThumb(v, thumbCanvasRef.current);
      waitingSheetChangeRef.current = true;
      stableTicksRef.current = 0;
      setAutoStage('captured');

      enqueueCapture(`Kâğıt #${scanCounterRef.current}`, rgba, jpegBase64, engineMode, autoCaptured);
    },
    [engineMode, enqueueCapture]
  );

  // Eller Serbest Otomatik Yakala (Anında Scan) döngüsü — 220ms aralıkla yalnızca yerel piksel kontrolü
  useEffect(() => {
    if (!cameraOn || !autoScan) {
      setAutoStage('waiting_paper');
      return;
    }

    if (!thumbCanvasRef.current) thumbCanvasRef.current = document.createElement('canvas');
    const canvas = thumbCanvasRef.current;

    const timer = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.readyState < 2 || !v.videoWidth) return;

      // Kuyruk çok birikmişse geçici olarak bekle
      if (aiQueueRef.current.length + activeAiCountRef.current >= 4) return;

      const thumb = sampleLumaThumb(v, canvas);
      const { mean, std } = thumbStats(thumb);
      const prev = prevThumbRef.current;
      prevThumbRef.current = thumb;

      if (!prev) return;

      // 1. Bir önceki yakalanan kâğıt hâlâ duruyorsa yeni kâğıt gelene kadar bekle
      if (waitingSheetChangeRef.current && lastCapturedThumbRef.current) {
        const diffFromLast = meanAbsDiff(thumb, lastCapturedThumbRef.current);
        if (diffFromLast < 13) {
          setAutoStage('waiting_next_sheet');
          stableTicksRef.current = 0;
          return;
        }
        // Yeni hareket/kâğıt değişimi algılandı!
        waitingSheetChangeRef.current = false;
        stableTicksRef.current = 0;
      }

      // 2. Çok karanlık/kapalı lens veya düz boş duvarı reddet
      const hasPaperContent = mean > 62 && std > 16;
      if (!hasPaperContent) {
        stableTicksRef.current = 0;
        setAutoStage('waiting_paper');
        return;
      }

      // 3. Kâğıt sabitlendi mi? (ardışık 3 örnek = ~660ms sabit)
      const motion = meanAbsDiff(thumb, prev);
      const cooldownDone = Date.now() - lastCaptureAtRef.current >= 1600;

      if (motion < 5.5 && cooldownDone) {
        stableTicksRef.current += 1;
        setAutoStage('stabilizing');
        if (stableTicksRef.current >= 3) {
          triggerCameraCapture(true);
        }
      } else {
        stableTicksRef.current = 0;
        setAutoStage('waiting_paper');
      }
    }, 220);

    return () => window.clearInterval(timer);
  }, [cameraOn, autoScan, triggerCameraCapture]);

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setBusy(true);
    setCameraError(null);
    try {
      for (const file of files) {
        const img = await fileToImage(file);
        const { rgba, jpegBase64 } = captureSource(img, img.naturalWidth, img.naturalHeight);
        enqueueCapture(file.name, rgba, jpegBase64, engineMode, false);
      }
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Görsel işlenemedi.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  function rescanActiveWithAi() {
    if (!active || active.status === 'scanning') return;
    const entryId = active.id;
    setScans((prev) =>
      prev.map((s) =>
        s.id === entryId ? { ...s, mode: 'ai', status: 'scanning', warnings: [] } : s
      )
    );
    aiQueueRef.current.push({ entryId, jpegBase64: active.jpegBase64, autoCaptured: false });
    pumpAiQueue();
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
    const jpegBase64 = rgbaToJpegBase64(rgba);
    const entry = buildOpticalEntry(`sim-${Date.now()}`, `Örnek Optik (#${no})`, rgba, jpegBase64, itemCount);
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
    let emptyAnswerSheets = 0;
    let missingNoSheets = 0;

    for (const s of scans) {
      if (s.status !== 'done') continue;
      const n = Number(s.studentNo);
      const hasValidNo = s.studentNo.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= studentCount;
      const filledAnswers = s.codes.filter((c) => c.trim() !== '').length;
      if (!hasValidNo) {
        missingNoSheets++;
        continue;
      }
      if (filledAnswers === 0) {
        emptyAnswerSheets++;
        continue;
      }
      valid.push({ studentNo: n, codes: s.codes.map((c) => c.trim().toLocaleUpperCase('tr-TR')) });
    }

    if (valid.length === 0) {
      if (emptyAnswerSheets > 0) {
        setCameraError(
          `Taranan kâğıttan hiç cevap okunamadı (0/${itemCount}). "Gemini AI ile Tekrar Oku" diyebilir veya yanıtları kutucuklara elle yazabilirsiniz.`
        );
      } else if (missingNoSheets > 0) {
        setCameraError(`Aktarılacak geçerli Yoklama No (1–${studentCount}) bulunamadı.`);
      } else {
        setCameraError(`Aktarılacak hazır kâğıt bulunamadı.`);
      }
      return;
    }

    stopCamera();
    onApply(valid);
  }

  const readyCount = scans.filter((s) => s.status === 'done').length;
  const stageBadge =
    autoStage === 'captured'
      ? { cls: 'bg-emerald-500 text-slate-950', text: 'Yakalandı!' }
      : autoStage === 'stabilizing'
        ? { cls: 'bg-amber-400 text-slate-950', text: 'Sabitleniyor…' }
        : autoStage === 'waiting_next_sheet'
          ? { cls: 'bg-sky-400 text-slate-950', text: 'Sıradaki kâğıdı koyun' }
          : { cls: 'bg-black/65 text-white', text: 'Kâğıdı çerçeveye yerleştirin' };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2.5 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-black/10 bg-white shadow-2xl dark:border-white/10 dark:bg-[#111827]">
        {/* Başlık */}
        <header className="flex items-center justify-between gap-3 border-b border-black/5 px-4 py-3 sm:px-5 dark:border-white/10">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Anında Optik Tarayıcı</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {engineMode === 'ai'
                ? 'Kamerayı bir kez açıp tüm kâğıtları peş peşe okutun (Gemini Vision · fotoğraf saklanmaz).'
                : 'Tamamen tarayıcınızda çevrimdışı deterministik OMR; fotoğraflar sunucuya gönderilmez.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Kapat"
            className="btn-icon shrink-0"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>

        {/* Gövde */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Mod seçici + ana aksiyonlar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <IosSegmentedControl<ScanEngineMode>
              ariaLabel="Tarama motoru"
              value={engineMode}
              onChange={setEngineMode}
              options={[
                { value: 'ai', label: 'Anında AI (Gemini)' },
                { value: 'optical', label: 'Hızlı Optik (Çevrimdışı)' },
              ]}
            />

            <div className="flex flex-wrap items-center gap-2">
              {!cameraOn ? (
                <button type="button" onClick={startCamera} className="btn-primary h-10 px-4 text-xs">
                  Kamerayı Aç (Seri Tara)
                </button>
              ) : (
                <button type="button" onClick={stopCamera} className="btn-tinted btn-sm">
                  Kamerayı Kapat
                </button>
              )}

              <label className="btn-glass btn-sm">
                {busy ? 'Yükleniyor...' : 'Fotoğraf Yükle (Çoklu)'}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={busy}
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <button type="button" onClick={runSimulatedScan} className="btn-glass btn-sm">
                Örnek Kâğıt (#{simStudentNo})
              </button>
            </div>
          </div>

          {cameraError && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
              {cameraError}
            </div>
          )}

          {/* Sürekli Kamera + Otomatik Yakalama Paneli */}
          {cameraOn && (
            <div className="overflow-hidden rounded-2xl border border-black/10 bg-slate-950 p-3 dark:border-white/10">
              <div className="relative mx-auto max-w-xl overflow-hidden rounded-xl bg-black">
                <video ref={videoRef} playsInline muted className="block w-full rounded-xl" />

                {/* Hizalama çerçevesi */}
                <div
                  className={`pointer-events-none absolute inset-4 rounded-xl border-2 border-dashed transition-colors duration-200 ${
                    autoStage === 'captured'
                      ? 'border-emerald-400'
                      : autoStage === 'stabilizing'
                        ? 'border-amber-300'
                        : 'border-white/75'
                  }`}
                />

                {/* Kısa yakalama flaşı */}
                {flashOn && (
                  <div className="pointer-events-none absolute inset-0 bg-emerald-400/30 transition-opacity" />
                )}

                {/* Üst canlı durum rozeti */}
                <div className="pointer-events-none absolute top-3 inset-x-3 flex items-center justify-between gap-2">
                  <span className={`rounded-full px-3 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-md ${stageBadge.cls}`}>
                    {autoScan ? stageBadge.text : 'Manuel seri çekim hazır'}
                  </span>
                  <span className="rounded-full bg-black/65 px-2.5 py-1 font-mono text-[11px] font-semibold text-white backdrop-blur-md">
                    {readyCount} okundu{scanningCount > 0 ? ` · ${scanningCount} işleniyor` : ''}
                  </span>
                </div>

                {/* Alt canlı okuma bildirimi (toast) */}
                {liveToast && (
                  <div className="pointer-events-none absolute bottom-3 inset-x-3 flex justify-center">
                    <div
                      className={`max-w-full truncate rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-lg backdrop-blur-md ${
                        liveToast.tone === 'ok'
                          ? 'bg-emerald-600/90 text-white'
                          : liveToast.tone === 'warn'
                            ? 'bg-amber-500/95 text-slate-950'
                            : 'bg-slate-900/85 text-white'
                      }`}
                    >
                      {liveToast.text}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="rounded-full bg-white/10 px-3 py-0.5 text-white">
                  <IosSwitch
                    label="Otomatik Yakala (Anında Scan)"
                    checked={autoScan}
                    onChange={setAutoScan}
                    className="px-0 py-0 [&_span]:text-xs [&_span]:text-slate-100"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => triggerCameraCapture(false)}
                  className="btn-primary h-10 px-5 text-xs"
                >
                  Şimdi Tara (Tek Dokunuş)
                </button>
              </div>
            </div>
          )}

          {/* Taranan kâğıt listesi & inceleme */}
          {scans.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-6 py-8 text-center text-xs text-slate-500 dark:border-white/15 dark:bg-slate-900/60 dark:text-slate-400">
              <p className="font-semibold text-slate-700 dark:text-slate-200">Henüz optik kâğıt taranmadı.</p>
              <p className="mt-1">
                <strong>Kamerayı Aç (Seri Tara)</strong> ile kamerayı kapatmadan tüm sınıfı peş peşe okutabilir veya{' '}
                <strong>Fotoğraf Yükle</strong> ile birden fazla kâğıdı toplu aktarabilirsiniz.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Kâğıt sekmeleri */}
              <div className="flex flex-wrap items-center gap-1.5">
                {scans.map((s, idx) => {
                  const isDup = s.status === 'done' && s.studentNo.trim() !== '' && duplicateNumbers.has(s.studentNo.trim());
                  const filledCount = s.codes.filter((c) => c.trim() !== '').length;
                  const hasWarn = s.warnings.length > 0 || s.uncertainCols.some(Boolean) || isDup || (s.status === 'done' && filledCount === 0);
                  return (
                    <div
                      key={s.id}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                        idx === activeIdx
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-950'
                          : 'border-black/10 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <button type="button" onClick={() => setActiveIdx(idx)} className="inline-flex items-center gap-1.5">
                        {s.status === 'scanning' ? (
                          <BtnSpinner />
                        ) : hasWarn ? (
                          <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
                        ) : (
                          <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                        )}
                        <span>
                          {s.status === 'scanning'
                            ? 'Okunuyor…'
                            : `${s.studentNo ? `#${s.studentNo}` : 'No?'} · ${filledCount}/${itemCount}`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeScan(idx)}
                        aria-label="Kaldır"
                        className="ml-0.5 opacity-70 hover:opacity-100"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>

              {active && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
                  <div className="rounded-2xl border border-black/5 bg-slate-50 p-2.5 lg:col-span-3 dark:border-white/10 dark:bg-slate-900">
                    <canvas ref={overlayRef} className="block h-auto w-full rounded-xl border border-black/10 bg-white" />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        Kaynak:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {active.status === 'scanning'
                            ? 'Gemini Vision okuyor…'
                            : active.mode === 'ai'
                              ? `Gemini AI (${active.aiResult?.model ?? active.aiResult?.provider ?? 'Vision'})`
                              : active.omrResult?.fiducialsFound
                                ? 'Yerel Optik (4/4 köşe)'
                                : 'Yerel Optik (Yaklaşık)'}
                        </strong>
                      </span>
                      <button
                        type="button"
                        disabled={active.status === 'scanning'}
                        onClick={rescanActiveWithAi}
                        className="font-semibold text-rose-600 hover:underline disabled:opacity-40 dark:text-rose-400"
                      >
                        Gemini AI ile Tekrar Oku
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-2xl border border-black/5 bg-white p-3.5 lg:col-span-2 dark:border-white/10 dark:bg-slate-900/70">
                    {active.status === 'scanning' ? (
                      <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                        <BtnSpinner />
                        <span>Gemini Vision işaretleri okuyor…</span>
                        <span className="text-[11px] opacity-75">Beklemeden sıradaki kâğıdı kameraya gösterebilirsiniz.</span>
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Okunan Yoklama No (1–{studentCount})
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={2}
                            placeholder="Örn. 5"
                            value={active.studentNo}
                            onChange={(e) => updateActive({ studentNo: e.target.value.replace(/\D+/g, '') })}
                            className="mt-1 w-28 rounded-lg border border-black/15 bg-white px-2.5 py-1.5 font-mono text-sm font-bold text-slate-900 focus:border-slate-900 focus:outline-none dark:border-white/15 dark:bg-slate-800 dark:text-white"
                          />
                          {active.studentNo.trim() && duplicateNumbers.has(active.studentNo.trim()) && (
                            <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                              Bu yoklama numarası birden fazla kez tarandı — fazlalığı kaldırabilirsiniz.
                            </p>
                          )}
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                            <span>Okunan Yanıtlar (Düzenlenebilir)</span>
                            <span
                              className={`font-mono text-[11px] ${
                                active.codes.some((c) => c.trim() !== '')
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {active.codes.filter((c) => c.trim() !== '').length}/{itemCount} okundu
                            </span>
                          </div>
                          <div className="mt-1.5 grid grid-cols-3 gap-2">
                            {active.codes.map((code, qIdx) => {
                              const warn = active.uncertainCols[qIdx];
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

                        {active.warnings.length > 0 && (
                          <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
                            {active.warnings.map((w, i) => (
                              <li key={i}>• {w}</li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Alt çubuk */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-black/5 bg-slate-50/80 px-4 py-3 sm:px-5 dark:border-white/10 dark:bg-slate-900/80">
          <span className="text-xs text-slate-600 dark:text-slate-400">
            Hazır kâğıt: <strong className="text-slate-900 dark:text-white">{readyCount}</strong>
            {scanningCount > 0 && (
              <span className="ml-2 text-rose-600 dark:text-rose-400">({scanningCount} okunuyor…)</span>
            )}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="btn-glass btn-sm"
            >
              İptal
            </button>
            <button
              type="button"
              disabled={readyCount === 0}
              onClick={commitAll}
              className="btn-primary h-9 px-4 text-xs"
            >
              {readyCount > 1 ? `Tümünü Izgaraya Aktar (${readyCount} kâğıt)` : 'Izgaraya Aktar'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
