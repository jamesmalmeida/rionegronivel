// ============================================================
// Backtest do motor hidrológico — RioMafra Alerta
//
// Uso:  npm run backtest                 (motor conceitual, chuva do posto)
//       npm run backtest -- --model=lstm  (LSTM vs conceitual, chuva ERA5 da bacia)
//
// Avalia calculateHydrologicalForecast() contra dados observados usando
// "previsão perfeita" de chuva (chuva observada no posto ANA 65100001).
// Portanto mede apenas o erro do MODELO HIDROLÓGICO; em operação, o erro da
// previsão meteorológica (Open-Meteo) se soma a este.
//
// Conjuntos:
//   - 2026 (fev–ago): docs/dados_rio_negro_18_fev_a_18_ago_2026.xls (HTML do SNIRH)
//   - 2014 (junho):   src/data/flood-event-2014.ts (evento extremo, 13,60 m)
//
// Métricas: MAE, RMSE, viés por horizonte; comparação com persistência
// (nível de hoje = nível de amanhã) — o baseline mínimo que um modelo
// operacional precisa superar; tabela de acertos/falhas por limiar.
// ============================================================

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { calculateHydrologicalForecast, MODEL_PARAMS } from '../src/lib/hydrological-forecast';
import { lstmPredictEnsemble, lstmModelInfo, type LstmDayInput } from '../src/lib/lstm-forecast';
import type { DailyWeatherForecast } from '../src/lib/weather-api';
import { FLOOD_EVENT_2014, type DailyObservation } from '../src/data/flood-event-2014';

const HORIZONS = [1, 2, 3, 5, 6];
const THRESHOLDS = [3.0, 4.0, 5.0, 6.0];

/** Lê a exportação do SNIRH (HTML disfarçado de .xls) e agrega por dia. */
export function loadSnirhDaily(file: string): DailyObservation[] {
  const html = fs.readFileSync(file, 'latin1');
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
  const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g;
  const byDay = new Map<string, { levels: number[]; rain: number }>();
  let m: RegExpExecArray | null;
  while ((m = rowRe.exec(html))) {
    const cells: string[] = [];
    let c: RegExpExecArray | null;
    while ((c = cellRe.exec(m[1]))) cells.push(c[1].replace(/<[^>]+>/g, '').trim());
    if (cells.length < 3 || !/^\d{2}\/\d{2}\/\d{4}/.test(cells[0])) continue;
    const [d, mo, y] = cells[0].slice(0, 10).split('/');
    const iso = `${y}-${mo}-${d}`;
    const rain = parseFloat(cells[1]);
    const levelCm = parseFloat(cells[2]);
    const e = byDay.get(iso) ?? { levels: [], rain: 0 };
    if (!isNaN(levelCm)) e.levels.push(levelCm / 100);
    if (!isNaN(rain)) e.rain += rain;
    byDay.set(iso, e);
  }
  return [...byDay.entries()]
    .filter(([, v]) => v.levels.length > 0)
    .map(([date, v]) => ({ date, rain: Number(v.rain.toFixed(1)), level: Number((v.levels.reduce((a, b) => a + b, 0) / v.levels.length).toFixed(3)) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

interface Metric { ae: number; se: number; bias: number; n: number }
const newMetric = (): Metric => ({ ae: 0, se: 0, bias: 0, n: 0 });

interface Band { inside: number; width: number; n: number }
const newBand = (): Band => ({ inside: 0, width: 0, n: 0 });

function runBacktest(series: DailyObservation[], label: string) {
  const model: Record<number, Metric> = {};
  const persist: Record<number, Metric> = {};
  HORIZONS.forEach((h) => { model[h] = newMetric(); persist[h] = newMetric(); });
  const hits: Record<string, { hit: number; miss: number; false: number }> = {};
  const residuals: Record<number, number[]> = {};
  const bands: Record<number, Band> = {};
  HORIZONS.forEach((h) => { residuals[h] = []; bands[h] = newBand(); });

  for (let t = 1; t < series.length - 7; t++) {
    const today = series[t];
    const trendRate = (today.level - series[t - 1].level) / 24; // m/h (aprox. diária)
    const antecedent = series.slice(Math.max(0, t - 15), t).map((d) => d.rain).reverse(); // ontem primeiro
    const forecastDaily: DailyWeatherForecast[] = [];
    for (let j = 0; j < 7; j++) {
      const f = series[t + j];
      forecastDaily.push({
        date: f.date, dateFormatted: f.date.slice(5), dayOfWeek: '', weatherCode: 0, tempMax: 20, tempMin: 10,
        windSpeedMax: 0, precipitationSum: f.rain, precipitationProbability: 100, weatherDescription: '', weatherIcon: '',
      });
    }
    // soilMoisture neutro (0.25) → a umidade vem apenas do API de chuva observada
    const proj = calculateHydrologicalForecast(today.level, trendRate, forecastDaily, series[t - 1].rain, 0.25, 0, undefined, {
      antecedentDailyRain: antecedent,
    });

    for (const h of HORIZONS) {
      const pd = proj.projectedDays[h];
      const pred = pd.expectedLevel;
      const obs = series[t + h].level;
      const b = bands[h];
      b.n++; b.width += pd.maxLevel - pd.minLevel;
      if (obs >= pd.minLevel && obs <= pd.maxLevel) b.inside++;
      const e = pred - obs;
      model[h].ae += Math.abs(e); model[h].se += e * e; model[h].bias += e; model[h].n++;
      residuals[h].push(e);
      const ep = today.level - obs;
      persist[h].ae += Math.abs(ep); persist[h].se += ep * ep; persist[h].bias += ep; persist[h].n++;
      if (h <= 3) {
        for (const thr of THRESHOLDS) {
          const key = `h=${h} ≥${thr.toFixed(1)}m`;
          const k = hits[key] ?? (hits[key] = { hit: 0, miss: 0, false: 0 });
          if (obs >= thr && pred >= thr) k.hit++;
          else if (obs >= thr && pred < thr) k.miss++;
          else if (obs < thr && pred >= thr) k.false++;
        }
      }
    }
  }

  console.log(`\n=== ${label} (${series.length} dias, ${model[1].n} previsões) ===`);
  console.log('horiz | modelo MAE  RMSE   viés  | persistência MAE | skill');
  for (const h of HORIZONS) {
    const m = model[h], p = persist[h];
    const mae = m.ae / m.n, rmse = Math.sqrt(m.se / m.n), bias = m.bias / m.n, pmae = p.ae / p.n;
    console.log(`  +${h}d | ${mae.toFixed(3)}  ${rmse.toFixed(3)}  ${bias >= 0 ? '+' : ''}${bias.toFixed(3)} | ${pmae.toFixed(3)}            | ${((1 - mae / pmae) * 100).toFixed(0)}%`);
  }
  console.log('Faixa de incerteza p10–p90 (alvo de cobertura: 80% — ver npm run calibrate:bands):');
  console.log('  ' + HORIZONS.map((h) => { const b = bands[h]; return `+${h}d ${(100 * b.inside / b.n).toFixed(0)}% (${(b.width / b.n).toFixed(2)}m)`; }).join('  '));
  console.log('σ dos resíduos por horizonte:',
    HORIZONS.map((h) => { const r = residuals[h]; const mu = r.reduce((a, b) => a + b, 0) / r.length; return `+${h}d=${Math.sqrt(r.reduce((a, b) => a + (b - mu) ** 2, 0) / r.length).toFixed(2)}`; }).join('  '));
  console.log('Acertos por limiar (obs≥limiar & prev≥limiar = acerto; obs≥ & prev< = falha; obs< & prev≥ = falso alarme):');
  for (const [k, v] of Object.entries(hits)) {
    if (v.hit + v.miss === 0) continue;
    console.log(`  ${k}: acertos ${v.hit}  falhas ${v.miss}  falsos ${v.false}  (POD ${(100 * v.hit / (v.hit + v.miss)).toFixed(0)}%)`);
  }
}

function replayEvent(series: DailyObservation[], startDate: string, label: string) {
  const t = series.findIndex((d) => d.date === startDate);
  if (t < 1) return;
  const antecedent = series.slice(Math.max(0, t - 15), t).map((d) => d.rain).reverse();
  const forecastDaily = series.slice(t, t + 7).map((f) => ({
    date: f.date, dateFormatted: f.date.slice(5), dayOfWeek: '', weatherCode: 0, tempMax: 20, tempMin: 10,
    windSpeedMax: 0, precipitationSum: f.rain, precipitationProbability: 100, weatherDescription: '', weatherIcon: '',
  }));
  const proj = calculateHydrologicalForecast(series[t].level, (series[t].level - series[t - 1].level) / 24, forecastDaily, series[t - 1].rain, 0.25, 0, undefined, { antecedentDailyRain: antecedent });
  console.log(`\n--- Replay ${label} a partir de ${startDate} (nível ${series[t].level.toFixed(2)} m) ---`);
  console.log('dia   chuva  obs    prev   [p10–p90]   P(≥6m)');
  proj.projectedDays.forEach((d, j) => {
    const obs = series[t + j]?.level;
    console.log(`  +${j}  ${String(d.forecastRain).padStart(5)}  ${obs?.toFixed(2).padStart(5)}  ${d.expectedLevel.toFixed(2).padStart(5)}  [${d.minLevel.toFixed(2)}–${d.maxLevel.toFixed(2)}]  ${d.alertProbability}%`);
  });
}

// ---------------- Modo LSTM (comparação a três: persistência / conceitual / LSTM) ----------------

interface CsvDay { date: string; level: number | null; rain: number; temp: number; et0: number; rainStation: number | null }

function loadTrainingCsv(): CsvDay[] {
  const file = path.join(__dirname, '..', 'data', 'rio_negro_diario.csv.gz');
  const text = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  return text.trim().split('\n').slice(1).map((l) => {
    const [date, level, , rain, temp, et0, rs] = l.split(',');
    return { date, level: level ? parseFloat(level) : null, rain: parseFloat(rain), temp: parseFloat(temp), et0: parseFloat(et0), rainStation: rs ? parseFloat(rs) : null };
  });
}

function runThreeWay(csv: CsvDay[], d0: string, d1: string, label: string) {
  const P = lstmModelInfo().past_days;
  const stats = { lstm: {} as Record<number, Metric>, single: {} as Record<number, Metric>, conc: {} as Record<number, Metric>, pers: {} as Record<number, Metric> };
  HORIZONS.forEach((h) => { stats.lstm[h] = newMetric(); stats.single[h] = newMetric(); stats.conc[h] = newMetric(); stats.pers[h] = newMetric(); });
  const spreadSum: Record<number, number> = {}; HORIZONS.forEach((h) => (spreadSum[h] = 0));
  const rows: string[] = [];
  for (let t = P; t < csv.length - 7; t++) {
    const d = csv[t];
    if (d.date < d0 || d.date > d1 || d.level === null) continue;
    const targets = csv.slice(t + 1, t + 8);
    if (targets.some((x) => x.level === null)) continue;
    const past: LstmDayInput[] = csv.slice(t - P + 1, t + 1).map((x) => ({ date: x.date, rain: x.rain, temp: x.temp, et0: x.et0, level: x.level ?? undefined }));
    const future: LstmDayInput[] = targets.map((x) => ({ date: x.date, rain: x.rain, temp: x.temp, et0: x.et0 }));
    const ens = lstmPredictEnsemble(past, future);
    const lstm = ens.mean;

    const forecastDaily: DailyWeatherForecast[] = [d, ...targets].slice(0, 7).map((x) => ({
      date: x.date, dateFormatted: x.date.slice(5), dayOfWeek: '', weatherCode: 0, tempMax: x.temp + 4, tempMin: x.temp - 4,
      windSpeedMax: 0, precipitationSum: x.rain, precipitationProbability: 100, weatherDescription: '', weatherIcon: '',
    }));
    const prevLevel = csv[t - 1].level ?? d.level;
    const antecedent = csv.slice(t - 15, t).map((x) => x.rain).reverse();
    const conc = calculateHydrologicalForecast(d.level, (d.level - prevLevel) / 24, forecastDaily, csv[t - 1].rain, 0.25, 0, undefined, { antecedentDailyRain: antecedent });

    for (const h of HORIZONS) {
      const obs = targets[h - 1].level as number;
      const acc = (m: Metric, pred: number) => { const e = pred - obs; m.ae += Math.abs(e); m.se += e * e; m.bias += e; m.n++; };
      acc(stats.lstm[h], lstm[h - 1]);
      acc(stats.single[h], ens.members[0][h - 1]);
      spreadSum[h] += ens.spread[h - 1];
      acc(stats.conc[h], conc.projectedDays[h].expectedLevel);
      acc(stats.pers[h], d.level);
    }
    if (targets[1].level! >= 4.0 || d.level >= 4.0) {
      rows.push(`  ${d.date}  hoje ${d.level.toFixed(2)}  chuva3d ${(d.rain + targets[0].rain + targets[1].rain).toFixed(0).padStart(3)} | +2d obs ${targets[1].level!.toFixed(2)}  conc ${conc.projectedDays[2].expectedLevel.toFixed(2)}  lstm ${lstm[1].toFixed(2)}`);
    }
  }
  console.log(`\n=== ${label} — chuva ERA5 da bacia (${stats.lstm[1].n} previsões) ===`);
  console.log('horiz | persist. | conceitual v2 (MAE viés skill) | LSTM 1 semente (MAE) | LSTM ensemble (MAE viés skill) | spread médio');
  for (const h of HORIZONS) {
    const p = stats.pers[h].ae / stats.pers[h].n;
    const c = stats.conc[h], l = stats.lstm[h], s1 = stats.single[h];
    const f = (m: Metric) => `${(m.ae / m.n).toFixed(3)}  ${m.bias / m.n >= 0 ? '+' : ''}${(m.bias / m.n).toFixed(3)}  ${((1 - m.ae / m.n / p) * 100).toFixed(0).padStart(3)}%`;
    console.log(`  +${h}d | ${p.toFixed(3)}    | ${f(c)}            | ${(s1.ae / s1.n).toFixed(3)}                | ${f(l)}            | ${(spreadSum[h] / l.n).toFixed(3)}`);
  }
  if (rows.length) { console.log('Dias com nível ≥ 4 m (previsão +2d):'); rows.forEach((r) => console.log(r)); }
}

function main() {
  const modelArg = process.argv.find((a) => a.startsWith('--model='))?.split('=')[1] ?? 'conceptual';
  if (modelArg === 'lstm' || modelArg === 'both') {
    const info = lstmModelInfo();
    console.log(`LSTM: hidden=${info.hidden} past_days=${info.past_days} target=${info.target} membros=${info.members}`);
    const csv = loadTrainingCsv();
    runThreeWay(csv, '2026-02-18', '2026-08-18', 'Telemetria 2026 (fev–ago) — teste');
    runThreeWay(csv, '2023-09-01', '2023-12-31', 'Cheia de outubro/2023 — teste');
    runThreeWay(csv, '2014-06-01', '2014-06-30', 'Evento extremo junho/2014 — validação (fora do treino do LSTM)');
    runThreeWay(csv, '2010-01-01', '2017-06-30', 'Validação completa 2010–2017');
    runThreeWay(csv, '2017-07-01', '2026-08-18', 'Teste completo 2017–2026 (estação telemétrica)');
    if (modelArg === 'lstm') return;
  }
  mainConceptual();
}

function mainConceptual() {
  console.log('Parâmetros:', JSON.stringify(MODEL_PARAMS));
  const file = path.join(__dirname, '..', 'docs', 'dados_rio_negro_18_fev_a_18_ago_2026.xls');
  const s2026 = loadSnirhDaily(file);
  runBacktest(s2026, 'Telemetria 2026 (fev–ago) — chuva do posto 65100001');
  runBacktest(FLOOD_EVENT_2014, 'Evento extremo junho/2014 — validação independente');
  replayEvent(s2026, '2026-06-29', 'cheia de julho/2026');
  replayEvent(s2026, '2026-08-14', 'cheia de agosto/2026 (cota de alerta)');
  replayEvent(FLOOD_EVENT_2014, '2014-06-06', 'enchente de 2014');
  console.log('\nNota: chuva "perfeita" (observada). Em operação soma-se o erro da previsão Open-Meteo.');
}

main();
