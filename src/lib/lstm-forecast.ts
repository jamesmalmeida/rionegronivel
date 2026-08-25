// ============================================================
// RioMafra Alerta — Modo LSTM: inferência em TypeScript puro
// ============================================================
//
// Rede LSTM (1 camada) treinada por scripts/train_lstm.py sobre 1940–2009
// (cota diária ANA + reanálise ERA5), validada em 2010–2017 e testada em
// 2017–2026 (estação telemétrica). Pesos em src/data/lstm-weights.json.
//
// A inferência é um forward pass manual (sem dependências) — ~100 passos ×
// (8→32) — executa em < 5 ms no Node/Vercel.
//
// Entradas por dia da janela (past_days passados + 7 futuros):
//   log1p(chuva), temp, ET0, sen(doy), cos(doy), asinh(nível ou 0), nível conhecido?, dia futuro?

import weightsJson from '../data/lstm-weights.json';
import { RISK_THRESHOLDS, RiskLevel } from './constants';
import { normalCdf } from './hydrological-forecast';
import type { HydrologicalProjectionResult, ProjectedDay } from './hydrological-forecast';
import type { DailyWeatherForecast } from './weather-api';

interface LstmMember {
  lstm: { W_ih: number[][]; W_hh: number[][]; b_ih: number[]; b_hh: number[] };
  head: { W: number[][]; b: number[] };
}

interface LstmWeights {
  meta: { hidden: number; past_days: number; horizon: number; target: 'level' | 'delta'; features: string[]; seeds?: number[] };
  norm: { mean: number[]; std: number[] };
  /** Ensemble de sementes (formato atual). */
  members?: LstmMember[];
  /** Compatibilidade com o formato de membro único. */
  lstm?: LstmMember['lstm'];
  head?: LstmMember['head'];
  sigma_by_horizon: number[];
}

const W = weightsJson as unknown as LstmWeights;
const MEMBERS: LstmMember[] = W.members ?? (W.lstm && W.head ? [{ lstm: W.lstm, head: W.head }] : []);

/** Um dia de covariáveis meteorológicas (passado observado/analisado ou futuro previsto). */
export interface LstmDayInput {
  date: string; // YYYY-MM-DD
  rain: number; // mm
  temp: number; // °C média
  et0: number; // mm (ET0 FAO); se desconhecido use ~2.5
  level?: number; // m — apenas dias passados; undefined = desconhecido
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/**
 * Teto físico da saída (m). Redes recorrentes extrapolam mal fora do domínio de treino:
 * em 16/10/2023 (rio a 10,5 m + 51 mm) o LSTM previu 17 m — acima do recorde histórico
 * de 14,62 m (1983). O teto evita que uma extrapolação vire alerta absurdo.
 */
const LEVEL_CEILING_M = 16.0;

function dayOfYear(date: string): number {
  return parseInt(date.substring(5, 7), 10) * 30.4 + parseInt(date.substring(8, 10), 10);
}

/**
 * Forward pass de UM membro. `past` são os dias até hoje (inclusive, cronológicos),
 * `future` os 7 dias seguintes. Retorna os níveis previstos (m) para +1..+7.
 */
function lstmForwardMember(member: LstmMember, past: LstmDayInput[], future: LstmDayInput[]): number[] {
  const { hidden, past_days: P, horizon: Hn, target } = W.meta;
  if (past.length === 0) throw new Error('LSTM: histórico de nível vazio');
  if (future.length < Hn) throw new Error(`LSTM: são necessários ${Hn} dias de previsão`);

  // Janela alinhada à direita (P dias passados incl. hoje + horizonte): preenche com
  // nível desconhecido se houver menos de P dias de histórico
  const window: LstmDayInput[] = [];
  const pastTrim = past.slice(-P);
  const pad = P - pastTrim.length;
  for (let i = 0; i < pad; i++) window.push({ ...pastTrim[0], level: undefined });
  window.push(...pastTrim, ...future.slice(0, Hn));

  const nIn = W.meta.features.length;
  const { mean, std } = W.norm;
  const { W_ih, W_hh, b_ih, b_hh } = member.lstm;

  let h = new Array<number>(hidden).fill(0);
  let c = new Array<number>(hidden).fill(0);
  const outputs: number[] = [];
  const lastKnown = Math.asinh(pastTrim[pastTrim.length - 1].level ?? 0);

  for (let t = 0; t < window.length; t++) {
    const d = window[t];
    const isFuture = t >= P;
    const known = !isFuture && d.level !== undefined && !isNaN(d.level);
    const doy = dayOfYear(d.date);
    const raw = [Math.log1p(Math.max(0, d.rain)), d.temp, d.et0, Math.sin((2 * Math.PI * doy) / 365), Math.cos((2 * Math.PI * doy) / 365)];
    const x = new Array<number>(nIn);
    for (let k = 0; k < 5; k++) x[k] = (raw[k] - mean[k]) / std[k];
    x[5] = known ? Math.asinh(d.level as number) : 0;
    x[6] = known ? 1 : 0;
    x[7] = isFuture ? 1 : 0;

    // Portas na ordem do PyTorch: i, f, g, o
    const gates = new Array<number>(4 * hidden);
    for (let j = 0; j < 4 * hidden; j++) {
      let s = b_ih[j] + b_hh[j];
      const wi = W_ih[j];
      const wh = W_hh[j];
      for (let k = 0; k < nIn; k++) s += wi[k] * x[k];
      for (let k = 0; k < hidden; k++) s += wh[k] * h[k];
      gates[j] = s;
    }
    const hNew = new Array<number>(hidden);
    const cNew = new Array<number>(hidden);
    for (let j = 0; j < hidden; j++) {
      const ig = sigmoid(gates[j]);
      const fg = sigmoid(gates[hidden + j]);
      const gg = Math.tanh(gates[2 * hidden + j]);
      const og = sigmoid(gates[3 * hidden + j]);
      cNew[j] = fg * c[j] + ig * gg;
      hNew[j] = og * Math.tanh(cNew[j]);
    }
    h = hNew;
    c = cNew;

    if (isFuture) {
      let y = member.head.b[0];
      for (let k = 0; k < hidden; k++) y += member.head.W[0][k] * h[k];
      if (target === 'delta') y += lastKnown;
      outputs.push(Math.min(LEVEL_CEILING_M, Math.sinh(y)));
    }
  }
  return outputs;
}

/** Previsão de cada membro do ensemble: matriz [membro][horizonte] em metros. */
export function lstmPredictMembers(past: LstmDayInput[], future: LstmDayInput[]): number[][] {
  if (MEMBERS.length === 0) throw new Error('LSTM: nenhum membro carregado em lstm-weights.json');
  return MEMBERS.map((m) => lstmForwardMember(m, past, future));
}

export interface LstmEnsembleResult {
  mean: number[]; // média dos membros por horizonte (m)
  spread: number[]; // desvio-padrão entre membros por horizonte (m) — incerteza do modelo
  members: number[][];
}

/** Média e espalhamento do ensemble de sementes. */
export function lstmPredictEnsemble(past: LstmDayInput[], future: LstmDayInput[]): LstmEnsembleResult {
  const members = lstmPredictMembers(past, future);
  const Hn = W.meta.horizon;
  const mean = new Array<number>(Hn).fill(0);
  const spread = new Array<number>(Hn).fill(0);
  for (let h = 0; h < Hn; h++) {
    const vals = members.map((m) => m[h]);
    const mu = vals.reduce((a, b) => a + b, 0) / vals.length;
    mean[h] = mu;
    spread[h] = vals.length > 1 ? Math.sqrt(vals.reduce((a, b) => a + (b - mu) ** 2, 0) / vals.length) : 0;
  }
  return { mean, spread, members };
}

/** Nível previsto (média do ensemble) para +1..+7 — compatível com a API anterior. */
export function lstmPredictLevels(past: LstmDayInput[], future: LstmDayInput[]): number[] {
  return lstmPredictEnsemble(past, future).mean;
}

/** Metadados do modelo (para exibição/diagnóstico). */
export function lstmModelInfo() {
  return { ...W.meta, members: MEMBERS.length, sigmaByHorizon: W.sigma_by_horizon };
}

/**
 * Projeção de 7 dias no formato do motor conceitual, usando o LSTM.
 * `pastDays` deve terminar em hoje (com o nível medido). Dias futuros vêm de `forecastDaily`.
 */
export function calculateLstmForecast(
  pastDays: LstmDayInput[],
  forecastDaily: DailyWeatherForecast[],
  futureCovariates: { temp: number; et0: number }[] = []
): HydrologicalProjectionResult {
  const today = pastDays[pastDays.length - 1];
  const currentLevel = today.level ?? 4.5;
  const future: LstmDayInput[] = forecastDaily.slice(1, 8).map((d, i) => {
    const prob = Math.min(1, Math.max(0, d.precipitationProbability / 100));
    return {
      date: d.date,
      rain: d.precipitationSum * (0.3 + 0.7 * prob),
      temp: futureCovariates[i]?.temp ?? (d.tempMax + d.tempMin) / 2,
      et0: futureCovariates[i]?.et0 ?? 2.5,
    };
  });
  while (future.length < W.meta.horizon) {
    const last = future[future.length - 1] ?? { date: today.date, rain: 0, temp: today.temp, et0: today.et0 };
    future.push({ ...last, rain: 0 });
  }

  const ens = lstmPredictEnsemble(pastDays, future);
  const levels = ens.mean;

  const riskFromLevel = (lvl: number): RiskLevel =>
    lvl >= RISK_THRESHOLDS.EMERGENCY ? 'emergency' : lvl >= RISK_THRESHOLDS.ALERT ? 'alert' : lvl >= RISK_THRESHOLDS.ATTENTION ? 'attention' : 'normal';

  const projectedDays: ProjectedDay[] = [];
  let maxProjected = currentLevel;
  let peakDate = forecastDaily[0]?.date ?? today.date;
  let peakDayOfWeek = forecastDaily[0]?.dayOfWeek ?? '';
  let maxFloodProb = 0;
  let maxAlertProb = 0;

  forecastDaily.forEach((dayForecast, i) => {
    if (i === 0) {
      const expected = Number(currentLevel.toFixed(2));
      projectedDays.push({
        date: dayForecast.date, dateFormatted: dayForecast.dateFormatted, dayOfWeek: dayForecast.dayOfWeek,
        expectedLevel: expected, minLevel: expected, maxLevel: expected,
        forecastRain: dayForecast.precipitationSum, rainProbability: dayForecast.precipitationProbability,
        floodProbability: expected >= RISK_THRESHOLDS.EMERGENCY ? 100 : 0,
        alertProbability: expected >= RISK_THRESHOLDS.ALERT ? 100 : 0,
        riskLevel: riskFromLevel(expected), weatherDescription: dayForecast.weatherDescription, weatherIcon: dayForecast.weatherIcon,
      });
      return;
    }
    if (i > W.meta.horizon) return;
    const expected = Number(Math.max(0.3, levels[i - 1]).toFixed(2));
    const rain3d = future.slice(Math.max(0, i - 3), i).reduce((a, b) => a + b.rain, 0);
    // σ total = σ dos resíduos da média (hidrológico/meteorológico, escalado pela chuva)
    //           ⊕ espalhamento entre sementes (incerteza do modelo), somados em quadratura.
    // O spread sozinho subestima o erro total (Komma et al., 2007) — nunca usá-lo isolado.
    const sigmaResid = (W.sigma_by_horizon[Math.min(i, W.sigma_by_horizon.length - 1)] || 0.5) * Math.min(3, 1 + 0.02 * rain3d);
    const sigma = Math.sqrt(sigmaResid ** 2 + (ens.spread[i - 1] ?? 0) ** 2);
    const minLvl = Number(Math.max(0.3, expected - 1.28 * sigma).toFixed(2));
    const maxLvl = Number((expected + 1.28 * sigma * 1.2).toFixed(2));
    if (maxLvl > maxProjected) { maxProjected = maxLvl; peakDate = dayForecast.date; peakDayOfWeek = dayForecast.dayOfWeek; }
    const exceed = (thr: number) => Math.min(99, Math.max(1, Math.round(100 * (1 - normalCdf((thr - expected) / (sigma * 1.1))))));
    const floodProb = exceed(RISK_THRESHOLDS.EMERGENCY);
    const alertProb = exceed(RISK_THRESHOLDS.ALERT);
    maxFloodProb = Math.max(maxFloodProb, floodProb);
    maxAlertProb = Math.max(maxAlertProb, alertProb);
    let dayRisk: RiskLevel = 'normal';
    if (expected >= RISK_THRESHOLDS.EMERGENCY || floodProb >= 40) dayRisk = 'emergency';
    else if (expected >= RISK_THRESHOLDS.ALERT || alertProb >= 40) dayRisk = 'alert';
    else if (expected >= RISK_THRESHOLDS.ATTENTION || maxLvl >= RISK_THRESHOLDS.ATTENTION + 0.2) dayRisk = 'attention';
    projectedDays.push({
      date: dayForecast.date, dateFormatted: dayForecast.dateFormatted, dayOfWeek: dayForecast.dayOfWeek,
      expectedLevel: expected, minLevel: minLvl, maxLevel: maxLvl,
      forecastRain: dayForecast.precipitationSum, rainProbability: dayForecast.precipitationProbability,
      floodProbability: floodProb, alertProbability: alertProb, riskLevel: dayRisk,
      weatherDescription: dayForecast.weatherDescription, weatherIcon: dayForecast.weatherIcon,
    });
  });

  const finalDayLevel = projectedDays[projectedDays.length - 1]?.expectedLevel ?? currentLevel;
  const levelDiff = Number((maxProjected - currentLevel).toFixed(2));
  const netDiff = Number((finalDayLevel - currentLevel).toFixed(2));
  let direction: 'rising' | 'falling' | 'stable' = 'stable';
  let label = 'Estável';
  let summary = 'O nível do rio deve oscilar próximo da estabilidade nos próximos dias.';
  if (levelDiff >= 0.35 || netDiff >= 0.25) {
    direction = 'rising'; label = 'Tendência de Aumento';
    summary = `O rio apresenta tendência de elevação com pico previsto em ${peakDayOfWeek} (${maxProjected.toFixed(2)}m).`;
  } else if (netDiff <= -0.3) {
    direction = 'falling'; label = 'Tendência de Redução';
    summary = 'O rio apresenta tendência de vazante contínua com escoamento das águas.';
  }
  let floodRiskCategory: 'baixo' | 'moderado' | 'alto' | 'critico' = 'baixo';
  let riskAdvice = 'Sem risco iminente de enchente. Condições hidrológicas favoráveis.';
  if (maxFloodProb >= 70 || maxProjected >= RISK_THRESHOLDS.EMERGENCY) {
    floodRiskCategory = 'critico'; riskAdvice = 'ALERTA MÁXIMO: Alta probabilidade de transbordamento e enchente nos próximos dias. Prepare medidas preventivas.';
  } else if (maxFloodProb >= 35 || maxAlertProb >= 65 || maxProjected >= RISK_THRESHOLDS.ALERT) {
    floodRiskCategory = 'alto'; riskAdvice = 'Risco elevado de alagamentos em áreas baixas e ribeirinhas. Acompanhe os boletins horários.';
  } else if (maxFloodProb >= 15 || maxAlertProb >= 30 || maxProjected >= RISK_THRESHOLDS.ATTENTION) {
    floodRiskCategory = 'moderado'; riskAdvice = 'Atenção com previsão de chuvas acumuladas. O rio subirá, mas com baixa chance de invasão de moradias.';
  }

  return {
    currentLevel,
    projectedDays,
    projectedHours: [],
    overallTrend: { direction, label, summary, maxProjectedLevel: Number(maxProjected.toFixed(2)), peakDate, peakDayOfWeek, levelDiffFromNow: levelDiff },
    overallFloodProbability: maxFloodProb,
    overallAlertProbability: maxAlertProb,
    floodRiskCategory,
    riskAdvice,
  };
}
