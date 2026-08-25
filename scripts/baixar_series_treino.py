#!/usr/bin/env python3
"""
Monta o dataset diário de treino/validação do modelo LSTM (data/rio_negro_diario.csv.gz).

Fontes:
  - Cota diária 1930–2017: ANA HidroWebService SOAP (HidroSerieHistorica), estação 65100000.
  - Cota diária 2017–hoje: ANA SOAP (DadosHidrometeorologicos), estação telemétrica 65100001,
    média diária das leituras horárias (+ chuva do pluviômetro da estação).
  - Chuva, temperatura média e ET0 diárias 1940–hoje: reanálise ERA5/ERA5-Land via
    Open-Meteo Historical API, média ponderada dos 3 pontos da bacia (mesmos pesos de weather-api.ts).

Uso:  python3 scripts/baixar_series_treino.py [--cache DIR]
      (--cache reaproveita os JSONs intermediários se já existirem)
"""
import argparse, collections, csv, datetime as dt, gzip, json, os, re, urllib.request

BASIN_POINTS = [(-26.1114, -49.8044, 0.35), (-26.25, -49.52, 0.35), (-26.20, -49.30, 0.30)]
SOAP = 'http://telemetriaws1.ana.gov.br/ServiceANA.asmx'


def get(url, timeout=300):
    return urllib.request.urlopen(url, timeout=timeout).read().decode('utf-8', 'replace')


def download_ana_conventional(code='65100000', y0=1930, y1=2026):
    """Cotas diárias (cm → m) por mês; prefere o maior nível de consistência."""
    daily = {}
    for y in range(y0, y1 + 1, 10):
        xml = get(f'{SOAP}/HidroSerieHistorica?codEstacao={code}&dataInicio=01/01/{y}&dataFim=31/12/{min(y + 9, y1)}&tipoDados=1&nivelConsistencia=')
        for rec in re.findall(r'<SerieHistorica[ >](.*?)</SerieHistorica>', xml, re.S):
            dh = re.search(r'<DataHora>(\d{4})-(\d{2})-(\d{2})', rec)
            if not dh:
                continue
            nc = int(re.search(r'<NivelConsistencia>(\d)', rec).group(1))
            for d in range(1, 32):
                m = re.search(rf'<Cota{d:02d}>([-\d.]+)</Cota{d:02d}>', rec)
                if not m:
                    continue
                key = f'{dh.group(1)}-{dh.group(2)}-{d:02d}'
                if key not in daily or nc > daily[key][1]:
                    daily[key] = (float(m.group(1)) / 100, nc)
    return {k: v[0] for k, v in daily.items()}


def download_ana_telemetry(code='65100001', start=dt.date(2017, 7, 1), end=None):
    end = end or dt.date.today()
    levels, rain = collections.defaultdict(list), collections.defaultdict(float)
    while start < end:
        e = min(start + dt.timedelta(days=89), end)
        try:
            xml = get(f'{SOAP}/DadosHidrometeorologicos?codEstacao={code}&dataInicio={start:%d/%m/%Y}&dataFim={e:%d/%m/%Y}', 120)
            for rec in re.findall(r'<DadosHidrometereologicos[ >](.*?)</DadosHidrometereologicos>', xml, re.S):
                m = re.search(r'<DataHora>(\d{4}-\d{2}-\d{2})', rec)
                nv = re.search(r'<Nivel>([-\d.]+)</Nivel>', rec)
                ch = re.search(r'<Chuva>([-\d.]+)</Chuva>', rec)
                if m and nv:
                    v = float(nv.group(1)) / 100
                    # Leituras fora de 0–20 m são códigos de erro do sensor (ex.: 32.600 cm)
                    if 0.0 < v < 20.0:
                        levels[m.group(1)].append(v)
                if m and ch:
                    rain[m.group(1)] += float(ch.group(1))
        except Exception as ex:  # noqa: BLE001
            print('aviso: bloco', start, 'falhou:', ex)
        start = e + dt.timedelta(days=1)
    # Mediana diária: robusta a leituras espúrias isoladas
    def median(v):
        v = sorted(v)
        return v[len(v) // 2] if len(v) % 2 else (v[len(v) // 2 - 1] + v[len(v) // 2]) / 2
    return {k: (median(v), rain.get(k, 0.0)) for k, v in levels.items()}


def download_era5(start='1940-01-01', end=None):
    end = end or dt.date.today().isoformat()
    series = []
    for la, lo, _ in BASIN_POINTS:
        u = (f'https://archive-api.open-meteo.com/v1/archive?latitude={la}&longitude={lo}&start_date={start}&end_date={end}'
             '&daily=precipitation_sum,temperature_2m_mean,et0_fao_evapotranspiration&timezone=America/Sao_Paulo')
        series.append(json.loads(get(u))['daily'])
    out = {}
    for i, day in enumerate(series[0]['time']):
        p = sum((s['precipitation_sum'][i] or 0) * w for s, (_, _, w) in zip(series, BASIN_POINTS))
        t = sum((s['temperature_2m_mean'][i] or 0) * w for s, (_, _, w) in zip(series, BASIN_POINTS))
        e = sum((s['et0_fao_evapotranspiration'][i] or 0) * w for s, (_, _, w) in zip(series, BASIN_POINTS))
        out[day] = (round(p, 1), round(t, 1), round(e, 2))
    return out


def cached(cache, name, fn):
    path = os.path.join(cache, name) if cache else None
    if path and os.path.exists(path):
        return json.load(open(path))
    data = fn()
    if path:
        json.dump(data, open(path, 'w'))
    return data


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', default=None)
    ap.add_argument('--out', default='data/rio_negro_diario.csv.gz')
    a = ap.parse_args()
    conv = cached(a.cache, 'ana_conventional.json', download_ana_conventional)
    tele = cached(a.cache, 'ana_telemetry.json', download_ana_telemetry)
    era5 = cached(a.cache, 'era5.json', download_era5)

    rows = []
    for day in sorted(era5):
        if day in tele:
            lvl, src, rs = tele[day][0], '65100001', tele[day][1]
        elif day in conv:
            lvl, src, rs = conv[day], '65100000', ''
        else:
            lvl, src, rs = '', '', ''
        p, t, e = era5[day]
        rows.append([day, lvl if lvl == '' else round(lvl, 3), src, p, t, e, rs])
    with gzip.open(a.out, 'wt', newline='') as f:
        w = csv.writer(f)
        w.writerow(['date', 'level_m', 'station', 'rain_era5_mm', 'temp_c', 'et0_mm', 'rain_station_mm'])
        w.writerows(rows)
    n = sum(1 for r in rows if r[1] != '')
    print(f'{a.out}: {len(rows)} dias, {n} com cota ({rows[0][0]} → {rows[-1][0]})')


if __name__ == '__main__':
    main()
