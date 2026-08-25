import re
from datetime import datetime

file_path = "/Users/ramirobs/Documents/antigravity/Hidro/rio_negro_historico.xls"

with open(file_path, 'r', encoding='iso-8859-1') as f:
    content = f.read()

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
            if cota > 30: cota = cota / 100.0
            data.append({"date": dt, "cota": cota, "vazao": vazao})
    except Exception as e:
        pass

# Group by meter (e.g. 2m, 3m, 4m)
groups = {}
for d in data:
    if d['vazao'] is not None and d['vazao'] > 0:
        cat = round(d['cota'], 1)
        if cat not in groups: groups[cat] = []
        groups[cat].append(d['vazao'])

print("Cota (m) | Vazão média (m³/s)")
for cat in sorted(groups.keys()):
    avg_vazao = sum(groups[cat]) / len(groups[cat])
    print(f"{cat:4.1f} m  | {avg_vazao:8.2f} m³/s")

