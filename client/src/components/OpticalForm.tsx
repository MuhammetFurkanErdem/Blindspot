import { buildOmrLayout } from '../../../shared/omrSpec.js';
import type { Item } from '../../../shared/types.js';

interface Props {
  items: Item[];
  showAnswerKey?: boolean;
}

/**
 * Yazdırılabilir Optik Cevap Formu (OMR).
 * Koordinatlar shared/omrSpec.ts ile birebir aynıdır; tarayıcı OMR motoru
 * 4 köşedeki siyah hizalama karelerini okuyarak her baloncuğu deterministik olarak çözer.
 */
export function OpticalForm({ items, showAnswerKey = false }: Props) {
  const layout = buildOmrLayout(items.length);
  const halfF = layout.fiducialSize / 2;

  return (
    <section className="print-question mt-4 rounded-lg border border-slate-400 bg-white p-2">
      <div className="mb-1 flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
        <span>Optik Cevap Formu (OMR) — Baloncukların içini koyu kalemle doldurunuz</span>
        <span>Güven: 1 Emin değilim · 2 Kısmen · 3 Eminim</span>
      </div>

      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="block h-auto w-full"
        role="img"
        aria-label="Optik cevap formu"
      >
        {/* Beyaz arka plan */}
        <rect x={0} y={0} width={layout.width} height={layout.height} fill="#ffffff" />

        {/* 4 köşe hizalama karesi (fiducial) */}
        {(['tl', 'tr', 'bl', 'br'] as const).map((k) => {
          const p = layout.fiducials[k];
          return (
            <rect
              key={k}
              x={p.x - halfF}
              y={p.y - halfF}
              width={layout.fiducialSize}
              height={layout.fiducialSize}
              fill="#000000"
            />
          );
        })}

        {/* İç çerçeve (hizalama karelerinden uzak, temiz boşluklu) */}
        <rect
          x={44}
          y={12}
          width={layout.width - 88}
          height={layout.height - 24}
          rx={6}
          fill="none"
          stroke="#cbd5e1"
          strokeWidth={1}
        />

        {/* Bölüm ayırıcı: Yoklama No | Sorular */}
        <line x1={250} y1={20} x2={250} y2={layout.height - 20} stroke="#94a3b8" strokeWidth={1} strokeDasharray="3 3" />

        {/* Sol Bölüm Başlığı: Yoklama No */}
        <text x={60} y={34} fontSize={10} fontWeight="700" fill="#0f172a">
          YOKLAMA NO (01–60)
        </text>
        <text x={60} y={53} fontSize={8.5} fontWeight="600" fill="#475569">
          Onlar
        </text>
        <text x={60} y={99} fontSize={8.5} fontWeight="600" fill="#475569">
          Birler
        </text>

        {/* Onlar basamağı (0–5) */}
        {layout.tens.map((b) => (
          <g key={b.id}>
            <circle cx={b.x} cy={b.y} r={layout.bubbleRadius} fill="#ffffff" stroke="#1e293b" strokeWidth={1.3} />
            <text x={b.x} y={b.y + 3.2} textAnchor="middle" fontSize={8.5} fontWeight="600" fill="#64748b">
              {b.label}
            </text>
          </g>
        ))}

        {/* Birler basamağı (0–9) */}
        {layout.ones.map((b) => (
          <g key={b.id}>
            <circle cx={b.x} cy={b.y} r={layout.bubbleRadius} fill="#ffffff" stroke="#1e293b" strokeWidth={1.3} />
            <text x={b.x} y={b.y + 3.2} textAnchor="middle" fontSize={8.5} fontWeight="600" fill="#64748b">
              {b.label}
            </text>
          </g>
        ))}

        {/* Sağ Bölüm Başlıkları: S1–S3 ve S4–S6 */}
        {[272, ...(layout.questions.length > 3 ? [488] : [])].map((x0, colIdx) => (
          <g key={colIdx}>
            <text x={x0} y={34} fontSize={9.5} fontWeight="700" fill="#0f172a">
              {colIdx === 0 ? 'SORULAR 1–3' : 'SORULAR 4–6'}
            </text>
            <text x={x0 + 62} y={50} textAnchor="middle" fontSize={8.5} fontWeight="700" fill="#475569">
              ŞIK (A–D)
            </text>
            <text x={x0 + 154} y={50} textAnchor="middle" fontSize={8.5} fontWeight="700" fill="#475569">
              GÜVEN (1–3)
            </text>
          </g>
        ))}

        {/* 2 sütun arası ayırıcı */}
        {layout.questions.length > 3 && (
          <line x1={472} y1={24} x2={472} y2={layout.height - 22} stroke="#e2e8f0" strokeWidth={1} />
        )}

        {/* Soru satırları */}
        {layout.questions.map((q) => {
          const item = items[q.questionIndex];
          const correctOpt = item?.options.find((o) => o.isCorrect)?.label;
          return (
            <g key={q.questionIndex}>
              <text x={q.labelX} y={q.y + 3.5} fontSize={10} fontWeight="700" fill="#0f172a">
                S{q.questionIndex + 1}
              </text>

              {q.options.map((b) => {
                const isKey = showAnswerKey && correctOpt === b.option;
                return (
                  <g key={b.id}>
                    <circle
                      cx={b.x}
                      cy={b.y}
                      r={layout.bubbleRadius}
                      fill={isKey ? '#10b981' : '#ffffff'}
                      stroke={isKey ? '#047857' : '#1e293b'}
                      strokeWidth={1.3}
                    />
                    <text
                      x={b.x}
                      y={b.y + 3.2}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight="600"
                      fill={isKey ? '#ffffff' : '#64748b'}
                    >
                      {b.label}
                    </text>
                  </g>
                );
              })}

              <line x1={q.dividerX} y1={q.y - 10} x2={q.dividerX} y2={q.y + 10} stroke="#cbd5e1" strokeWidth={1} />

              {q.confidences.map((b) => (
                <g key={b.id}>
                  <circle cx={b.x} cy={b.y} r={layout.bubbleRadius} fill="#ffffff" stroke="#1e293b" strokeWidth={1.3} />
                  <text x={b.x} y={b.y + 3.2} textAnchor="middle" fontSize={8.5} fontWeight="600" fill="#64748b">
                    {b.label}
                  </text>
                </g>
              ))}
            </g>
          );
        })}
      </svg>
    </section>
  );
}
