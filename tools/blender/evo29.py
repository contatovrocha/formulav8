"""
EVO-29 — carro da F1 e da F2 a partir da temporada 2029 (conceito aprovado na prancha
project-files/carro-2029/evo29-prancha.png). Mesmo contrato dos carros das equipes (teamcar.py):

  python tools/blender/evo29.py -- public/models/teams     (bpy instalado como módulo)

Saída: evo29.glb e evo29-lod.glb (Draco). Nós: Body (filho Halo, que o jogo troca pelo dele no
modelo completo), FrontFlap, RearFlap; Body leva extras com pontos de adesivo/número/retrovisor.
Rodas e cantos vêm do evo26.glb: bitolas, entre-eixos e pneus iguais aos do EVO-26 (a física
não muda); o resto é desenho novo: bico agulha, asa dianteira de 3 elementos com flap ativo,
para-lamas sobre os pneus dianteiros, sidepods "zero" com rebaixo profundo e lâmina de vórtice,
barbatana ligada à asa traseira com faixa de LED, asa traseira sem beam wing com placas em arco,
aleta no topo do halo, retrovisores no halo, assoalho com borda ondulada e difusor maior.
"""
import bpy, bmesh, math, sys, os, json
from mathutils import Vector, Matrix

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import carkit as K
from carkit import G, S, loft, wing, plate, tube, lathe, boolean, box_cutter, naca, mirrored, add_mod, apply_all, obj_from_bm, MATS, FRONT_Z, REAR_Z, TRACK_F, TRACK_R, R, W_F, W_R

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else '/tmp/evo29'
os.makedirs(OUT, exist_ok=True)

K.reset()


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


parts = []


def P(o):
    parts.append(o)
    return o


# ------------------------------------------------------------------ bico agulha + monocoque
P(loft('nose_tip', [
    S(2.80, 0.045, 0.13, 0.17, n=3, nb=4), S(2.74, 0.065, 0.12, 0.2, n=3, nb=4), S(2.6, 0.085, 0.125, 0.24, n=3, nb=4),
    S(2.48, 0.098, 0.13, 0.265, n=3, nb=4)], 'accent', seg=28))
tub = loft('tub', [
    S(2.50, 0.098, 0.13, 0.265, n=3, nb=4), S(2.3, 0.106, 0.14, 0.31, n=3, nb=3.5), S(2.05, 0.114, 0.155, 0.38, n=2.8),
    S(1.8, 0.122, 0.17, 0.44), S(1.6, 0.126, 0.19, 0.485), S(1.3, 0.21, 0.15, 0.56, n=2.6), S(0.9, 0.27, 0.1, 0.62, n=3),
    S(0.5, 0.31, 0.09, 0.655, n=3.2), S(0.1, 0.31, 0.09, 0.665, n=3.2), S(-0.3, 0.3, 0.09, 0.69, n=3), S(-0.571, 0.26, 0.1, 0.69),
    S(-1.0, 0.2, 0.12, 0.62), S(-1.5, 0.14, 0.16, 0.54), S(-1.95, 0.095, 0.2, 0.47), S(-2.25, 0.06, 0.26, 0.41), S(-2.38, 0.02, 0.31, 0.36)],
    'paint', seg=32)
boolean(tub, loft('cockpit_cut', [S(0.56, 0.05, 0.5, 0.9), S(0.48, 0.2, 0.5, 0.95, n=4), S(0.1, 0.228, 0.5, 0.95, n=4), S(-0.06, 0.2, 0.5, 0.95, n=4), S(-0.12, 0.06, 0.5, 0.95)], 'dark', seg=24, subsurf=1))
P(tub)
P(loft('cockpit_inner', [S(0.5, 0.1, 0.25, 0.4), S(0.3, 0.21, 0.2, 0.55, n=4), S(-0.05, 0.2, 0.2, 0.6, n=4), S(-0.1, 0.1, 0.3, 0.6)], 'dark', seg=20))
for sx in (1, -1):
    P(loft(f'headrest_{sx}', [S(0.12, 0.02, 0.6, 0.69, cx=sx * 0.2), S(0.0, 0.055, 0.6, 0.72, cx=sx * 0.205), S(-0.1, 0.05, 0.62, 0.71, cx=sx * 0.2), S(-0.15, 0.015, 0.64, 0.69, cx=sx * 0.2)], 'carbon', seg=16))
# airbox mais estreito, entrada em gota e câmera T
airbox = loft('airbox', [S(0.06, 0.09, 0.62, 0.96), S(-0.12, 0.112, 0.6, 0.985), S(-0.55, 0.098, 0.6, 0.92), S(-1.05, 0.055, 0.55, 0.76), S(-1.5, 0.018, 0.5, 0.6)], 'paint', seg=28)
boolean(airbox, loft('airbox_mouth', [S(0.2, 0.07, 0.69, 0.94, n=2.2), S(0.0, 0.07, 0.69, 0.94, n=2.2), S(-0.08, 0.05, 0.72, 0.92)], 'dark', seg=20, subsurf=1))
P(airbox)
P(loft('tcam', [S(-0.02, 0.05, 0.995, 1.005, n=4), S(-0.06, 0.09, 0.99, 1.018, n=4), S(-0.1, 0.05, 0.995, 1.005, n=4)], 'accent', seg=16, subsurf=1))
# barbatana com borda de LED (indicador de energia / ERS)
P(plate('shark_fin', lambda u, v: (0, (0.62 - 0.24 * u) + v * ((0.93 - 0.06 * u) - (0.62 - 0.24 * u)), -0.62 - u * 1.48), 0.01, 24, 8, 'paint'))
P(tube('fin_led', [(0, 0.935, -0.66), (0, 0.91, -1.3), (0, 0.875, -2.08)], 0.007, 'accent', res=16))

# ------------------------------------------------------------------ sidepods 2029: entrada alta, rebaixo profundo, rampa de downwash
for sx in (1, -1):
    sp = loft(f'sidepod_{sx}', [
        S(0.62, 0.1, 0.47, 0.62, cx=sx * 0.42, n=5, nb=1.6), S(0.5, 0.17, 0.42, 0.635, cx=sx * 0.43, n=5, nb=1.25),
        S(0.15, 0.19, 0.38, 0.62, cx=sx * 0.43, n=5, nb=1.15), S(-0.3, 0.16, 0.3, 0.52, cx=sx * 0.37, n=4.5, nb=1.3),
        S(-0.8, 0.1, 0.24, 0.39, cx=sx * 0.27, n=4), S(-1.0, 0.06, 0.24, 0.33, cx=sx * 0.22)], 'paint', seg=32)
    boolean(sp, box_cutter(f'inlet_cut_{sx}', sx * 0.47, 0.565, 0.64, 0.16, 0.07, 0.3, bevel=0.03))
    for k in range(5):
        z = -0.1 - k * 0.07
        tt = (0.15 - z) / 0.45
        y = 0.62 + (0.52 - 0.62) * tt
        cx = 0.45 + (0.4 - 0.45) * tt
        boolean(sp, box_cutter(f'louvre_{sx}_{k}', sx * cx, y, z, 0.13, 0.05, 0.02, bevel=0.004))
    P(sp)
    P(plate(f'radiator_{sx}', lambda u, v, sx=sx: (sx * (0.39 + 0.16 * u), 0.535 + 0.06 * v, 0.5), 0.01, 6, 3, 'dark', 0))
    # lábio do sidepod em amarelo
    P(tube(f'inlet_lip_{sx}', [(sx * 0.36, 0.6, 0.625), (sx * 0.47, 0.607, 0.63), (sx * 0.58, 0.6, 0.62)], 0.006, 'accent'))
    # defletores laterais (bargeboards simplificados 2029)
    for k, x0 in enumerate((0.56, 0.64)):
        P(plate(f'barge_{sx}_{k}', lambda u, v, sx=sx, x0=x0, k=k: (sx * (x0 + 0.04 * u * u), 0.07 + v * (0.26 - 0.06 * k) * math.sin(math.pi * (0.15 + 0.85 * u)), 1.15 - u * 0.5), 0.008, 14, 6))
    # lâmina de vórtice flutuante ao lado do sidepod (novidade 2029)
    P(wing(f'pod_blade_{sx}', [(sx * 0.6, 0.78, 0.43, 0.95, 0.04), (sx * 0.7, 0.74, 0.40, 0.85, 0.08)], naca(0.05, 0.4, 0.06, 16)))
    for zz in (0.55, -0.05):
        P(plate(f'pod_blade_post_{sx}_{zz}', lambda u, v, sx=sx, zz=zz: (sx * (0.6 + 0.05 * v), 0.14 + 0.28 * v, zz - 0.12 * u), 0.008, 4, 6, 'carbon', 0))
    P(loft(f'nosecam_{sx}', [S(2.26, 0.005, 0.26, 0.27, cx=sx * 0.115), S(2.22, 0.018, 0.25, 0.285, cx=sx * 0.12), S(2.12, 0.016, 0.255, 0.28, cx=sx * 0.115), S(2.08, 0.004, 0.265, 0.27, cx=sx * 0.11)], 'carbon', seg=16))


# ------------------------------------------------------------------ assoalho, borda ondulada, difusor maior
def floor_hw(z):
    if z > 0.6:
        return 0.33 + 0.45 * min(1, (1.3 - z) / 0.7) ** 0.6
    if z > -1.4:
        return 0.78
    return 0.78 - 0.25 * ((-1.4 - z) / 0.95)


P(plate('floor', lambda u, v: ((v * 2 - 1) * floor_hw(1.3 - u * 3.65), 0.06 + 0.035 * abs(v * 2 - 1) ** 10, 1.3 - u * 3.65), 0.02, 48, 16, 'carbon', 1))
for sx in (1, -1):
    P(plate(f'floor_edge_{sx}', lambda u, v, sx=sx: (sx * (floor_hw(0.9 - u * 2.2) + 0.01), 0.07 + v * 0.075 + 0.012 * math.sin(u * 18), 0.9 - u * 2.2), 0.008, 40, 3))
    P(plate(f'floor_edge_wing_{sx}', lambda u, v, sx=sx: (sx * (floor_hw(0.4 - u * 1.4) - 0.05 * v), 0.145 + 0.01 * v, 0.4 - u * 1.4), 0.006, 20, 3))
    for k, x0 in enumerate((0.2, 0.32, 0.44)):
        P(plate(f'fence_{sx}_{k}', lambda u, v, sx=sx, x0=x0: (sx * (x0 + 0.12 * u), 0.02 + 0.045 * v, 1.25 - u * 0.6), 0.008, 10, 2, 'carbon', 0))
P(plate('plank', lambda u, v: ((v * 2 - 1) * 0.15, 0.045, 1.2 - u * 2.6), 0.012, 20, 4, 'dark', 0))
P(plate('diffuser', lambda u, v: ((v * 2 - 1) * 0.53, 0.075 + 0.36 * u * u, -1.45 - u * 0.98), 0.012, 20, 10, 'carbon', 1))
for fx in (-0.48, -0.24, 0.0, 0.24, 0.48):
    P(plate(f'strake_{fx}', lambda u, v, fx=fx: (fx, 0.075 + 0.36 * u * u - 0.02 + v * (0.04 + 0.12 * u), -1.45 - u * 0.98), 0.008, 16, 3, 'carbon', 0))
P(plate('ttray', lambda u, v: ((v * 2 - 1) * (0.2 - 0.06 * u), 0.05, 1.55 - u * 0.4), 0.014, 10, 6))

# ------------------------------------------------------------------ asa dianteira 3 elementos (2 de baixo fixos, flap ativo)
fw_span = 1.80 / 2
front_flaps = []
els = [(0.32, 2.86, 0.085, 0.06)]
for c, a in ((0.19, 0.3), (0.14, 0.52)):
    pc, pz, py, pa = els[-1]
    els.append((c, pz - pc * math.cos(pa) + 0.045, py + pc * math.sin(pa) + 0.014, a))
for k, (c, z0, y0, a0) in enumerate(els):
    def st(x, s, k=k, c=c, z0=z0, y0=y0, a0=a0):
        tip = max(0, min(1, (s - 0.6) / 0.4)) ** 2 * (3 - 2 * max(0, min(1, (s - 0.6) / 0.4)))
        mid = 1 if k == 0 else max(0, min(1, (s - 0.06) / 0.2))
        # elemento do meio sobe até o bico (bico preso no 2º elemento, como 2026+)
        if k:  # flaps: elementos retos e limpos, só a ponta sobe de leve até a endplate
            return (x, z0 - 0.04 * tip * k, y0 + 0.035 * tip, c * (1 - 0.12 * tip), a0 + 0.05 * tip)
        return (x, z0, y0 + 0.05 * tip, c * (1 - 0.15 * tip), a0 + 0.08 * tip)
    if k == 0:
        parts.append(wing('fw_0', mirrored(fw_span - 0.012, 60, st), naca(0.08, 0.4, 0.12)))
    else:
        # flaps em duas metades presas no pilone (nada passa sob o bico: sem "orelhas" no centro)
        sp_ = fw_span - 0.012
        for sx in (1, -1):
            xs = [0.11 + (sp_ - 0.11) * i / 30 for i in range(31)]
            front_flaps.append(wing(f'fw_{k}_{sx}', [st(sx * x, x / sp_) for x in xs][::sx], naca(0.08, 0.4, 0.09)))
for o in front_flaps:
    o.data.materials[0] = MATS['accent']
for sx in (1, -1):
    ep = plate(f'fw_endplate_{sx}', lambda u, v, sx=sx: (sx * (fw_span - 0.015) - sx * 0.035 * v * v, 0.05 + v * (0.27 - 0.13 * u), 2.87 - u * 0.58 + 0.04 * v), 0.012, 20, 8, 'carbon', 0)
    add_mod(ep, 'BEVEL', width=0.004, segments=2)
    P(ep)
    P(plate(f'fw_pylon_{sx}', lambda u, v, sx=sx: (sx * 0.055, 0.11 + v * 0.07, 2.66 - u * 0.22), 0.012, 8, 4))
    P(tube(f'fw_actuator_{sx}', [(sx * 0.28, 0.14, 2.62), (sx * 0.28, 0.28, 2.5)], 0.009, 'titanium'))

# ------------------------------------------------------------------ asa traseira ativa (sem beam wing), placas em arco com LED
rw_span = 1.0 / 2


def tipdrop(s):
    t = max(0, min(1, (s - 0.8) / 0.2))
    return t * t * (3 - 2 * t)


P(wing('rw_main', mirrored(rw_span, 50, lambda x, s: (x, -2.12 + 0.02 * tipdrop(s), 0.86 - 0.2 * tipdrop(s) ** 1.5, 0.32 - 0.08 * tipdrop(s), 0.1 + 0.5 * tipdrop(s))), naca(0.08, 0.4, 0.12)))
rflap = wing('rw_flap', mirrored(rw_span - 0.02, 50, lambda x, s: (x, -2.37, 0.86 - 0.08 * tipdrop(s) ** 1.5, 0.2 - 0.04 * tipdrop(s), 0.6 + 0.25 * tipdrop(s))), naca(0.06, 0.4, 0.09))
rflap.data.materials[0] = MATS['accent']
for sx in (1, -1):
    # placa lateral em arco: desce curvando para dentro até o difusor
    ep = plate(f'rw_endplate_{sx}', lambda u, v, sx=sx: (sx * (rw_span - 0.04 * (1 - v) ** 3), 0.34 + v * 0.62 - 0.06 * u * v, -2.06 - u * (0.48 - 0.16 * (1 - v) ** 2)), 0.016, 18, 16, 'carbon', 0)
    apply_all(ep)
    for k in range(4):
        boolean(ep, box_cutter(f'ep_slot_{sx}_{k}', sx * rw_span, 0.58 + k * 0.055, -2.16, 0.06, 0.012, 0.14, bevel=0.003))
    P(ep)
    P(tube(f'rw_led_{sx}', [(sx * (rw_span + 0.01), 0.96, -2.5), (sx * (rw_span + 0.01), 0.7, -2.48), (sx * (rw_span - 0.02), 0.42, -2.39)], 0.006, 'accent', res=16))
    P(tube(f'rw_actuator_{sx}', [(sx * 0.12, 0.82, -2.22), (sx * 0.12, 0.9, -2.36)], 0.01, 'titanium'))
P(plate('swan_neck', lambda u, v: (0, 0.36 + u * 0.52 + 0.04 * math.sin(u * math.pi), -2.0 - u * 0.18 - v * (0.16 - 0.06 * u)), 0.018, 14, 6))
P(lathe('exhaust', [(0.058, -0.12), (0.06, 0.0), (0.058, 0.12), (0.05, 0.12)], 'titanium', 32))
parts[-1].data.transform(Matrix.Rotation(math.pi / 2, 4, 'Z'))
parts[-1].data.transform(Matrix.Translation(G(0, 0.36, -2.38)))
for sx in (1, -1):
    P(tube(f'wastegate_{sx}', [(sx * 0.08, 0.41, -2.29), (sx * 0.08, 0.41, -2.45)], 0.02, 'titanium'))
P(plate('rain_light', lambda u, v: ((u - 0.5) * 0.16, 0.25 + v * 0.045, -2.46), 0.02, 4, 2, 'rainlight', 0))

# ------------------------------------------------------------------ halo com aleta superior
halo = (tube('halo', [(-0.3, 0.6, -0.16), (-0.3, 0.83, 0.1), (-0.21, 0.92, 0.36), (0, 0.94, 0.46), (0.21, 0.92, 0.36), (0.3, 0.83, 0.1), (0.3, 0.6, -0.16)], 0.027, 'paint', res=16))
_pil = tube('halo_pillar', [(0, 0.94, 0.46), (0, 0.82, 0.66), (0, 0.64, 0.8)], 0.024, 'paint', res=12)
for _v in _pil.data.vertices:
    _v.co.x *= 0.42
halo = join([halo, _pil], 'Halo')
P(wing('halo_fin', mirrored(0.17, 20, lambda x, s: (x, 0.5 - 0.15 * s * s, 0.975 - 0.02 * s * s, 0.12, -0.1)), naca(0.05, 0.4, 0.1, 12)))

# ------------------------------------------------------------------ suspensão + defletor de esteira da roda dianteira (novidade)
for z, width, track in ((FRONT_Z, W_F, TRACK_F), (REAR_Z, W_R, TRACK_R)):
    inner = 0.12 if z > 0 else 0.13
    for sx in (1, -1):
        out_x = sx * (track - width / 2 - 0.07)
        low_o, up_o = (out_x, R - 0.13, z), (out_x, R + 0.14, z)
        for dz in (0.24, -0.2):
            P(tube(f'arm_l_{z}_{sx}_{dz}', [(sx * inner, 0.2, z + dz), low_o], 0.016, 'carbon', flat=0.4))
            P(tube(f'arm_u_{z}_{sx}_{dz}', [(sx * inner, 0.44, z + dz * 0.8), up_o], 0.016, 'carbon', flat=0.4))
        P(tube(f'pushrod_{z}_{sx}', [(out_x - sx * 0.03, R - 0.11, z), (sx * inner, 0.52 if z > 0 else 0.46, z - 0.05)], 0.014, 'carbon', flat=0.5))
        if z > 0:
            P(tube(f'track_rod_{sx}', [(sx * inner, 0.3, z + 0.1), (out_x, R - 0.02, z + 0.1)], 0.012, 'carbon', flat=0.5))
            # defletor em arco acima/atrás da roda dianteira
            P(plate(f'wheel_deflector_{sx}', lambda u, v, sx=sx: (sx * (track - width / 2 + 0.02 + v * (width - 0.06)), R + 0.395 * math.cos(math.pi * (0.1 + 0.32 * u)), z - 0.395 * math.sin(math.pi * (0.1 + 0.32 * u))), 0.008, 16, 6, 'carbon', 1))
            P(tube(f'deflector_strut_{sx}', [(sx * (track - width / 2 + 0.05), R + 0.3, z - 0.22), (sx * (track - width / 2 - 0.06), R + 0.12, z - 0.1)], 0.01, 'carbon', flat=0.5))
            # para-lama aerodinâmico sobre a frente do pneu (novidade 2029)
            P(plate(f'fender_{sx}', lambda u, v, sx=sx: (sx * (track - width / 2 + 0.015 + v * (width - 0.03)), R + 0.4 * math.cos(-0.25 + 1.05 * u), z + 0.4 * math.sin(-0.25 + 1.05 * u)), 0.007, 24, 8, 'paint', 1))
            P(tube(f'fender_strut_{sx}', [(sx * (track - width / 2 - 0.01), R + 0.39, z - 0.05), (sx * (track - width / 2 - 0.08), R + 0.15, z)], 0.012, 'carbon', flat=0.5))
        else:
            for k in range(3):
                P(wing(f'rbd_{sx}_{k}', [(sx * 0.45, z + 0.32, 0.5 + k * 0.06, 0.16, 0.25 + k * 0.12), (sx * 0.53, z + 0.32, 0.5 + k * 0.06, 0.16, 0.25 + k * 0.12)], naca(0.06, 0.4, 0.1, 12)))



# ------------------------------------------------------------------ flaps com origem na articulação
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


hinge('RearFlap', [rflap], G(0, 0.86, -2.37))
hinge('FrontFlap', front_flaps, G(0, els[1][2], els[1][1]))

body = join(parts, 'Body')
add_mod(body, 'WEIGHTED_NORMAL', keep_sharp=True)
apply_all(body)
halo.parent = body

# ------------------------------------------------------------------ pontos de adesivo/número medidos na carroceria
dg = bpy.context.evaluated_depsgraph_get()


def hit(origin, direction):
    ok, loc, nor, idx, ob, mtx = bpy.context.scene.ray_cast(dg, G(*origin), G(*direction).normalized())
    if not ok:
        return None
    return [round(loc.x, 4), round(loc.z, 4), round(-loc.y, 4)]


body['podDecal'] = hit((1.5, 0.5, 0.08), (-1, 0, 0)) or [0.62, 0.5, 0.08]
body['wingDecal'] = hit((1.5, 0.74, -2.3), (-1, 0, 0)) or [0.51, 0.74, -2.3]
body['noseNumber'] = hit((0, 1.5, 1.75), (0, -1, 0)) or [0, 0.47, 1.75]
body['sideNumber'] = hit((1.5, 0.62, -0.75), (-1, 0, 0)) or [0.22, 0.62, -0.75]
body['mirror'] = [0.42, 0.8, 0.28]   # retrovisor no halo
body['design'] = 'evo29'
print('anchors', {k: list(body[k]) for k in ('podDecal', 'wingDecal', 'noseNumber', 'sideNumber')})

# ------------------------------------------------------------------ exporta completo e LOD (Draco)
meshes = [o for o in bpy.context.scene.collection.objects if o.type == 'MESH']
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
opts = dict(export_format='GLB', export_apply=True, export_yup=True, export_extras=True, export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=7, export_draco_position_quantization=14, export_draco_normal_quantization=10,
            export_materials='EXPORT', export_texcoords=False)
full = os.path.join(OUT, 'evo29.glb')
bpy.ops.export_scene.gltf(filepath=full, **opts)
for o in meshes:
    d = o.modifiers.new('dec', 'DECIMATE')
    d.ratio = 0.22
lod = os.path.join(OUT, 'evo29-lod.glb')
bpy.ops.export_scene.gltf(filepath=lod, **opts)
print(f'[EVO29] {tris} tri ({os.path.getsize(full) // 1024} KB) · lod ({os.path.getsize(lod) // 1024} KB)')
