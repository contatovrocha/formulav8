"""
Carros das equipes rivais — um desenho próprio por equipe, gerado por código (bpy).

  blender -b -P tools/blender/teamcar.py -- public/models/teams [equipe ...]
  (ou: python teamcar.py -- <saida> com o módulo bpy instalado)

Base comum a todos (regulamento): monocoque e abertura do cockpit, Halo, assoalho, suspensão,
entre-eixos 3.400 mm, bitolas e envergaduras das asas iguais às do EVO-26 (tools/blender/evo26.py).
As rodas e cantos vêm do evo26.glb (o jogo reaproveita), então cada arquivo só tem carroceria e flaps.

O que muda por equipe (STYLES): bico (comprimento, altura, largura e seção), asa dianteira
(nº de elementos, ponteiras, endplates), sidepods (5 conceitos: downwash, rampa, estreito,
banheira com calha e cintura alta) com boca do radiador própria, airbox (redondo, triangular,
largo, alto, com orelhas), tampa do motor e barbatana, asa traseira (pontas caídas, retas ou
colher), pilone (pescoço de cisne, central ou duplo), beam wing e posição dos retrovisores (no sidepod
ou no Halo; o jogo monta o espelho que reflete no ponto gravado nos extras).
Os desenhos são originais: proporções genéricas de um F1 2026, sem copiar carro de equipe real.

Nós exportados (contrato do jogo, docs/ARQUITETURA.md):
  Body (filho Halo, que o jogo troca pelo dele no modelo completo), FrontFlap, RearFlap.
  Body leva extras com pontos de adesivo e número medidos na própria carroceria.
Saída: <id>.glb (completo, perto da câmera) e <id>-lod.glb (simplificado, longe), com Draco.
"""
import bpy, math, sys, os, json
from mathutils import Vector, Matrix

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import carkit as K
from carkit import G, S, loft, wing, plate, tube, lathe, boolean, box_cutter, naca, mirrored, add_mod, apply_all, FRONT_Z, REAR_Z, TRACK_F, TRACK_R, R, W_F, W_R

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else '/tmp/teams'
ONLY = args[1:]
os.makedirs(OUT, exist_ok=True)

# ------------------------------------------------------------------ conceitos de sidepod
# (z, meia-largura, base, topo, centro x, expoente topo, expoente base): expoente de base baixo = undercut fundo
PODS = {
    # clássico: boca larga e baixa, topo descendo suave até o câmbio
    'downwash': dict(sec=[(0.66, .14, .40, .62, .5, 5, 2.2), (0.52, .23, .33, .64, .5, 5, 1.7), (0.1, .25, .28, .62, .49, 5, 1.5),
                          (-0.4, .22, .24, .52, .42, 4.5, 1.6), (-0.85, .14, .21, .4, .31, 4, 3), (-0.99, .08, .21, .34, .26, 2.4, 3)],
                     inlet=(0.55, 0.555, 0.22, 0.09), decal_y=0.46, fill=0.27),
    # rampa: boca alta e fina, topo despenca logo atrás da boca (downwash agressivo)
    'ramp': dict(sec=[(0.62, .15, .46, .66, .5, 5, 1.6), (0.48, .24, .40, .68, .5, 5, 1.3), (0.2, .24, .3, .62, .48, 4.5, 1.2),
                      (-0.2, .2, .23, .44, .4, 4, 1.3), (-0.65, .13, .2, .31, .3, 3.5, 2.5), (-0.95, .07, .2, .27, .25, 2.4, 3)],
                 inlet=(0.55, 0.61, 0.22, 0.06), decal_y=0.46, fill=0.24),
    # estreito ("zeropod"): pontão fino e curto, boca vertical, assoalho bem à mostra
    'slim': dict(sec=[(0.58, .07, .36, .6, .38, 4, 2), (0.46, .12, .3, .62, .39, 4, 1.6), (0.1, .13, .26, .58, .38, 4, 1.3),
                      (-0.35, .11, .22, .45, .33, 4, 1.4), (-0.75, .08, .2, .34, .27, 3.5, 2.5), (-0.95, .05, .2, .3, .24, 2.4, 3)],
                 inlet=(0.39, 0.48, 0.07, 0.22), decal_y=0.44, fill=0.0),
    # banheira: largo e de topo chato até bem atrás, com calha funda por dentro
    'bathtub': dict(sec=[(0.68, .17, .38, .63, .53, 6, 2), (0.54, .27, .31, .65, .53, 6, 1.8), (0.1, .28, .27, .645, .52, 6, 1.6),
                         (-0.55, .25, .24, .6, .46, 5, 1.7), (-0.88, .15, .21, .44, .33, 4, 3), (-0.99, .08, .21, .35, .27, 2.4, 3)],
                    inlet=(0.6, 0.53, 0.18, 0.14), decal_y=0.45, gutter=True, fill=0.3),
    # cintura alta: caixa alta e reta até o motor, queda curta no fim, boca quadrada
    'high': dict(sec=[(0.62, .13, .38, .64, .49, 6, 2), (0.48, .22, .31, .69, .49, 6, 1.5), (0.0, .23, .27, .69, .48, 6, 1.4),
                      (-0.55, .2, .24, .64, .42, 5, 1.5), (-0.85, .13, .21, .44, .31, 4, 2.5), (-0.99, .07, .21, .33, .26, 2.4, 3)],
                 inlet=(0.53, 0.53, 0.16, 0.17), decal_y=0.47, fill=0.27),
}

# ------------------------------------------------------------------ desenho de cada equipe
STYLES = {
    # V8 — o carro mais rápido: bico longo e baixo, rampa agressiva, airbox triangular, asa de pouco arrasto
    'kestrel': dict(nose=dict(tip=2.95, w=0.058, yb=0.09, yt=0.15, n=3.2), fw=dict(el=4, ep='curl', rise=0.12), pod='ramp', louvres=7,
                    airbox='tri', ears=False, fin='low', cover=(0.8, -0.04), rw=dict(tip='drop', main=0.31, flap=0.2, aoa=0.12), mount='center', beam=1,
                    mirror='halo', accent=('nose', 'rw_ep', 'inlet')),
    # Falume — bico alto e largo, sidepod estreito de boca alta, barbatana grande e asa colher
    'vantor': dict(nose=dict(tip=2.84, w=0.12, yb=0.17, yt=0.27, n=2.6), fw=dict(el=4, ep='flat', rise=0.1), pod='slim', louvres=0,
                   airbox='tall', ears=False, fin='tall', cover=(0.9, 0.0), rw=dict(tip='spoon', main=0.34, flap=0.21, aoa=0.16), mount='swan', beam=2,
                   mirror='pod', accent=('nose', 'airbox', 'fw_ep')),
    # Ignis — cintura alta, boca quadrada, airbox largo, sem barbatana, asa de pontas retas em pilone duplo
    'ignis': dict(nose=dict(tip=2.92, w=0.085, yb=0.11, yt=0.2, n=2.3), fw=dict(el=4, ep='tall', rise=0.08), pod='high', louvres=5,
                  airbox='wide', ears=False, fin='none', cover=(1.0, 0.02), rw=dict(tip='square', main=0.33, flap=0.22, aoa=0.18), mount='twin', beam=2,
                  mirror='halo', accent=('airbox', 'rw_ep')),
    # E-Commerce Million — bico curto (termina no 2º elemento), sidepod banheira com calha, orelhas no airbox, barbatana inteira
    'aurum': dict(nose=dict(tip=2.7, w=0.1, yb=0.12, yt=0.24, n=3.5), fw=dict(el=4, ep='flat', rise=0.11), pod='bathtub', louvres=6,
                  airbox='round', ears=True, fin='full', cover=(1.05, 0.02), rw=dict(tip='drop', main=0.33, flap=0.21, aoa=0.16), mount='swan', beam=2,
                  mirror='pod', accent=('nose', 'fin', 'inlet')),
    # Nordlys — downwash largo, asa dianteira de 3 elementos, airbox triangular, asa colher em pilone central
    'nordlys': dict(nose=dict(tip=2.86, w=0.075, yb=0.1, yt=0.18, n=2.8), fw=dict(el=3, ep='curl', rise=0.13), pod='downwash', louvres=8,
                    airbox='tri', ears=False, fin='tall', cover=(0.95, 0.0), rw=dict(tip='spoon', main=0.32, flap=0.2, aoa=0.14), mount='center', beam=1,
                    mirror='halo', accent=('fw_ep', 'airbox', 'rw_ep')),
    # Hall School — bico longo e alto, sidepod estreito, endplates altos com sapata, asa reta
    'halcyon': dict(nose=dict(tip=2.94, w=0.08, yb=0.16, yt=0.24, n=2.6), fw=dict(el=4, ep='tall', rise=0.09), pod='slim', louvres=4,
                    airbox='round', ears=False, fin='low', cover=(0.9, -0.01), rw=dict(tip='square', main=0.32, flap=0.21, aoa=0.15), mount='swan', beam=2,
                    mirror='pod', accent=('nose', 'rw_ep')),
    # Solaris — bico curto, rampa, airbox largo, barbatana inteira, pilone duplo
    'solaris': dict(nose=dict(tip=2.72, w=0.095, yb=0.11, yt=0.22, n=3.0), fw=dict(el=3, ep='flat', rise=0.12), pod='ramp', louvres=4,
                    airbox='wide', ears=False, fin='full', cover=(1.0, 0.01), rw=dict(tip='drop', main=0.34, flap=0.22, aoa=0.18), mount='twin', beam=1,
                    mirror='pod', accent=('nose', 'fin', 'fw_ep')),
    # Atlas — cintura alta, airbox alto com orelhas, sem barbatana, asa colher
    'atlas': dict(nose=dict(tip=2.88, w=0.09, yb=0.13, yt=0.22, n=2.4), fw=dict(el=4, ep='curl', rise=0.1), pod='high', louvres=6,
                  airbox='tall', ears=True, fin='none', cover=(1.1, 0.05), rw=dict(tip='spoon', main=0.35, flap=0.22, aoa=0.2), mount='swan', beam=2,
                  mirror='pod', accent=('airbox', 'inlet')),
    # Clube do Røi — bico longo e quadrado, banheira, airbox triangular, asa reta em pilone central
    'cinder': dict(nose=dict(tip=2.93, w=0.12, yb=0.1, yt=0.21, n=4.5), fw=dict(el=4, ep='curl', rise=0.1), pod='bathtub', louvres=3,
                   airbox='tri', ears=False, fin='tall', cover=(1.15, 0.06), rw=dict(tip='square', main=0.36, flap=0.23, aoa=0.22), mount='center', beam=2,
                   mirror='halo', accent=('nose', 'fin', 'rw_ep')),
    # Korven — bico curto e redondo, downwash, airbox largo, asa de muita carga em pilone duplo
    'korven': dict(nose=dict(tip=2.74, w=0.088, yb=0.12, yt=0.21, n=2.2), fw=dict(el=3, ep='tall', rise=0.14), pod='downwash', louvres=2,
                   airbox='wide', ears=False, fin='low', cover=(1.12, 0.05), rw=dict(tip='drop', main=0.37, flap=0.24, aoa=0.24), mount='twin', beam=2,
                   mirror='halo', accent=('airbox', 'fw_ep', 'inlet')),
}

# seção do bico/monocoque do EVO-26 (z, w, yb, yt, n, nb), para interpolar
NOSE_REF = [(2.94, 0.07, 0.1, 0.17, 3, 4), (2.88, 0.085, 0.1, 0.19, 3, 4), (2.7, 0.098, 0.11, 0.235, 3, 4), (2.45, 0.108, 0.13, 0.295, 3, 3.5),
            (2.15, 0.118, 0.15, 0.37, 2.8, 3), (1.85, 0.126, 0.17, 0.435, 2.4, 3), (1.609, 0.13, 0.19, 0.48, 2.4, 3)]


def lerp(a, b, t):
    return a + (b - a) * t


def ref_at(z):
    for a, b in zip(NOSE_REF, NOSE_REF[1:]):
        if b[0] <= z <= a[0]:
            t = (a[0] - z) / (a[0] - b[0])
            return tuple(lerp(x, y, t) for x, y in zip(a, b))
    return NOSE_REF[0] if z > NOSE_REF[0][0] else NOSE_REF[-1]


def interp_sec(secs, z, i):
    """valor i (1=w, 2=yb, 3=yt, 4=cx) das seções do sidepod em z"""
    for a, b in zip(secs, secs[1:]):
        if b[0] <= z <= a[0]:
            t = (a[0] - z) / (a[0] - b[0])
            return lerp(a[i], b[i], t)
    return secs[0][i] if z > secs[0][0] else secs[-1][i]


def join(objs, name):
    for o in objs:
        apply_all(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    return o


def build(tid, st):
    K.reset()
    parts = []
    acc = set(st['accent'])
    ns = st['nose']

    # ---------------------------------------------------------------- bico: interpola da ponta da equipe até o monocoque comum
    tip_z = ns['tip']
    r0 = ref_at(tip_z)
    d_w, d_yb, d_yt = ns['w'] - r0[1], ns['yb'] - r0[2], ns['yt'] - r0[3]
    zs = [tip_z - (tip_z - 1.609) * (k / 9) ** 1.25 for k in range(10)]
    nose_secs = []
    for k, z in enumerate(zs):
        rz = ref_at(z)
        t = (1 - (tip_z - z) / (tip_z - 1.609)) ** 1.6  # 1 na ponta, 0 no monocoque
        n = lerp(rz[4], ns['n'], t)
        nose_secs.append(S(z, rz[1] + d_w * t, rz[2] + d_yb * t, rz[3] + d_yt * t, n=n, nb=max(n, rz[5] * (1 - t) + ns['n'] * t)))
    # pontinha arredondada à frente da ponta
    tip_cap = S(tip_z + 0.03, ns['w'] * 0.6, ns['yb'] + 0.01, ns['yt'] - 0.012, n=ns['n'], nb=ns['n'])
    split = 3  # as 3 primeiras seções (~25 cm) formam a ponta (cor de destaque)
    parts.append(loft('nose_tip', [tip_cap] + nose_secs[:split + 1], 'accent' if 'nose' in acc else 'paint', seg=28))
    mid = [S(1.3, 0.24, 0.15, 0.56, n=2.6), S(0.9, 0.31, 0.1, 0.62, n=3), S(0.5, 0.35, 0.09, 0.655, n=3.2), S(0.1, 0.35, 0.09, 0.66, n=3.2),
           S(-0.3, 0.34, 0.09, 0.69, n=3), S(-0.571, 0.3, 0.1, 0.69)]
    cw, ch = st['cover']  # tampa do motor: escala de largura e altura extra
    rear = [S(-1.0, 0.23 * cw, 0.12, 0.62 + ch), S(-1.5, 0.16 * cw, 0.16, 0.55 + ch * 0.7), S(-1.95, 0.11 * cw, 0.2, 0.48 + ch * 0.3),
            S(-2.3, 0.07, 0.26, 0.42), S(-2.45, 0.025, 0.31, 0.36)]
    tub = loft('tub', nose_secs[split:] + mid + rear, 'paint', seg=32)
    cut = loft('cockpit_cut', [S(0.56, 0.05, 0.5, 0.9), S(0.48, 0.2, 0.5, 0.95, n=4), S(0.1, 0.232, 0.5, 0.95, n=4), S(-0.06, 0.2, 0.5, 0.95, n=4), S(-0.12, 0.06, 0.5, 0.95)], 'dark', seg=24, subsurf=1)
    boolean(tub, cut)
    parts.append(tub)
    parts.append(loft('cockpit_inner', [S(0.5, 0.1, 0.25, 0.4), S(0.3, 0.21, 0.2, 0.55, n=4), S(-0.05, 0.2, 0.2, 0.6, n=4), S(-0.1, 0.1, 0.3, 0.6)], 'dark', seg=20))
    for sx in (1, -1):
        parts.append(loft(f'headrest_{sx}', [S(0.12, 0.02, 0.6, 0.69, cx=sx * 0.2), S(0.0, 0.055, 0.6, 0.72, cx=sx * 0.205), S(-0.1, 0.05, 0.62, 0.71, cx=sx * 0.2), S(-0.15, 0.015, 0.64, 0.69, cx=sx * 0.2)], 'carbon', seg=16))

    # ---------------------------------------------------------------- airbox (frente sempre atrás do Halo: z <= 0,08)
    ab = st['airbox']
    shape = {'round': (0.098, 0.124, 0.975, 2.4, 2.6), 'tri': (0.1, 0.122, 1.0, 1.35, 1.5), 'wide': (0.13, 0.15, 0.95, 3.2, 3.2), 'tall': (0.082, 0.1, 1.01, 2.2, 2.2)}[ab]
    w0, w1, top, n_ab, n_m = shape
    airbox = loft('airbox', [S(0.06, w0, 0.62, top - 0.025, n=n_ab), S(-0.12, w1, 0.6, top, n=n_ab), S(-0.55, w1 * 0.89, 0.6, top - 0.065, n=n_ab),
                             S(-1.05, w1 * 0.5, 0.56, 0.76 + ch, n=max(2.2, n_ab)), S(-1.5, 0.02, 0.5, 0.6 + ch * 0.6)], 'paint', seg=28)
    mw, mb, mt = w0 * 0.76, 0.675, top - 0.05
    boolean(airbox, loft('airbox_mouth', [S(0.2, mw, mb, mt, n=n_m), S(0.0, mw, mb, mt, n=n_m), S(-0.08, mw * 0.8, mb + 0.025, mt - 0.025, n=n_m)], 'dark', seg=20, subsurf=1))
    parts.append(airbox)
    lip = loft('airbox_lip', [S(0.075, w0 + 0.004, 0.628, top - 0.017, n=n_ab * 0.95), S(0.04, w0 + 0.014, 0.615, top - 0.01, n=n_ab * 0.95), S(0.0, w0 + 0.02, 0.61, top - 0.005, n=n_ab * 0.95)],
               'accent' if 'airbox' in acc else 'paint', seg=28, subsurf=1)
    boolean(lip, loft('lip_cut', [S(0.2, mw + 0.005, mb - 0.005, mt + 0.005, n=n_m), S(-0.1, mw + 0.005, mb - 0.005, mt + 0.005, n=n_m)], 'dark', seg=20, subsurf=1))
    parts.append(lip)
    parts.append(loft('tcam', [S(-0.02, 0.06, top + 0.01, top + 0.02, n=4), S(-0.06, 0.1, top + 0.005, top + 0.033, n=4), S(-0.1, 0.06, top + 0.01, top + 0.02, n=4)], 'accent', seg=16, subsurf=1))
    if st['ears']:  # tomadas laterais atrás do encosto de cabeça
        for sx in (1, -1):
            ear = loft(f'ear_{sx}', [S(-0.17, 0.04, 0.64, 0.77, cx=sx * 0.17, n=3), S(-0.24, 0.05, 0.63, 0.78, cx=sx * 0.17, n=3), S(-0.45, 0.04, 0.62, 0.72, cx=sx * 0.15, n=3), S(-0.62, 0.01, 0.62, 0.66, cx=sx * 0.12)], 'paint', seg=20)
            boolean(ear, box_cutter(f'ear_mouth_{sx}', sx * 0.17, 0.705, -0.12, 0.06, 0.1, 0.16, bevel=0.01))
            parts.append(ear)

    # ---------------------------------------------------------------- barbatana
    fin = st['fin']
    if fin != 'none':
        h0, ln = {'low': (0.12, 1.0), 'tall': (0.24, 1.25), 'full': (0.3, 1.45)}[fin]
        parts.append(plate('shark_fin', lambda u, v: (0, 0.62 + ch + v * (h0 - u * h0 * (0.85 if fin != 'full' else 0.4)) + 0.02, -0.7 - u * ln), 0.01, 20, 6, 'accent' if 'fin' in acc else 'paint'))

    # ---------------------------------------------------------------- sidepods
    pod = PODS[st['pod']]
    secs = pod['sec']
    zf = secs[0][0]
    ix, iy, iw, ih = pod['inlet']
    for sx in (1, -1):
        sp = loft(f'sidepod_{sx}', [S(z, w, yb, yt, cx=sx * cx, n=n, nb=nb) for (z, w, yb, yt, cx, n, nb) in secs], 'paint', seg=32)
        boolean(sp, box_cutter(f'inlet_cut_{sx}', sx * ix, iy, zf + 0.02, iw, ih, 0.3, bevel=min(0.03, ih * 0.3)))
        if pod.get('gutter'):  # calha no topo, por dentro (conceito "banheira")
            boolean(sp, box_cutter(f'gutter_{sx}', sx * 0.37, 0.64, -0.1, 0.11, 0.08, 0.95, bevel=0.025))
        nl = st['louvres']
        for k in range(nl):
            z = 0.05 - k * (0.5 / max(nl, 1)) - 0.06
            yt = interp_sec(secs, z, 3)
            cx = interp_sec(secs, z, 4) + 0.03
            boolean(sp, box_cutter(f'louvre_{sx}_{k}', sx * cx, yt, z, 0.15, 0.05, 0.02, bevel=0.004))
        parts.append(sp)
        if pod['fill']:  # carenagem baixa ligando o sidepod ao assoalho (sem vão por baixo, como num carro real)
            fx = pod['fill']
            parts.append(loft(f'pod_fill_{sx}', [S(zf - 0.1, 0.05, 0.07, interp_sec(secs, zf - 0.1, 2) + 0.04, cx=sx * fx, n=3, nb=3),
                                                 S(0.1, 0.09, 0.07, interp_sec(secs, 0.1, 2) + 0.05, cx=sx * (fx + 0.02), n=3, nb=3),
                                                 S(-0.6, 0.08, 0.07, interp_sec(secs, -0.6, 2) + 0.04, cx=sx * (fx - 0.02), n=3, nb=3),
                                                 S(-1.0, 0.03, 0.08, 0.2, cx=sx * (fx - 0.06), n=3, nb=3)], 'paint', seg=20, subsurf=1))
        parts.append(plate(f'radiator_{sx}', lambda u, v, sx=sx: (sx * (ix - iw / 2 + iw * u), iy - ih / 2 + ih * v, zf - 0.12), 0.01, 6, 3, 'dark', 0))
        if 'inlet' in acc:  # moldura de cor na boca do radiador
            parts.append(plate(f'inlet_lip_{sx}', lambda u, v, sx=sx: (sx * (ix - iw / 2 - 0.004 + (iw + 0.008) * u), iy + ih / 2 + 0.004 + 0.012 * v, zf - 0.04 - 0.08 * v), 0.006, 8, 2, 'accent', 0))
        for k, x0 in enumerate((0.6, 0.69, 0.78)):
            parts.append(plate(f'barge_{sx}_{k}', lambda u, v, sx=sx, x0=x0, k=k: (sx * (x0 + 0.05 * u * u + 0.015 * k * u), 0.07 + v * (0.2 - 0.05 * k) * math.sin(math.pi * (0.15 + 0.85 * u)), 1.18 - u * 0.55), 0.008, 14, 6))
        parts.append(loft(f'nosecam_{sx}', [S(2.36, 0.005, 0.24, 0.25, cx=sx * 0.12), S(2.32, 0.018, 0.23, 0.265, cx=sx * 0.125), S(2.22, 0.016, 0.235, 0.26, cx=sx * 0.12), S(2.18, 0.004, 0.245, 0.25, cx=sx * 0.115)], 'carbon', seg=16))

    # ---------------------------------------------------------------- assoalho (comum)
    def floor_hw(z):
        if z > 0.6:
            return 0.35 + 0.475 * min(1, (1.3 - z) / 0.7) ** 0.6
        if z > -1.4:
            return 0.825
        return 0.825 - 0.27 * ((-1.4 - z) / 0.95)
    parts.append(plate('floor', lambda u, v: ((v * 2 - 1) * floor_hw(1.3 - u * 3.65), 0.06 + 0.035 * abs(v * 2 - 1) ** 10, 1.3 - u * 3.65), 0.02, 40, 14, 'carbon', 1))
    for sx in (1, -1):
        parts.append(plate(f'floor_edge_{sx}', lambda u, v, sx=sx: (sx * (floor_hw(0.9 - u * 2.2) + 0.01), 0.07 + v * 0.06 + 0.004 * math.sin(u * 14), 0.9 - u * 2.2), 0.008, 30, 3))
        for k, x0 in enumerate((0.18, 0.3, 0.42, 0.54)):
            parts.append(plate(f'fence_{sx}_{k}', lambda u, v, sx=sx, x0=x0: (sx * (x0 + 0.12 * u), 0.02 + 0.04 * v, 1.25 - u * 0.6), 0.008, 10, 2, 'carbon', 0))
    parts.append(plate('plank', lambda u, v: ((v * 2 - 1) * 0.15, 0.045, 1.2 - u * 2.6), 0.012, 20, 4, 'dark', 0))
    parts.append(plate('diffuser', lambda u, v: ((v * 2 - 1) * 0.55, 0.075 + 0.3 * u * u, -1.45 - u * 0.95), 0.012, 20, 10, 'carbon', 1))
    for fx in (-0.5, -0.25, 0.0, 0.25, 0.5):
        parts.append(plate(f'strake_{fx}', lambda u, v, fx=fx: (fx, 0.075 + 0.3 * u * u - 0.02 + v * (0.04 + 0.1 * u), -1.45 - u * 0.95), 0.008, 16, 3, 'carbon', 0))
    parts.append(plate('ttray', lambda u, v: ((v * 2 - 1) * (0.2 - 0.06 * u), 0.05, 1.65 - u * 0.45), 0.014, 10, 6))

    # ---------------------------------------------------------------- asa dianteira
    fw = st['fw']
    fw_span = 2.009 / 2
    rise = fw['rise']
    short = tip_z < 2.8  # bico curto: o plano principal passa inteiro por baixo
    chords = [(0.3, 0.05), (0.2, 0.3), (0.15, 0.55), (0.12, 0.8)] if fw['el'] == 4 else [(0.32, 0.06), (0.24, 0.36), (0.17, 0.68)]
    els = [(chords[0][0], 2.93, 0.075, chords[0][1])]
    for c, a in chords[1:]:
        pc, pz, py, pa = els[-1]
        els.append((c, pz - pc * math.cos(pa) + 0.045, py + pc * math.sin(pa) + 0.012, a))
    front_flaps = []
    nflap = 2 if fw['el'] == 4 else 1
    for k, (c, z0, y0, a0) in enumerate(els):
        def stn(x, s, k=k, c=c, z0=z0, y0=y0, a0=a0):
            tip = max(0, min(1, (s - 0.62) / 0.38)) ** 2 * (3 - 2 * max(0, min(1, (s - 0.62) / 0.38)))
            full_center = k == 0 or (short and k == 1)
            mid = 1 if full_center else max(0, min(1, (s - 0.08) / 0.22))
            return (x, z0 - 0.08 * tip * k + 0.03 * (1 - mid), y0 + rise * tip * (k + 1) / 2, c * (0.35 + 0.65 * mid if not full_center else 1) * (1 - 0.25 * tip), a0 + 0.25 * tip)
        wobj = wing(f'fw_{k}', mirrored(fw_span - 0.015, 44, stn), naca(0.08, 0.4, 0.12 if k == 0 else 0.09, 18))
        (front_flaps if k >= len(els) - nflap else parts).append(wobj)
    for sx in (1, -1):
        ep_style = fw['ep']
        if ep_style == 'curl':
            fn = lambda u, v, sx=sx: (sx * (fw_span - 0.02) - sx * (0.02 * v + 0.07 * v ** 3), 0.04 + v * (0.22 - 0.09 * u), 2.94 - u * 0.6)
        elif ep_style == 'tall':
            fn = lambda u, v, sx=sx: (sx * (fw_span - 0.02) - sx * 0.01 * v, 0.03 + v * (0.31 - 0.13 * u * u), 2.95 - u * 0.66)
        else:
            fn = lambda u, v, sx=sx: (sx * (fw_span - 0.02) - sx * 0.02 * v, 0.04 + v * (0.24 - 0.1 * u), 2.94 - u * 0.62)
        ep = plate(f'fw_endplate_{sx}', fn, 0.012, 20, 8, 'carbon', 0)
        add_mod(ep, 'BEVEL', width=0.004, segments=2)
        parts.append(ep)
        if ep_style == 'tall':  # sapata (footplate) para fora
            parts.append(plate(f'fw_foot_{sx}', lambda u, v, sx=sx: (sx * (fw_span - 0.02 + 0.05 * v), 0.035, 2.9 - u * 0.5), 0.01, 10, 3, 'carbon', 0))
        if 'fw_ep' in acc:  # faixa de cor no topo da endplate
            top_fn = lambda u, v, fn=fn: fn(u, 0.86 + 0.14 * v)
            parts.append(plate(f'fw_ep_acc_{sx}', top_fn, 0.016, 20, 2, 'accent', 0))
        parts.append(plate(f'fw_pylon_{sx}', lambda u, v, sx=sx: (sx * 0.06, 0.1 + v * (0.1 + (ns['yb'] - 0.1)), (2.68 if not short else 2.62) - u * 0.25), 0.012, 8, 4))
        parts.append(tube(f'fw_adjuster_{sx}', [(sx * 0.3, 0.12, 2.62), (sx * 0.3, 0.27, 2.45)], 0.008, 'titanium'))

    # ---------------------------------------------------------------- asa traseira
    rw = st['rw']
    rw_span = 1.05 / 2
    tipk = rw['tip']

    def tipdrop(s):
        if tipk != 'drop':
            return 0.0
        t = max(0, min(1, (s - 0.78) / 0.22))
        return t * t * (3 - 2 * t)

    def spoon(s):  # colher: centro mais baixo e com mais corda
        return (1 - s * s) if tipk == 'spoon' else 0.0
    mc, fc, aoa = rw['main'], rw['flap'], rw['aoa']
    parts.append(wing('rw_main', mirrored(rw_span, 44, lambda x, s: (x, -2.2 + 0.02 * tipdrop(s), 0.83 - 0.16 * tipdrop(s) ** 1.5 - 0.035 * spoon(s), mc - 0.08 * tipdrop(s) + 0.04 * spoon(s), aoa + 0.5 * tipdrop(s))), naca(0.08, 0.4, 0.12, 18)))
    flap_le_z = -2.2 - mc * math.cos(aoa) + 0.06
    flap_y = 0.83 + mc * math.sin(aoa) + 0.012
    rear_flap = wing('rw_drs', mirrored(rw_span - 0.03, 44, lambda x, s: (x, flap_le_z, flap_y - 0.1 * tipdrop(s) ** 1.5 - 0.03 * spoon(s), fc - 0.05 * tipdrop(s) + 0.02 * spoon(s), 0.62 + aoa - 0.16 + 0.3 * tipdrop(s))), naca(0.06, 0.4, 0.09, 18))
    for sx in (1, -1):
        if tipk == 'square':
            fn = lambda u, v, sx=sx: (sx * rw_span, 0.41 + v * 0.6, -2.1 - u * 0.62)
        else:
            fn = lambda u, v, sx=sx: (sx * rw_span, 0.41 + v * 0.55 - 0.08 * u * v, -2.12 - u * 0.57)
        ep = plate(f'rw_endplate_{sx}', fn, 0.016, 18, 16, 'carbon', 0)
        apply_all(ep)
        for k in range(5 if tipk != 'square' else 3):
            boolean(ep, box_cutter(f'ep_slot_{sx}_{k}', sx * rw_span, 0.5 + k * 0.05, -2.2, 0.06, 0.012, 0.16, bevel=0.003))
        parts.append(ep)
        if 'rw_ep' in acc:
            parts.append(plate(f'rw_ep_acc_{sx}', lambda u, v, fn=fn, sx=sx: (lambda p: (p[0] + sx * 0.004, p[1], p[2]))(fn(u, 0.8 + 0.2 * v)), 0.012, 18, 3, 'accent', 0))
    for y, z, c in ((0.43, -2.32, 0.16), (0.5, -2.45, 0.12))[:st['beam']]:
        parts.append(wing(f'beam_{y}', mirrored(0.42, 26, lambda x, s, y=y, z=z, c=c: (x, z, y - 0.03 * s * s, c, 0.22)), naca(0.06, 0.4, 0.1, 14)))
    mount = st['mount']
    if mount == 'swan':
        parts.append(plate('swan_neck', lambda u, v: (0, 0.36 + u * 0.52 + 0.04 * math.sin(u * math.pi), -2.1 - u * 0.2 - v * (0.16 - 0.06 * u)), 0.018, 14, 6))
    elif mount == 'center':  # pilone central por baixo do plano principal
        parts.append(plate('rw_pylon', lambda u, v: (0, 0.34 + u * 0.47, -2.2 - v * 0.22 - 0.05 * u), 0.02, 10, 6))
    else:  # dois pilones
        for px in (0.11, -0.11):
            parts.append(plate(f'rw_pylon_{px}', lambda u, v, px=px: (px, 0.34 + u * 0.47, -2.2 - v * 0.2 - 0.04 * u), 0.016, 10, 6))
    parts.append(loft('drs_pod', [S(flap_le_z + 0.11, 0.005, flap_y + 0.01, flap_y + 0.02), S(flap_le_z + 0.07, 0.022, flap_y, flap_y + 0.05), S(flap_le_z - 0.03, 0.02, flap_y + 0.005, flap_y + 0.045), S(flap_le_z - 0.06, 0.004, flap_y + 0.02, flap_y + 0.03)], 'carbon', seg=12))
    parts.append(lathe('exhaust', [(0.06, -0.12), (0.062, 0.0), (0.06, 0.12), (0.052, 0.12)], 'titanium', 24))
    parts[-1].data.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))
    parts[-1].data.transform(Matrix.Translation(G(0, 0.36, -2.46)))
    for sx in (1, -1):
        parts.append(tube(f'wastegate_{sx}', [(sx * 0.08, 0.41, -2.37), (sx * 0.08, 0.41, -2.53)], 0.022, 'titanium'))
    parts.append(plate('rain_light', lambda u, v: ((u - 0.5) * 0.12, 0.26 + v * 0.05, -2.52), 0.02, 4, 2, 'rainlight', 0))

    # ---------------------------------------------------------------- suspensão (comum)
    for z, width, track in ((FRONT_Z, W_F, TRACK_F), (REAR_Z, W_R, TRACK_R)):
        inner = 0.125 if z > 0 else 0.13
        for sx in (1, -1):
            out_x = sx * (track - width / 2 - 0.07)
            low_o, up_o = (out_x, R - 0.13, z), (out_x, R + 0.14, z)
            for dz in (0.24, -0.2):
                parts.append(tube(f'arm_l_{z}_{sx}_{dz}', [(sx * inner, 0.2, z + dz), low_o], 0.016, 'carbon', flat=0.4, res=8))
                parts.append(tube(f'arm_u_{z}_{sx}_{dz}', [(sx * inner, 0.42, z + dz * 0.8), up_o], 0.016, 'carbon', flat=0.4, res=8))
            parts.append(tube(f'pushrod_{z}_{sx}', [(out_x - sx * 0.03, R - 0.11, z), (sx * inner, 0.52 if z > 0 else 0.46, z - 0.05)], 0.014, 'carbon', flat=0.5, res=8))
            if z > 0:
                parts.append(tube(f'track_rod_{sx}', [(sx * inner, 0.3, z + 0.1), (out_x, R - 0.02, z + 0.1)], 0.012, 'carbon', flat=0.5, res=8))
            if z < 0:
                for k in range(3):
                    parts.append(wing(f'rbd_{sx}_{k}', [(sx * 0.47, z + 0.32, 0.5 + k * 0.06, 0.16, 0.25 + k * 0.12), (sx * 0.56, z + 0.32, 0.5 + k * 0.06, 0.16, 0.25 + k * 0.12)], naca(0.06, 0.4, 0.1, 12)))

    # ---------------------------------------------------------------- Halo (igual ao do EVO-26; nó próprio)
    halo = tube('halo', [(-0.31, 0.6, -0.16), (-0.31, 0.83, 0.1), (-0.22, 0.92, 0.36), (0, 0.94, 0.46), (0.22, 0.92, 0.36), (0.31, 0.83, 0.1), (0.31, 0.6, -0.16)], 0.027, 'paint', res=16)
    pil = tube('halo_pillar', [(0, 0.94, 0.46), (0, 0.82, 0.66), (0, 0.64, 0.8)], 0.024, 'paint', res=12)
    for v in pil.data.vertices:
        v.co.x *= 0.42
    halo = join([halo, pil], 'Halo')

    # ---------------------------------------------------------------- flaps com origem na articulação
    def hinge(name, objs, pivot):
        o = join(objs, name)
        bpy.context.scene.cursor.location = pivot
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
        add_mod(o, 'WEIGHTED_NORMAL', keep_sharp=True)
        apply_all(o)
        return o
    hinge('RearFlap', [rear_flap], G(0, flap_y, flap_le_z))
    fe = els[len(els) - nflap]
    hinge('FrontFlap', front_flaps, G(0, fe[2], fe[1]))

    body = join(parts, 'Body')
    add_mod(body, 'WEIGHTED_NORMAL', keep_sharp=True)
    apply_all(body)
    halo.parent = body

    # ---------------------------------------------------------------- pontos de adesivo/número medidos na carroceria (extras do glTF)
    dg = bpy.context.evaluated_depsgraph_get()
    def hit(origin, direction):
        ok, loc, nor, idx, ob, mtx = bpy.context.scene.ray_cast(dg, G(*origin), G(*direction).normalized())
        if not ok:
            return None
        return [round(loc.x, 4), round(loc.z, 4), round(-loc.y, 4)]  # Blender -> jogo
    dy = pod['decal_y']
    pod_pt = hit((1.5, dy, 0.08), (-1, 0, 0)) or [0.688, dy, 0.08]
    wing_pt = hit((1.5, 0.74, -2.45), (-1, 0, 0)) or [0.545, 0.74, -2.45]
    nose_pt = hit((0, 1.5, 1.75), (0, -1, 0)) or [0, 0.47, 1.75]
    side_pt = hit((1.5, 0.6, -0.75), (-1, 0, 0)) or [0.265, 0.6, -0.75]
    body['podDecal'] = pod_pt
    body['wingDecal'] = wing_pt
    body['noseNumber'] = nose_pt
    body['sideNumber'] = side_pt
    # retrovisor: o jogo monta carcaça, lâmina refletora e haste neste ponto (centro x, y, face traseira z)
    body['mirror'] = [0.5, 0.756, 0.63] if st['mirror'] == 'pod' else [0.47, 0.8, 0.28]
    body['design'] = st['pod']
    return body, halo


def export(tid):
    meshes = [o for o in bpy.context.scene.collection.objects if o.type == 'MESH']
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
    opts = dict(export_format='GLB', export_apply=True, export_yup=True, export_extras=True, export_draco_mesh_compression_enable=True,
                export_draco_mesh_compression_level=7, export_draco_position_quantization=14, export_draco_normal_quantization=10,
                export_materials='EXPORT', export_texcoords=False)
    full = os.path.join(OUT, f'{tid}.glb')
    bpy.ops.export_scene.gltf(filepath=full, **opts)
    for o in meshes:
        d = o.modifiers.new('dec', 'DECIMATE')
        d.ratio = 0.22
    lod = os.path.join(OUT, f'{tid}-lod.glb')
    bpy.ops.export_scene.gltf(filepath=lod, **opts)
    ltris = sum(sum(len(p.vertices) - 2 for p in o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons) for o in meshes)
    for o in meshes:
        o.modifiers.clear()
    return tris, ltris, os.path.getsize(full), os.path.getsize(lod)


report = {}
for tid, st in STYLES.items():
    if ONLY and tid not in ONLY:
        continue
    body, _ = build(tid, st)
    tris, ltris, fs, ls = export(tid)
    report[tid] = dict(tris=tris, lod_tris=ltris, kb=fs // 1024, lod_kb=ls // 1024, pod=st['pod'], anchors={k: list(body[k]) for k in ('podDecal', 'wingDecal', 'noseNumber', 'sideNumber')})
    print(f'[TEAMCAR] {tid}: {tris} tri ({fs // 1024} KB) · lod {ltris} tri ({ls // 1024} KB)')
with open(os.path.join(OUT, 'report.json'), 'w') as f:
    json.dump(report, f, indent=1)
print('OK', OUT)
