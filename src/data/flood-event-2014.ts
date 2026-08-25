// ============================================================
// Evento extremo de junho/2014 — Rio Negro (estação 65100000)
// Chuva diária média na bacia (mm) e cota diária (m). Fonte: John (2021) / ANA.
// Usado como conjunto de VALIDAÇÃO independente do motor hidrológico
// (ver scripts/backtest.ts). Não usar para calibrar sem re-validar em outro período.
// ============================================================

export interface DailyObservation {
  date: string; // YYYY-MM-DD
  rain: number; // mm/dia
  level: number; // m
}

export const FLOOD_EVENT_2014: DailyObservation[] = [
  { date: '2014-06-01', rain: 16.2, level: 1.45 },
  { date: '2014-06-02', rain: 0.0, level: 1.60 },
  { date: '2014-06-03', rain: 0.0, level: 1.47 },
  { date: '2014-06-04', rain: 0.0, level: 1.33 },
  { date: '2014-06-05', rain: 0.0, level: 1.23 },
  { date: '2014-06-06', rain: 44.1, level: 1.57 },
  { date: '2014-06-07', rain: 16.0, level: 3.29 },
  { date: '2014-06-08', rain: 224.8, level: 8.69 },
  { date: '2014-06-09', rain: 30.5, level: 11.65 },
  { date: '2014-06-10', rain: 10.3, level: 13.08 },
  { date: '2014-06-11', rain: 0.0, level: 13.53 },
  { date: '2014-06-12', rain: 0.0, level: 13.53 },
  { date: '2014-06-13', rain: 0.0, level: 13.60 },
  { date: '2014-06-14', rain: 0.0, level: 11.79 },
  { date: '2014-06-15', rain: 1.2, level: 11.05 },
  { date: '2014-06-16', rain: 0.0, level: 10.08 },
  { date: '2014-06-17', rain: 0.0, level: 8.95 },
  { date: '2014-06-18', rain: 12.7, level: 7.66 },
  { date: '2014-06-19', rain: 7.2, level: 6.53 },
  { date: '2014-06-20', rain: 0.3, level: 5.79 },
  { date: '2014-06-21', rain: 0.0, level: 4.88 },
  { date: '2014-06-22', rain: 0.0, level: 4.03 },
  { date: '2014-06-23', rain: 0.0, level: 3.31 },
  { date: '2014-06-24', rain: 0.0, level: 2.98 },
  { date: '2014-06-25', rain: 0.0, level: 2.62 },
  { date: '2014-06-26', rain: 7.4, level: 2.51 },
  { date: '2014-06-27', rain: 17.4, level: 2.95 },
  { date: '2014-06-28', rain: 4.2, level: 3.62 },
  { date: '2014-06-29', rain: 22.5, level: 4.33 },
  { date: '2014-06-30', rain: 0.0, level: 5.22 },
];
