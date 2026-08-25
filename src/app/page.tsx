'use client';

import { useState, useEffect, useCallback } from 'react';
import NavigationTabs, { type TabId } from '@/components/dashboard/navigation-tabs';
import HeroSection from '@/components/dashboard/hero-section';
import DataUnavailableNotice from '@/components/dashboard/data-unavailable-notice';
import RiskGauge from '@/components/dashboard/risk-gauge';
import FloodRuler from '@/components/dashboard/flood-ruler';
import StatsCards from '@/components/dashboard/stats-cards';
import RiverLevelChart from '@/components/dashboard/river-level-chart';
import PrecipitationChart from '@/components/dashboard/precipitation-chart';
import ReturnPeriod from '@/components/dashboard/return-period';
import EmergencyContacts from '@/components/dashboard/emergency-contacts';
import ForecastTrendChart from '@/components/dashboard/forecast-trend-chart';
import ForecastDailyCards from '@/components/dashboard/forecast-daily-cards';
import { DynamicAlertBanner } from '@/components/dashboard/dynamic-alert-banner';
import AggravatingFactorsCard from '@/components/dashboard/aggravating-factors-card';
import ImpactTimeline from '@/components/dashboard/impact-timeline';
import { classifyRisk, calculateExceedanceProbability } from '@/lib/statistics';
import type { RiskLevel } from '@/lib/constants';
import type { WeatherForecastResponse } from '@/lib/weather-api';
import type { HydrologicalProjectionResult } from '@/lib/hydrological-forecast';
import type { CombinedChartPoint } from '@/app/api/weather-forecast/route';
import { CloudRain, BarChart3, ShieldAlert, Sparkles, Info } from 'lucide-react';

interface RiverDataPoint {
  date: string;
  level: number;
  flow: number;
  precipitation: number;
}

interface PrecipDataPoint {
  date: string;
  precipitation: number;
  accumulated: number;
}

interface ReturnPeriodRow {
  years: number;
  level: number;
  probability: number;
}

interface AnnualMax {
  year: number;
  maxLevel: number;
}

interface RiverResponse {
  data: RiverDataPoint[];
  latest: RiverDataPoint | null;
  trend: { rate: number; direction: 'rising' | 'stable' | 'falling' };
  /** 'live' = leitura recente; 'cached' = última recebida; 'unavailable' = sem dado. */
  dataStatus?: 'live' | 'cached' | 'unavailable';
  dataAgeMinutes?: number;
  notice?: string;
}

interface PrecipResponse {
  data: PrecipDataPoint[];
}

interface StatsResponse {
  returnPeriodTable: ReturnPeriodRow[];
  annualMaxima: AnnualMax[];
  gumbelParams: { location: number; scale: number };
}

interface ForecastApiResponse {
  success: boolean;
  dataStatus?: 'live' | 'river_unavailable' | 'weather_unavailable';
  notice?: string;
  weather: WeatherForecastResponse;
  projection: HydrologicalProjectionResult;
  chartData: CombinedChartPoint[];
  hourlyChartData: CombinedChartPoint[];
  currentLevel: number;
  upstreamTrendRate?: number;
  soilMoisture?: number;
  lastUpdated: string;
}

const STORAGE_KEYS = {
  RIVER: 'riomafra_cache_river',
  PRECIP: 'riomafra_cache_precip',
  STATS: 'riomafra_cache_stats',
  FORECAST: 'riomafra_cache_forecast',
  LAST_FETCH: 'riomafra_cache_last_fetch',
};

export default function DashboardPage() {
  const [activeTab, setActiveTab] = useState<TabId>('live');
  const [riverData, setRiverData] = useState<RiverResponse | null>(null);
  const [precipData, setPrecipData] = useState<PrecipResponse | null>(null);
  const [statsData, setStatsData] = useState<StatsResponse | null>(null);
  const [forecastData, setForecastData] = useState<ForecastApiResponse | null>(null);
  const [period, setPeriod] = useState('7');
  const [periodCache, setPeriodCache] = useState<Record<string, RiverResponse>>({});
  const [loadingPeriod, setLoadingPeriod] = useState(false);
  const [hourlyFilter, setHourlyFilter] = useState<'day' | '12' | '24' | '48'>('day');
  const [refreshing, setRefreshing] = useState(false);
  const [lastFetch, setLastFetch] = useState<string>('');

  // Busca todos os módulos principais de forma progressiva e paralela
  const fetchAllData = useCallback(async (forceRefresh = false) => {
    const refreshParam = forceRefresh ? '&refresh=true' : '';
    const nowIso = new Date().toISOString();
    setLastFetch(nowIso);

    // 1. River Data (Prioridade Máxima: Nível em tempo real)
    fetch(`/api/river-data?days=${period}${refreshParam}`)
      // Também lê corpo de resposta 503: é ele que traz o aviso de indisponibilidade
      .then((res) => res.json().catch(() => null))
      .then((data: RiverResponse | null) => {
        if (data) {
          setRiverData(data);
          if (data.latest) setPeriodCache((prev) => ({ ...prev, [period]: data }));
          try {
            if (data.latest) localStorage.setItem(STORAGE_KEYS.RIVER, JSON.stringify(data));
          } catch (_) {}
        }
      })
      .catch((err) => console.error('Erro ao buscar river-data:', err));

    // 2. Previsão e Projeção do Tempo
    fetch(`/api/weather-forecast${forceRefresh ? '?refresh=true' : ''}`)
      .then((res) => res.json().catch(() => null))
      .then((data: ForecastApiResponse | null) => {
        if (data) {
          setForecastData(data);
          try {
            if (data.success) localStorage.setItem(STORAGE_KEYS.FORECAST, JSON.stringify(data));
          } catch (_) {}
        }
      })
      .catch((err) => console.error('Erro ao buscar weather-forecast:', err));

    // 3. Precipitação
    fetch(`/api/precipitation${forceRefresh ? '?refresh=true' : ''}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PrecipResponse | null) => {
        if (data) {
          setPrecipData(data);
          try {
            localStorage.setItem(STORAGE_KEYS.PRECIP, JSON.stringify(data));
          } catch (_) {}
        }
      })
      .catch((err) => console.error('Erro ao buscar precipitation:', err));

    // 4. Estatísticas Históricas e Período de Retorno
    fetch(`/api/statistics${forceRefresh ? '?refresh=true' : ''}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: StatsResponse | null) => {
        if (data) {
          setStatsData(data);
          try {
            localStorage.setItem(STORAGE_KEYS.STATS, JSON.stringify(data));
          } catch (_) {}
        }
      })
      .catch((err) => console.error('Erro ao buscar statistics:', err))
      .finally(() => {
        setRefreshing(false);
      });
  }, [period]);

  // Troca de período do histórico com cache em memória (instantâneo se já visitado)
  const handlePeriodChange = useCallback(async (newPeriod: string) => {
    setPeriod(newPeriod);

    // Se já está no cache da sessão, recupera instantaneamente (0 ms)
    if (periodCache[newPeriod]) {
      setRiverData(periodCache[newPeriod]);
      return;
    }

    setLoadingPeriod(true);
    try {
      const res = await fetch(`/api/river-data?days=${newPeriod}`);
      if (res.ok) {
        const data: RiverResponse = await res.json();
        setRiverData(data);
        setPeriodCache((prev) => ({ ...prev, [newPeriod]: data }));
      }
    } catch (err) {
      console.error(`Erro ao buscar dados do período ${newPeriod}d:`, err);
    } finally {
      setLoadingPeriod(false);
    }
  }, [periodCache]);

  const handleManualRefresh = useCallback(() => {
    setRefreshing(true);
    setPeriodCache({}); // Limpa o cache para forçar atualização completa
    fetchAllData(true);
  }, [fetchAllData]);

  // Hidratação Instantânea no Mount via Cache Local (0 ms) + Fetch em Segundo Plano
  useEffect(() => {
    // 1. Carrega dados do cache local imediatamente para exibição em 0ms
    try {
      const cachedRiver = localStorage.getItem(STORAGE_KEYS.RIVER);
      if (cachedRiver) {
        const parsed = JSON.parse(cachedRiver);
        setRiverData(parsed);
        setPeriodCache((prev) => ({ ...prev, [period]: parsed }));
      }

      const cachedForecast = localStorage.getItem(STORAGE_KEYS.FORECAST);
      if (cachedForecast) setForecastData(JSON.parse(cachedForecast));

      const cachedPrecip = localStorage.getItem(STORAGE_KEYS.PRECIP);
      if (cachedPrecip) setPrecipData(JSON.parse(cachedPrecip));

      const cachedStats = localStorage.getItem(STORAGE_KEYS.STATS);
      if (cachedStats) setStatsData(JSON.parse(cachedStats));
    } catch (_) {}

    // 2. Dispara atualização de rede imediatamente em segundo plano
    fetchAllData(false);

    // 3. Atualização periódica a cada 10 minutos
    const interval = setInterval(() => {
      fetchAllData(false);
    }, 10 * 60 * 1000);

    // 4. Atualiza automaticamente quando o usuário voltar para o aplicativo (foco na tela)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchAllData(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleVisibilityChange);
    };
  }, [fetchAllData, period]);

  // Nunca exibir número fabricado: sem leitura real, o painel declara a indisponibilidade.
  const riverUnavailable = !riverData?.latest;
  const riverStale = riverData?.dataStatus === 'cached';
  const dataNotice = riverData?.notice ?? forecastData?.notice;
  const currentLevel = riverData?.latest?.level ?? forecastData?.currentLevel ?? 0;
  const trend = riverData?.trend ?? { rate: 0, direction: 'stable' as const };
  const riskLevel: RiskLevel = classifyRisk(currentLevel);

  // Calcula estatísticas
  const levels = riverData?.data.map((d) => d.level) ?? [];
  const maxHistorical = levels.length
    ? {
        level: Math.max(...levels),
        date:
          riverData!.data[
            levels.indexOf(Math.max(...levels))
          ]?.date ?? '',
      }
    : { level: 0, date: '' };

  const precips = precipData?.data ?? [];
  const last24h = precips.slice(-1);
  const last72h = precips.slice(-3);
  const precip24h = last24h.reduce((s, d) => s + d.precipitation, 0);
  const precip72h = last72h.reduce((s, d) => s + d.precipitation, 0);

  // Dias sem enchente (> 7.0m)
  const floodDays = (() => {
    if (!riverData?.data.length) return 999;
    const lastFlood = [...riverData.data]
      .reverse()
      .find((d) => d.level >= 7.0);
    if (!lastFlood) return 999;
    const referenceTimestamp = lastFetch ? new Date(lastFetch).getTime() : new Date(lastFlood.date).getTime();
    const diff = referenceTimestamp - new Date(lastFlood.date).getTime();
    return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
  })();

  // Calcula Risco Anual de Enchente
  const annualFloodRisk = statsData?.gumbelParams
    ? calculateExceedanceProbability(7.0, statsData.gumbelParams) * 100
    : 0;

  // Filtra o gráfico horário com base na seleção
  const filteredHourlyData = forecastData?.hourlyChartData || [];

  return (
    <div className="pb-8">
      {/* Sistema de Abas / Menu */}
      <NavigationTabs
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        riskLevel={riskLevel}
      />

      <div className="mt-4 sm:mt-6">
        <DynamicAlertBanner 
          riskLevel={riskLevel} 
          forecastMaxLevel={forecastData?.projection?.overallTrend?.maxProjectedLevel}
          forecastPeakDate={forecastData?.projection?.overallTrend?.peakDate}
        />
      </div>

      {/* ========================================================================= */}
      {/* ABA 1: AO VIVO (MONITORAMENTO EM TEMPO REAL)                              */}
      {/* ========================================================================= */}
      {activeTab === 'live' && (
        <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-200">
          {/* Aviso honesto quando a telemetria falha (nunca exibir número fabricado) */}
          {riverUnavailable && (
            <DataUnavailableNotice
              kind="unavailable"
              message={dataNotice ?? 'Não foi possível obter a cota medida na estação 65100001 da ANA. Nenhum valor é exibido no lugar do dado real.'}
            />
          )}
          {!riverUnavailable && riverStale && (
            <DataUnavailableNotice
              kind="cached"
              ageMinutes={riverData?.dataAgeMinutes}
              message={dataNotice ?? 'A telemetria não respondeu na última consulta. O nível mostrado é a leitura mais recente recebida.'}
            />
          )}

          {/* 1. Destaque Visual: Cartão Principal Unificado + Termômetro de Risco */}
          {!riverUnavailable && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
            <div className="lg:col-span-2">
              <HeroSection
                level={currentLevel}
                trend={trend}
                lastUpdate={riverData?.latest?.date ?? lastFetch}
                riskLevel={riskLevel}
                precip24h={precip24h}
                recentReadings={riverData?.data || []}
                onRefresh={handleManualRefresh}
                isRefreshing={refreshing}
              />
            </div>
            <div className="flex items-center justify-center">
              <RiskGauge level={currentLevel} maxLevel={10} />
            </div>
          </div>
          )}

          {/* 2. Régua Prática de Inundação: O que acontece na cidade? */}
          {!riverUnavailable && currentLevel >= 4 && (
            <FloodRuler currentLevel={currentLevel} trend={trend} />
          )}

          {/* 3. Cartões de Resumo Rápido & Indicadores Exclusivos */}
          {!riverUnavailable && (
          <StatsCards
            currentLevel={currentLevel}
            flow={riverData?.latest?.flow}
            maxHistorical={maxHistorical}
            precip24h={precip24h}
            precip72h={precip72h}
            daysSinceFlood={floodDays}
            annualFloodRisk={annualFloodRisk}
          />
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* ABA 2: PREVISÃO DO TEMPO & PROJEÇÃO HIDROLÓGICA (7 DIAS)                  */}
      {/* ========================================================================= */}
      {activeTab === 'forecast' && (
        <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-200">


          {forecastData && forecastData.success ? (
            <>
              {/* 1. Gráfico de Projeção Horária Contínua (Curto Prazo) */}
              <ForecastTrendChart
                data={filteredHourlyData}
                projection={forecastData.projection}
                title="Projeção Contínua (Curto Prazo)"
                subtitle="Evolução suave do nível hora-a-hora"
                rightAction={
                  <div className="inline-flex bg-slate-100 p-1 rounded-xl shadow-xs border border-slate-200">
                    <div className="px-2 sm:px-3 py-1 text-[10px] sm:text-xs font-bold rounded-lg transition-all bg-white text-blue-700 shadow-xs">
                      Hoje
                    </div>
                  </div>
                }
              />

              {/* 2. Módulo de Alerta de Impacto Direto nas Vias/Bairros */}
              <ImpactTimeline 
                hourlyData={forecastData.hourlyChartData || []}
                dailyData={forecastData.chartData || []}
                currentLevel={currentLevel}
              />

              {/* 3. Gráfico de Tendência Futura Completo (7 Dias) */}
              <ForecastTrendChart
                data={forecastData.chartData}
                projection={forecastData.projection}
                title="Projeção de Nível & Tendência (Próximos 7 Dias)"
                subtitle="Integração do nível observado com previsão meteorológica e faixas de incerteza"
              />

              {/* 4. Visão Geral dos 7 Dias (Cards Diários com Previsão e Risco) */}
              <ForecastDailyCards
                weather={forecastData.weather}
                projection={forecastData.projection}
              />

              {/* 5. Sensores Físicos e Fatores Agravantes do Modelo (Técnico) */}
              <AggravatingFactorsCard 
                precip7Days={forecastData.weather.totalForecastRain7Days}
                soilMoisture={forecastData.soilMoisture}
                riverTrendRate={trend.rate}
              />
            </>
          ) : (
            forecastData && forecastData.success === false ? (
              <DataUnavailableNotice
                kind="unavailable"
                message={forecastData.notice ?? 'A projeção depende da telemetria da ANA e da previsão do tempo. Um dos dois serviços não respondeu — nenhuma projeção é exibida com dados fabricados.'}
              />
            ) : (
              <div className="p-8 text-center bg-white rounded-2xl border border-slate-200">
                <p className="text-sm text-slate-500 font-medium">
                  Carregando previsão do tempo e projeções...
                </p>
              </div>
            )
          )}

          {/* Gráfico de Chuva Recente e Acumulada */}
          <div>
            <h3 className="text-sm font-bold text-slate-700 mb-2 px-1">
              Volume de Chuva Recente nas Estações
            </h3>
            <PrecipitationChart data={precipData?.data ?? []} />
          </div>

          {/* Aviso sobre o Algoritmo e Margem de Erro */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3 text-xs text-slate-500 mt-2">
            <Info className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="text-slate-700 font-bold block mb-1">Sobre as projeções apresentadas:</strong>
              Utilizamos um modelo hidrológico algorítmico que avalia a chuva prevista, a inércia do rio e a umidade do solo para projetar o comportamento das águas. 
              Por se tratar de uma simulação preditiva, <strong>existe uma margem de erro possível</strong>. O objetivo é fornecer estimativas baseadas em dados para antecipar o cenário e auxiliar na prevenção, mas não representam certezas absolutas.
            </p>
          </div>
        </div>
      )}


      {/* ========================================================================= */}
      {/* ABA 4: HISTÓRICO & DADOS ESTATÍSTICOS                                     */}
      {/* ========================================================================= */}
      {activeTab === 'history' && (
        <div className="space-y-4 sm:space-y-5 animate-in fade-in duration-200">
          <div className="bg-gradient-to-r from-slate-800 via-slate-700 to-blue-900 rounded-2xl p-4 sm:p-5 text-white shadow-sm">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-white/20 backdrop-blur-md rounded-xl">
                <BarChart3 className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold">
                  Histórico Hidrológico & Análise Probabilística
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
                  Série histórica de níveis observados, simulação de cotas e distribuição estatística de extremos (Gumbel).
                </p>
              </div>
            </div>
          </div>

          {/* Gráfico do Nível do Rio com Seletor de Período Integrado */}
          <RiverLevelChart
            data={(riverData?.data ?? []).map((d) => ({
              date: d.date,
              level: d.level,
            }))}
            period={`${period} dias`}
            isLoading={loadingPeriod}
            currentLevel={currentLevel}
            rightAction={
              <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200 shadow-2xs">
                {[
                  { label: '7d', val: '7' },
                  { label: '30d', val: '30' },
                  { label: '90d', val: '90' },
                  { label: '180d', val: '180' },
                  { label: '365d', val: '365' },
                ].map((p) => (
                  <button
                    key={p.val}
                    onClick={() => handlePeriodChange(p.val)}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                      period === p.val
                        ? 'bg-white text-blue-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            }
          />

          {/* Análise Probabilística e Modelagem de Extremos (Gumbel & TR) */}
          <ReturnPeriod
            table={statsData?.returnPeriodTable ?? []}
            annualMaxima={statsData?.annualMaxima ?? []}
            gumbelParams={statsData?.gumbelParams}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* ABA 5: EMERGÊNCIA & CONTATOS                                             */}
      {/* ========================================================================= */}
      {activeTab === 'emergency' && (
        <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-200">
          <div className="bg-gradient-to-r from-rose-600 via-red-600 to-amber-600 rounded-2xl p-4 sm:p-6 text-white shadow-md">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-white/20 backdrop-blur-md rounded-xl">
                <ShieldAlert className="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold">
                  Canais de Emergência & Apoio à População
                </h2>
                <p className="text-xs sm:text-sm text-rose-100 mt-0.5">
                  Telefones diretos dos órgãos de socorro e Defesa Civil de Rio Negro (PR) e Mafra (SC).
                </p>
              </div>
            </div>
          </div>

          {/* Componente Oficial de Contatos de Emergência */}
          <EmergencyContacts />

          {/* Guia Rápido de Ação Preventiva */}
          <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-500" />
              Dicas de Segurança em caso de Enchente
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs sm:text-sm">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5">
                <p className="font-bold text-blue-800">1. Prevenção</p>
                <p className="text-slate-600">
                  Desligue disjuntores e registros de gás caso a água comece a se aproximar da residência. Guarde documentos em sacos plásticos.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5">
                <p className="font-bold text-amber-800">2. Evacuação</p>
                <p className="text-slate-600">
                  Nunca atravesse ruas alagadas a pé ou de carro. Siga imediatamente as orientações da Defesa Civil e vá para abrigos indicados.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5">
                <p className="font-bold text-emerald-800">3. Retorno</p>
                <p className="text-slate-600">
                  Ao retornar para casa, lave e desinfete com água sanitária tudo o que teve contato com a água da enchente antes de reutilizar.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
