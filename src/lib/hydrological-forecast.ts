// ============================================================
// RioMafra Alerta — Motor Hidrológico de Projeção & Probabilidade
// ============================================================

import { RISK_THRESHOLDS, RiskLevel } from './constants';
import { DailyWeatherForecast, HourlyWeatherForecast } from './weather-api';

export interface ProjectedDay {
  date: string; // YYYY-MM-DD
  dateFormatted: string; // DD/MM
  dayOfWeek: string;
  expectedLevel: number; // Nível mais provável (m)
  minLevel: number; // Limite inferior / cenário otimista (m)
  maxLevel: number; // Limite superior / cenário pessimista (m)
  forecastRain: number; // mm
  rainProbability: number; // %
  floodProbability: number; // Probabilidade (%) de atingir cota de emergência (7.0m)
  alertProbability: number; // Probabilidade (%) de atingir cota de alerta (6.0m)
  riskLevel: RiskLevel;
  weatherDescription: string;
  weatherIcon: string;
}

export interface ProjectedHour {
  time: string; // ISO string
  timeFormatted: string; // HH:mm
  expectedLevel: number;
  minLevel: number;
  maxLevel: number;
  forecastRain: number;
}

export interface HydrologicalProjectionResult {
  currentLevel: number;
  projectedDays: ProjectedDay[];
  projectedHours: ProjectedHour[];
  overallTrend: {
    direction: 'rising' | 'falling' | 'stable';
    label: string; // "Tendência de Aumento", "Tendência de Redução", "Estável"
    summary: string;
    maxProjectedLevel: number;
    peakDate: string;
    peakDayOfWeek: string;
    levelDiffFromNow: number; // Diferença em metros (+/-)
  };
  overallFloodProbability: number; // Probabilidade máxima (%) de enchente nos próximos 7 dias
  overallAlertProbability: number; // Probabilidade máxima (%) de alerta nos próximos 7 dias
  floodRiskCategory: 'baixo' | 'moderado' | 'alto' | 'critico';
  riskAdvice: string;
}



// ============================================================
// Parâmetros do modelo (calibrados por backtest — ver scripts/backtest.ts
// e docs/ANALISE_MODELO.md). Todos exportados para permitir recalibração.
// ============================================================

export const MODEL_PARAMS = {
  /**
   * Nível de referência para a recessão (m). NÃO é a "cota média" de 1,63 m
   * usada na interface: em 2026 o rio passou 25% dos dias abaixo de 0,92 m,
   * portanto um piso em 1,63 m gera viés positivo sistemático (+0,4 m).
   */
  RECESSION_BASE_LEVEL: 0.9,
  /** Piso físico absoluto do nível projetado (m). */
  FLOOR_LEVEL: 0.4,
  /**
   * Reservatório linear: (h_{t+1} - hb) = k · (h_t - hb).
   * k = 0,86 → o rio perde ~14%/dia do excesso acima da base
   * (observado em 2026: 0,80–0,88 em dias sem chuva, em todas as faixas de cota).
   */
  RECESSION_K: 0.86,
  /** Conversão escoamento efetivo (mm) → elevação de cota (m). */
  RUNOFF_TO_LEVEL_COEF: 0.05,
  /** Curve Number para bacia seca (índice de umidade antecedente = 0). */
  CN_DRY: 60,
  /** Curve Number para bacia saturada (índice de umidade antecedente = 1). */
  CN_WET: 98,
  /**
   * Índice de Precipitação Antecedente (API, Kohler & Linsley 1951):
   * API_t = API_{t-1} · API_DECAY + P_{t-1}. Saturação total em API_SAT mm.
   */
  API_DECAY: 0.85,
  API_SAT: 60,
  /**
   * Kernel de resposta (hidrograma unitário diário) — fração do escoamento
   * de uma chuva que chega à régua no dia 0, +1, +2, +3.
   * Correlação chuva × Δnível em 2026: lag0 = 0,56, lag1 = 0,60, lag2 = 0,10.
   * O antigo kernel de 7 dias (pico em +2/+3) atrasava o início da cheia em ~2 dias.
   */
  HYDROGRAPH_WEIGHTS: [0.40, 0.40, 0.15, 0.05],
  /**
   * Inércia: fração da variação diária recente que persiste no dia seguinte
   * (só para subida — representa a onda ainda em trânsito vindo de montante).
   */
  INERTIA_WEIGHT: 0.5,
  INERTIA_DECAY: 0.5,
  /**
   * Prior sazonal de umidade da bacia (0–1) por mês. Substitui a evapotranspiração
   * que o modelo não simula: no inverno (baixa ET) a bacia responde como saturada
   * — 49 mm em 29/06/2026 elevaram o rio 3,9 m; 44 mm em 22/03/2026, apenas 0,2 m.
   * Todas as cheias > 10 m da série histórica ocorreram entre abril e setembro (John, 2021).
   */
  SEASONAL_WETNESS: [0.15, 0.15, 0.15, 0.30, 0.60, 1.0, 1.0, 1.0, 0.60, 0.30, 0.15, 0.15],
  /**
   * Umidade do solo Open-Meteo (7–28 cm, m³/m³): faixa observada em ERA5-Land para a
   * bacia é estreita (0,41–0,51) — usada apenas como prior fraco, mapeada por percentis.
   */
  SOIL_MOISTURE_DRY: 0.38,
  SOIL_MOISTURE_WET: 0.50,
  SOIL_MOISTURE_WEIGHT: 0.5,
  /**
   * Desvio-padrão do erro por horizonte (m), estimado nos resíduos do backtest
   * de 2026 (h=1..6). Escalado pela chuva prevista (erros são maiores em eventos).
   */
  SIGMA_BY_HORIZON: [0.0, 0.24, 0.42, 0.51, 0.57, 0.62, 0.65, 0.70],
  SIGMA_RAIN_FACTOR: 0.02, // +2% de σ por mm de chuva acumulada em 3 dias (em 2014, σ observado ≈ 1,0–1,5 m)
  SIGMA_RAIN_CAP: 3.0,
} as const;

/** Função de distribuição acumulada da Normal padrão (aprox. de Abramowitz & Stegun 7.1.26, erro < 1,5e-7). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp(-0.5 * z * z);
  const p =
    d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

/** Escoamento efetivo pelo método SCS-CN (mm). */
export function scsRunoff(rainMm: number, curveNumber: number): number {
  const S = 25400 / curveNumber - 254;
  const Ia = 0.2 * S;
  if (rainMm <= Ia) return 0;
  return Math.pow(rainMm - Ia, 2) / (rainMm + 0.8 * S);
}

/**
 * Índice de Precipitação Antecedente a partir das chuvas diárias anteriores
 * (index 0 = ontem, 1 = anteontem, ...).
 */
export function antecedentPrecipitationIndex(dailyRainBefore: number[]): number {
  let api = 0;
  for (let i = dailyRainBefore.length - 1; i >= 0; i--) {
    api = api * MODEL_PARAMS.API_DECAY + (dailyRainBefore[i] || 0);
  }
  return api;
}

export interface HydrologicalForecastOptions {
  /** Chuvas diárias observadas ANTES de hoje (index 0 = ontem). Se ausente, usa recentRain24h. */
  antecedentDailyRain?: number[];
  /** Chuva já observada hoje (mm) — usada para o dia 0 no lugar da previsão. */
  rainTodaySoFar?: number;
}

/**
 * Calcula a projeção hidrológica contínua e a probabilidade de enchente para os próximos 7 dias.
 *
 * Modelo: reservatório linear (recessão) + SCS-CN com CN dinâmico (API + umidade do solo)
 * + hidrograma unitário de 4 dias + inércia da onda em trânsito. Incerteza gaussiana
 * com σ por horizonte calibrado em resíduos de backtest.
 */
export function calculateHydrologicalForecast(
  currentLevel: number,
  recentTrendRate: number, // m/h
  forecastDaily: DailyWeatherForecast[],
  recentRain24h: number = 0,
  soilMoisture: number = 0.25, // m³/m³
  upstreamTrendRate: number | null = 0, // m/h (Estação a montante)
  forecastHourly?: HourlyWeatherForecast[], // opcional para gerar projectedHours
  options: HydrologicalForecastOptions = {}
): HydrologicalProjectionResult {
  const P = MODEL_PARAMS;
  const safeCurrent = Math.max(P.FLOOR_LEVEL, isNaN(currentLevel) ? 4.5 : currentLevel);
  const nDays = forecastDaily.length;

  // ---- 1. Estado de umidade da bacia (0 = seca, 1 = saturada) ----
  // Combina o índice de precipitação antecedente (chuva medida na estação ANA)
  // com a umidade do solo modelada pelo Open-Meteo (camada 7–28 cm).
  const antecedent = options.antecedentDailyRain ?? [recentRain24h];
  let api = antecedentPrecipitationIndex(antecedent);
  const wetnessFromApi = Math.min(1, api / P.API_SAT);
  const wetnessFromSoil =
    P.SOIL_MOISTURE_WEIGHT * Math.min(1, Math.max(0, (soilMoisture - P.SOIL_MOISTURE_DRY) / (P.SOIL_MOISTURE_WET - P.SOIL_MOISTURE_DRY)));
  const month = forecastDaily[0]?.date ? parseInt(forecastDaily[0].date.substring(5, 7), 10) : new Date().getMonth() + 1;
  const wetnessFromSeason = P.SEASONAL_WETNESS[Math.min(11, Math.max(0, month - 1))];
  let wetness = Math.max(wetnessFromApi, wetnessFromSoil, wetnessFromSeason);

  // ---- 2. Convolução chuva → escoamento → elevação ----
  const rainContributions = new Array(nDays).fill(0);
  const contributingRain = new Array(nDays).fill(0); // mm efetivos considerados (p/ incerteza)

  for (let i = 0; i < nDays; i++) {
    const day = forecastDaily[i];
    const prob = Math.min(1, Math.max(0, day.precipitationProbability / 100));
    // Ponderação pela probabilidade de ocorrência (esperança condicional aproximada)
    let rain = day.precipitationSum * (0.3 + 0.7 * prob);
    if (i === 0 && options.rainTodaySoFar !== undefined) {
      rain = Math.max(rain, options.rainTodaySoFar);
    }
    contributingRain[i] = rain;

    const cn = P.CN_DRY + (P.CN_WET - P.CN_DRY) * wetness;
    const pe = scsRunoff(rain, cn);

    for (let w = 0; w < P.HYDROGRAPH_WEIGHTS.length; w++) {
      const target = i + w;
      if (target < nDays) rainContributions[target] += pe * P.HYDROGRAPH_WEIGHTS[w] * P.RUNOFF_TO_LEVEL_COEF;
    }

    // Atualiza umidade para o dia seguinte
    api = api * P.API_DECAY + rain;
    wetness = Math.max(Math.min(1, api / P.API_SAT), wetnessFromSoil * Math.pow(0.9, i + 1), wetnessFromSeason);
  }

  // Onda de cheia vinda de estação a montante (routing simplificado 24–48 h)
  if (upstreamTrendRate !== null && Math.abs(upstreamTrendRate) > 0.01 && nDays > 2) {
    const dailyUpstreamVariation = upstreamTrendRate * 24;
    rainContributions[1] += dailyUpstreamVariation * 0.4;
    rainContributions[2] += dailyUpstreamVariation * 0.3;
  }

  // ---- 3. Integração diária ----
  const projectedDays: ProjectedDay[] = [];
  let runningLevel = safeCurrent;
  let maxProjected = safeCurrent;
  let peakDate = forecastDaily[0]?.date || '';
  let peakDayOfWeek = forecastDaily[0]?.dayOfWeek || '';
  let maxFloodProb = 0;
  let maxAlertProb = 0;

  const recentDailyChange = recentTrendRate * 24; // m/dia

  const riskFromLevel = (lvl: number): RiskLevel =>
    lvl >= RISK_THRESHOLDS.EMERGENCY ? 'emergency' : lvl >= RISK_THRESHOLDS.ALERT ? 'alert' : lvl >= RISK_THRESHOLDS.ATTENTION ? 'attention' : 'normal';

  for (let i = 0; i < nDays; i++) {
    const dayForecast = forecastDaily[i];

    if (i === 0) {
      // Dia 0: nível medido. Probabilidade = superação já observada (0/100), sem incerteza.
      const expected = Number(runningLevel.toFixed(2));
      projectedDays.push({
        date: dayForecast.date,
        dateFormatted: dayForecast.dateFormatted,
        dayOfWeek: dayForecast.dayOfWeek,
        expectedLevel: expected,
        minLevel: expected,
        maxLevel: expected,
        forecastRain: dayForecast.precipitationSum,
        rainProbability: dayForecast.precipitationProbability,
        floodProbability: expected >= RISK_THRESHOLDS.EMERGENCY ? 100 : 0,
        alertProbability: expected >= RISK_THRESHOLDS.ALERT ? 100 : 0,
        riskLevel: riskFromLevel(expected),
        weatherDescription: dayForecast.weatherDescription,
        weatherIcon: dayForecast.weatherIcon,
      });
      continue;
    }

    // Recessão (reservatório linear) sobre o excesso acima da base
    const excess = Math.max(0, runningLevel - P.RECESSION_BASE_LEVEL);
    const recession = excess * (1 - P.RECESSION_K);

    // Inércia: parte da subida recente ainda está em trânsito (só em subida)
    const inertia = recentDailyChange > 0 ? recentDailyChange * P.INERTIA_WEIGHT * Math.pow(P.INERTIA_DECAY, i - 1) : 0;

    runningLevel = Math.max(P.FLOOR_LEVEL, runningLevel - recession + rainContributions[i] + inertia);
    const expected = Number(runningLevel.toFixed(2));

    // ---- 4. Incerteza: σ por horizonte × fator de chuva prevista (3 dias) ----
    const rain3d = contributingRain.slice(Math.max(0, i - 2), i + 1).reduce((a, b) => a + b, 0);
    const sigmaBase = P.SIGMA_BY_HORIZON[Math.min(i, P.SIGMA_BY_HORIZON.length - 1)];
    const sigma = sigmaBase * Math.min(P.SIGMA_RAIN_CAP, 1 + P.SIGMA_RAIN_FACTOR * rain3d);

    // Banda: percentis 10 e 90 (±1,28σ); a superior é assimétrica (resíduos de subida são maiores)
    const minLvl = Number(Math.max(P.FLOOR_LEVEL, expected - 1.28 * sigma).toFixed(2));
    const maxLvl = Number((expected + 1.28 * sigma * 1.2).toFixed(2));

    if (maxLvl > maxProjected) {
      maxProjected = maxLvl;
      peakDate = dayForecast.date;
      peakDayOfWeek = dayForecast.dayOfWeek;
    }

    // ---- 5. Probabilidade de superação: P(h ≥ limiar) = 1 − Φ((limiar − h)/σ) ----
    const exceedProb = (threshold: number) =>
      Math.round(100 * (1 - normalCdf((threshold - expected) / (sigma * 1.1))));

    const floodProb = Math.min(99, Math.max(1, exceedProb(RISK_THRESHOLDS.EMERGENCY)));
    const alertProb = Math.min(99, Math.max(1, exceedProb(RISK_THRESHOLDS.ALERT)));

    if (floodProb > maxFloodProb) maxFloodProb = floodProb;
    if (alertProb > maxAlertProb) maxAlertProb = alertProb;

    let dayRisk: RiskLevel = 'normal';
    if (expected >= RISK_THRESHOLDS.EMERGENCY || floodProb >= 40) {
      dayRisk = 'emergency';
    } else if (expected >= RISK_THRESHOLDS.ALERT || alertProb >= 40) {
      dayRisk = 'alert';
    } else if (expected >= RISK_THRESHOLDS.ATTENTION || maxLvl >= RISK_THRESHOLDS.ATTENTION + 0.2) {
      dayRisk = 'attention';
    }

    projectedDays.push({
      date: dayForecast.date,
      dateFormatted: dayForecast.dateFormatted,
      dayOfWeek: dayForecast.dayOfWeek,
      expectedLevel: expected,
      minLevel: minLvl,
      maxLevel: maxLvl,
      forecastRain: dayForecast.precipitationSum,
      rainProbability: dayForecast.precipitationProbability,
      floodProbability: floodProb,
      alertProbability: alertProb,
      riskLevel: dayRisk,
      weatherDescription: dayForecast.weatherDescription,
      weatherIcon: dayForecast.weatherIcon,
    });
  }

  // 6. Determina a tendência qualitativa geral
  const finalDayLevel = projectedDays[projectedDays.length - 1]?.expectedLevel ?? safeCurrent;
  const levelDiff = Number((maxProjected - safeCurrent).toFixed(2));
  const netDiff = Number((finalDayLevel - safeCurrent).toFixed(2));

  let direction: 'rising' | 'falling' | 'stable' = 'stable';
  let trendLabel = 'Estável';
  let summary = 'O nível do rio deve oscilar próximo da estabilidade nos próximos dias.';

  if (levelDiff >= 0.35 || netDiff >= 0.25) {
    direction = 'rising';
    trendLabel = 'Tendência de Aumento';
    summary = `O rio apresenta tendência de elevação com pico previsto em ${peakDayOfWeek} (${maxProjected.toFixed(2)}m).`;
  } else if (netDiff <= -0.30) {
    direction = 'falling';
    trendLabel = 'Tendência de Redução';
    summary = `O rio apresenta tendência de vazante contínua com escoamento das águas.`;
  }

  // 7. Categoria de risco geral e orientações
  let floodRiskCategory: 'baixo' | 'moderado' | 'alto' | 'critico' = 'baixo';
  let riskAdvice = 'Sem risco iminente de enchente. Condições hidrológicas favoráveis.';

  if (maxFloodProb >= 70 || maxProjected >= RISK_THRESHOLDS.EMERGENCY) {
    floodRiskCategory = 'critico';
    riskAdvice = 'ALERTA MÁXIMO: Alta probabilidade de transbordamento e enchente nos próximos dias. Prepare medidas preventivas.';
  } else if (maxFloodProb >= 35 || maxAlertProb >= 65 || maxProjected >= RISK_THRESHOLDS.ALERT) {
    floodRiskCategory = 'alto';
    riskAdvice = 'Risco elevado de alagamentos em áreas baixas e ribeirinhas. Acompanhe os boletins horários.';
  } else if (maxFloodProb >= 15 || maxAlertProb >= 30 || maxProjected >= RISK_THRESHOLDS.ATTENTION) {
    floodRiskCategory = 'moderado';
    riskAdvice = 'Atenção com previsão de chuvas acumuladas. O rio subirá, mas com baixa chance de invasão de moradias.';
  }

  const projectedHours: ProjectedHour[] = [];
  if (forecastHourly && forecastHourly.length > 0 && projectedDays.length > 2) {
    
    // Find expected levels
    const level0 = safeCurrent;
    const level1 = projectedDays[1].expectedLevel;
    const level2 = projectedDays[2].expectedLevel;
    
    const min0 = safeCurrent;
    const min1 = projectedDays[1].minLevel;
    const min2 = projectedDays[2].minLevel;
    
    const max0 = safeCurrent;
    const max1 = projectedDays[1].maxLevel;
    const max2 = projectedDays[2].maxLevel;

    // Find the index in forecastHourly that is closest to "Agora"
    const currentLocalStr = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T').substring(0, 16);
    let startIndex = 0;
    for (let i = 0; i < forecastHourly.length; i++) {
      if (forecastHourly[i].time > currentLocalStr) {
        startIndex = Math.max(0, i - 1);
        break;
      }
    }

    // Loop até 48h (ou o limite disponível a partir de agora)
    const limit = Math.min(forecastHourly.length - startIndex, 48);
    for (let h = 0; h < limit; h++) {
      const hData = forecastHourly[startIndex + h];
      const fraction = (h % 24) / 24;
      const isFirstDay = h < 24;

      const y1 = isFirstDay ? level0 : level1;
      const y2 = isFirstDay ? level1 : level2;
      const minY1 = isFirstDay ? min0 : min1;
      const minY2 = isFirstDay ? min1 : min2;
      const maxY1 = isFirstDay ? max0 : max1;
      const maxY2 = isFirstDay ? max1 : max2;

      // Interpolação por cosseno para uma curva fluida do rio
      const mu2 = (1 - Math.cos(fraction * Math.PI)) / 2;
      
      let interpLevel = y1 * (1 - mu2) + y2 * mu2;
      let interpMin = minY1 * (1 - mu2) + minY2 * mu2;
      let interpMax = maxY1 * (1 - mu2) + maxY2 * mu2;

      // No primeiro dia, mescla a inércia real (velocidade atual do rio) para que o gráfico não fique plano
      if (isFirstDay) {
        // Peso da inércia inicial (cai de 1 para 0 usando curva quadrática para estabilizar mais rápido)
        const inertiaWeight = Math.pow(1 - fraction, 2); 
        
        const linearLevel = level0 + (recentTrendRate * h);
        const linearMin = min0 + (recentTrendRate * h);
        const linearMax = max0 + (recentTrendRate * h);

        interpLevel = (linearLevel * inertiaWeight) + (interpLevel * (1 - inertiaWeight));
        interpMin = (linearMin * inertiaWeight) + (interpMin * (1 - inertiaWeight));
        interpMax = (linearMax * inertiaWeight) + (interpMax * (1 - inertiaWeight));
      }
      
      // Formata a hora "HH:mm" extraindo diretamente da string (evita bugs de fuso horário UTC no servidor)
      const timeFormatted = hData.time.substring(11, 16);

      projectedHours.push({
        time: hData.time,
        timeFormatted,
        expectedLevel: Number(interpLevel.toFixed(2)),
        minLevel: Number(interpMin.toFixed(2)),
        maxLevel: Number(interpMax.toFixed(2)),
        forecastRain: hData.precipitation,
      });
    }
  }

  return {
    currentLevel: safeCurrent,
    projectedDays,
    projectedHours,
    overallTrend: {
      direction,
      label: trendLabel,
      summary,
      maxProjectedLevel: Number(maxProjected.toFixed(2)),
      peakDate,
      peakDayOfWeek,
      levelDiffFromNow: levelDiff,
    },
    overallFloodProbability: maxFloodProb,
    overallAlertProbability: maxAlertProb,
    floodRiskCategory,
    riskAdvice,
  };
}
