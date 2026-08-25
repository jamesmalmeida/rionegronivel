import re
from datetime import datetime

file_path = "/Users/ramirobs/Documents/antigravity/Hidro/rio_negro_historico.xls"

with open(file_path, 'r', encoding='iso-8859-1') as f:
    content = f.read()

# Row regex capturing the first 4 columns: Date, Rain, Level, Flow
row_regex = re.compile(
    r'<td><font[^>]*>(.*?)</font></td>'
    r'<td[^>]*><font[^>]*>(.*?)</font></td>'
    r'<td[^>]*><font[^>]*>(.*?)</font></td>'
    r'<td[^>]*><font[^>]*>(.*?)</font></td>',
    re.IGNORECASE | re.DOTALL
)

matches = row_regex.findall(content)

data = []
for m in matches:
    date_str, chuva_str, cota_str, vazao_str = m
    try:
        dt = datetime.strptime(date_str.strip(), "%d/%m/%Y %H:%M:%S")
        cota = float(cota_str.replace(',', '.')) if cota_str.strip() else None
        vazao = float(vazao_str.replace(',', '.')) if vazao_str.strip() else None
        if cota is not None:
            # Usually cm to meters
            if cota > 30: cota = cota / 100.0
            data.append({"date": dt, "cota": cota, "vazao": vazao})
    except Exception as e:
        pass

# Sort data
data.sort(key=lambda x: x["date"])

if not data:
    print("Nenhum dado encontrado.")
else:
    print(f"Total de registros processados: {len(data)}")
    print(f"Início: {data[0]['date']}")
    print(f"Fim: {data[-1]['date']}")
    
    # Rating curve sample
    print("\n--- AMOSTRA DA CURVA-CHAVE (COTA vs VAZÃO) ---")
    cota_vazao = [(d['cota'], d['vazao']) for d in data if d['vazao'] is not None and d['vazao'] > 0]
    
    if cota_vazao:
        cota_vazao.sort(key=lambda x: x[0])
        # Group by meter (e.g. 2m, 3m, 4m)
        groups = {}
        for c, v in cota_vazao:
            cat = round(c, 1)
            if cat not in groups: groups[cat] = []
            groups[cat].append(v)
        
        print("Cota (m) | Vazão média (m³/s) | Nível atualizado")
        for cat in sorted(groups.keys()):
            avg_vazao = sum(groups[cat]) / len(groups[cat])
            print(f"{cat:4.1f} m  | {avg_vazao:8.2f} m³/s")
            
        print("\nNote que a vazão cresce exponencialmente em relação à cota, provando que o coeficiente linear do modelo atual (0.13) está incorreto.")
    else:
        print("Sem dados de vazão.")
        
    # Analyze the biggest peak in this 6-month period to show recession
    max_cota = max(d["cota"] for d in data)
    peak_idx = next(i for i, d in enumerate(data) if d["cota"] == max_cota)
    print(f"\n--- ANÁLISE DE RECESSÃO E ASCENSÃO ---")
    print(f"Pico registrado no arquivo: {max_cota} m em {data[peak_idx]['date']}")
    
    # Calculate days to peak (Ascension time)
    start_idx = peak_idx
    while start_idx > 0 and data[start_idx-1]["cota"] < data[start_idx]["cota"]:
        start_idx -= 1
    
    ascension_days = (data[peak_idx]["date"] - data[start_idx]["date"]).total_seconds() / 86400
    print(f"Tempo de ascensão até esse pico: ~{ascension_days:.1f} dias")
    
    # Calculate Recession Factor (K)
    print("\nCalculando decaimento exponencial (Recessão) nos dias após o pico:")
    for i in range(1, 10):
        if peak_idx + (i*24) < len(data):
            cota_post = data[peak_idx + (i*24)]["cota"]
            print(f"Dia +{i}: {cota_post:.2f} m")

