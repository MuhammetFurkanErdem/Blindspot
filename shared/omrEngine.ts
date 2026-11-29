// %100 Deterministik OMR (Optik İşaret Okuma) motoru — sıfır dış kütüphane, sıfır AI.
// Canvas ImageData (RGBA) alır; 4 köşe hizalama karesini bulur, perspektif (homografi) düzeltir
// ve her baloncuktaki karartma oranını ölçerek Yoklama No + Şık + Güven değerlerini çıkarır.
import { buildOmrLayout, FIDUCIALS, OMR_HEIGHT, OMR_WIDTH, type BubbleSpec, type Point } from './omrSpec.js';
import type { Confidence, OptionLabel } from './types.js';

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type BubbleReadStatus = 'ok' | 'empty' | 'ambiguous';

export interface BubbleSample {
  id: string;
  label: string;
  x: number; // görüntü koordinatı (önizleme çizimi için)
  y: number;
  fill: number; // 0..1 arası karartma skoru
  marked: boolean;
}

export interface QuestionOmrRead {
  questionIndex: number;
  option: OptionLabel | null;
  optionStatus: BubbleReadStatus;
  confidence: Confidence | null;
  confidenceStatus: BubbleReadStatus;
  optionSamples: BubbleSample[];
  confidenceSamples: BubbleSample[];
}

export interface OmrResult {
  ok: boolean;
  fiducialsFound: boolean;
  corners: Record<'tl' | 'tr' | 'bl' | 'br', Point>;
  studentNo: number | null;
  studentNoStatus: BubbleReadStatus;
  tensSamples: BubbleSample[];
  onesSamples: BubbleSample[];
  questions: QuestionOmrRead[];
  warnings: string[];
}

/** 3×3 homografi matrisi [h0..h8] (h8 = 1) */
export type Homography = [number, number, number, number, number, number, number, number, number];

/** RGBA görüntüyü 0..255 gri tonlamaya çevirir. */
export function toGrayscale(img: RgbaImage): Uint8Array {
  const n = img.width * img.height;
  const gray = new Uint8Array(n);
  const d = img.data;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    gray[i] = Math.round(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]);
  }
  return gray;
}

/** Otsu yöntemiyle otomatik ikili eşik değeri (0..255) bulur. */
export function otsuThreshold(gray: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > maxVar) {
      maxVar = v;
      threshold = t;
    }
  }
  return Math.max(60, Math.min(210, threshold));
}

interface Blob {
  cx: number;
  cy: number;
  area: number;
  w: number;
  h: number;
  fillRatio: number;
}

/** Belirtilen dikdörtgen bölgede koyu bağlı bileşenleri (kare hizalama işaretlerini) bulur. */
function findSquareBlobs(
  gray: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thresh: number,
  minAreaOverride?: number,
  maxAreaOverride?: number
): Blob[] {
  const rw = Math.max(1, x1 - x0);
  const rh = Math.max(1, y1 - y0);
  const visited = new Uint8Array(rw * rh);
  const blobs: Blob[] = [];
  const minArea = minAreaOverride ?? Math.max(25, Math.round(width * height * 0.00018));
  const maxArea = maxAreaOverride ?? Math.round(width * height * 0.025);
  const queue = new Int32Array(rw * rh);

  for (let ly = 0; ly < rh; ly++) {
    const gy = y0 + ly;
    for (let lx = 0; lx < rw; lx++) {
      const idx = ly * rw + lx;
      if (visited[idx]) continue;
      if (gray[gy * width + (x0 + lx)] > thresh) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = idx;
      visited[idx] = 1;

      let area = 0;
      let sumX = 0;
      let sumY = 0;
      let minX = lx;
      let maxX = lx;
      let minY = ly;
      let maxY = ly;

      while (head < tail) {
        const cur = queue[head++];
        const cy = Math.floor(cur / rw);
        const cx = cur - cy * rw;
        area++;
        sumX += x0 + cx;
        sumY += y0 + cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 4-komşuluk
        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < rw ? cur + 1 : -1,
          cy > 0 ? cur - rw : -1,
          cy + 1 < rh ? cur + rw : -1,
        ];
        for (const nIdx of neighbors) {
          if (nIdx < 0 || visited[nIdx]) continue;
          const ny = Math.floor(nIdx / rw);
          const nx = nIdx - ny * rw;
          if (gray[(y0 + ny) * width + (x0 + nx)] <= thresh) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }

      if (area < minArea || area > maxArea) continue;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const aspect = bw / bh;
      const fillRatio = area / (bw * bh);
      // Hizalama karesi: yaklaşık kare ve içi dolu
      if (aspect >= 0.55 && aspect <= 1.8 && fillRatio >= 0.58) {
        blobs.push({ cx: sumX / area, cy: sumY / area, area, w: bw, h: bh, fillRatio });
      }
    }
  }
  return blobs;
}

const EXPECTED_FIDUCIAL_ASPECT =
  (FIDUCIALS.tr.x - FIDUCIALS.tl.x) / (FIDUCIALS.bl.y - FIDUCIALS.tl.y); // 688 / 120 ≈ 5.733

function isPlausibleOmrQuad(tl: Blob, tr: Blob, bl: Blob, br: Blob): boolean {
  if (!(tl.cx < tr.cx && bl.cx < br.cx && tl.cy < bl.cy && tr.cy < br.cy)) return false;
  const topW = Math.hypot(tr.cx - tl.cx, tr.cy - tl.cy);
  const botW = Math.hypot(br.cx - bl.cx, br.cy - bl.cy);
  const leftH = Math.hypot(bl.cx - tl.cx, bl.cy - tl.cy);
  const rightH = Math.hypot(br.cx - tr.cx, br.cy - tr.cy);
  if (Math.min(topW, botW) < 40 || Math.min(leftH, rightH) < 12) return false;

  const wRatio = Math.min(topW, botW) / Math.max(topW, botW);
  const hRatio = Math.min(leftH, rightH) / Math.max(leftH, rightH);
  if (wRatio < 0.72 || hRatio < 0.65) return false;

  const avgW = (topW + botW) / 2;
  const avgH = (leftH + rightH) / 2;
  const aspect = avgW / avgH;
  if (aspect < 3.0 || aspect > 8.8) return false;

  const areas = [tl.area, tr.area, bl.area, br.area];
  const areaRatio = Math.max(...areas) / Math.max(1, Math.min(...areas));
  if (areaRatio > 3.5) return false;

  return true;
}

/** Tam A4 sayfası içinde (ör. alt çeyrekte) 4 köşe hizalama karesinden oluşan OMR dikdörtgenini arar. */
function findOmrQuadAnywhere(
  gray: Uint8Array,
  width: number,
  height: number,
  thresh: number
): Record<'tl' | 'tr' | 'bl' | 'br', Point> | null {
  const minArea = Math.max(16, Math.round(width * height * 0.000035));
  const maxArea = Math.round(width * height * 0.015);
  const all = findSquareBlobs(gray, width, height, 0, 0, width, height, thresh, minArea, maxArea);
  if (all.length < 4) return null;

  // En kare ve en dolu en fazla 48 adayı değerlendir (O(n^2) hızlı eşleme)
  const candidates = all
    .sort((a, b) => {
      const sa = Math.abs(1 - a.w / a.h) + (1 - a.fillRatio);
      const sb = Math.abs(1 - b.w / b.h) + (1 - b.fillRatio);
      return sa - sb;
    })
    .slice(0, 48);

  const minSpanW = width * 0.25;
  let best: { score: number; corners: Record<'tl' | 'tr' | 'bl' | 'br', Point> } | null = null;

  for (let i = 0; i < candidates.length; i++) {
    const tl = candidates[i];
    for (let j = 0; j < candidates.length; j++) {
      if (i === j) continue;
      const tr = candidates[j];
      const dxTop = tr.cx - tl.cx;
      if (dxTop < minSpanW) continue;
      const dyTop = tr.cy - tl.cy;
      const topW = Math.hypot(dxTop, dyTop);
      if (Math.abs(dyTop) > topW * 0.28) continue;
      if (Math.max(tl.area, tr.area) / Math.max(1, Math.min(tl.area, tr.area)) > 2.6) continue;

      // Beklenen alt köşe konumları (üst kenara dik, topW / EXPECTED_FIDUCIAL_ASPECT uzaklıkta)
      const expH = topW / EXPECTED_FIDUCIAL_ASPECT;
      const nx = -dyTop / topW;
      const ny = dxTop / topW;
      const expBlX = tl.cx + nx * expH;
      const expBlY = tl.cy + ny * expH;
      const expBrX = tr.cx + nx * expH;
      const expBrY = tr.cy + ny * expH;
      const tol = Math.max(18, expH * 0.42);

      let bl: Blob | null = null;
      let blDist = tol;
      let br: Blob | null = null;
      let brDist = tol;

      for (let k = 0; k < candidates.length; k++) {
        if (k === i || k === j) continue;
        const c = candidates[k];
        const dBl = Math.hypot(c.cx - expBlX, c.cy - expBlY);
        if (dBl < blDist) {
          blDist = dBl;
          bl = c;
        }
        const dBr = Math.hypot(c.cx - expBrX, c.cy - expBrY);
        if (dBr < brDist) {
          brDist = dBr;
          br = c;
        }
      }

      if (!bl || !br || bl === br) continue;
      if (!isPlausibleOmrQuad(tl, tr, bl, br)) continue;

      const avgH = (Math.hypot(bl.cx - tl.cx, bl.cy - tl.cy) + Math.hypot(br.cx - tr.cx, br.cy - tr.cy)) / 2;
      const aspectErr = Math.abs(topW / avgH - EXPECTED_FIDUCIAL_ASPECT) / EXPECTED_FIDUCIAL_ASPECT;
      const geomErr = (blDist + brDist) / Math.max(1, expH);
      const squareErr =
        [tl, tr, bl, br].reduce((s, b) => s + Math.abs(1 - b.w / b.h) * 0.3 + (1 - b.fillRatio) * 0.4, 0) / 4;
      const score = aspectErr * 2.0 + geomErr * 0.8 + squareErr;

      if (!best || score < best.score) {
        best = {
          score,
          corners: {
            tl: { x: tl.cx, y: tl.cy },
            tr: { x: tr.cx, y: tr.cy },
            bl: { x: bl.cx, y: bl.cy },
            br: { x: br.cx, y: br.cy },
          },
        };
      }
    }
  }

  return best ? best.corners : null;
}

/** 4 köşe dolu siyah kare hizalama işaretlerini (hem kırpılmış formda hem tam A4 sayfada) bulur. */
export function detectFiducials(
  gray: Uint8Array,
  width: number,
  height: number,
  thresh: number
): { found: boolean; corners: Record<'tl' | 'tr' | 'bl' | 'br', Point> } {
  const halfW = Math.floor(width / 2);
  const halfH = Math.floor(height / 2);

  const pick = (blobs: Blob[], targetX: number, targetY: number): Blob | null => {
    if (blobs.length === 0) return null;
    // En yüksek doluluk + köşeye yakınlık + makul boyut dengesi
    let best = blobs[0];
    let bestScore = Infinity;
    for (const b of blobs) {
      const dist = Math.hypot((b.cx - targetX) / width, (b.cy - targetY) / height);
      const squarePenalty = Math.abs(1 - b.w / b.h) * 0.35 + (1 - b.fillRatio) * 0.4;
      const score = dist + squarePenalty;
      if (score < bestScore) {
        bestScore = score;
        best = b;
      }
    }
    return best;
  };

  const tl = pick(findSquareBlobs(gray, width, height, 0, 0, halfW, halfH, thresh), 0, 0);
  const tr = pick(findSquareBlobs(gray, width, height, halfW, 0, width, halfH, thresh), width, 0);
  const bl = pick(findSquareBlobs(gray, width, height, 0, halfH, halfW, height, thresh), 0, height);
  const br = pick(findSquareBlobs(gray, width, height, halfW, halfH, width, height, thresh), width, height);

  if (tl && tr && bl && br && isPlausibleOmrQuad(tl, tr, bl, br)) {
    return {
      found: true,
      corners: {
        tl: { x: tl.cx, y: tl.cy },
        tr: { x: tr.cx, y: tr.cy },
        bl: { x: bl.cx, y: bl.cy },
        br: { x: br.cx, y: br.cy },
      },
    };
  }

  // Tam A4 fotoğrafında 4 hizalama karesi sayfanın alt kısmında toplanabilir; genel dörtgen araması yap
  const anywhere = findOmrQuadAnywhere(gray, width, height, thresh);
  if (anywhere) {
    return { found: true, corners: anywhere };
  }

  // Fallback: görüntü doğrudan optik bloğa kırpılmış varsayılır
  const sx = width / OMR_WIDTH;
  const sy = height / OMR_HEIGHT;
  return {
    found: false,
    corners: {
      tl: { x: FIDUCIALS.tl.x * sx, y: FIDUCIALS.tl.y * sy },
      tr: { x: FIDUCIALS.tr.x * sx, y: FIDUCIALS.tr.y * sy },
      bl: { x: FIDUCIALS.bl.x * sx, y: FIDUCIALS.bl.y * sy },
      br: { x: FIDUCIALS.br.x * sx, y: FIDUCIALS.br.y * sy },
    },
  };
}

export interface OmrCropBounds {
  found: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  corners: Record<'tl' | 'tr' | 'bl' | 'br', Point>;
}

/**
 * 4 köşe hizalama karesi tespit edilebiliyorsa OMR dikdörtgeninin (başlık + kenar paylı)
 * kırpma sınırlarını döndürür; tespit edilemezse tam görseli işaret eder.
 */
export function detectOmrCropBounds(img: RgbaImage): OmrCropBounds {
  const gray = toGrayscale(img);
  const thresh = otsuThreshold(gray);
  const { found, corners } = detectFiducials(gray, img.width, img.height, thresh);
  if (!found) {
    return { found: false, x: 0, y: 0, width: img.width, height: img.height, corners };
  }

  const xs = [corners.tl.x, corners.tr.x, corners.bl.x, corners.br.x];
  const ys = [corners.tl.y, corners.tr.y, corners.bl.y, corners.br.y];
  const avgW = (Math.hypot(corners.tr.x - corners.tl.x, corners.tr.y - corners.tl.y) + Math.hypot(corners.br.x - corners.bl.x, corners.br.y - corners.bl.y)) / 2;
  const avgH = (Math.hypot(corners.bl.x - corners.tl.x, corners.bl.y - corners.tl.y) + Math.hypot(corners.br.x - corners.tr.x, corners.br.y - corners.tr.y)) / 2;

  const padX = Math.round(avgW * 0.045);
  const padTop = Math.round(avgH * 0.34);
  const padBottom = Math.round(avgH * 0.22);

  const x0 = Math.max(0, Math.floor(Math.min(...xs) - padX));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - padTop));
  const x1 = Math.min(img.width, Math.ceil(Math.max(...xs) + padX));
  const y1 = Math.min(img.height, Math.ceil(Math.max(...ys) + padBottom));

  return {
    found: true,
    x: x0,
    y: y0,
    width: Math.max(1, x1 - x0),
    height: Math.max(1, y1 - y0),
    corners,
  };
}

/** 8×8 doğrusal sistem çözer (kısmi pivotlu Gauss eliminasyonu). */
function solveLinear8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

/** 4 nokta çiftinden perspektif (homografi) matrisi hesaplar: src → dst. */
export function computeHomography(src: [Point, Point, Point, Point], dst: [Point, Point, Point, Point]): Homography {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear8(A, b);
  if (!h) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyHomography(H: Homography, p: Point): Point {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / w,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / w,
  };
}

/** Bir baloncuğun iç çemberindeki karartma oranını (0..1) yerel kağıt parlaklığına göre ölçer. */
function measureBubbleFill(
  gray: Uint8Array,
  width: number,
  height: number,
  H: Homography,
  bubble: BubbleSpec,
  radius: number,
  paperWhite: number,
  inkBlack: number
): BubbleSample {
  const center = applyHomography(H, bubble);
  const edgeX = applyHomography(H, { x: bubble.x + radius, y: bubble.y });
  const edgeY = applyHomography(H, { x: bubble.x, y: bubble.y + radius });
  const rPx = Math.max(2, (Math.hypot(edgeX.x - center.x, edgeX.y - center.y) + Math.hypot(edgeY.x - center.x, edgeY.y - center.y)) / 2);

  // Basılı dış çember çizgisini hariç tutmak için yalnızca iç %64 yarıçap taranır
  const innerR = rPx * 0.64;
  const innerR2 = innerR * innerR;
  // Gölge/aydınlatma farklarını gidermek için baloncuğun hemen dışındaki halkadan yerel kağıt beyazı örneklenir
  const ringMinR2 = (rPx * 1.18) * (rPx * 1.18);
  const ringMaxR = rPx * 1.52;
  const ringMaxR2 = ringMaxR * ringMaxR;

  const minX = Math.max(0, Math.floor(center.x - ringMaxR));
  const maxX = Math.min(width - 1, Math.ceil(center.x + ringMaxR));
  const minY = Math.max(0, Math.floor(center.y - ringMaxR));
  const maxY = Math.min(height - 1, Math.ceil(center.y + ringMaxR));

  let sum = 0;
  let count = 0;
  const ringVals: number[] = [];
  for (let y = minY; y <= maxY; y++) {
    const dy = y - center.y;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - center.x;
      const d2 = dx * dx + dy * dy;
      if (d2 <= innerR2) {
        sum += gray[y * width + x];
        count++;
      } else if (d2 >= ringMinR2 && d2 <= ringMaxR2) {
        ringVals.push(gray[y * width + x]);
      }
    }
  }

  let localWhite = paperWhite;
  if (ringVals.length >= 8) {
    ringVals.sort((a, b) => a - b);
    const p85 = ringVals[Math.min(ringVals.length - 1, Math.floor(ringVals.length * 0.85))];
    localWhite = Math.max(inkBlack + 35, Math.min(255, p85));
  }

  const avg = count ? sum / count : localWhite;
  const span = Math.max(30, localWhite - inkBlack);
  const fill = Math.max(0, Math.min(1, (localWhite - avg) / span));
  return { id: bubble.id, label: bubble.label, x: center.x, y: center.y, fill: Math.round(fill * 1000) / 1000, marked: false };
}

/** Bir baloncuk grubundan (ör. A/B/C/D veya 1/2/3) işaretli olanı belirler. */
function pickMarked<T>(
  samples: BubbleSample[],
  values: T[],
  markThreshold = 0.36
): { value: T | null; status: BubbleReadStatus } {
  const markedIdxs: number[] = [];
  samples.forEach((s, i) => {
    if (s.fill >= markThreshold) {
      s.marked = true;
      markedIdxs.push(i);
    }
  });

  if (markedIdxs.length === 0) {
    // Hafif kurşun kalemle işaretlenmiş ama grubundaki diğer boş baloncuklardan açıkça koyu olan tek işareti yakala
    if (samples.length >= 2) {
      const order = samples.map((s, i) => ({ i, fill: s.fill })).sort((a, b) => b.fill - a.fill);
      const top = order[0];
      const second = order[1];
      const lightest = order[order.length - 1];
      if (top.fill >= 0.25 && top.fill - second.fill >= 0.16 && top.fill - lightest.fill >= 0.18) {
        samples[top.i].marked = true;
        return { value: values[top.i], status: 'ok' };
      }
    }
    return { value: null, status: 'empty' };
  }
  if (markedIdxs.length === 1) return { value: values[markedIdxs[0]], status: 'ok' };

  // Birden fazla işaret varsa en koyuyu öner ama belirsiz (ambiguous) olarak işaretle
  markedIdxs.sort((a, b) => samples[b].fill - samples[a].fill);
  const top = samples[markedIdxs[0]].fill;
  const second = samples[markedIdxs[1]].fill;
  // Eğer en koyu, ikincisinden çok belirgin biçimde koyuysa (silinmiş iz durumu), tek kabul et
  if (top - second >= 0.28) {
    samples.forEach((s, i) => (s.marked = i === markedIdxs[0]));
    return { value: values[markedIdxs[0]], status: 'ok' };
  }
  return { value: values[markedIdxs[0]], status: 'ambiguous' };
}

/** Görüntüdeki kağıt beyazı (90. yüzdelik) ve mürekkep siyahı (5. yüzdelik) parlaklığını kestirir. */
function estimateContrast(gray: Uint8Array): { paperWhite: number; inkBlack: number } {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  const pct = (p: number) => {
    const target = total * p;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return i;
    }
    return 255;
  };
  return { paperWhite: pct(0.9), inkBlack: pct(0.03) };
}

/** Ana OMR çözücü: RGBA görüntüden Yoklama No + soru şıkları + güven düzeylerini okur. */
export function decodeOmrImage(img: RgbaImage, itemCount = 6): OmrResult {
  const layout = buildOmrLayout(itemCount);
  const gray = toGrayscale(img);
  const thresh = otsuThreshold(gray);
  const { paperWhite, inkBlack } = estimateContrast(gray);
  const { found: fiducialsFound, corners } = detectFiducials(gray, img.width, img.height, thresh);

  const H = computeHomography(
    [FIDUCIALS.tl, FIDUCIALS.tr, FIDUCIALS.bl, FIDUCIALS.br],
    [corners.tl, corners.tr, corners.bl, corners.br]
  );

  const sample = (b: BubbleSpec) => measureBubbleFill(gray, img.width, img.height, H, b, layout.bubbleRadius, paperWhite, inkBlack);

  const warnings: string[] = [];
  if (!fiducialsFound) {
    warnings.push('4 köşe hizalama karesi net bulunamadı; optik kutunun tamamı kadrajda olacak şekilde tekrar çekebilirsiniz.');
  }

  const tensSamples = layout.tens.map(sample);
  const onesSamples = layout.ones.map(sample);
  const tensPick = pickMarked(tensSamples, layout.tens.map((t) => t.digit));
  const onesPick = pickMarked(onesSamples, layout.ones.map((o) => o.digit));

  let studentNo: number | null = null;
  let studentNoStatus: BubbleReadStatus = 'empty';
  if (tensPick.status === 'ambiguous' || onesPick.status === 'ambiguous') {
    studentNoStatus = 'ambiguous';
    if (tensPick.value !== null && onesPick.value !== null) studentNo = tensPick.value * 10 + onesPick.value;
    warnings.push('Yoklama numarasında çift işaretleme algılandı.');
  } else if (onesPick.value !== null) {
    const t = tensPick.value ?? 0; // Öğrenci 05 yerine sadece 5 işaretlediyse 0 kabul et
    studentNo = t * 10 + onesPick.value;
    studentNoStatus = studentNo >= 1 ? 'ok' : 'ambiguous';
    if (studentNo < 1) warnings.push('Yoklama numarası 0 okundu; lütfen kontrol edin.');
  } else {
    warnings.push('Yoklama numarası okunamadı; elle seçebilirsiniz.');
  }

  const questions: QuestionOmrRead[] = layout.questions.map((q) => {
    const optionSamples = q.options.map(sample);
    const confidenceSamples = q.confidences.map(sample);
    const optPick = pickMarked(optionSamples, q.options.map((o) => o.option));
    const confPick = pickMarked(confidenceSamples, q.confidences.map((c) => c.confidence));

    if (optPick.status === 'ambiguous') warnings.push(`S${q.questionIndex + 1} şıkkında çift işaretleme var.`);
    if (confPick.status === 'ambiguous') warnings.push(`S${q.questionIndex + 1} güven düzeyinde çift işaretleme var.`);

    return {
      questionIndex: q.questionIndex,
      option: optPick.value,
      optionStatus: optPick.status,
      confidence: confPick.value,
      confidenceStatus: confPick.status,
      optionSamples,
      confidenceSamples,
    };
  });

  return {
    ok: fiducialsFound && studentNo !== null && studentNoStatus === 'ok',
    fiducialsFound,
    corners,
    studentNo,
    studentNoStatus,
    tensSamples,
    onesSamples,
    questions,
    warnings,
  };
}
