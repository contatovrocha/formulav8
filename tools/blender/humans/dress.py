"""
Veste o humano base: macacão (a própria malha do corpo, alisada e inflada onde é roupa), luvas,
sapatilhas, pele do rosto com sobrancelhas/barba rala, olhos, cabelo em cards e capacete.

As texturas são pintadas no espaço UV do MakeHuman a partir da posição 3D de cada texel
(um "mapa de posição" rasterizado da malha em repouso), então o desenho do macacão e a pele
seguem o corpo, não as ilhas de UV.

Saída de texturas (todas 2048² por padrão):
  body_albedo.png  pele (cor final) e, no tecido, só o detalhe claro/escuro (dobras, costuras)
  body_mask.png    R = cor principal da equipe, G = cor de destaque, B = painel escuro, A = tecido (1) / pele (0)
  body_normal.png  normal map em espaço tangente (poros, trama do tecido, dobras e costuras)
"""
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector, Matrix
from PIL import Image
from scipy import ndimage

import human

TEX_SIZE = int(os.environ.get('HUMAN_TEX', 2048))

HEAD_BONES = {'head'}
HAND_BONES = {'hand_l', 'hand_r'} | {f'{f}_0{i}_{s}' for f in ('index', 'middle', 'ring', 'pinky', 'thumb') for i in (1, 2, 3) for s in 'lr'}
FOOT_BONES = {'foot_l', 'foot_r', 'ball_l', 'ball_r'}
LIMB_BONES = {'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r'}

# regiões
SKIN, SUIT, GLOVE, BOOT = 0, 1, 2, 3


# ------------------------------------------------------------------ ruído 3D simples (vetorizado)
def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1442695041) & 0xFFFFFFFF
    h = (h ^ (h >> 13)) * 1274126177 & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


def vnoise(P, freq, seed=0):
    """Ruído de valor 3D em [0,1], P (N,3) em metros."""
    q = P * freq
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out = out + w * _hash(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out


def fbm(P, freq, octaves=4, seed=0):
    s, a, tot = 0, 1.0, 0
    for o in range(octaves):
        s = s + a * vnoise(P, freq * (2 ** o), seed + o * 17)
        tot += a
        a *= 0.5
    return s / tot


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ regiões e forma do macacão
class Dresser:
    def __init__(self, hd, mesh_ob, rig_ob):
        self.hd, self.ob, self.rig = hd, mesh_ob, rig_ob
        me = mesh_ob.data
        self.nv = len(me.vertices)
        self.dom = human.dominant_bones(mesh_ob)
        co = np.empty(self.nv * 3); me.vertices.foreach_get('co', co); self.co0 = co.reshape(-1, 3)
        mat = np.empty(len(me.polygons), dtype=np.int64); me.polygons.foreach_get('material_index', mat)
        body_v = set()
        for p in me.polygons:
            if p.material_index == 0:
                body_v.update(p.vertices)
        self.is_body = np.zeros(self.nv, bool); self.is_body[list(body_v)] = True
        B = rig_ob.data.bones
        self.bone = {b.name: (np.array(b.head_local), np.array(b.tail_local)) for b in B}
        self.eyeL = np.array(hd.joint('joint-l-eye')); self.eyeR = np.array(hd.joint('joint-r-eye'))
        self.eye_z = self.eyeL[2]
        self.neck_z = self.bone['neck_01'][0][2]
        self.collar_z = self.neck_z + 0.045
        self.region = self.classify(self.co0, self.dom)

    def _along(self, P, bname):
        h, t = self.bone[bname]
        d = t - h
        return ((P - h) @ d) / (d @ d)

    ARM = {'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r'} | HAND_BONES
    LEG = {'thigh_l', 'thigh_r', 'calf_l', 'calf_r'} | FOOT_BONES

    def soft_regions(self, P, arm, leg):
        """Pesos contínuos (pele, luva, bota) a partir da posição em repouso: bordas lisas,
        iguais na malha e na textura. arm/leg = quanto o ponto pertence ao braço/perna."""
        skin = smooth(self.collar_z - 0.003, self.collar_z + 0.003, P[:, 2]) * (1 - arm)
        glove = np.zeros(len(P))
        for s_, b in ((1, 'lowerarm_l'), (-1, 'lowerarm_r')):
            side = (np.sign(P[:, 0]) == s_)
            glove = np.maximum(glove, side * arm * smooth(0.79, 0.805, self._along(P, b)))
        ank = self.bone['calf_l'][1][2]
        boot = leg * smooth(ank + 0.078, ank + 0.07, P[:, 2])
        return skin, glove, boot

    def classify(self, P, dom):
        dom = np.asarray(dom)
        arm = np.isin(dom, list(self.ARM)).astype(float)
        leg = np.isin(dom, list(self.LEG)).astype(float)
        self.armv, self.legv = arm, leg
        sk, gl, bo = self.soft_regions(P, arm, leg)
        reg = np.full(len(P), SUIT)
        reg[sk > 0.5] = SKIN; reg[gl > 0.5] = GLOVE; reg[bo > 0.5] = BOOT
        return reg

    def shoe_shape(self, P):
        """Sapatilha: cada vértice do pé vai para um perfil de calçado (bico arredondado, sola plana)."""
        for side in (1, -1):
            sel = (self.region == BOOT) & (np.sign(P[:, 0]) == side) & self.is_body
            if not sel.any():
                continue
            Q = P[sel]
            xc = np.median(Q[Q[:, 2] < 0.05, 0])
            y_toe = Q[:, 1].min() - 0.004; y_heel = Q[:, 1].max()
            t = np.clip((y_heel - Q[:, 1]) / (y_heel - y_toe), 0, 1)
            top = np.interp(t, [0, 0.3, 0.55, 0.8, 1.0], [0.105, 0.10, 0.075, 0.055, 0.04])
            half_w = np.interp(t, [0, 0.15, 0.6, 0.78, 0.92, 1.0], [0.032, 0.036, 0.045, 0.044, 0.036, 0.026])
            xoff = np.interp(t, [0, 0.6, 1.0], [0, 0.004, -0.008]) * side  # bico puxado para dentro
            zc = top * 0.5; hh = top * 0.5
            tip = smooth(0.86, 1.0, t)
            hh = hh * (1 - 0.2 * tip)
            th = np.arctan2((Q[:, 2] - zc) / np.maximum(hh, 1e-4), (Q[:, 0] - (xc + xoff)) / np.maximum(half_w, 1e-4))
            nx = xc + xoff + half_w * np.cos(th)
            nz = np.maximum(zc + hh * np.sin(th), 0.003)
            blend = smooth(0.13, 0.095, Q[:, 2])
            Q2 = Q.copy()
            Q2[:, 0] = Q[:, 0] * (1 - blend) + nx * blend
            Q2[:, 2] = Q[:, 2] * (1 - blend) + nz * blend
            P[sel] = Q2
        return P

    # malha: o tecido sai do corpo (alisado, inflado); a pele fica como está
    def shape_clothes(self):
        me = self.ob.data
        bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
        nbr = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]
        bm.free()
        P = self.co0.copy()
        reg = self.region
        cloth = (reg != SKIN) & self.is_body
        # quanto alisar: tecido grosso apaga mamilo, umbigo, dedos dos pés e músculos
        amt = np.where(reg == SUIT, 1.0, np.where(reg == BOOT, 1.0, np.where(reg == GLOVE, 0.25, 0.0)))
        amt[~cloth] = 0
        nb_idx = [np.array(n) for n in nbr]
        for it in range(40):
            avg = np.array([P[n].mean(0) if len(n) else P[i] for i, n in enumerate(nb_idx)])
            a = amt * (1.0 if it < 14 else 0.0)
            a = np.where(reg == BOOT, 0.6, a) * (amt > 0)
            P = P + (avg - P) * (0.5 * a)[:, None]
        P = self.shoe_shape(P)
        bootv = (reg == BOOT) & self.is_body & (P[:, 2] < 0.1)
        for it in range(6):
            avg = np.array([P[n].mean(0) if len(n) else P[i] for i, n in enumerate(nb_idx)])
            P[bootv] = P[bootv] + (avg[bootv] - P[bootv]) * 0.5
            P = self.shoe_shape(P) if it == 5 else P
        # normais da forma alisada
        self._set_co(P)
        me.update()
        nrm = np.empty(self.nv * 3); me.vertices.foreach_get('normal', nrm); nrm = nrm.reshape(-1, 3)
        off = np.zeros(self.nv)
        dom = np.asarray(self.dom)
        off[reg == SUIT] = 0.015
        limbs = np.isin(dom, list(LIMB_BONES)) & (reg == SUIT)
        off[limbs] = 0.019
        legs = np.isin(dom, ['thigh_l', 'thigh_r', 'calf_l', 'calf_r']) & (reg == SUIT)
        off[legs] = 0.022
        off[reg == GLOVE] = 0.003
        off[reg == BOOT] = 0.010
        # gola: o tecido sobe o pescoço afinando
        collar = (reg == SUIT) & (dom == 'neck_01')
        off[collar] = 0.006
        off[~self.is_body] = 0
        # suaviza o deslocamento entre regiões (evita degraus no punho e na bota)
        for it in range(3):
            off = np.where(cloth, np.array([np.mean(off[n]) if n else off[i] for i, n in enumerate(nbr)]) * 0.5 + off * 0.5, off)
        P = P + nrm * off[:, None]
        # sola plana no chão
        sole = (reg == BOOT) & (P[:, 2] < 0.012)
        P[sole, 2] = np.minimum(P[sole, 2], 0.004)
        self._set_co(P)
        self.co = P
        me.update()

    def _set_co(self, P):
        me = self.ob.data
        me.vertices.foreach_set('co', P.astype(np.float32).ravel())
        if me.shape_keys:
            me.shape_keys.key_blocks['Basis'].data.foreach_set('co', P.astype(np.float32).ravel())

    # -------------------------------------------------------------- cabelo: onde há couro cabeludo
    def head_center(self):
        return np.array([0.0, (self.eyeL[1] + 0.085), self.eye_z])

    def scalp_mask(self, P, N=None, soft=0.009, seed=3):
        c = self.head_center()
        rel = P - c
        theta = np.degrees(np.arctan2(np.abs(rel[:, 0]), -(rel[:, 1])))  # 0 = frente, 180 = nuca
        ks = np.array([0, 25, 55, 80, 100, 125, 150, 180])
        hs = np.array([0.064, 0.060, 0.050, 0.033, 0.026, -0.010, -0.050, -0.072])
        h = np.interp(theta, ks, hs)
        h = h + (fbm(P, 160, 3, seed) - 0.5) * 0.006
        m = smooth(h - soft, h + soft, rel[:, 2])
        # costeleta curta na frente da orelha
        side = np.abs(rel[:, 0]) > 0.062
        burn = side & (theta > 70) & (theta < 96) & (rel[:, 2] > -0.012)
        m = np.maximum(m, burn * smooth(-0.015, -0.006, rel[:, 2]) * 0.9)
        return np.clip(m, 0, 1)


# ------------------------------------------------------------------ rasterização no espaço UV
def raster_uv(ob, attrs, size, mat_index=0):
    """Rasteriza os triângulos de um material no UV: devolve, por texel, a interpolação de cada
    atributo por vértice (dict nome→(N,k)) e uma máscara de cobertura."""
    me = ob.data
    me.calc_loop_triangles()
    uvl = me.uv_layers.active.data
    tris = [t for t in me.loop_triangles if t.material_index == mat_index]
    out = {k: np.zeros((size, size, v.shape[1]), np.float32) for k, v in attrs.items()}
    cover = np.zeros((size, size), bool)
    for t in tris:
        uv = np.array([uvl[l].uv for l in t.loops]) * size
        vi = list(t.vertices)
        x0, y0 = np.floor(uv.min(0)).astype(int); x1, y1 = np.ceil(uv.max(0)).astype(int)
        x0 = max(x0, 0); y0 = max(y0, 0); x1 = min(x1, size - 1); y1 = min(y1, size - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        a, b, c = uv
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-12:
            continue
        w0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / den
        w1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / den
        w2 = 1 - w0 - w1
        inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
        if not inside.any():
            continue
        yy = (ys[inside] - 0.5).astype(int); xx = (xs[inside] - 0.5).astype(int)
        W = np.stack([w0[inside], w1[inside], w2[inside]], 1)
        for k, v in attrs.items():
            out[k][yy, xx] = W @ v[vi]
        cover[yy, xx] = True
    # preenche fora das ilhas com o texel mais próximo (sem costura escura no mip)
    idx = ndimage.distance_transform_edt(~cover, return_distances=False, return_indices=True)
    for k in out:
        out[k] = out[k][idx[0], idx[1]]
    return out, cover


def load_mask(name, size):
    im = Image.open(os.path.join(human.MH, name)).convert('L').resize((size, size), Image.BILINEAR)
    return np.asarray(im, np.float32)[::-1] / 255.0  # UV com v para cima


def height_to_normal(H, strength):
    gy, gx = np.gradient(H)
    n = np.stack([-gx * strength, -gy * strength, np.ones_like(H)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n


def save_rgb(path, arr, flip=True):
    a = np.clip(arr, 0, 1)
    if flip:
        a = a[::-1]
    Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(path)


def srgb_to_lin(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def paint_body(dr, out_dir, size=TEX_SIZE, kind='driver'):
    """Pinta albedo/máscara/normal do corpo. kind='driver' (macacão) ou 'mech' (camisa + calça)."""
    ob = dr.ob
    nrm = np.empty(dr.nv * 3); ob.data.vertices.foreach_get('normal', nrm); nrm = nrm.reshape(-1, 3)
    onehot = np.eye(4, dtype=np.float32)[dr.region]
    armleg = np.stack([dr.armv, dr.legv], 1).astype(np.float32)
    dom = np.asarray(dr.dom)
    is_neck = (dom == 'neck_01').astype(np.float32)[:, None]
    limb_id = np.zeros((dr.nv, 4), np.float32)
    for k, names in enumerate([('upperarm_l', 'upperarm_r'), ('lowerarm_l', 'lowerarm_r'), ('thigh_l', 'thigh_r'), ('calf_l', 'calf_r')]):
        limb_id[np.isin(dom, names), k] = 1
    torso = np.isin(dom, ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r']).astype(np.float32)[:, None]
    attrs = {'AL': armleg, 'P': dr.co0.astype(np.float32), 'N': nrm.astype(np.float32), 'R': onehot, 'neck': is_neck, 'limb': limb_id, 'torso': torso}
    T, cover = raster_uv(ob, attrs, size)
    P = T['P'].reshape(-1, 3); N = T['N'].reshape(-1, 3)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    R = T['R'].reshape(-1, 4)
    AL = T['AL'].reshape(-1, 2)
    skin, glove, boot = dr.soft_regions(P, AL[:, 0], AL[:, 1])
    suit = np.clip(1 - skin - glove - boot, 0, 1)
    LB = T['limb'].reshape(-1, 4)
    L1, L2, L3, L4 = LB[:, 0], LB[:, 1], LB[:, 2], LB[:, 3]
    anylimb = LB.sum(1).clip(0, 1)
    torso = T['torso'].reshape(-1)
    neck = T['neck'].reshape(-1)
    S = size

    # ---------------- pele
    lips = load_mask('mpfb_lips.jpg', S).reshape(-1)
    ears = load_mask('mpfb_ears.jpg', S).reshape(-1)
    lids = load_mask('mpfb_eyelids.jpg', S).reshape(-1)
    base = srgb_to_lin(np.array([0.70, 0.53, 0.45]))
    var = (fbm(P, 30, 4, 1) - 0.5)
    alb = np.tile(base, (len(P), 1)) * (1 + var[:, None] * 0.28) * (1 + (vnoise(P, 700, 2)[:, None] - 0.5) * 0.10)
    c = dr.head_center()
    rel = P - c
    # rubor: bochechas, nariz e orelhas mais avermelhados
    nose_tip = np.exp(-((rel[:, 0] / 0.012) ** 2 + ((P[:, 1] - (dr.eyeL[1] - 0.035)) / 0.02) ** 2 + ((P[:, 2] - (dr.eye_z - 0.035)) / 0.02) ** 2))
    cheeks = np.exp(-(((np.abs(rel[:, 0]) - 0.045) / 0.018) ** 2 + ((P[:, 2] - (dr.eye_z - 0.03)) / 0.02) ** 2)) * (N[:, 1] < -0.2)
    red = np.clip(nose_tip * 0.6 + cheeks * 0.35 + ears * 0.45, 0, 1)
    alb = alb * (1 - red[:, None] * np.array([0.0, 0.22, 0.25]))
    lipc = srgb_to_lin(np.array([0.68, 0.38, 0.36]))
    alb = alb * (1 - lips[:, None] * 0.75) + lipc * lips[:, None] * 0.75
    alb = alb * (1 - lids[:, None] * np.array([0.10, 0.16, 0.14]))
    # barba rala (sombra azulada) no queixo, mandíbula e buço
    mz = dr.eye_z - 0.075  # altura da boca
    jaw = smooth(mz + 0.0, mz - 0.02, P[:, 2]) * smooth(mz - 0.085, mz - 0.06, P[:, 2]) * (N[:, 1] < 0.3) * smooth(0.0, -0.02, P[:, 1] - c[1])
    lipz = smooth(0.012, 0.004, np.abs(P[:, 2] - (mz + 0.012))) * smooth(0.03, 0.02, np.abs(rel[:, 0])) * (N[:, 1] < -0.4)
    beard = np.clip(jaw + lipz, 0, 1) * (1 - lips) * skin
    beard = beard * (0.5 + 0.5 * vnoise(P, 1400, 7))
    alb = alb * (1 - beard[:, None] * np.array([0.16, 0.15, 0.12]))
    # sobrancelhas: fios curtos inclinados para fora
    hair_col = srgb_to_lin(np.array([0.10, 0.075, 0.06]))
    brow = np.zeros(len(P))
    for E in (dr.eyeL, dr.eyeR):
        s = np.sign(E[0])
        u = (P[:, 0] - E[0]) * s  # + = para fora
        zb = E[2] + 0.0165 + 0.0035 * np.cos(np.clip((u - 0.002) / 0.03, -1.5, 1.5) * 1.2)
        half = 0.0068 * np.clip(1 - (u + 0.02) / 0.06, 0.35, 1)
        band = smooth(half, half * 0.45, np.abs(P[:, 2] - zb)) * smooth(-0.024, -0.017, u) * smooth(0.028, 0.019, u)
        front = (P[:, 1] < E[1] + 0.012) & (N[:, 1] < 0)
        strands = vnoise(np.stack([u * 1.0 + (P[:, 2] - zb) * 0.35, (P[:, 2] - zb) * 0.15, P[:, 1] * 0.05], 1), np.array([140.0, 2200.0, 1.0]), 11)
        brow = np.maximum(brow, band * front * (0.55 + 0.4 * smooth(0.3, 0.7, strands)))
        # linha dos cílios (no lugar das tiras de cílios)
        lash = smooth(0.003, 0.0012, np.abs(np.hypot((P[:, 0] - E[0]) / 1.0, (P[:, 2] - E[2] - 0.0) / 0.62) - 0.0135)) * (P[:, 1] < E[1] - 0.004) * smooth(-0.002, 0.004, P[:, 2] - E[2] + 0.004 * 0) * lids
        brow = np.maximum(brow, lash * 0.85)
    alb = alb * (1 - brow[:, None]) + hair_col * brow[:, None]
    # couro cabeludo: cor do cabelo por baixo dos cards (cabelo curto não mostra pele)
    scalp = dr.scalp_mask(P) * (1 - ears)
    alb = alb * (1 - scalp[:, None] * 0.92) + hair_col * scalp[:, None] * 0.92 * (0.8 + 0.4 * vnoise(P, 1500, 5))[:, None]

    # ---------------- tecido: desenho do macacão em máscaras
    prim = np.ones(len(P)); acc = np.zeros(len(P)); dark = np.zeros(len(P))
    side = np.abs(N[:, 0])
    pel_z = dr.bone['pelvis'][1][2]
    if kind == 'driver':
        # painel escuro lateral do tronco (do quadril até a axila)
        dark = np.maximum(dark, torso * smooth(0.55, 0.7, side) * smooth(1.42, 1.38, P[:, 2]))
        # cinto
        belt = smooth(0.012, 0.006, np.abs(P[:, 2] - (pel_z - 0.02))) * (suit > 0.5)
        dark = np.maximum(dark, belt)
        # ombros escuros com filete de destaque
        sh_z = dr.bone['upperarm_l'][0][2]
        top = smooth(0.55, 0.75, N[:, 2]) * smooth(sh_z - 0.06, sh_z - 0.02, P[:, 2]) * (1 - neck)
        dark = np.maximum(dark, top * (torso + L1).clip(0, 1))
        # faixa de destaque na lateral de braços e pernas
        outer = smooth(0.0, 0.02, N[:, 0] * np.sign(P[:, 0]))
        stripe = smooth(0.90, 0.95, side) * outer * anylimb
        acc = np.maximum(acc, stripe * (1 - belt))
        # punhos e tornozelos
        for b in ('lowerarm_l', 'lowerarm_r'):
            a = ((P - dr.bone[b][0]) @ (dr.bone[b][1] - dr.bone[b][0])) / np.sum((dr.bone[b][1] - dr.bone[b][0]) ** 2)
            acc = np.maximum(acc, L2 * smooth(0.70, 0.72, a) * smooth(0.79, 0.77, a) * (np.sign(P[:, 0]) == np.sign(dr.bone[b][0][0])))
        ank = dr.bone['calf_l'][1][2]
        acc = np.maximum(acc, L4 * smooth(ank + 0.085, ank + 0.09, P[:, 2]) * smooth(ank + 0.12, ank + 0.115, P[:, 2]))
        # gola escura com borda de destaque
        col = smooth(dr.collar_z - 0.05, dr.collar_z - 0.045, P[:, 2]) * suit
        dark = np.maximum(dark, col)
        acc = np.maximum(acc, col * smooth(dr.collar_z - 0.011, dr.collar_z - 0.008, P[:, 2]))
        # dragonas (alças de resgate) sobre os ombros, na cor de destaque
        for sx in (1, -1):
            cl = dr.bone['clavicle_l' if sx > 0 else 'clavicle_r']
            a = np.clip(((P - cl[0]) @ (cl[1] - cl[0])) / np.sum((cl[1] - cl[0]) ** 2), 0, 1.15)
            q = cl[0] + np.outer(a, cl[1] - cl[0])
            d_y = np.abs(P[:, 1] - q[:, 1])
            on_top = (N[:, 2] > 0.35) & (np.sign(P[:, 0]) == sx) & (a > 0.25)
            acc = np.maximum(acc, on_top * smooth(0.016, 0.012, d_y) * smooth(1.15, 1.05, a))
        # remendos claros no peito (área de patrocínio, sem marcas reais)
        for sx in (1, -1):
            cx, cz = 0.075 * sx, 1.40
            patch = smooth(0.034, 0.03, np.abs(P[:, 0] - cx)) * smooth(0.016, 0.013, np.abs(P[:, 2] - cz)) * (N[:, 1] < -0.4)
            acc = np.maximum(acc, patch)
        # faixa larga da equipe na frente do peito
        band = smooth(0.022, 0.018, np.abs(P[:, 2] - 1.30)) * (N[:, 1] < -0.3) * torso
        dark = np.maximum(dark, band * 0.0)
        acc = np.maximum(acc, band * smooth(0.11, 0.09, np.abs(P[:, 0])))
    else:
        # mecânico: camisa da equipe em cima, calça escura embaixo, faixa de destaque no ombro
        lower = smooth(pel_z + 0.02, pel_z - 0.0, P[:, 2]) * (suit > 0.5)
        dark = np.maximum(dark, lower)
        sh_z = dr.bone['upperarm_l'][0][2]
        acc = np.maximum(acc, smooth(0.5, 0.7, N[:, 2]) * smooth(sh_z - 0.05, sh_z - 0.02, P[:, 2]) * (1 - lower))
        acc = np.maximum(acc, neck * suit)
        acc = np.maximum(acc, L3 * smooth(0.85, 0.9, side) * lower)
    prim = np.clip(1 - acc - dark, 0, 1)
    dark = np.clip(dark - acc, 0, 1) * (acc < 0.99)
    # luvas e sapatilhas: escuras com detalhe na cor de destaque
    gm = glove > 0.5
    bm_ = boot > 0.5
    prim[gm | bm_] = 0; acc[gm | bm_] = 0; dark[gm | bm_] = 1
    # faixa de destaque no dorso da luva e no calcanhar da sapatilha
    heel = bm_ & (N[:, 1] > 0.5) & (P[:, 2] < 0.09)
    acc[heel] = 1; dark[heel] = 0

    # ---------------- relevo: dobras, costuras, trama e poros
    Hs = np.zeros(len(P))
    folds = np.zeros(len(P))
    for b in ('lowerarm_l', 'lowerarm_r', 'calf_l', 'calf_r', 'thigh_l', 'thigh_r'):
        h0 = dr.bone[b][0]
        d = np.linalg.norm(P - h0, axis=1)
        near = np.exp(-(d / 0.07) ** 2)
        wav = np.sin((P[:, 2] + fbm(P, 25, 2, 31) * 0.08) * 180 + fbm(P, 40, 2, 9) * 8) * (fbm(P, 30, 2, 77) * 1.4)
        folds += near * wav * 0.7
    # cintura franzida sob o cinto e dobras no gancho/quadril
    folds += smooth(0.03, 0.0, np.abs(P[:, 2] - (pel_z - 0.045))) * np.sin(P[:, 0] * 700 + fbm(P, 40, 2, 4) * 5) * 0.6
    folds += L3 * (fbm(P, 18, 3, 8) - 0.5) * 0.8 + L4 * (fbm(P, 22, 3, 18) - 0.5) * 0.6
    folds += (torso > 0.5) * (fbm(P, 9, 3, 12) - 0.5) * 1.2
    cloth = 1 - skin
    Hs += folds * 0.8 * cloth * (1 - glove) * (1 - boot)
    # costuras: bordas das máscaras viram vincos
    def edge(m):
        m2 = m.reshape(S, S)
        g = np.hypot(*np.gradient(ndimage.gaussian_filter(m2, 1.2)))
        return np.clip(g * S / 30, 0, 1).reshape(-1)
    seams = np.clip(edge(acc) + edge(dark), 0, 1) * cloth
    # zíper da frente (gola até o cinto) e costuras princesa do peito
    front = (N[:, 1] < -0.35) & (torso > 0.5)
    zip_ = smooth(0.0035, 0.0015, np.abs(P[:, 0] - 0.004)) * front * smooth(pel_z - 0.03, pel_z, P[:, 2]) * smooth(dr.collar_z - 0.02, dr.collar_z - 0.03, P[:, 2])
    princess = sum(smooth(0.003, 0.0012, np.abs(np.abs(P[:, 0]) - (0.10 - 0.25 * (P[:, 2] - 1.25) ** 2))) for _ in [0]) * front * smooth(1.05, 1.1, P[:, 2]) * smooth(1.48, 1.42, P[:, 2])
    knee = sum(smooth(0.004, 0.0015, np.abs(P[:, 2] - dr.bone[b][0][2] - 0.07)) for b in ('calf_l',)) * L3.clip(0, 1) * 0 + \
        smooth(0.004, 0.0015, np.abs(P[:, 2] - (dr.bone['calf_l'][0][2] + 0.06))) * (L3 + L4).clip(0, 1) * (N[:, 1] < -0.3)
    seams = np.clip(seams + zip_ * 1.2 + princess * 0.8 + knee * 0.8, 0, 1) * cloth
    Hs -= seams * 0.6
    # trama do Nomex
    weave = (np.sin(P[:, 0] * 9000 + P[:, 2] * 3000) * np.sin(P[:, 2] * 9000 - P[:, 1] * 3000)) * 0.08
    Hs += weave * cloth * (1 - boot)
    # luva: costuras dos dedos e textura de couro
    Hs += (glove > 0.5) * (fbm(P, 600, 2, 13) - 0.5) * 0.3
    # pele: poros e rugas finas
    pores = (vnoise(P, 2600, 21) - 0.5) * 0.25 + (fbm(P, 400, 2, 22) - 0.5) * 0.25
    Hs += pores * 0.45 * skin * (1 - lips * 0.6)

    # detalhe de luminância do tecido (AO de dobra + costura)
    detail = 0.93 + np.clip(folds, -1, 1) * 0.05 - seams * 0.25 + (fbm(P, 60, 3, 40) - 0.5) * 0.04
    detail[gm] = 0.55 + (fbm(P[gm], 300, 2, 3) - 0.5) * 0.15
    detail[bm_] = 0.5

    # ---------------- monta e salva
    alb_out = np.where(skin[:, None] > 0.5, lin_to_srgb(alb), detail[:, None].repeat(3, 1))
    mask = np.stack([prim * cloth, acc * cloth, dark * cloth, 1 - skin], 1)  # A = tecido (pele fica com alfa 0)
    H2 = ndimage.gaussian_filter(Hs.reshape(S, S), 0.7)
    nmap = height_to_normal(H2, 2.2) * 0.5 + 0.5
    os.makedirs(out_dir, exist_ok=True)
    tag = '' if kind == 'driver' else '_mech'
    save_rgb(os.path.join(out_dir, f'body_albedo{tag}.png'), alb_out.reshape(S, S, 3))
    m8 = (np.clip(mask.reshape(S, S, 4), 0, 1)[::-1] * 255 + 0.5).astype(np.uint8)
    Image.fromarray(m8, 'RGBA').save(os.path.join(out_dir, f'body_mask{tag}.png'))
    if kind == 'driver':
        save_rgb(os.path.join(out_dir, 'body_normal.png'), nmap)
    return out_dir


# ------------------------------------------------------------------ olhos
def iris_texture(path, size=512, color=(0.28, 0.18, 0.10), seed=1):
    y, x = np.mgrid[0:size, 0:size] / size * 2 - 1
    r = np.hypot(x, y); a = np.arctan2(y, x)
    rng = np.random.default_rng(seed)
    fib = np.zeros_like(r)
    for k in range(6):
        fr = rng.integers(40, 120)
        fib += np.sin(a * fr + rng.uniform(0, 6.28) + r * rng.uniform(4, 12)) * 0.5 ** (k * 0.5)
    fib = fib / 3
    iris_r, pupil_r = 0.46, 0.17
    base = np.array(color)
    col = np.ones((size, size, 3)) * np.array([0.93, 0.91, 0.88])  # esclera
    vein = np.clip(np.sin(a * 23 + r * 30) * np.sin(a * 7) - 0.6, 0, 1) * smooth(0.5, 1.0, r)
    col = col * (1 - vein[..., None] * np.array([0.0, 0.35, 0.35]))
    ir = smooth(iris_r + 0.02, iris_r - 0.01, r)
    shade = 0.75 + 0.35 * fib + 0.25 * smooth(pupil_r, iris_r, r)
    ic = base * shade[..., None] * (1 - 0.6 * smooth(iris_r - 0.06, iris_r, r))[..., None]
    col = col * (1 - ir[..., None]) + ic * ir[..., None]
    pu = smooth(pupil_r + 0.01, pupil_r - 0.01, r)
    col = col * (1 - pu[..., None]) + 0.01 * pu[..., None]
    Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).save(path)


def build_eyes(dr, name='Eyes', radius=0.0122):
    """Globos oculares com a íris olhando para a frente (-Y), presos ao osso da cabeça."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    for E in (dr.eyeL, dr.eyeR):
        ret = bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=radius)
        vs = ret['verts']
        center = Vector(E) + Vector((0, 0.002, 0))
        for v in vs:
            v.co = v.co + center
        # UV planar de frente: a íris no centro do quadrado
        for f in {f for v in vs for f in v.link_faces}:
            for l in f.loops:
                d = (l.vert.co - center) / radius
                l[uv_layer].uv = (0.5 + d.x * 0.5 * (1 if d.y < 0 else 1), 0.5 + d.z * 0.5)
                if d.y > 0:  # metade de trás: esclera
                    l[uv_layer].uv = (0.02, 0.02)
        # córnea levemente saltada
        for v in vs:
            d = (v.co - center) / radius
            if d.y < -0.8:
                v.co.y -= (-(d.y) - 0.8) * radius * 0.45
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return o


# ------------------------------------------------------------------ cabelo em cards
def hair_texture(path, w=128, h=512, seed=2):
    rng = np.random.default_rng(seed)
    img = np.zeros((h, w, 4), np.float32)
    ys = np.arange(h) / h
    for k in range(70):
        x = rng.uniform(0, w); wid = rng.uniform(0.6, 1.6); bend = rng.uniform(-6, 6)
        length = rng.uniform(0.7, 1.0)
        xs = x + bend * ys ** 2
        col = rng.uniform(0.6, 1.25)
        X = np.arange(w)[None, :]
        prof = np.exp(-((X - xs[:, None]) / wid) ** 2)
        a = prof * (ys[:, None] < length) * smooth(length, length - 0.25, ys[:, None])
        img[..., 3] = np.maximum(img[..., 3], a)
        img[..., 0] = np.maximum(img[..., 0], a * col)
    lum = img[..., 0] / np.maximum(img[..., 3], 1e-3)
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = (np.clip(lum, 0, 1.3)[..., None] / 1.3 * 255).astype(np.uint8)
    out[..., 3] = (np.clip(img[..., 3] * 1.4, 0, 1) * 255).astype(np.uint8)
    Image.fromarray(out[::-1], 'RGBA').save(path)


def build_hair(dr, mesh_ob, name='Hair', count=3200, style=0, seed=5):
    """Cards de cabelo curto penteados para trás/lado, nascendo no couro cabeludo."""
    rng = np.random.default_rng(seed + style)
    me = mesh_ob.data
    me.calc_loop_triangles()
    co = dr.co
    nrm = np.empty(dr.nv * 3); me.vertices.foreach_get('normal', nrm); nrm = nrm.reshape(-1, 3)
    tris = np.array([t.vertices[:] for t in me.loop_triangles if t.material_index == 0])
    cen = co[tris].mean(1)
    sm = dr.scalp_mask(cen, soft=0.003)
    head = dr.region[tris].max(1) == SKIN
    tris = tris[(sm > 0.5) & head]
    A = np.linalg.norm(np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]]), axis=1) / 2
    pick = rng.choice(len(tris), count, p=A / A.sum())
    c = dr.head_center()
    crown = c + np.array([0.0, 0.055, 0.075])
    part_x = 0.025 if style == 0 else -0.02
    verts, faces, uvs = [], [], []
    for k, ti in enumerate(pick):
        t = tris[ti]
        w = rng.dirichlet((1, 1, 1))
        p = w @ co[t]
        n = w @ nrm[t]; n /= np.linalg.norm(n)
        rel = p - c
        # direção do penteado: do redemoinho para fora, franja varrida para o lado
        d = p - crown
        if rel[1] < -0.02 and rel[2] > 0.03:  # frente: para trás e para o lado da risca
            d = np.array([np.sign(p[0] - part_x + 1e-6) * 0.6, 0.6, 0.15])
        if rel[2] < 0.045:  # laterais e nuca: para baixo, rente
            d = np.array([0.0, 0.35, -1.0])
        d = d - n * (d @ n)
        d /= np.linalg.norm(d) + 1e-9
        d = d + rng.normal(0, 0.18, 3); d = d - n * (d @ n); d /= np.linalg.norm(d)
        side = np.cross(n, d)
        top = smooth(0.02, 0.08, rel[2])
        L = rng.uniform(0.025, 0.045) * (0.45 + 0.55 * top)
        wid = rng.uniform(0.008, 0.012)
        lift0 = 0.001; lift = rng.uniform(0.002, 0.006) * (0.4 + 0.8 * top)
        segs = 3
        base_i = len(verts)
        for s in range(segs + 1):
            f = s / segs
            q = p + d * L * f + n * (lift0 + lift * math.sin(f * math.pi * 0.8))
            ww = wid * (1 - 0.35 * f)
            verts.append(q - side * ww / 2); verts.append(q + side * ww / 2)
            uvs.append((0.0, f)); uvs.append((1.0, f))
        for s in range(segs):
            a = base_i + s * 2
            faces.append((a, a + 1, a + 3, a + 2))
    hme = bpy.data.meshes.new(name)
    hme.from_pydata([tuple(v) for v in verts], [], faces)
    uvl = hme.uv_layers.new(name='UVMap')
    loop_uv = [uvs[v] for f in faces for v in f]
    uvl.data.foreach_set('uv', np.array(loop_uv, np.float32).ravel())
    for p in hme.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, hme); bpy.context.collection.objects.link(o)
    return o


# ------------------------------------------------------------------ capacete
HELMET = dict(rx=0.124, ry_front=0.158, ry_back=0.162, rz=0.148, visor_az=60.0, visor_h=0.027, visor_z=0.000)


def _helmet_deform(x, y, z, c):
    H = HELMET
    ry = H['ry_front'] if y < 0 else H['ry_back']
    xx = x * H['rx'] * (1 - 0.12 * max(0.0, -y) * max(0.0, -z)) * (1 - 0.05 * max(0.0, y))
    yy = y * ry - 0.014 * max(0.0, -z) * max(0.0, -y)  # queixeira avança
    zz = z * H['rz'] * (1 + 0.03 * max(0.0, y))
    return Vector((xx, yy, zz)) + Vector(c)


def _visor_metric(az_deg, el):
    H = HELMET
    return (abs(az_deg) / H['visor_az']) ** 4 + ((el - H['visor_z']) / H['visor_h']) ** 4


def build_helmet(dr, name='Helmet'):
    """Capacete fechado de fórmula: casco alongado atrás, queixeira saliente, viseira separada
    (contorno arredondado e liso), borda de borracha no pescoço e aerofólio no topo.
    Cores por atributo de vértice 'mask' (R = cor do capacete, G = destaque, B = preto)."""
    c = dr.head_center() + np.array([0.0, 0.006, 0.014])
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=36, radius=1.0)
    for v in bm.verts:
        v.co = _helmet_deform(*v.co, c)
    cut = []
    for v in bm.verts:
        r = v.co - Vector(c)
        az = math.atan2(r.x, -r.y)
        zc = -0.112 - 0.024 * (0.5 + 0.5 * math.cos(az))
        if r.z < zc:
            cut.append(v)
    bmesh.ops.delete(bm, geom=cut, context='VERTS')
    bm.normal_update()
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=-0.009)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    cols = np.zeros((len(me.vertices), 4), np.float32); cols[:, 3] = 1
    for i, v in enumerate(me.vertices):
        r = np.array(v.co) - c
        az = math.degrees(math.atan2(r[0], -r[1])); el = r[2]
        zc = -0.112 - 0.024 * (0.5 + 0.5 * math.cos(math.radians(az)))
        black = float(smooth(zc + 0.014, zc + 0.009, el))
        if r[1] < 0.02:
            vm = _visor_metric(az, el)
            black = max(black, float(smooth(2.3, 1.3, vm)))
        band_z = 0.050 + 0.028 * (abs(az) / 180) ** 1.3
        wid = 0.010 + 0.008 * (abs(az) / 180)
        acc = float(smooth(wid, wid - 0.003, abs(el - band_z)))
        # topo com uma segunda faixa fina
        acc = max(acc, float(smooth(0.006, 0.004, abs(r[0]))) * float(smooth(0.09, 0.11, el)))
        acc *= (1 - black)
        cols[i, :3] = (max(0.0, 1 - acc - black), acc, black)
    ca = me.color_attributes.new('mask', 'FLOAT_COLOR', 'POINT')
    ca.data.foreach_set('color', cols.ravel())
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)

    # viseira: superfície paramétrica 2 mm à frente do casco, borda em superelipse
    H = HELMET
    rows, colsn = 14, 48
    vb = bmesh.new(); grid = []
    for j in range(rows + 1):
        el = H['visor_z'] + H['visor_h'] * (j / rows * 2 - 1) * 0.999
        k = 1 - ((el - H['visor_z']) / H['visor_h']) ** 4
        azmax = H['visor_az'] * max(k, 0) ** 0.25
        row = []
        for i in range(colsn + 1):
            az = math.radians(-azmax + 2 * azmax * i / colsn)
            sz = max(-0.999, min(0.999, el / H['rz']))
            cz = math.sqrt(1 - sz * sz)
            p = _helmet_deform(math.sin(az) * cz, -math.cos(az) * cz, sz, c)
            n = (p - Vector(c)).normalized()
            row.append(vb.verts.new(p + n * 0.0025))
        grid.append(row)
    for j in range(rows):
        for i in range(colsn):
            vb.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
    vm = bpy.data.meshes.new(name + '_visor'); vb.to_mesh(vm); vb.free()
    for p in vm.polygons:
        p.use_smooth = True
    vo = bpy.data.objects.new(name + '_visor', vm); bpy.context.collection.objects.link(vo)

    # aerofólio traseiro no topo
    sp = bmesh.new()
    bmesh.ops.create_cube(sp, size=1.0)
    rotm = Matrix.Rotation(math.radians(18), 3, 'X')
    for v in sp.verts:
        q = Vector((v.co.x * 0.17, v.co.y * 0.05, v.co.z * 0.008))
        if v.co.y > 0:
            q.z += 0.004
        v.co = rotm @ q + Vector(c) + Vector((0, 0.118, 0.104))
    spm = bpy.data.meshes.new(name + '_spoiler'); sp.to_mesh(spm); sp.free()
    so = bpy.data.objects.new(name + '_spoiler', spm); bpy.context.collection.objects.link(so)
    return o, so, vo, c


def bind_rigid(ob, rig_ob, bone='head'):
    ob.vertex_groups.clear()
    vg = ob.vertex_groups.new(name=bone)
    vg.add(list(range(len(ob.data.vertices))), 1.0, 'REPLACE')
    m = ob.modifiers.new('Armature', 'ARMATURE'); m.object = rig_ob
    ob.parent = rig_ob


def build_cap(dr, name='Cap'):
    """Boné da equipe (mecânicos): copa sobre o crânio e aba curva à frente. Cores por 'mask'."""
    c = dr.head_center() + np.array([0.0, 0.004, 0.030])
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=20, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co
        v.co = Vector((x * 0.100, y * (0.112 if y < 0 else 0.108), z * 0.094)) + Vector(c)
    cut = [v for v in bm.verts if (v.co - Vector(c)).z < -0.006 - 0.02 * max(0.0, (v.co - Vector(c)).y / 0.11)]
    bmesh.ops.delete(bm, geom=cut, context='VERTS')
    # aba
    rows = []
    for j in range(5):
        row = []
        for i in range(17):
            a = math.radians(-80 + 160 * i / 16)
            r = 0.098 + 0.058 * j / 4 * math.cos(a) ** 0.6
            row.append(bm.verts.new(Vector(c) + Vector((math.sin(a) * r * 1.0, -math.cos(a) * r * 1.12, -0.004 - 0.018 * (j / 4) ** 1.5))))
        rows.append(row)
    for j in range(4):
        for i in range(16):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    bm.normal_update()
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.004)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    cols = np.zeros((len(me.vertices), 4), np.float32); cols[:, 3] = 1
    for i, v in enumerate(me.vertices):
        r = np.array(v.co) - c
        brim = r[1] < -0.09 and r[2] < 0.004
        cols[i, :3] = (0, 1, 0) if brim else (1, 0, 0)
    ca = me.color_attributes.new('mask', 'FLOAT_COLOR', 'POINT')
    ca.data.foreach_set('color', cols.ravel())
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return o
