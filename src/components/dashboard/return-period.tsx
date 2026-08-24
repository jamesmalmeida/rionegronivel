'use client';

import { useMemo } from 'react';
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ZAxis,
} from 'recharts';
import {
  Sparkles,
  HelpCircle,
  Clock,
  History,
  TrendingUp,
} from 'lucide-react';
import type { GumbelParameters } from '@/lib/statistics';

interface ReturnPeriodProps {
  table: { years: number; level: number; probability: number }[];
  annualMaxima: { year: number; maxLevel: number }[];
  gumbelParams?: GumbelParameters;
}

export default function ReturnPeriod({
  table,
  annualMaxima,
  gumbelParams = { location: 6.82, scale: 2.14 },
}: ReturnPeriodProps) {
  const fittedLineData = useMemo(() => {
    return table
      .map((t) => ({
        x: t.years,
        y: t.level,
        prob: t.probability,
      }))
      .sort((a, b) => a.x - b.x);
  }, [table]);

  const getFriendlyLabel = (years: number) => {
    switch (years) {
      case 2:
        return 'Cheia Comum';
      case 5:
        return 'Cheia Forte';
      case 10:
        return 'Enchente Decenal';
      case 25:
        return 'Grande Cheia';
      case 50:
        return 'Muito Rara';
      case 100:
        return 'Cheia Centenária';
      default:
        return `Recorrência ${years}a`;
    }
  };

  const getSeverityBadge = (years: number) => {
    if (years >= 50) return 'bg-purple-100 text-purple-800 border-purple-200';
    if (years >= 25) return 'bg-rose-100 text-rose-800 border-rose-200';
    if (years >= 10) return 'bg-orange-100 text-orange-800 border-orange-200';
    if (years >= 5) return 'bg-amber-100 text-amber-800 border-amber-200';
    return 'bg-blue-100 text-blue-800 border-blue-200';
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs space-y-4">
      {/* Header Compacto da Seção de Gumbel */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-100">
            <TrendingUp className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-tight">
              Análise Probabilística & Modelagem de Extremos (Gumbel)
            </h3>
            <p className="text-[11px] text-slate-500 font-medium">
              Probabilidade estatística anual de ocorrência calculada para diferentes alturas de cheia
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-slate-100 text-slate-600 rounded-full text-[11px] font-semibold border border-slate-200 self-start sm:self-auto shrink-0">
          <History className="h-3 w-3 text-blue-600" />
          <span>Série 1930–2025 ({annualMaxima.length || 96} anos de dados)</span>
        </div>
      </div>

      {/* Grid 2 Colunas no Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* COLUNA ESQUERDA (6/12): GRÁFICO DA CURVA GUMBEL */}
        <div className="lg:col-span-6 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block">
              Curva de Probabilidade vs. Altura da Cheia:
            </span>
            <span className="text-[10.5px] text-slate-400 font-medium">
              μ = {gumbelParams.location.toFixed(2)} | β = {gumbelParams.scale.toFixed(2)}
            </span>
          </div>

          <div className="bg-slate-50/70 p-3 rounded-xl border border-slate-200">
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 15, bottom: 5, left: -20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    type="number"
                    dataKey="x"
                    unit="a"
                    stroke="#94a3b8"
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    domain={[0, 100]}
                    name="Tempo de Retorno (anos)"
                  />
                  <YAxis
                    type="number"
                    dataKey="y"
                    unit="m"
                    stroke="#94a3b8"
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    domain={['auto', 'auto']}
                    name="Nível do Rio (metros)"
                  />
                  <ZAxis range={[40, 40]} />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    content={({ payload }) => {
                      if (!payload || !payload.length) return null;
                      const d = payload[0].payload;
                      return (
                        <div className="bg-white border border-slate-200 rounded-lg p-2 shadow-sm text-xs space-y-0.5">
                          <p className="font-bold text-slate-800">
                            {getFriendlyLabel(d.x)} (~{d.x} anos)
                          </p>
                          <p className="text-blue-600 font-bold">
                            Nível Estimado: {d.y.toFixed(2)} m
                          </p>
                          <p className="text-slate-500 text-[11px]">
                            Chance anual: {d.prob ? d.prob.toFixed(1) : ((1 / d.x) * 100).toFixed(1)}% /ano
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Scatter
                    name="Distribuição de Gumbel"
                    data={fittedLineData}
                    fill="#0284c7"
                    line={{ stroke: '#0284c7', strokeWidth: 2.5 }}
                    shape="circle"
                  />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* COLUNA DIREITA (6/12): TABELA DIDÁTICA DE RETORNO */}
        <div className="lg:col-span-6 space-y-2.5">
          <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block">
            Tabela de Recorrência & Probabilidade Anual:
          </span>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] font-bold uppercase bg-slate-100 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">Evento / Tipo</th>
                  <th className="px-3 py-2">Tempo ($T_R$)</th>
                  <th className="px-3 py-2">Cota Estimada</th>
                  <th className="px-3 py-2 text-right">Chance / Ano</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-[11px]">
                {table.map((row, i) => (
                  <tr key={i} className="hover:bg-slate-50 transition-colors">
                    <td className="px-3 py-2 font-bold text-slate-800">
                      <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] border mr-1 font-bold ${getSeverityBadge(row.years)}`}>
                        {getFriendlyLabel(row.years)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      ~{row.years} anos
                    </td>
                    <td className="px-3 py-2 font-black text-slate-900">
                      {row.level.toFixed(2)} m
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-blue-700">
                      {row.probability.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Explicação Didática */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/90 flex items-start gap-2.5 text-xs text-slate-600">
            <HelpCircle className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed text-[11.5px]">
              <strong className="text-slate-800 font-bold">O que significa o Tempo de Retorno?</strong> Uma enchente centenária (100 anos) não significa que ela só ocorre uma vez por século, mas sim que em <strong>qualquer ano existe 1% de probabilidade</strong> estatística desse nível ser atingido ou superado.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

