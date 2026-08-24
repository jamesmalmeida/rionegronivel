'use client';

import React, { useState, useMemo } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import {
  Loader2,
  TrendingUp,
  TrendingDown,
  Activity,
  BookOpen,
} from 'lucide-react';

export interface FloodEventPreset {
  year: number;
  date: string;
  level: number;
  label: string;
  shortLabel: string;
  rank: string;
  description: string;
}

export const HISTORICAL_FLOOD_PRESETS: FloodEventPreset[] = [
  {
    rank: '1º',
    year: 1983,
    date: '13/07/1983',
    level: 14.57,
    label: '1983 (14,57m)',
    shortLabel: '1983 - Recorde Histórico',
    description: 'A maior cheia da história registrada no Rio Negro. Inundou toda a área central e isolou as cidades.',
  },
  {
    rank: '2º',
    year: 1992,
    date: '02/06/1992',
    level: 14.39,
    label: '1992 (14,39m)',
    shortLabel: '1992 - 2ª Maior Cheia',
    description: 'Segunda maior enchente histórica. Submergiu 3 pontes e atingiu bairros inteiros em RioMafra.',
  },
  {
    rank: '3º',
    year: 2023,
    date: '15/10/2023',
    level: 14.00,
    label: '2023 (14,00m)',
    shortLabel: '2023 - Cheia de Outubro',
    description: 'Grande enchente recente que interditou o centro de Mafra e isolou acessos principais.',
  },
  {
    rank: '4º',
    year: 2014,
    date: '09/06/2014',
    level: 13.68,
    label: '2014 (13,68m)',
    shortLabel: '2014 - Cheia de Junho',
    description: 'Enchente severa com fortes enxurradas nas cabeceiras e evacuação em massa dos ribeirinhos.',
  },
  {
    rank: '5º',
    year: 1984,
    date: '10/08/1984',
    level: 10.08,
    label: '1984 (10,08m)',
    shortLabel: '1984 (10,08m)',
    description: 'Cheia expressiva um ano após o recorde de 1983, superando a cota de 10 metros.',
  },
];

export const BRIDGES_DATA = [
  { name: 'Pte. Metálica', threshold: 8.50, color: '#8b5cf6', fullDescription: 'Interdita aos 8,50 m' },
  { name: 'Pte. Severiano Maia', threshold: 10.50, color: '#f59e0b', fullDescription: 'Interdita aos 10,50 m' },
  { name: 'Pte. Rodrigo Ajuz', threshold: 11.00, color: '#f97316', fullDescription: 'Interdita aos 11,00 m' },
  { name: 'Pte. BR-116', threshold: 15.00, color: '#ef4444', fullDescription: 'Interdita aos 15,00 m' },
];

interface RiverLevelChartProps {
  data: { date: string; level: number }[];
  period: string;
  isLoading?: boolean;
  rightAction?: React.ReactNode;
  currentLevel?: number;
}

export default function RiverLevelChart({
  data,
  period,
  isLoading = false,
  rightAction,
  currentLevel = 0,
}: RiverLevelChartProps) {
  const [showBridges, setShowBridges] = useState<boolean>(true);

  // 1. Resumo do Período Selecionado
  const stats = useMemo(() => {
    if (!data.length) return { max: { level: 0, date: '' }, min: 0, avg: 0 };

    let maxLevel = -Infinity;
    let maxDate = '';
    let minLevel = Infinity;
    let sum = 0;

    for (const d of data) {
      if (d.level > maxLevel) {
        maxLevel = d.level;
        maxDate = d.date;
      }
      if (d.level < minLevel) {
        minLevel = d.level;
      }
      sum += d.level;
    }

    return {
      max: {
        level: maxLevel > -Infinity ? maxLevel : 0,
        date: maxDate,
      },
      min: minLevel < Infinity ? minLevel : 0,
      avg: data.length ? sum / data.length : 0,
    };
  }, [data]);

  const formattedMaxDate = useMemo(() => {
    if (!stats.max.date) return '';
    try {
      const d = new Date(stats.max.date);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        });
      }
    } catch {
      return stats.max.date;
    }
    return stats.max.date;
  }, [stats.max.date]);

  // 2. Domínio dinâmico do Eixo Y do gráfico
  const yDomain = useMemo(() => {
    const dataMax = stats.max.level;
    if (showBridges) {
      const ceiling = Math.max(dataMax + 0.8, 7.5);
      return [0, Number(ceiling.toFixed(1))];
    }
    return ['auto', 'auto'];
  }, [stats.max.level, showBridges]);

  return (
    <div className="space-y-3.5">
      {/* 1. Mini-Cards de Resumo do Período Selecionado */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
            <TrendingUp className="h-3.5 w-3.5 text-purple-600 shrink-0" />
            <span className="truncate">Pico no Período</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="text-xl sm:text-2xl font-black text-slate-900 leading-none">
              {stats.max.level.toFixed(2)}
            </span>
            <span className="text-xs font-bold text-slate-400">m</span>
          </div>
          {formattedMaxDate && (
            <p className="text-[10px] text-slate-400 font-medium mt-1 truncate">
              {formattedMaxDate}
            </p>
          )}
        </div>

        <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
            <TrendingDown className="h-3.5 w-3.5 text-blue-600 shrink-0" />
            <span className="truncate">Nível Mínimo</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="text-xl sm:text-2xl font-black text-slate-900 leading-none">
              {stats.min.toFixed(2)}
            </span>
            <span className="text-xs font-bold text-slate-400">m</span>
          </div>
          <p className="text-[10px] text-slate-400 font-medium mt-1 truncate">
            Cota mais baixa
          </p>
        </div>

        <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
            <Activity className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span className="truncate">Nível Médio</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="text-xl sm:text-2xl font-black text-slate-900 leading-none">
              {stats.avg.toFixed(2)}
            </span>
            <span className="text-xs font-bold text-slate-400">m</span>
          </div>
          <p className="text-[10px] text-slate-400 font-medium mt-1 truncate">
            Média dos {period}
          </p>
        </div>
      </div>

      {/* 2. Container Principal do Gráfico */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs space-y-3">
        {/* Cabeçalho do Gráfico com Seletor de Período */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-tight">
                Evolução Temporal do Nível
              </h3>
              <p className="text-[11px] text-slate-500 font-medium">
                Série telemétrica recente com linhas de referência das pontes
              </p>
            </div>
            {isLoading && (
              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 animate-pulse ml-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Atualizando...</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            {rightAction}
          </div>
        </div>

        {/* Legenda Rápida das Linhas das Pontes */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-semibold text-slate-500 pt-0.5 px-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-slate-600">Marcos Viários:</span>
            {BRIDGES_DATA.map((b) => (
              <span key={b.name} className="inline-flex items-center gap-1">
                <span
                  className="w-2.5 h-0.5 rounded-full inline-block"
                  style={{ backgroundColor: b.color }}
                />
                <strong className="text-slate-700">{b.name}</strong> ({b.threshold.toFixed(1)}m)
              </span>
            ))}
          </div>

          <button
            onClick={() => setShowBridges((prev) => !prev)}
            className="text-[10px] text-blue-600 hover:underline font-bold cursor-pointer ml-auto"
          >
            {showBridges ? 'Ocultar Linhas de Pontes' : 'Mostrar Linhas de Pontes'}
          </button>
        </div>

        {/* Gráfico Recharts com Altura Expandida */}
        <div
          className={`w-full min-h-0 h-[340px] sm:h-[380px] transition-opacity duration-200 ${
            isLoading ? 'opacity-50' : 'opacity-100'
          }`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 20, right: 15, left: -15, bottom: 0 }}>
              <defs>
                <linearGradient id="colorLevelLight" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0284c7" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#0284c7" stopOpacity={0.0} />
                </linearGradient>
              </defs>

              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />

              <XAxis
                dataKey="date"
                stroke="#94a3b8"
                tick={{ fill: '#64748b', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                dy={8}
                tickFormatter={(val: string | number) => {
                  try {
                    const d = new Date(val);
                    if (isNaN(d.getTime())) return String(val);
                    return d.toLocaleDateString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                    });
                  } catch {
                    return String(val);
                  }
                }}
              />

              <YAxis
                stroke="#94a3b8"
                tick={{ fill: '#64748b', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                domain={yDomain}
                unit="m"
              />

              <Tooltip
                contentStyle={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '0.75rem',
                  boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
                  color: '#0f172a',
                  fontSize: '12px',
                  fontWeight: '600',
                }}
                itemStyle={{ color: '#0284c7' }}
                labelFormatter={(label: React.ReactNode) => {
                  if (label === null || label === undefined) return '';
                  try {
                    const d = new Date(String(label));
                    if (isNaN(d.getTime())) return String(label);
                    return d.toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                  } catch {
                    return String(label);
                  }
                }}
              />

              {/* 1. Linhas de Risco Padrão da Defesa Civil */}
              <ReferenceLine
                y={5}
                stroke="#f59e0b"
                strokeDasharray="4 4"
                strokeWidth={1}
                label={{
                  position: 'insideTopLeft',
                  value: 'Atenção (5m)',
                  fill: '#d97706',
                  fontSize: 10,
                  fontWeight: 700,
                }}
              />
              <ReferenceLine
                y={6}
                stroke="#f97316"
                strokeDasharray="4 4"
                strokeWidth={1}
                label={{
                  position: 'insideTopLeft',
                  value: 'Alerta (6m)',
                  fill: '#ea580c',
                  fontSize: 10,
                  fontWeight: 700,
                }}
              />
              <ReferenceLine
                y={7}
                stroke="#ef4444"
                strokeDasharray="4 4"
                strokeWidth={1}
                label={{
                  position: 'insideTopLeft',
                  value: 'Emergência (7m)',
                  fill: '#dc2626',
                  fontSize: 10,
                  fontWeight: 700,
                }}
              />

              {/* 2. Linhas das 4 Pontes Intermunicipais */}
              {showBridges && (
                <>
                  <ReferenceLine
                    y={8.5}
                    stroke="#8b5cf6"
                    strokeDasharray="3 3"
                    strokeWidth={1.5}
                    label={{
                      position: 'insideBottomLeft',
                      value: '🌉 Pte. Metálica (8,50m)',
                      fill: '#7c3aed',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                  <ReferenceLine
                    y={10.5}
                    stroke="#f59e0b"
                    strokeDasharray="3 3"
                    strokeWidth={1.5}
                    label={{
                      position: 'insideBottomLeft',
                      value: '🌉 Pte. Severiano Maia (10,50m)',
                      fill: '#d97706',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                  <ReferenceLine
                    y={11.0}
                    stroke="#f97316"
                    strokeDasharray="3 3"
                    strokeWidth={1.5}
                    label={{
                      position: 'insideBottomLeft',
                      value: '🌉 Pte. Rodrigo Ajuz (11,00m)',
                      fill: '#ea580c',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                  <ReferenceLine
                    y={15.0}
                    stroke="#ef4444"
                    strokeDasharray="3 3"
                    strokeWidth={1.5}
                    label={{
                      position: 'insideBottomLeft',
                      value: '🌉 Pte. BR-116 (15,00m)',
                      fill: '#dc2626',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  />
                </>
              )}


              {/* Área do Nível Observado */}
              <Area
                type="monotone"
                dataKey="level"
                name="Nível do Rio"
                stroke="#0284c7"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#colorLevelLight)"
                activeDot={{ r: 5, fill: '#0284c7', stroke: '#ffffff', strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

      </div>

      {/* 3. Grandes Cheias Históricas do Rio Negro */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
          <div className="p-2 rounded-lg bg-purple-100 text-purple-700 shrink-0">
            <BookOpen className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-tight">
              Grandes Cheias Históricas do Rio Negro
            </h3>
            <p className="text-[11px] text-slate-500 font-medium">
              Conheça os eventos que marcaram a região de Rio Negro (PR) e Mafra (SC)
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {HISTORICAL_FLOOD_PRESETS.map((preset) => (
            <div
              key={preset.year}
              className="p-3.5 rounded-xl border border-slate-200/80 bg-gradient-to-r from-slate-50/80 to-white hover:border-purple-200 transition-colors"
            >
              <div className="flex items-start gap-3">
                <div className="flex flex-col items-center shrink-0">
                  <span className="text-[10px] font-black text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded-md border border-purple-200">
                    {preset.rank}
                  </span>
                  <span className="text-lg sm:text-xl font-black text-slate-900 mt-1 leading-none">
                    {preset.level.toFixed(2)}
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">metros</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h4 className="text-sm font-bold text-slate-900">
                      {preset.shortLabel}
                    </h4>
                    <span className="text-[10.5px] font-semibold text-slate-400">
                      {preset.date}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 font-medium mt-1 leading-relaxed">
                    {preset.description}
                  </p>
                  {/* Bridges status for this flood level */}
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {BRIDGES_DATA.map((b) => (
                      <span
                        key={b.name}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          preset.level >= b.threshold
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {b.name} {preset.level >= b.threshold ? '🚫' : '✅'}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
