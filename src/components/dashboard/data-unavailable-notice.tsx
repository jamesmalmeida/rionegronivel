'use client';

import { AlertTriangle, CloudOff, Clock } from 'lucide-react';

export type DataNoticeKind = 'unavailable' | 'cached';

interface DataUnavailableNoticeProps {
  kind: DataNoticeKind;
  message: string;
  ageMinutes?: number;
}

/**
 * Aviso honesto de indisponibilidade de dados.
 *
 * O app nunca deve exibir um nível fabricado como se fosse medição. Quando a
 * telemetria da ANA ou a previsão do tempo falham, este cartão ocupa o lugar
 * do número — ou o acompanha, quando a leitura exibida é a última recebida.
 */
export function DataUnavailableNotice({ kind, message, ageMinutes }: DataUnavailableNoticeProps) {
  const isStale = kind === 'cached';
  const Icon = isStale ? Clock : CloudOff;

  return (
    <div
      role="status"
      className={`rounded-2xl border p-4 sm:p-5 flex gap-3 items-start ${
        isStale ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div className={`shrink-0 rounded-xl p-2 ${isStale ? 'bg-amber-100' : 'bg-slate-200'}`}>
        <Icon className={`w-5 h-5 ${isStale ? 'text-amber-700' : 'text-slate-600'}`} aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <p className={`text-sm font-bold ${isStale ? 'text-amber-900' : 'text-slate-800'}`}>
          {isStale
            ? `Última leitura recebida há ${ageMinutes ?? '—'} min`
            : 'Dados do rio indisponíveis no momento'}
        </p>
        <p className={`text-xs mt-1 leading-relaxed ${isStale ? 'text-amber-800' : 'text-slate-600'}`}>
          {message}
        </p>
        {!isStale && (
          <p className="text-xs mt-2 text-slate-600 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            Em caso de emergência, procure a Defesa Civil: <strong>199</strong>.
          </p>
        )}
      </div>
    </div>
  );
}

export default DataUnavailableNotice;
