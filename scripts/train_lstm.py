#!/usr/bin/env python3
"""
Treina o modelo LSTM de previsão de nível (0–7 dias) do Rio Negro e exporta os pesos
para src/data/lstm-weights.json (inferência em TypeScript puro em src/lib/lstm-forecast.ts).

Uso:
  python3 scripts/train_lstm.py [--seeds 5] [--hidden 32] [--past 90] [--target level|delta] [--epochs 60] [--seed 42]

Ensemble de sementes: treina `--seeds` redes idênticas com inicializações diferentes; a previsão é a
média dos membros e o espalhamento entre eles mede a incerteza do modelo (somada em quadratura ao σ
dos resíduos da média, que captura o erro hidrológico/meteorológico não explicado pelos pesos).

Dados: data/rio_negro_diario.csv.gz (gerado por scripts/baixar_series_treino.py).
Divisão temporal:
  treino     1940-01-01 → 2009-12-31   (estação convencional 65100000)
  validação  2010-01-01 → 2017-06-30   (contém as cheias de 2010 e 2014; early stopping)
  teste      2017-07-01 → fim          (estação telemétrica 65100001 — fora da amostra)

Entradas por dia (janela de `past` dias passados + 7 futuros):
  log1p(chuva ERA5), temp, ET0, sen/cos do dia do ano, asinh(nível) (0 se desconhecido),
  flag nível conhecido, flag dia futuro.
Durante o treino o histórico de nível é truncado aleatoriamente (≥10 dias conhecidos) para
que o modelo funcione com os 30–90 dias de telemetria disponíveis em operação.
Chuva futura = ERA5 observada ("previsão perfeita"), mesma convenção do backtest conceitual.
"""
import argparse, csv, gzip, json, math, random
import numpy as np
import torch
import torch.nn as nn

H = 7
FEATURES = ['log1p_rain', 'temp', 'et0', 'doy_sin', 'doy_cos', 'asinh_level', 'level_known', 'is_future']


def load(path):
    rows = list(csv.DictReader(gzip.open(path, 'rt')))
    dates = [r['date'] for r in rows]
    level = np.array([float(r['level_m']) if r['level_m'] else np.nan for r in rows])
    rain = np.array([float(r['rain_era5_mm']) for r in rows])
    temp = np.array([float(r['temp_c']) for r in rows])
    et0 = np.array([float(r['et0_mm']) for r in rows])
    doy = np.array([int(d[5:7]) * 30.4 + int(d[8:10]) for d in dates])  # aproximação suficiente
    return dates, level, rain, temp, et0, doy


def build_windows(dates, level, rain, temp, et0, doy, past, d0, d1):
    """Índices t (dia da previsão) válidos dentro de [d0, d1] com alvos e nível atual presentes."""
    idx = []
    for t in range(past, len(dates) - H):
        if not (d0 <= dates[t] <= d1):
            continue
        if np.isnan(level[t]) or np.isnan(level[t + 1:t + H + 1]).any():
            continue
        idx.append(t)
    return np.array(idx)


class Data:
    def __init__(self, dates, level, rain, temp, et0, doy, past, stats=None):
        self.past, self.level = past, level
        raw = np.stack([np.log1p(np.maximum(rain, 0)), temp, et0, np.sin(2 * np.pi * doy / 365), np.cos(2 * np.pi * doy / 365)], 1)
        if stats is None:
            stats = {'mean': raw.mean(0).tolist(), 'std': (raw.std(0) + 1e-6).tolist()}
        self.stats = stats
        self.cov = (raw - np.array(stats['mean'])) / np.array(stats['std'])
        self.lvl = np.arcsinh(np.nan_to_num(level, nan=0.0))
        self.known = (~np.isnan(level)).astype(np.float32)

    def batch(self, idx, train):
        W = self.past + H
        X = np.zeros((len(idx), W, len(FEATURES)), np.float32)
        Y = np.zeros((len(idx), H), np.float32)
        last = np.zeros(len(idx), np.float32)
        for b, t in enumerate(idx):
            s = t - self.past + 1
            X[b, :, :5] = self.cov[s:t + H + 1]
            lv = self.lvl[s:t + 1].copy()
            kn = self.known[s:t + 1].copy()
            if train:  # truncamento aleatório do histórico de nível
                keep = random.randint(10, self.past)
                kn[:self.past - keep] = 0
            lv = lv * kn
            X[b, :self.past, 5] = lv
            X[b, :self.past, 6] = kn
            X[b, self.past:, 7] = 1.0
            last[b] = self.lvl[t]
            Y[b] = self.lvl[t + 1:t + H + 1]
        return torch.from_numpy(X), torch.from_numpy(Y), torch.from_numpy(last)


class Net(nn.Module):
    def __init__(self, hidden):
        super().__init__()
        self.lstm = nn.LSTM(len(FEATURES), hidden, batch_first=True)
        self.head = nn.Linear(hidden, 1)

    def forward(self, x):
        out, _ = self.lstm(x)
        return self.head(out[:, -H:, :]).squeeze(-1)  # asinh(nível) ou delta nos 7 passos futuros


def predict_levels(net, X, last, target):
    with torch.no_grad():
        y = net(X)
        if target == 'delta':
            y = y + last[:, None]
        return torch.sinh(y).numpy()


def evaluate(nets, data, idx, target, bs=1024, with_spread=False):
    errs = [[] for _ in range(H)]
    pers = [[] for _ in range(H)]
    spreads = [[] for _ in range(H)]
    for i in range(0, len(idx), bs):
        sub = idx[i:i + bs]
        X, Y, last = data.batch(sub, train=False)
        preds = np.stack([predict_levels(n, X, last, target) for n in nets])  # (M, B, H)
        pred = preds.mean(0)
        obs = np.sinh(Y.numpy())
        cur = np.sinh(last.numpy())
        for h in range(H):
            errs[h].extend((pred[:, h] - obs[:, h]).tolist())
            pers[h].extend((cur - obs[:, h]).tolist())
            spreads[h].extend(preds[:, :, h].std(0).tolist())
    mae = [float(np.mean(np.abs(e))) for e in errs]
    pmae = [float(np.mean(np.abs(e))) for e in pers]
    sigma = [float(np.std(e)) for e in errs]
    bias = [float(np.mean(e)) for e in errs]
    if with_spread:
        return mae, pmae, sigma, bias, [float(np.mean(s)) for s in spreads]
    return mae, pmae, sigma, bias


def train_one(seed, data, tr, va, a):
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)
    net = Net(a.hidden)
    opt = torch.optim.Adam(net.parameters(), lr=a.lr)
    sched = torch.optim.lr_scheduler.ReduceLROnPlateau(opt, factor=0.5, patience=3)
    best, best_state, bad = 1e9, None, 0
    bs = 256
    for ep in range(a.epochs):
        net.train(); perm = np.random.permutation(tr); tot = 0
        for i in range(0, len(perm), bs):
            X, Y, last = data.batch(perm[i:i + bs], train=True)
            y = net(X)
            tgt = Y - last[:, None] if a.target == 'delta' else Y
            loss = ((y - tgt) ** 2).mean()
            opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(net.parameters(), 1.0); opt.step()
            tot += loss.item() * len(X)
        net.eval()
        mae, pmae, _, _ = evaluate([net], data, va, a.target)
        score = float(np.mean(mae))
        sched.step(score)
        print(f'[seed {seed}] época {ep + 1:2d}  loss {tot / len(tr):.4f}  val MAE(+1..+7) {" ".join(f"{m:.3f}" for m in mae)}  média {score:.3f}  (persistência {np.mean(pmae):.3f})')
        if score < best - 1e-4:
            best, best_state, bad = score, {k: v.clone() for k, v in net.state_dict().items()}, 0
        else:
            bad += 1
            if bad >= a.patience:
                print(f'[seed {seed}] early stopping'); break
    net.load_state_dict(best_state); net.eval()
    return net


def export_member(net):
    sd = {k: v.numpy() for k, v in net.state_dict().items()}
    r5 = lambda arr: [[round(float(x), 5) for x in row] for row in arr] if arr.ndim == 2 else [round(float(x), 5) for x in arr]
    return {'lstm': {'W_ih': r5(sd['lstm.weight_ih_l0']), 'W_hh': r5(sd['lstm.weight_hh_l0']),
                     'b_ih': r5(sd['lstm.bias_ih_l0']), 'b_hh': r5(sd['lstm.bias_hh_l0'])},
            'head': {'W': r5(sd['head.weight']), 'b': r5(sd['head.bias'])}}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', default='data/rio_negro_diario.csv.gz')
    ap.add_argument('--out', default='src/data/lstm-weights.json')
    ap.add_argument('--hidden', type=int, default=32)
    ap.add_argument('--past', type=int, default=90)
    ap.add_argument('--target', choices=['level', 'delta'], default='delta')
    ap.add_argument('--epochs', type=int, default=60)
    ap.add_argument('--patience', type=int, default=8)
    ap.add_argument('--lr', type=float, default=2e-3)
    ap.add_argument('--seed', type=int, default=42, help='semente base')
    ap.add_argument('--seeds', type=int, default=5, help='nº de membros do ensemble (sementes seed, seed+1, ...)')
    a = ap.parse_args()

    dates, level, rain, temp, et0, doy = load(a.data)
    tr = build_windows(dates, level, rain, temp, et0, doy, a.past, '1940-01-01', '2009-12-31')
    va = build_windows(dates, level, rain, temp, et0, doy, a.past, '2010-01-01', '2017-06-30')
    te = build_windows(dates, level, rain, temp, et0, doy, a.past, '2017-07-01', '2099-12-31')
    print(f'janelas: treino {len(tr)}  validação {len(va)}  teste {len(te)}')
    data = Data(dates, level, rain, temp, et0, doy, a.past)

    seeds = [a.seed + i for i in range(a.seeds)]
    nets = [train_one(s, data, tr, va, a) for s in seeds]

    print('\n=== Resultados (chuva ERA5 observada = previsão perfeita) ===')
    report = {}
    for name, idx in [('validacao_2010_2017', va), ('teste_2017_2026', te)]:
        mae, pmae, sigma, bias, spread = evaluate(nets, data, idx, a.target, with_spread=True)
        single = [evaluate([n], data, idx, a.target)[0] for n in nets]
        report[name] = {'mae': mae, 'persistence_mae': pmae, 'sigma': sigma, 'bias': bias, 'n': int(len(idx)),
                        'mean_member_spread': spread, 'single_member_mae': single}
        print(f'{name} (n={len(idx)}):')
        for h in range(H):
            sm = np.mean([m[h] for m in single])
            print(f'  +{h + 1}d  ensemble MAE {mae[h]:.3f}  viés {bias[h]:+.3f}  σ_resid {sigma[h]:.3f}  spread médio {spread[h]:.3f}  | membro único MAE {sm:.3f}  | persistência {pmae[h]:.3f}  skill {100 * (1 - mae[h] / pmae[h]):.0f}%')

    export = {
        'meta': {'hidden': a.hidden, 'past_days': a.past, 'horizon': H, 'target': a.target, 'features': FEATURES,
                 'train': '1940-2009', 'validation': '2010-2017-06', 'test': '2017-07 em diante', 'seeds': seeds,
                 'note': 'Ensemble de sementes. Pesos PyTorch nn.LSTM (ordem das portas i,f,g,o). Inferência em src/lib/lstm-forecast.ts'},
        'norm': data.stats,
        'members': [export_member(n) for n in nets],
        # σ dos resíduos da MÉDIA do ensemble no teste: incerteza hidrológica+meteorológica que o spread não captura
        'sigma_by_horizon': [0.0] + [round(s, 3) for s in report['teste_2017_2026']['sigma']],
        'metrics': report,
    }
    json.dump(export, open(a.out, 'w'), separators=(',', ':'))
    print(f'\npesos exportados em {a.out} ({len(nets)} membros)')


if __name__ == '__main__':
    main()
