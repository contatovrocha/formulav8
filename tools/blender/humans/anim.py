"""
Animação por parâmetros: cada quadro é montado a partir de números (posição dos pés e das mãos,
inclinação do tronco, rotação da cabeça, posição dos objetos) e resolvido com IK de dois ossos.
As chaves de cada clipe só dizem o que muda; os números são interpolados por Catmull-Rom (movimento
contínuo, sem "parar em cada pose") e camadas procedurais somam respiração, balanço e microajustes.
Assim os pés ficam plantados, as mãos seguram de verdade o capacete/troféu/garrafa e nada desliza.

Referencial do personagem: X = esquerda dele, -Y = frente, Z = cima (Blender); origem no chão.
Ângulos em graus: pitch > 0 inclina para a frente, roll > 0 para a esquerda, yaw > 0 vira à esquerda.
"""
import bpy, math
import numpy as np
from mathutils import Vector, Matrix, Quaternion, Euler

FPS = 30

FINGERS = ('index', 'middle', 'ring', 'pinky')


def qchar(pitch=0.0, roll=0.0, yaw=0.0):
    return (Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Rotation(math.radians(roll), 4, 'Y')
            @ Matrix.Rotation(math.radians(pitch), 4, 'X'))


def about(M, pivot, R):
    return Matrix.Translation(pivot) @ R @ Matrix.Translation(-pivot) @ M


def vnorm(v):
    v = Vector(v)
    return v.normalized() if v.length > 1e-9 else Vector((0, 0, 1))


class Poser:
    def __init__(self, rig_ob, props=None):
        self.rig = rig_ob
        B = rig_ob.data.bones
        self.R = {b.name: b.matrix_local.copy() for b in B}
        self.Rinv = {k: v.inverted() for k, v in self.R.items()}
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in B}
        self.length = {b.name: b.length for b in B}
        order, seen = [], set()

        def visit(n):
            if n in seen:
                return
            p = self.parent[n]
            if p:
                visit(p)
            seen.add(n); order.append(n)
        for b in B:
            visit(b.name)
        self.order = order
        self.props = props or {}
        h = lambda n: self.R[n].translation.copy()
        self.rest_head = {n: h(n) for n in self.R}
        # mão: normal da palma no referencial do osso (aponta para o lado da palma)
        self.palm_local = {}
        for s in 'lr':
            hand = self.R[f'hand_{s}']
            fdir = (h(f'middle_02_{s}') - h(f'middle_01_{s}')).normalized()
            across = (h(f'index_01_{s}') - h(f'pinky_01_{s}')).normalized()
            n = fdir.cross(across).normalized()
            if s == 'r':
                n = -n
            self.palm_local[s] = (hand.to_3x3().inverted() @ n).normalized()
        self.defaults = self.standing()

    # -------------------------------------------------------------- pose padrão (em pé, relaxado)
    def standing(self):
        P = {'root': (0.0, 0.0, 0.0), 'pelvis': (0.0, 0.0, 0.0), 'prot': (0.0, 0.0, 0.0),
             'spine': (0.0, 0.0, 0.0), 'neck': (0.0, 0.0, 0.0), 'head': (0.0, 0.0, 0.0)}
        for s, sg in (('l', 1), ('r', -1)):
            S = self.rest_head[f'upperarm_{s}']
            a, b = self.length[f'upperarm_{s}'], self.length[f'lowerarm_{s}']
            u1 = vnorm((0.14 * sg, 0.05, -1)); u2 = vnorm((0.06 * sg, -0.30, -1))
            T = S + u1 * a + u2 * b
            P[f'hand_{s}'] = tuple(T)
            P[f'elbow_{s}'] = (0.5 * sg, 1.0, -0.3)
            P[f'fing_{s}'] = (0.04 * sg, -0.25, -1.0)
            P[f'palm_{s}'] = (-1.0 * sg, 0.15, 0.0)
            P[f'curl_{s}'] = 0.25; P[f'thumb_{s}'] = 0.2
            P[f'grip_{s}'] = 0.0
            P[f'clav_{s}'] = (0.0, 0.0)  # (sobe, à frente)
            A = self.rest_head[f'foot_{s}']
            P[f'foot_{s}'] = (0.115 * sg, A.y + 0.0, A.z)
            P[f'fyaw_{s}'] = 6.0 * sg; P[f'fpitch_{s}'] = 0.0; P[f'toe_{s}'] = 0.0
            P[f'knee_{s}'] = (0.15 * sg, -1.0, 0.0)
        for name in self.props:
            P[f'{name}_on'] = 1.0 if name == 'helmet' else 0.0
            P[f'{name}_pos'] = tuple(self.props[name]['rest'].translation)
            P[f'{name}_rot'] = (0.0, 0.0, 0.0)
        return P

    # -------------------------------------------------------------- avaliação de um quadro
    def evaluate(self, P):
        for k in list(P):
            if k.endswith(('_on', 'curl_l', 'curl_r', 'thumb_l', 'thumb_r')) or k.startswith('grip_'):
                if not isinstance(P[k], tuple):
                    P[k] = min(1.0, max(0.0, P[k]))
        rx, ry, ryaw = P['root']
        C = Matrix.Translation((rx, ry, 0)) @ Matrix.Rotation(math.radians(ryaw), 4, 'Z')
        Crot = C.to_3x3().to_4x4()
        self.C = C
        M = {}

        def inherit(n):
            p = self.parent[n]
            M[n] = (M[p] @ self.Rinv[p] @ self.R[n]) if p else (C @ self.R[n])

        def rotw(n, R):
            M[n] = about(M[n], M[n].translation.copy(), R)

        def wq(pitch, roll, yaw):
            return Crot @ qchar(pitch, roll, yaw) @ Crot.inverted()

        def cpt(v):
            return C @ Vector(v)

        def cdir(v):
            return (Crot.to_3x3() @ Vector(v)).normalized()

        def aim(n, d):
            cur = (M[n].to_3x3() @ Vector((0, 1, 0))).normalized()
            R = cur.rotation_difference(vnorm(d)).to_matrix().to_4x4()
            rotw(n, R)

        def roll_to(n, local_axis, want):
            """Gira o osso em torno do próprio eixo até local_axis apontar o mais perto de want."""
            m3 = M[n].to_3x3()
            y = (m3 @ Vector((0, 1, 0))).normalized()
            cur = (m3 @ local_axis); cur = (cur - y * cur.dot(y)).normalized()
            w = Vector(want); w = (w - y * w.dot(y))
            if w.length < 1e-6:
                return
            w.normalize()
            ang = math.atan2(cur.cross(w).dot(y), cur.dot(w))
            rotw(n, Matrix.Rotation(ang, 4, y))

        def ik2(up, lo, T, pole):
            S = M[up].translation.copy()
            a, b = self.length[up], self.length[lo]
            d = T - S
            dist = min(max(d.length, 1e-4), (a + b) * 0.9995)
            u = d.normalized()
            cosA = max(-1.0, min(1.0, (a * a + dist * dist - b * b) / (2 * a * dist)))
            pv = pole - u * pole.dot(u)
            pv = pv.normalized() if pv.length > 1e-6 else Vector((0, 0, 1))
            E = S + u * (a * cosA) + pv * (a * math.sqrt(max(0.0, 1 - cosA * cosA)))
            aim(up, E - S)
            inherit(lo); aim(lo, S + u * dist - E)

        for n in self.order:
            if n == 'Root':
                inherit(n); continue
            if n == 'pelvis':
                inherit(n)
                M[n] = Matrix.Translation(Crot @ Vector(P['pelvis'])) @ M[n]
                rotw(n, wq(*P['prot']))
                # tronco
                for i, sp in enumerate(('spine_01', 'spine_02', 'spine_03')):
                    inherit(sp)
                    f = (0.25, 0.35, 0.40)[i]
                    rotw(sp, wq(*(x * f for x in P['spine'])))
                inherit('neck_01'); rotw('neck_01', wq(*P['neck']))
                inherit('head'); rotw('head', wq(*P['head']))
                for s, sg in (('l', 1), ('r', -1)):
                    cl = f'clavicle_{s}'
                    inherit(cl)
                    up, fwd = P[f'clav_{s}']
                    rotw(cl, wq(-fwd * 0.0, -up * sg, fwd * sg))
                # pernas (IK até o tornozelo, pé no ângulo pedido)
                for s, sg in (('l', 1), ('r', -1)):
                    inherit(f'thigh_{s}')
                    T = cpt(P[f'foot_{s}'])
                    ik2(f'thigh_{s}', f'calf_{s}', T, cdir(P[f'knee_{s}']))
                    fo = f'foot_{s}'
                    inherit(fo)
                    rest_dir = (self.R[fo].to_3x3() @ Vector((0, 1, 0))).normalized()
                    rest_dir = Vector((0.0, rest_dir.y, rest_dir.z)).normalized()
                    d = qchar(P[f'fpitch_{s}'], 0, P[f'fyaw_{s}']).to_3x3() @ rest_dir
                    aim(fo, Crot.to_3x3() @ d)
                    roll_to(fo, self.R[fo].to_3x3().inverted() @ Vector((0, 0, 1)), Crot.to_3x3() @ Vector((0, 0, 1)))
                    b = f'ball_{s}'
                    inherit(b); rotw(b, Matrix.Rotation(math.radians(P[f'toe_{s}']), 4, (M[b].to_3x3() @ Vector((1, 0, 0))).normalized()))
                continue
            if n in M:
                continue
            p = self.parent[n]
            if p in M and n not in M and not n.startswith(('upperarm', 'lowerarm', 'hand', 'index', 'middle', 'ring', 'pinky', 'thumb')) and n not in self.props:
                inherit(n)

        # objetos (capacete, troféu, garrafa): na cabeça ou soltos no referencial do personagem
        PM = {}
        for name, spec in self.props.items():
            on = P[f'{name}_on']
            head_m = M[spec['bone']] @ self.Rinv[spec['bone']] @ spec['rest'] if spec.get('bone') in M else None
            free = C @ Matrix.Translation(Vector(P[f'{name}_pos'])) @ qchar(*P[f'{name}_rot'])
            if head_m is not None and on > 0:
                loc = free.translation.lerp(head_m.translation, on)
                q = free.to_quaternion().slerp(head_m.to_quaternion(), on)
                PM[name] = Matrix.Translation(loc) @ q.to_matrix().to_4x4()
            else:
                PM[name] = free

        # braços: IK até o alvo (ou ao ponto de pega do objeto), dedos e palma
        for s, sg in (('l', 1), ('r', -1)):
            inherit(f'upperarm_{s}')
            T = cpt(P[f'hand_{s}'])
            g = P[f'grip_{s}']
            grip = P.get(f'gripon_{s}')
            if grip and g > 0 and grip[0] in PM:
                Tg = PM[grip[0]] @ Vector(grip[1])
                T = T.lerp(Tg, g)
            ik2(f'upperarm_{s}', f'lowerarm_{s}', T, cdir(P[f'elbow_{s}']))
            h = f'hand_{s}'
            inherit(h)
            fd = cdir(P[f'fing_{s}']); pd = cdir(P[f'palm_{s}'])
            if grip and g > 0 and grip[0] in PM:
                c = PM[grip[0]].translation
                toward = (c - M[h].translation).normalized()
                pd = pd.lerp(toward, g).normalized()
                if len(grip) > 2:
                    fd = fd.lerp((PM[grip[0]].to_3x3() @ Vector(grip[2])).normalized(), g).normalized()
            aim(h, fd)
            roll_to(h, self.palm_local[s], pd)
            curl = P[f'curl_{s}']; th = P[f'thumb_{s}']
            hm = M[h].to_3x3()
            palm_w = (hm @ self.palm_local[s]).normalized()
            for f in FINGERS:
                for i, amt in zip((1, 2, 3), (55, 75, 50)):
                    bn = f'{f}_0{i}_{s}'
                    inherit(bn)
                    y = (M[bn].to_3x3() @ Vector((0, 1, 0))).normalized()
                    ax = y.cross(palm_w).normalized()
                    rotw(bn, Matrix.Rotation(math.radians(amt * curl), 4, ax))
            for i, amt in zip((1, 2, 3), (15, 30, 35)):
                bn = f'thumb_0{i}_{s}'
                inherit(bn)
                y = (M[bn].to_3x3() @ Vector((0, 1, 0))).normalized()
                ax = y.cross(palm_w).normalized()
                rotw(bn, Matrix.Rotation(math.radians(amt * th), 4, ax))
        for n in self.order:
            if n not in M and n not in self.props:
                inherit(n)
        for name in self.props:
            M[name] = PM[name]
        return M

    # -------------------------------------------------------------- grava no Action
    def apply(self, M):
        pose = self.rig.pose.bones
        for n in self.order:
            p = self.parent[n]
            if p:
                basis = (self.Rinv[n] @ self.R[p]) @ M[p].inverted() @ M[n]
            else:
                basis = self.Rinv[n] @ M[n]
            pb = pose[n]
            pb.rotation_mode = 'QUATERNION'
            loc, rot, _ = basis.decompose()
            pb.location = loc
            pb.rotation_quaternion = rot
            pb.scale = (1, 1, 1)


# ------------------------------------------------------------------ chaves → curvas
def _as_vec(v):
    return np.atleast_1d(np.asarray(v, dtype=np.float64))


def interpolate(keys, defaults, t):
    """keys: lista ordenada de (tempo, dict); cada chave herda os valores da anterior.
    Interpola cada parâmetro numérico por Catmull-Rom (tangentes com tempos desiguais)."""
    full = []
    cur = dict(defaults)
    for tk, d in keys:
        cur = dict(cur)
        for k, v in d.items():
            cur[k] = defaults.get(k) if v is None else v
        full.append((tk, cur))
    times = [k[0] for k in full]
    if t <= times[0]:
        return dict(full[0][1])
    if t >= times[-1]:
        return dict(full[-1][1])
    i = max(j for j in range(len(times)) if times[j] <= t)
    t0, t1 = times[i], times[i + 1]
    u = (t - t0) / (t1 - t0)
    A = full[i][1]; B = full[i + 1][1]
    Pm = full[i - 1][1] if i > 0 else A
    Pn = full[i + 2][1] if i + 2 < len(full) else B
    tm = times[i - 1] if i > 0 else t0 - (t1 - t0)
    tn = times[i + 2] if i + 2 < len(full) else t1 + (t1 - t0)
    out = {}
    for k, va in A.items():
        vb = B.get(k, va)
        if isinstance(va, str) or (isinstance(va, tuple) and va and isinstance(va[0], str)):
            out[k] = va if u < 0.5 else vb
            continue
        a = _as_vec(va); b = _as_vec(vb)
        pm = _as_vec(Pm.get(k, va)); pn = _as_vec(Pn.get(k, vb))
        hold = A.get('_hold', False)
        m0 = (b - pm) / (t1 - tm) * (t1 - t0) * 0.85
        m1 = (pn - a) / (tn - t0) * (t1 - t0) * 0.85
        if hold:
            m0 = m0 * 0; m1 = m1 * 0
        u2, u3 = u * u, u * u * u
        v = (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b + (u3 - u2) * m1
        out[k] = tuple(v) if isinstance(va, tuple) else float(v[0])
    return out


def add(P, k, d):
    v = P[k]
    if isinstance(v, tuple):
        P[k] = tuple(a + b for a, b in zip(v, d))
    else:
        P[k] = v + d


def bake(poser, name, keys, duration, layers=(), loop=False, fps=FPS):
    """Cria um Action com a animação amostrada quadro a quadro."""
    rig = poser.rig
    act = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = act
    if loop:
        # fecha o laço: a última chave repete a primeira e as tangentes casam
        first = keys[0][1]
        keys = list(keys) + [(duration, dict(first))]
    n = int(round(duration * fps))
    for f in range(n + 1):
        t = f / fps
        P = interpolate(keys, poser.defaults, t)
        for L in layers:
            for k, d in L(t, P).items():
                add(P, k, d)
        M = poser.evaluate(P)
        poser.apply(M)
        for pb in rig.pose.bones:
            pb.keyframe_insert('rotation_quaternion', frame=f + 1)
            if pb.name in ('Root', 'pelvis') or pb.name in poser.props:
                pb.keyframe_insert('location', frame=f + 1)
    act.use_fake_user = True
    try:
        slot = rig.animation_data.action_slot
    except Exception:
        slot = None
    return act


# ------------------------------------------------------------------ camadas procedurais
def breathing(rate=0.23, amp=1.0, phase=0.0):
    def L(t, P):
        b = math.sin((t * rate + phase) * math.tau)
        return {'spine': (-1.2 * amp * b, 0.0, 0.0), 'clav_l': (1.2 * amp * b, 0.0), 'clav_r': (1.2 * amp * b, 0.0),
                'neck': (0.6 * amp * b, 0.0, 0.0)}
    return L


def sway(amp=1.0, rate=0.11, phase=0.0):
    def L(t, P):
        a = math.sin((t * rate + phase) * math.tau); b = math.sin((t * rate * 1.7 + phase + 0.3) * math.tau)
        return {'pelvis': (0.006 * amp * a, 0.003 * amp * b, 0.0), 'prot': (0.0, -1.0 * amp * a, 0.6 * amp * b),
                'spine': (0.0, 0.8 * amp * a, -0.5 * amp * b)}
    return L


def micro(seed=0, amp=1.0):
    """Pequenos movimentos irregulares de cabeça e dedos (ninguém fica parado como estátua)."""
    rng = np.random.default_rng(seed)
    fr = rng.uniform(0.13, 0.41, 6); ph = rng.uniform(0, 6.28, 6)

    def L(t, P):
        n = [math.sin(t * fr[i] * math.tau + ph[i]) for i in range(6)]
        return {'head': (1.5 * amp * n[0], 1.2 * amp * n[1], 2.5 * amp * n[2]),
                'curl_l': 0.06 * amp * n[3], 'curl_r': 0.06 * amp * n[4], 'neck': (0.0, 0.0, 1.2 * amp * n[5])}
    return L
