import { buildOmrLayout } from '../../../shared/omrSpec.js';
import type { Item } from '../../../shared/types.js';

interface Props {
  items: Item[];
  showAnswerKey?: boolean;
}

/**
 * Kompakt, tek çerçeveli Yazdırılabilir Optik Cevap Formu (OMR).
 * Koyu modda dahi her zaman beyaz zemin / siyah mürekkep görünümünde kalır.
 */
export function OpticalForm({ items, showAnswerKey = false }: Props) {
  const layout = buildOmrLayout(items.length);
  const halfF = layout.fiducialSize / 2;

  return (
    <section className="print-question mt-3.5 overflow-hidden rounded-md border border-slate-400 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-2.5 py-1 text-[9px] font-semibold tracking-wide text-slate-700">
        <span className="uppercase">Optik Cevap Formu (OMR) — Baloncukları koyu kalemle taşmadan doldurunuz</span>
        <span className="hidden sm:inline">Güven: 1 Emin değilim · 2 Kısmen · 3 Eminim</span>
      </div>

      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="block h-auto w-full bg-white"
        role="img"
        aria-label="Optik cevap formu"
      >
        <rect x={0} y={0} width={layout.width} height={layout.height} fill="#ffffff" />

        {/* 4 köşe siyah hizalama karesi (fiducial) */}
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

        {/* Bölüm ayırıcı: Yoklama No | Sorular */}
        <line x1={230} y1={14} x2={230} y2={layout.height - 14} stroke="#cbd5e1" strokeWidth={1} strokeDasharray="3 3" />

        {/* Sol Bölüm: Yoklama No (yatay hizalı Onlar / Birler satır başlıkları) */}
        <text x={38} y={28} fontSize={9} fontWeight="700" fill="#0f172a">
          YOKLAMA NO (01–60)
        </text>
        <text x={38} y={57} fontSize={8.5} fontWeight="600" fill="#475569">
          Onlar
        </text>
        <text x={38} y={89} fontSize={8.5} fontWeight="600" fill="#475569">
          Birler
        </text>

        {layout.tens.map((b) => (
          <g key={b.id}>
            <circle cx={b.x} cy={b.y} r={layout.bubbleRadius} fill="#ffffff" stroke="#1e293b" strokeWidth={1.2} />
            <text x={b.x} y={b.y + 2.8} textAnchor="middle" fontSize={7.5} fontWeight="600" fill="#64748b">
              {b.label}
            </text>
          </g>
        ))}

        {layout.ones.map((b) => (
          <g key={b.id}>
            <circle cx={b.x} cy={b.y} r={layout.bubbleRadius} fill="#ffffff" stroke="#1e293b" strokeWidth={1.2} />
            <text x={b.x} y={b.y + 2.8} textAnchor="middle" fontSize={7.5} fontWeight="600" fill="#64748b">
              {b.label}
            </text>
          </g>
        ))}

        {/* Sağ Bölüm Başlıkları */}
        {[250, ...(layout.questions.length > 3 ? [474] : [])].map((x0, colIdx) => (
          <g key={colIdx}>
            <text x={x0} y={28} fontSize={8.5} fontWeight="700" fill="#0f172a">
              {colIdx === 0 ? 'S1–S3' : 'S4–S6'}
            </text>
            <text x={x0 + 55.5} y={28} textAnchor="middle" fontSize={8} fontWeight="700" fill="#475569">
              ŞIK (A–D)
            </text>
            <text x={x0 + 139} y={28} textAnchor="middle" fontSize={8} fontWeight="700" fill="#475569">
              GÜVEN (1–3)
            </text>
          </g>
        ))}

        {/* 2 soru sütunu arası ince ayırıcı */}
        {layout.questions.length > 3 && (
          <line x1={454} y1={16} x2={454} y2={layout.height - 16} stroke="#e2e8f0" strokeWidth={1} />
        )}

        {/* Soru satırları */}
        {layout.questions.map((q) => {
          const item = items[q.questionIndex];
          const correctOpt = item?.options.find((o) => o.isCorrect)?.label;
          return (
            <g key={q.questionIndex}>
              <text x={q.labelX} y={q.y + 3} fontSize={9} fontWeight="700" fill="#0f172a">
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
                      strokeWidth={1.2}
                    />
                    <text
                      x={b.x}
                      y={b.y + 2.8}
                      textAnchor="middle"
                      fontSize={7.5}
                      fontWeight="600"
                      fill={isKey ? '#ffffff' : '#64748b'}
                    >
                      {b.label}
                    </text>
                  </g>
                );
              })}

              <line x1={q.dividerX} y1={q.y - 8} x2={q.dividerX} y2={q.y + 8} stroke="#cbd5e1" strokeWidth={1} />

              {q.confidences.map((b) => (
                <g key={b.id}>
                  <circle cx={b.x} cy={b.y} r={layout.bubbleRadius} fill="#ffffff" stroke="#1e293b" strokeWidth={1.2} />
                  <text x={b.x} y={b.y + 2.8} textAnchor="middle" fontSize={7.5} fontWeight="600" fill="#64748b">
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
