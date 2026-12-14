"""Equipes próprias da F3, F2 e F1 da carreira (a F4 usa as 11 equipes originais do jogo).
Gera os logos (public/teams/<id>.svg) e src/career/catTeams.gen.ts. Nomes fictícios.
Cada equipe ocupa a vaga (slot) de uma equipe original: mesmo carro 3D, pintura e logo próprios.
python3 tools/brands/categorias.py
"""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SLOTS = ['fc', 'kestrel', 'vantor', 'ignis', 'aurum', 'nordlys', 'halcyon', 'solaris', 'atlas', 'cinder', 'korven']
# (nome, subtítulo, cor do carro, acento, forma do emblema)
DATA = {
  'F3': [
    ('ÓRBITA', 'JUNIOR TEAM', '#13235b', '#36d1ff', 'circle'),
    ('VULCANO', 'CORSE', '#b3121b', '#1a1a1a', 'shield'),
    ('MARÉ', 'RACING', '#0e8c8c', '#f2f7f7', 'wave'),
    ('TITÂNIO', 'MOTORSPORT', '#6b7280', '#ff7a1a', 'hex'),
    ('ONÇA', 'RACING', '#f2b705', '#151515', 'diamond'),
    ('BOREAL', 'GP', '#1f7a4a', '#e8fff2', 'chevron'),
    ('CÉU AZUL', 'RACING', '#47a8f5', '#ffffff', 'circle'),
    ('BRASA', 'MOTORSPORT', '#ff5a1f', '#2a1208', 'shield'),
    ('GRANITO', 'WORKS', '#33373d', '#b8f23a', 'hex'),
    ('ARARA', 'RACING', '#d7263d', '#1b4fd6', 'wing'),
    ('NÉVOA', 'GP', '#6b3fa0', '#d9d9e3', 'diamond'),
  ],
  'F2': [
    ('ZÊNITE', 'GRAND PRIX', '#14110a', '#e6b422', 'chevron'),
    ('ALTAIR', 'MOTORSPORT', '#f3f5f8', '#1747c9', 'star'),
    ('SIROCO', 'RACING', '#d9b77e', '#b3261e', 'wave'),
    ('PRISMA', 'GP', '#c2187a', '#ffffff', 'diamond'),
    ('ÔNIX', 'RACING', '#0d0d0f', '#c9ced6', 'hex'),
    ('CONDOR', 'CORSE', '#5a3a22', '#e3b04b', 'wing'),
    ('VÉRTICE', 'RACING', '#0f6e6e', '#0b0b0b', 'chevron'),
    ('MISTRAL', 'GP', '#7cc4f2', '#0b2a6f', 'circle'),
    ('CARBONO', 'WORKS', '#2b2d31', '#e11d2e', 'shield'),
    ('ANDORINHA', 'RACING', '#0b2a6f', '#f4f4f2', 'wing'),
    ('ÉBANO', 'MOTORSPORT', '#18201a', '#2fd17a', 'star'),
  ],
  'F1': [
    ('SOBERANA', 'GRAND PRIX', '#0a1f5c', '#f2c14e', 'shield'),
    ('IMPÉRIO', 'MOTORSPORT', '#9e0d16', '#f2c14e', 'star'),
    ('HORIZONTE', 'RACING', '#1d5cff', '#ffffff', 'wave'),
    ('ESCARLATE', 'SCUDERIA', '#e0102b', '#fff4e6', 'shield'),
    ('OBSIDIANA', 'GP', '#0b0c10', '#1fd1c1', 'diamond'),
    ('TUNDRA', 'RACING', '#dff3ff', '#127a52', 'hex'),
    ('ÉOLO', 'GRAND PRIX', '#5fc3e4', '#0d2340', 'wing'),
    ('CENTAURO', 'MOTORSPORT', '#ff7b00', '#111111', 'chevron'),
    ('MONÓLITO', 'WORKS', '#a7adb5', '#14306b', 'hex'),
    ('VÓRTEX', 'RACING', '#f5d000', '#0d0d0d', 'circle'),
    ('NEBULOSA', 'GP', '#5b2bc2', '#ff6fb5', 'star'),
  ],
}

def slug(n):
    import unicodedata
    return ''.join(c for c in unicodedata.normalize('NFD', n.lower()) if c.isalnum())

def emblem(shape, c, a):
    if shape == 'circle': return f'<circle cx="60" cy="60" r="52" fill="{c}" stroke="{a}" stroke-width="8"/><circle cx="60" cy="60" r="30" fill="none" stroke="{a}" stroke-width="5"/><path d="M18 74 L102 46" stroke="{a}" stroke-width="7"/>'
    if shape == 'shield': return f'<path d="M60 6 L108 22 V58 C108 88 86 106 60 116 C34 106 12 88 12 58 V22 Z" fill="{c}" stroke="{a}" stroke-width="7"/><path d="M60 26 L60 98 M34 50 H86" stroke="{a}" stroke-width="7"/>'
    if shape == 'hex': return f'<path d="M60 6 L106 32 V88 L60 114 L14 88 V32 Z" fill="{c}" stroke="{a}" stroke-width="7"/><path d="M38 72 L60 38 L82 72 Z" fill="{a}"/>'
    if shape == 'diamond': return f'<path d="M60 4 L114 60 L60 116 L6 60 Z" fill="{c}" stroke="{a}" stroke-width="7"/><path d="M60 30 L88 60 L60 90 L32 60 Z" fill="{a}"/>'
    if shape == 'chevron': return f'<rect x="8" y="8" width="104" height="104" rx="18" fill="{c}" stroke="{a}" stroke-width="7"/><path d="M24 46 L60 76 L96 46 M24 70 L60 100 L96 70" fill="none" stroke="{a}" stroke-width="9" stroke-linejoin="round"/>'
    if shape == 'wave': return f'<circle cx="60" cy="60" r="54" fill="{c}" stroke="{a}" stroke-width="6"/><path d="M14 64 C30 44 46 44 60 64 S90 84 106 64 M14 84 C30 64 46 64 60 84 S90 104 106 84" fill="none" stroke="{a}" stroke-width="7"/>'
    if shape == 'wing': return f'<rect x="6" y="14" width="108" height="92" rx="46" fill="{c}" stroke="{a}" stroke-width="7"/><path d="M18 70 C40 40 70 34 104 36 C80 48 66 58 58 78 C48 70 34 68 18 70 Z" fill="{a}"/>'
    if shape == 'star': return f'<circle cx="60" cy="60" r="54" fill="{c}" stroke="{a}" stroke-width="6"/><path d="M60 18 L71 47 L102 48 L78 67 L86 97 L60 80 L34 97 L42 67 L18 48 L49 47 Z" fill="{a}"/>'

def svg(name, tag, c, a, shape):
    # emblema + nome (letra grossa) + subtítulo; fundo transparente, texto claro (as telas são escuras)
    w = 120 + 26 + max(len(name) * 30, len(tag) * 13) + 10
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} 120" width="{w}" height="120">'
            f'{emblem(shape, c, a)}'
            f'<text x="146" y="70" font-family="Archivo, Arial Black, sans-serif" font-weight="900" font-style="italic" font-size="50" fill="#ffffff" stroke="{c}" stroke-width="2" paint-order="stroke">{name}</text>'
            f'<text x="148" y="100" font-family="Archivo, Arial, sans-serif" font-weight="700" font-size="20" letter-spacing="4" fill="{a if a.lower() not in ("#1a1a1a","#151515","#111111","#0d0d0d","#0b0b0b","#2a1208","#0d2340") else "#cfd5dc"}">{tag}</text>'
            f'</svg>')

out = {}
for cat, teams in DATA.items():
    out[cat] = []
    for slot, (name, tag, c, a, shape) in zip(SLOTS, teams):
        tid = f'{cat.lower()}-{slug(name)}'
        with open(os.path.join(ROOT, 'public/teams', f'{tid}.svg'), 'w') as f: f.write(svg(name, tag, c, a, shape))
        out[cat].append({'slot': slot, 'key': tid, 'name': name, 'tag': tag, 'color': c, 'accent': a})
ts = '// gerado por tools/brands/categorias.py — não editar à mão\n' \
     'export const CAT_TEAM_DATA = ' + json.dumps(out, ensure_ascii=False, indent=1) + ' as const;\n'
with open(os.path.join(ROOT, 'src/career/catTeams.gen.ts'), 'w') as f: f.write(ts)
print('ok', sum(len(v) for v in out.values()))
