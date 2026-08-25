import { NextResponse } from 'next/server';
import { fetchWeatherForecast, fetchDailyCovariates } from '@/lib/weather-api';
import { calculateLstmForecast, lstmModelInfo, type LstmDayInput } from '@/lib/lstm-forecast';
import { calculateHydrologicalForecast } from '@/lib/hydrological-forecast';
import { fetchTelemetricData, fetchHistoricalData } from '@/lib/ana-api';
import { cleanRiverData, calculateTrend, getLatestReading } from '@/lib/data-processing';
import { PRIMARY_STATION } from '@/lib/constants';
import type { RiverDataPoint } from '@/lib/ana-api';

export const dynamic = 'force-dynamic';

function formatAnaDate(date: Date): string {
  const day = date.getDate().toString().padStart(2, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export interface CombinedChartPoint {
  date: string;
  dateFormatted: string;
  isObserved: boolean;
  isForecast: boolean;
  isToday?: boolean;
  level?: number; // Nível medido ou esperado
  observedLevel?: number;
  expectedLevel?: number;
  minLevel?: number;
  maxLevel?: number;
  rain?: number;
  floodProbability?: number;
  dayOfWeek?: string;
  weatherIcon?: string;
}

/** Modelo padrão: 'conceptual' (motor calibrado) ou 'lstm'. Sobrescrevível por ?model= */
const DEFAULT_MODEL = (process.env.FORECAST_MODEL === 'lstm' ? 'lstm' : 'conceptual') as 'conceptual' | 'lstm';

const forecastCaches: Record<string, { data: unknown; timestamp: number } | null> = {};
const FORECAST_CACHE_TTL = 5 * 60 * 1000; // 5 minutos de cache em memória

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh = searchParams.get('refresh') === 'true';
    const model: 'conceptual' | 'lstm' = searchParams.get('model') === 'lstm' ? 'lstm' : searchParams.get('model') === 'conceptual' ? 'conceptual' : DEFAULT_MODEL;
    const forecastCache = forecastCaches[model];

    if (!forceRefresh && forecastCache && Date.now() - forecastCache.timestamp < FORECAST_CACHE_TTL) {
      return NextResponse.json(forecastCache.data, {
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        },
      });
    }

    // 1. Busca previsão meteorológica do Open-Meteo.
    // Sem previsão real não existe projeção — o app declara a indisponibilidade
    // em vez de projetar sobre chuva fabricada.
    let weatherData;
    try {
      weatherData = await fetchWeatherForecast();
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      console.warn('[API weather-forecast] Previsão do tempo indisponível:', reason);
      return NextResponse.json(
        {
          success: false,
          dataStatus: 'weather_unavailable',
          notice: 'Previsão do tempo indisponível no momento. A projeção do nível do rio depende dela e será retomada assim que o serviço meteorológico responder.',
          error: reason,
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // 2. Busca telemetria recente do rio para sincronizar com o estado atual
    const endDate = new Date();
    // Últimos 12 dias (conceitual): os 3 últimos alimentam o gráfico; todos alimentam o índice
    // de precipitação antecedente. O modo LSTM precisa de até 90 dias de nível.
    const historyDays = model === 'lstm' ? 95 : 12;
    const startDate = new Date(endDate.getTime() - historyDays * 24 * 60 * 60 * 1000);

    const startStr = formatAnaDate(startDate);
    const endStr = formatAnaDate(endDate);

    let rawData: RiverDataPoint[] = [];
    let recentRain24h = 0;

    try {
      rawData = await fetchTelemetricData(PRIMARY_STATION.code, startStr, endStr);
      if (rawData.length === 0) {
        rawData = await fetchHistoricalData(PRIMARY_STATION.code, '1', startStr, endStr);
      }
    } catch (e) {
      console.warn('[API weather-forecast] Telemetria ANA offline, usando cálculo com cota padrão:', e);
    }

    const cleanedRiver = cleanRiverData(rawData);
    const latestReading = getLatestReading(cleanedRiver);
    const trend = calculateTrend(cleanedRiver);

    // Sem leitura real do rio não há ponto de partida para a projeção.
    // (Antes havia um valor fixo de 4,85 m aqui, publicado como se fosse medição.)
    if (!latestReading) {
      return NextResponse.json(
        {
          success: false,
          dataStatus: 'river_unavailable',
          notice: 'Telemetria da ANA indisponível no momento. Sem a cota medida não é possível projetar o nível — acompanhe a Defesa Civil ou o SNIRH.',
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const currentLevel = latestReading.level;
    const trendRate = trend ? trend.rateOfChange : 0;

    // Chuva recente (24h) e chuvas diárias antecedentes (ontem, anteontem, ...)
    // medidas no pluviômetro da própria estação telemétrica.
    const antecedentDailyRain: number[] = [];
    let rainTodaySoFar = 0;
    if (cleanedRiver.length > 0) {
      const nowMs = Date.now();
      const last24hPoints = cleanedRiver.filter(
        (p) => nowMs - new Date(p.date).getTime() <= 24 * 60 * 60 * 1000
      );
      recentRain24h = last24hPoints.reduce((acc, p) => acc + (p.precipitation || 0), 0);

      const rainByDay = new Map<string, number>();
      for (const p of cleanedRiver) {
        const dayKey = p.date.substring(0, 10); // YYYY-MM-DD (horário local da ANA)
        rainByDay.set(dayKey, (rainByDay.get(dayKey) || 0) + (p.precipitation || 0));
      }
      const todayKey = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).substring(0, 10);
      rainTodaySoFar = rainByDay.get(todayKey) || 0;
      for (let d = 1; d <= 12; d++) {
        const key = new Date(Date.now() - d * 24 * 60 * 60 * 1000)
          .toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' })
          .substring(0, 10);
        antecedentDailyRain.push(rainByDay.get(key) || 0);
      }
    }

    // 3. Executa a projeção hidrológica (motor conceitual calibrado, ou LSTM se solicitado)
    let projection = calculateHydrologicalForecast(
      currentLevel,
      trendRate,
      weatherData.daily,
      recentRain24h,
      weatherData.currentSoilMoisture,
      0, // upstreamTrendRate (sem estação de montante integrada ainda)
      weatherData.hourly, // forecastHourly
      { antecedentDailyRain, rainTodaySoFar }
    );

    let modelUsed: string = 'conceptual';
    let modelNote: string | undefined;
    if (model === 'lstm') {
      try {
        const cov = await fetchDailyCovariates(92);
        const levelByDay = new Map<string, number[]>();
        for (const p of cleanedRiver) {
          const k = p.date.substring(0, 10);
          if (!levelByDay.has(k)) levelByDay.set(k, []);
          levelByDay.get(k)!.push(p.level);
        }
        const todayKey = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).substring(0, 10);
        const pastDays: LstmDayInput[] = cov
          .filter((c) => c.date <= todayKey)
          .map((c) => {
            const lv = levelByDay.get(c.date);
            return { date: c.date, rain: c.rain, temp: c.temp, et0: c.et0, level: lv && lv.length ? lv.reduce((a, b) => a + b, 0) / lv.length : undefined };
          });
        // Ancora o dia de hoje no nível medido mais recente
        if (pastDays.length) pastDays[pastDays.length - 1].level = currentLevel;
        const knownDays = pastDays.filter((d) => d.level !== undefined).length;
        if (knownDays < 10) throw new Error(`histórico de nível insuficiente (${knownDays} dias)`);
        const futureCov = cov.filter((c) => c.date > todayKey).map((c) => ({ temp: c.temp, et0: c.et0 }));
        const lstm = calculateLstmForecast(pastDays, weatherData.daily, futureCov);
        // Mantém a interpolação horária do motor conceitual (o LSTM é diário)
        projection = { ...lstm, projectedHours: projection.projectedHours };
        modelUsed = 'lstm';
        modelNote = `LSTM ${lstmModelInfo().hidden} unidades, ${knownDays} dias de histórico`;
      } catch (e) {
        console.warn('[API weather-forecast] Modo LSTM indisponível, usando motor conceitual:', e);
        modelUsed = 'conceptual';
        modelNote = 'LSTM indisponível; projeção do motor conceitual';
      }
    }

    // 4. Monta a série temporal unificada para o gráfico (Passado observado + Ponto Hoje + Projeção Futura)
    const chartData: CombinedChartPoint[] = [];

    // Adiciona pontos históricos observados (últimos 3 dias)
    if (cleanedRiver.length > 0) {
      // Agrupa de forma simplificada por intervalos de 6h ou diários
      const pastDaysMap = new Map<string, { levels: number[]; rains: number[]; dateObj: Date }>();

      for (const p of cleanedRiver) {
        const d = new Date(p.date);
        const dayKey = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
        if (!pastDaysMap.has(dayKey)) {
          pastDaysMap.set(dayKey, { levels: [], rains: [], dateObj: d });
        }
        pastDaysMap.get(dayKey)!.levels.push(p.level);
        pastDaysMap.get(dayKey)!.rains.push(p.precipitation || 0);
      }

      for (const [dayKey, val] of pastDaysMap.entries()) {
        const avgLvl = Number((val.levels.reduce((a, b) => a + b, 0) / val.levels.length).toFixed(2));
        const totalR = Number(val.rains.reduce((a, b) => a + b, 0).toFixed(1));

        chartData.push({
          date: val.dateObj.toISOString().split('T')[0],
          dateFormatted: dayKey,
          isObserved: true,
          isForecast: false,
          observedLevel: avgLvl,
          level: avgLvl,
          rain: totalR,
        });
      }
    }
    // Sem histórico sintético: se a telemetria não trouxe dias anteriores, o
    // gráfico começa na leitura atual em vez de exibir uma rampa inventada.

    // Ponto de conexão ("Hoje / Agora" - ancorado na última leitura)
    const referenceDate = latestReading && latestReading.date ? new Date(latestReading.date) : new Date();
    const todayFormatted = `${String(referenceDate.getDate()).padStart(2, '0')}/${String(referenceDate.getMonth() + 1).padStart(2, '0')}`;
    
    // Se o último ponto observado não for hoje, insere o ponto de transição
    const lastPoint = chartData[chartData.length - 1];
    if (!lastPoint || lastPoint.dateFormatted !== todayFormatted) {
      chartData.push({
        date: referenceDate.toISOString().split('T')[0],
        dateFormatted: todayFormatted,
        isObserved: true,
        isForecast: true,
        isToday: true,
        observedLevel: currentLevel,
        expectedLevel: currentLevel,
        minLevel: currentLevel,
        maxLevel: currentLevel,
        level: currentLevel,
        rain: recentRain24h,
        dayOfWeek: 'Hoje',
      });
    } else {
      lastPoint.isToday = true;
      lastPoint.observedLevel = currentLevel;
      lastPoint.expectedLevel = currentLevel;
      lastPoint.minLevel = currentLevel;
      lastPoint.maxLevel = currentLevel;
      lastPoint.level = currentLevel;
      lastPoint.dayOfWeek = 'Hoje';
    }

    // Adiciona os dias futuros projetados
    for (let i = 0; i < projection.projectedDays.length; i++) {
      const proj = projection.projectedDays[i];
      // Ignora se for o mesmo dia de hoje para não duplicar no gráfico
      if (proj.dateFormatted === todayFormatted) {
        continue;
      }

      chartData.push({
        date: proj.date,
        dateFormatted: proj.dateFormatted,
        isObserved: false,
        isForecast: true,
        expectedLevel: proj.expectedLevel,
        minLevel: proj.minLevel,
        maxLevel: proj.maxLevel,
        level: proj.expectedLevel,
        rain: proj.forecastRain,
        floodProbability: proj.floodProbability,
        dayOfWeek: proj.dayOfWeek,
        weatherIcon: proj.weatherIcon,
      });
    }

    // Cria o array exclusivo para o gráfico horário (Todo o dia de Hoje: 00:00 às 23:00)
    const hourlyChartData: CombinedChartPoint[] = [];
    
    let currentLocalStr = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T').substring(0, 16);
    if (latestReading && latestReading.date) {
      currentLocalStr = latestReading.date.replace(' ', 'T').substring(0, 16);
    }
    const currentDateStr = currentLocalStr.split('T')[0];

    // 1. Horas passadas do dia atual (00:00 até a hora da última leitura)
    const currentHourNum = parseInt(currentLocalStr.substring(11, 13), 10);
    
    for (let h = 0; h <= currentHourNum; h++) {
      const hourStr = h.toString().padStart(2, '0');
      const timeStr = `${currentDateStr}T${hourStr}:00`;
      
      // Encontra o nível observado real
      const pastPoints = cleanedRiver.filter(p => p.date.substring(0, 16) <= timeStr);
      const lastPointForHour = pastPoints.length > 0 ? pastPoints[pastPoints.length - 1] : { level: currentLevel };
      
      // Busca a chuva do modelo meteorológico para esta hora
      const weatherHour = weatherData.hourly.find(w => w.time.startsWith(timeStr));
      const hourRain = weatherHour ? weatherHour.precipitation : 0;

      // Não adiciona ponto de hora cheia se coincidir exatamente com a última leitura (evita duplicidade no 'Agora')
      if (timeStr === currentLocalStr) continue;

      hourlyChartData.push({
        date: timeStr,
        dateFormatted: `${hourStr}:00`,
        isObserved: true,
        isForecast: false,
        observedLevel: lastPointForHour.level,
        level: lastPointForHour.level,
        rain: hourRain,
      });
    }

    // 2. Ponto de intersecção "Agora" (Última Leitura)
    hourlyChartData.push({
      date: currentLocalStr,
      dateFormatted: 'Agora',
      isObserved: true,
      isForecast: true,
      isToday: true,
      observedLevel: currentLevel,
      expectedLevel: currentLevel,
      minLevel: currentLevel,
      maxLevel: currentLevel,
      level: currentLevel,
      rain: recentRain24h / 24, // estimativa chuva/hora
    });

    // 3. Horas futuras do dia atual (Projeção)
    if (projection.projectedHours && projection.projectedHours.length > 0) {
      for (const h of projection.projectedHours) {
        // Ignora se não for de hoje
        if (!h.time.startsWith(currentDateStr)) continue;
        
        // Ignora as horas que já passaram (ou a hora da última leitura, já coberta por 'Agora')
        if (h.time <= currentLocalStr) continue;

        hourlyChartData.push({
          date: h.time,
          dateFormatted: h.timeFormatted, // ex: '14:00'
          isObserved: false,
          isForecast: true,
          expectedLevel: h.expectedLevel,
          minLevel: h.minLevel,
          maxLevel: h.maxLevel,
          level: h.expectedLevel,
          rain: h.forecastRain,
        });
      }
    }

    const payload = {
      success: true,
      weather: weatherData,
      projection,
      chartData,
      hourlyChartData,
      currentLevel,
      soilMoisture: weatherData.currentSoilMoisture,
      dataStatus: 'live' as const,
      model: modelUsed,
      modelNote,
      lastUpdated: new Date().toISOString(),
    };

    forecastCaches[model] = {
      data: payload,
      timestamp: Date.now(),
    };

    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    console.error('[API weather-forecast] Erro inesperado:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Falha ao processar previsão do tempo e projeção hidrológica',
      },
      { status: 500 }
    );
  }
}
