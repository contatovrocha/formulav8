"""
Clipes de animação dos pilotos e mecânicos (chaves por parâmetro, ver anim.py).
Tempos em segundos. Referencial do personagem: X = esquerda, -Y = frente, Z = cima.

Cada clipe devolve (chaves, duração, camadas, loop). O jogo recebe também, em humans-clips.json,
os eventos de rosto (piscar, sorrir, gritar) e quais objetos aparecem em cada clipe.
"""
import math
from mathutils import Vector
import anim
from anim import breathing, sway, micro

# ------------------------------------------------------------------ pontos úteis
HELMET_CARRY = dict(helmet_on=0.0, helmet_pos=(0.255, -0.07, 0.92), helmet_rot=(8.0, -6.0, 10.0),
                    hand_l=(0.235, -0.12, 0.85), fing_l=(0.05, -0.6, -1.0), palm_l=(-0.6, 0.0, 0.8), curl_l=0.75, thumb_l=0.5,
                    elbow_l=(0.6, 1.0, 0.0), grip_l=0.0)
SIDE_L = (0.128, 0.0, -0.035)   # pega na lateral esquerda do capacete (referencial do capacete)
SIDE_R = (-0.128, 0.0, -0.035)


REST_R = {k: None for k in ('hand_r', 'fing_r', 'palm_r', 'elbow_r', 'curl_r', 'thumb_r')}
REST_L = {k: None for k in ('hand_l', 'fing_l', 'palm_l', 'elbow_l', 'curl_l', 'thumb_l')}
REST_ARMS = dict(REST_R, **REST_L)


def relaxed(**kw):
    d = {}
    d.update(kw)
    return d


def idle(seed=0):
    keys = [
        (0.0, relaxed(head=(-2.0, 0.0, 0.0))),
        (2.2, relaxed(head=(0.0, 0.0, 22.0), neck=(0.0, 0.0, 6.0))),          # olha para a esquerda
        (3.4, relaxed(head=(-3.0, 0.0, 18.0), pelvis=(0.012, 0.0, 0.0))),
        (5.2, relaxed(head=(2.0, 1.5, -14.0), neck=(0.0, 0.0, -5.0), pelvis=(-0.010, 0.0, 0.0))),
        (7.0, relaxed(head=(-1.0, 0.0, -4.0), curl_r=0.4)),
    ]
    return keys, 8.0, [breathing(), sway(), micro(seed)], True


def idle_helmet(seed=1):
    base = dict(HELMET_CARRY)
    keys = [
        (0.0, dict(base, head=(-2.0, 0.0, 4.0))),
        (2.0, dict(base, head=(1.0, -2.0, 25.0), neck=(0.0, 0.0, 6.0), pelvis=(0.010, 0.0, 0.0), prot=(0.0, -1.5, 4.0))),
        (4.2, dict(base, head=(-4.0, 0.0, -10.0), hand_r=(-0.16, -0.10, 1.02), fing_r=(0.3, -0.5, -0.6), palm_r=(1.0, 0.3, 0.3),
                   elbow_r=(-0.7, 1.0, -0.4), curl_r=0.35, pelvis=(-0.008, 0.0, 0.0))),   # mão na cintura
        (6.0, dict(base, head=(2.0, 1.0, -20.0), neck=(0.0, 0.0, -5.0), hand_r=(-0.16, -0.10, 1.02), fing_r=(0.3, -0.5, -0.6),
                   palm_r=(1.0, 0.3, 0.3), elbow_r=(-0.7, 1.0, -0.4), curl_r=0.35)),
        (7.5, dict(base, **REST_R, head=(-1.0, 0.0, 0.0))),
    ]
    return keys, 9.0, [breathing(phase=0.3), sway(0.8, phase=0.2), micro(seed)], True


def talk(seed=2):
    """Conversando com o engenheiro: capacete na mão esquerda, a direita gesticula."""
    base = dict(HELMET_CARRY)
    g1 = dict(hand_r=(-0.20, -0.30, 1.12), fing_r=(-0.2, -1.0, 0.2), palm_r=(0.3, 0.0, 1.0), elbow_r=(-0.8, 0.6, -0.6), curl_r=0.2, thumb_r=0.1)
    g2 = dict(hand_r=(-0.12, -0.34, 1.20), fing_r=(0.2, -1.0, 0.5), palm_r=(0.6, -0.2, 0.8), elbow_r=(-0.8, 0.6, -0.6), curl_r=0.45, thumb_r=0.3)
    g3 = dict(hand_r=(-0.24, -0.26, 1.06), fing_r=(-0.4, -1.0, -0.1), palm_r=(0.0, 0.0, 1.0), elbow_r=(-0.9, 0.5, -0.6), curl_r=0.1, thumb_r=0.0)
    keys = [
        (0.0, dict(base, head=(-3.0, 0.0, -12.0))),
        (0.8, dict(base, **g1, head=(2.0, 3.0, -15.0), spine=(2.0, 0.0, -6.0))),
        (1.5, dict(base, **g2, head=(-2.0, 0.0, -10.0))),
        (2.2, dict(base, **g3, head=(4.0, -2.0, -14.0), spine=(3.0, 0.0, -8.0))),
        (3.1, dict(base, **g1, head=(-1.0, 2.0, -8.0))),
        (3.9, dict(base, **g2, head=(1.0, 0.0, -16.0))),
        (4.8, dict(base, **REST_R, head=(-2.0, 0.0, -12.0), spine=(0.0, 0.0, -3.0))),
        (6.0, dict(base, head=(0.0, 0.0, -10.0))),
    ]
    return keys, 7.0, [breathing(0.27), sway(0.7), micro(seed, 0.8)], True


def helmet_on(seed=3):
    c = HELMET_CARRY
    lift = dict(grip_l=1.0, gripon_l=('helmet', SIDE_L), grip_r=1.0, gripon_r=('helmet', SIDE_R),
                elbow_l=(1.0, 0.2, -0.3), elbow_r=(-1.0, 0.2, -0.3), curl_l=0.55, curl_r=0.55, thumb_l=0.3, thumb_r=0.3,
                fing_l=(0.0, 0.0, 1.0), fing_r=(0.0, 0.0, 1.0))
    keys = [
        (0.0, dict(c, head=(-2.0, 0.0, 0.0))),
        (0.55, dict(c, head=(10.0, 0.0, 6.0), hand_r=(-0.02, -0.25, 1.0), elbow_r=(-0.8, 0.6, -0.3))),
        (0.9, dict(c, **lift, helmet_pos=(0.0, -0.30, 1.18), helmet_rot=(25.0, 0.0, 0.0), head=(14.0, 0.0, 0.0))),
        (1.35, dict(c, **lift, helmet_pos=(0.0, -0.22, 1.55), helmet_rot=(10.0, 0.0, 0.0), head=(-6.0, 0.0, 0.0))),
        (1.7, dict(c, **lift, helmet_pos=(0.0, -0.10, 1.86), helmet_rot=(-6.0, 0.0, 0.0), head=(6.0, 0.0, 0.0), clav_l=(6.0, 0.0), clav_r=(6.0, 0.0))),
        (2.05, dict(c, **lift, helmet_on=1.0, helmet_pos=(0.0, -0.04, 1.80), helmet_rot=(0.0, 0.0, 0.0), head=(4.0, 0.0, 0.0), clav_l=(4.0, 0.0), clav_r=(4.0, 0.0))),
        (2.3, dict(c, **lift, helmet_on=1.0, head=(-3.0, 3.0, 6.0))),
        (2.55, dict(c, **lift, helmet_on=1.0, head=(2.0, -3.0, -6.0))),
        (2.85, dict(c, helmet_on=1.0, grip_l=0.0, grip_r=0.0, hand_l=(0.06, -0.12, 1.50), hand_r=(-0.06, -0.12, 1.50),
                    fing_l=(-0.6, -0.2, 0.6), fing_r=(0.6, -0.2, 0.6), palm_l=(-0.5, 0.8, 0.0), palm_r=(0.5, 0.8, 0.0),
                    elbow_l=(1.0, 0.3, -0.5), elbow_r=(-1.0, 0.3, -0.5), curl_l=0.6, curl_r=0.6, head=(-6.0, 0.0, 0.0))),   # aperta a jugular
        (3.3, dict(c, helmet_on=1.0, grip_l=0.0, grip_r=0.0, hand_l=(0.05, -0.12, 1.49), hand_r=(-0.05, -0.12, 1.49),
                   fing_l=(-0.6, -0.2, 0.6), fing_r=(0.6, -0.2, 0.6), palm_l=(-0.5, 0.8, 0.0), palm_r=(0.5, 0.8, 0.0),
                   elbow_l=(1.0, 0.3, -0.5), elbow_r=(-1.0, 0.3, -0.5), curl_l=0.7, curl_r=0.7, head=(-4.0, 0.0, 0.0))),
        (3.9, dict(REST_ARMS, helmet_on=1.0, grip_l=0.0, grip_r=0.0, head=(0.0, 0.0, 0.0))),
        (4.4, dict(helmet_on=1.0, head=(-1.0, 0.0, 3.0))),
    ]
    return keys, 4.4, [breathing(0.3), micro(seed, 0.5)], False


def helmet_off(seed=4):
    c = HELMET_CARRY
    lift = dict(grip_l=1.0, gripon_l=('helmet', SIDE_L), grip_r=1.0, gripon_r=('helmet', SIDE_R),
                elbow_l=(1.0, 0.2, -0.3), elbow_r=(-1.0, 0.2, -0.3), curl_l=0.55, curl_r=0.55, thumb_l=0.3, thumb_r=0.3,
                fing_l=(0.0, 0.0, 1.0), fing_r=(0.0, 0.0, 1.0))
    keys = [
        (0.0, dict(helmet_on=1.0, head=(0.0, 0.0, 0.0))),
        (0.5, dict(lift, helmet_on=1.0, helmet_pos=(0.0, -0.04, 1.80), head=(3.0, 0.0, 0.0), clav_l=(4.0, 0.0), clav_r=(4.0, 0.0))),
        (0.85, dict(lift, helmet_on=1.0, helmet_pos=(0.0, -0.04, 1.80), head=(10.0, 0.0, 0.0), clav_l=(6.0, 0.0), clav_r=(6.0, 0.0))),
        (1.25, dict(lift, helmet_on=0.0, helmet_pos=(0.0, -0.12, 1.92), helmet_rot=(-12.0, 0.0, 0.0), head=(16.0, 0.0, 0.0), clav_l=(7.0, 0.0), clav_r=(7.0, 0.0))),
        (1.6, dict(lift, helmet_on=0.0, helmet_pos=(0.0, -0.33, 1.42), helmet_rot=(20.0, 0.0, 0.0), head=(-8.0, 0.0, 0.0))),
        # sacode a cabeça e passa a mão no cabelo
        (1.9, dict(c, helmet_pos=(0.20, -0.22, 1.10), helmet_rot=(10.0, 0.0, 10.0), grip_l=1.0, gripon_l=('helmet', SIDE_L),
                   hand_r=(-0.06, -0.02, 1.86), fing_r=(1.0, 0.6, 0.0), palm_r=(0.0, 0.0, -1.0), elbow_r=(-1.0, 0.0, 0.3), curl_r=0.15,
                   head=(-6.0, 0.0, 10.0))),
        (2.25, dict(c, helmet_pos=(0.22, -0.16, 1.02), grip_l=0.6, gripon_l=('helmet', SIDE_L),
                    hand_r=(-0.02, 0.06, 1.85), fing_r=(1.0, 0.8, -0.2), palm_r=(0.0, 0.0, -1.0), elbow_r=(-1.0, 0.0, 0.3), curl_r=0.2,
                    head=(4.0, 0.0, -10.0))),
        (2.7, dict(c, **REST_R, grip_l=0.0, head=(-2.0, 0.0, 6.0))),
        (3.3, dict(c, head=(0.0, 0.0, 0.0))),
    ]
    return keys, 3.3, [breathing(0.3), micro(seed, 0.5)], False


# ------------------------------------------------------------------ carro: entrar e sentar
# Referencial do carro no Blender: frente = -Y, esquerda = +X, chão z = 0. Volante em (0,-0.45,0.66),
# capacete do piloto sentado perto de (0,-0.18,0.74) (mesmos números do CarModel do jogo).
REST_PELVIS = Vector((0.0, -0.007, 0.951))


def to_char(p, root):
    x, y, yaw = root
    c, s_ = math.cos(math.radians(-yaw)), math.sin(math.radians(-yaw))
    dx, dy = p[0] - x, p[1] - y
    return (c * dx - s_ * dy, s_ * dx + c * dy, p[2])


def dir_char(d, root):
    yaw = root[2]
    c, s_ = math.cos(math.radians(-yaw)), math.sin(math.radians(-yaw))
    return (c * d[0] - s_ * d[1], s_ * d[0] + c * d[1], d[2])


def carkey(root, pelvis=None, feet=None, hands=None, **kw):
    d = dict(kw, root=root)
    if pelvis is not None:
        pc = to_char(pelvis, root)
        d['pelvis'] = (pc[0] - REST_PELVIS.x, pc[1] - REST_PELVIS.y, pc[2] - REST_PELVIS.z)
    if feet is not None:
        d['foot_l'] = to_char(feet[0], root); d['foot_r'] = to_char(feet[1], root)
    if hands is not None:
        d['hand_l'] = to_char(hands[0], root); d['hand_r'] = to_char(hands[1], root)
    for k in ('elbow_l', 'elbow_r', 'knee_l', 'knee_r', 'fing_l', 'fing_r', 'palm_l', 'palm_r'):
        if k in kw:
            d[k] = dir_char(kw[k], root)
    return d


WHEEL = ((0.150, -0.43, 0.64), (-0.150, -0.43, 0.64))
SEATED = dict(pelvis=(0.0, -0.40, 0.27), feet=((0.085, -1.22, 0.22), (-0.085, -1.22, 0.22)), hands=WHEEL,
              prot=(-48.0, 0.0, 0.0), spine=(14.0, 0.0, 0.0), neck=(16.0, 0.0, 0.0), head=(14.0, 0.0, 0.0),
              knee_l=(0.2, -0.3, 1.0), knee_r=(-0.2, -0.3, 1.0), fpitch_l=-35.0, fpitch_r=-35.0,
              elbow_l=(1.0, 0.0, -0.6), elbow_r=(-1.0, 0.0, -0.6), fing_l=(-0.3, -0.2, 1.0), fing_r=(0.3, -0.2, 1.0),
              palm_l=(-1.0, -0.2, 0.0), palm_r=(1.0, -0.2, 0.0), curl_l=0.85, curl_r=0.85, thumb_l=0.6, thumb_r=0.6)


def seated(seed=5):
    keys = [(0.0, carkey((0.0, 0.0, 0.0), **SEATED)),
            (1.6, carkey((0.0, 0.0, 0.0), **dict(SEATED, head=(12.0, 0.0, 8.0)))),
            (3.0, carkey((0.0, 0.0, 0.0), **dict(SEATED, head=(16.0, 2.0, -5.0))))]
    return keys, 4.0, [breathing(0.3, 0.6)], True


def climb_in(seed=6):
    R0 = (0.82, -0.28, -90.0); R1 = (0.64, -0.28, -90.0); R2 = (0.45, -0.28, -90.0); R3 = (0.10, -0.30, -90.0)
    R4 = (0.02, -0.30, 0.0); R5 = (0.0, 0.0, 0.0)
    rim = ((0.30, -0.62, 0.74), (0.30, 0.08, 0.76))
    hand_rim = dict(curl_l=0.7, curl_r=0.7, palm_l=(0, 0, -1), palm_r=(0, 0, -1), fing_l=(-1, 0, -0.2), fing_r=(-1, 0, -0.2),
                    elbow_l=(1, 0, 0.3), elbow_r=(1, 0, 0.3))
    keys = [
        (0.0, carkey(R0, pelvis=(0.82, -0.28, 0.951), feet=((0.82, -0.40, 0.075), (0.82, -0.16, 0.075)), head=(8.0, 0.0, 0.0))),
        (0.6, carkey(R1, pelvis=(0.66, -0.28, 0.93), feet=((0.66, -0.40, 0.075), (0.68, -0.16, 0.075)), hands=rim, prot=(18.0, 0.0, 0.0),
                     head=(10.0, 0.0, 0.0), knee_l=(-1, 0, 0), knee_r=(-1, 0, 0), **hand_rim)),
        (1.15, carkey(R1, pelvis=(0.64, -0.28, 0.98), feet=((0.42, -0.42, 0.56), (0.68, -0.16, 0.075)), hands=rim, prot=(22.0, 0.0, 0.0),
                      knee_l=(-1, 0, 0.6), knee_r=(-1, 0, 0), **hand_rim)),
        (1.75, carkey(R2, pelvis=(0.46, -0.28, 1.28), feet=((0.42, -0.42, 0.56), (0.56, -0.14, 0.62)), hands=rim, prot=(24.0, 0.0, 0.0),
                      knee_l=(-1, 0, 0.6), knee_r=(-1, 0, 0.6), **hand_rim)),
        (2.35, carkey(R3, pelvis=(0.10, -0.30, 1.08), feet=((0.03, -0.44, 0.17), (0.05, -0.18, 0.17)), hands=rim, prot=(10.0, 0.0, 0.0),
                      knee_l=(-1, 0, 0), knee_r=(-1, 0, 0), **hand_rim)),
        (2.85, carkey(R4, pelvis=(0.0, -0.30, 1.06), feet=((0.10, -0.34, 0.17), (-0.10, -0.30, 0.17)),
                      hands=((0.27, -0.42, 0.76), (-0.27, -0.42, 0.76)), prot=(8.0, 0.0, 0.0),
                      knee_l=(0.1, -1, 0), knee_r=(-0.1, -1, 0), curl_l=0.7, curl_r=0.7, palm_l=(0, 0, -1), palm_r=(0, 0, -1),
                      fing_l=(0, -1, -0.3), fing_r=(0, -1, -0.3), elbow_l=(1, 0.3, 0), elbow_r=(-1, 0.3, 0))),
        (3.6, carkey(R5, pelvis=(0.0, -0.36, 0.55), feet=((0.09, -0.80, 0.22), (-0.09, -0.80, 0.22)),
                     hands=((0.25, -0.40, 0.74), (-0.25, -0.40, 0.74)), prot=(-20.0, 0.0, 0.0), spine=(8.0, 0.0, 0.0),
                     knee_l=(0.2, -0.5, 1.0), knee_r=(-0.2, -0.5, 1.0), fpitch_l=-20.0, fpitch_r=-20.0,
                     curl_l=0.7, curl_r=0.7, palm_l=(0, 0, -1), palm_r=(0, 0, -1), fing_l=(0.2, -1, -0.3), fing_r=(-0.2, -1, -0.3),
                     elbow_l=(1, 0.3, 0), elbow_r=(-1, 0.3, 0))),
        (4.3, carkey(R5, **SEATED)),
        (4.8, carkey(R5, **SEATED)),
    ]
    return keys, 4.8, [breathing(0.35, 0.6)], False


def climb_out(seed=11):
    """Fim da corrida: levanta do cockpit apoiado nas bordas e sobe no chassi à frente (y=-0.55, z=0.56),
    terminando com os punhos para o alto na mesma pose do início de 'celebrate'."""
    R5 = (0.0, 0.0, 0.0); RT = (0.0, -0.55, 0.0); top = 0.56
    rim = ((0.27, -0.36, 0.76), (-0.27, -0.36, 0.76))
    push = dict(curl_l=0.6, curl_r=0.6, palm_l=(0, 0, -1), palm_r=(0, 0, -1), fing_l=(0, -1, -0.3), fing_r=(0, -1, -0.3),
                elbow_l=(1, 0.3, 0), elbow_r=(-1, 0.3, 0))
    keys = [
        (0.0, carkey(R5, **SEATED)),
        (0.35, carkey(R5, **dict(SEATED, head=(-4.0, 0.0, 0.0)))),
        (0.85, carkey(R5, pelvis=(0.0, -0.34, 0.50), feet=((0.09, -0.78, 0.22), (-0.09, -0.78, 0.22)), hands=rim,
                      prot=(-10.0, 0.0, 0.0), spine=(14.0, 0.0, 0.0), head=(-4.0, 0.0, 0.0),
                      knee_l=(0.2, -0.5, 1.0), knee_r=(-0.2, -0.5, 1.0), **push)),
        (1.4, carkey(R5, pelvis=(0.0, -0.30, 1.04), feet=((0.10, -0.40, 0.22), (-0.10, -0.40, 0.22)), hands=rim,
                     prot=(12.0, 0.0, 0.0), head=(-6.0, 0.0, 0.0), knee_l=(0.1, -1, 0), knee_r=(-0.1, -1, 0), **push)),
        (2.0, carkey(R5, pelvis=(0.0, -0.42, 1.26), feet=((0.11, -0.60, 0.65), (-0.10, -0.40, 0.22)),
                     hands=((0.34, -0.50, 0.80), (-0.27, -0.36, 0.76)), prot=(18.0, 0.0, 0.0), head=(-8.0, 0.0, 0.0),
                     knee_l=(0.1, -1, 0.5), knee_r=(-0.1, -1, 0), **push)),
        (2.6, carkey(RT, pelvis=(0.0, -0.56, top + REST_PELVIS.z - 0.03), feet=((0.115, -0.57, top + 0.075), (-0.115, -0.57, top + 0.075)),
                     hands=((0.30, -0.62, top + 1.05), (-0.30, -0.62, top + 1.05)), prot=(4.0, 0.0, 0.0), head=(-8.0, 0.0, 0.0),
                     curl_l=0.9, curl_r=0.9, fing_l=(0.1, 0, 1), fing_r=(-0.1, 0, 1), palm_l=(0, -1, 0), palm_r=(0, -1, 0),
                     elbow_l=(1, 0.3, -0.4), elbow_r=(-1, 0.3, -0.4))),
        (3.1, carkey(RT, pelvis=(REST_PELVIS.x, REST_PELVIS.y - 0.55, REST_PELVIS.z + top),
                     feet=((0.115, -0.57, top + 0.075), (-0.115, -0.57, top + 0.075)),
                     hands=((0.26, -0.65, top + 2.02), (-0.26, -0.65, top + 2.02)), head=(-12.0, 0.0, 0.0), spine=(-6.0, 0.0, 0.0),
                     fing_l=(0.1, 0.0, 1.0), fing_r=(-0.1, 0.0, 1.0), palm_l=(0.0, -1.0, 0.0), palm_r=(0.0, -1.0, 0.0),
                     curl_l=1.0, curl_r=1.0, thumb_l=0.9, thumb_r=0.9, elbow_l=(1.0, 0.3, -0.2), elbow_r=(-1.0, 0.3, -0.2))),
    ]
    return keys, 3.1, [breathing(0.4, 0.7)], False


# ------------------------------------------------------------------ comemoração
FISTS = dict(hand_l=(0.26, -0.10, 2.02), hand_r=(-0.26, -0.10, 2.02), fing_l=(0.1, 0.0, 1.0), fing_r=(-0.1, 0.0, 1.0),
             palm_l=(0.0, -1.0, 0.0), palm_r=(0.0, -1.0, 0.0), curl_l=1.0, curl_r=1.0, thumb_l=0.9, thumb_r=0.9,
             elbow_l=(1.0, 0.3, -0.2), elbow_r=(-1.0, 0.3, -0.2))


def celebrate(seed=7):
    f0 = dict(foot_l=(0.115, -0.02, 0.075), foot_r=(-0.115, -0.02, 0.075))
    keys = [
        (0.0, dict(FISTS, **f0, pelvis=(0.0, 0.0, 0.0), head=(-12.0, 0.0, 0.0), spine=(-6.0, 0.0, 0.0))),
        (0.35, dict(dict(FISTS, **f0), pelvis=(0.0, -0.02, -0.14), prot=(14.0, 0.0, 0.0), spine=(10.0, 0.0, 0.0), head=(-8.0, 0.0, 0.0),
                    hand_l=(0.30, -0.22, 1.55), hand_r=(-0.30, -0.22, 1.55))),
        (0.62, dict(FISTS, foot_l=(0.115, 0.0, 0.30), foot_r=(-0.115, 0.0, 0.32), fpitch_l=25.0, fpitch_r=25.0,
                    pelvis=(0.0, 0.0, 0.24), prot=(-4.0, 0.0, 0.0), spine=(-12.0, 0.0, 0.0), head=(-20.0, 0.0, 0.0))),
        (0.9, dict(dict(FISTS, **f0), pelvis=(0.0, -0.01, -0.10), prot=(10.0, 0.0, 0.0), spine=(6.0, 0.0, 0.0), head=(-6.0, 0.0, 0.0),
                   fpitch_l=0.0, fpitch_r=0.0, hand_l=(0.34, -0.20, 1.78), hand_r=(-0.34, -0.20, 1.78))),
        (1.25, dict(FISTS, **f0, pelvis=(0.0, 0.0, 0.0), prot=(0.0, 0.0, 0.0), head=(-15.0, 0.0, 10.0), spine=(-8.0, 0.0, 6.0))),
    ]
    return keys, 1.6, [micro(seed, 0.6)], True


def wave(seed=8):
    up = dict(hand_r=(-0.42, -0.12, 1.78), fing_r=(-0.2, 0.0, 1.0), palm_r=(0.0, -1.0, 0.0), curl_r=0.05, thumb_r=0.0, elbow_r=(-1.0, 0.4, -0.5))
    keys = [
        (0.0, dict(up, head=(-6.0, 0.0, -8.0))),
        (0.4, dict(up, hand_r=(-0.30, -0.14, 1.83), fing_r=(0.3, 0.0, 1.0), head=(-6.0, 0.0, -14.0))),
        (0.8, dict(up, head=(-5.0, 0.0, -18.0))),
        (1.2, dict(up, hand_r=(-0.30, -0.14, 1.83), fing_r=(0.3, 0.0, 1.0), head=(-7.0, 0.0, -10.0))),
        (1.8, dict(up, head=(-6.0, 0.0, -4.0))),
    ]
    return keys, 2.4, [breathing(0.3), sway(0.6)], True


def anthem(seed=9):
    clasp = dict(hand_l=(0.03, -0.17, 0.90), hand_r=(-0.03, -0.17, 0.92), fing_l=(-0.6, -0.3, -0.8), fing_r=(0.6, -0.3, -0.8),
                 palm_l=(-1.0, 0.3, 0.0), palm_r=(1.0, 0.3, 0.0), curl_l=0.5, curl_r=0.6, elbow_l=(0.6, 1.0, 0.0), elbow_r=(-0.6, 1.0, 0.0))
    keys = [(0.0, dict(clasp, head=(-10.0, 0.0, 0.0))), (3.0, dict(clasp, head=(-12.0, 1.0, 4.0))), (6.0, dict(clasp, head=(-9.0, 0.0, -3.0)))]
    return keys, 8.0, [breathing(0.25), sway(0.5), micro(seed, 0.4)], True


def trophy(seed=10):
    gr = dict(grip_l=1.0, gripon_l=('trophy', (0.0, 0.015, 0.16), (0.0, 0.0, 1.0)), grip_r=1.0, gripon_r=('trophy', (0.0, -0.01, -0.03), (0.0, 0.0, 1.0)),
              curl_l=0.85, curl_r=0.8, thumb_l=0.7, thumb_r=0.7, elbow_l=(1.0, 0.5, -0.3), elbow_r=(-1.0, 0.5, -0.3), trophy_on=0.0)
    keys = [
        (0.0, dict(gr, trophy_pos=(0.0, -0.30, 1.05), trophy_rot=(0.0, 0.0, 0.0), head=(12.0, 0.0, 0.0))),
        (0.9, dict(gr, trophy_pos=(0.0, -0.28, 1.15), head=(6.0, 0.0, 0.0))),
        (1.6, dict(gr, trophy_pos=(0.0, -0.12, 1.95), trophy_rot=(-8.0, 0.0, 0.0), head=(-24.0, 0.0, 0.0), spine=(-8.0, 0.0, 0.0),
                   clav_l=(10.0, 0.0), clav_r=(10.0, 0.0))),
        (2.0, dict(gr, trophy_pos=(0.04, -0.12, 2.05), trophy_rot=(-8.0, 6.0, 0.0), head=(-26.0, 0.0, 4.0), spine=(-9.0, 2.0, 0.0),
                   clav_l=(12.0, 0.0), clav_r=(12.0, 0.0))),
        (2.4, dict(gr, trophy_pos=(-0.04, -0.12, 1.96), trophy_rot=(-8.0, -6.0, 0.0), head=(-24.0, 0.0, -4.0), spine=(-8.0, -2.0, 0.0),
                   clav_l=(10.0, 0.0), clav_r=(10.0, 0.0))),
        (2.8, dict(gr, trophy_pos=(0.04, -0.12, 2.05), trophy_rot=(-8.0, 6.0, 0.0), head=(-26.0, 0.0, 6.0), spine=(-9.0, 2.0, 0.0),
                   clav_l=(12.0, 0.0), clav_r=(12.0, 0.0))),
        (3.3, dict(gr, trophy_pos=(0.0, -0.12, 1.95), trophy_rot=(-8.0, 0.0, 0.0), head=(-22.0, 0.0, 0.0), spine=(-8.0, 0.0, 0.0),
                   clav_l=(10.0, 0.0), clav_r=(10.0, 0.0))),
    ]
    return keys, 4.0, [micro(seed, 0.5)], True


def spray(seed=11):
    gr = dict(grip_r=1.0, gripon_r=('bottle', (0.0, 0.0, 0.08), (0.0, 0.0, 1.0)), grip_l=1.0, gripon_l=('bottle', (0.0, 0.0, 0.24), (0.0, 0.0, 1.0)),
              curl_l=0.85, curl_r=0.9, thumb_l=0.9, thumb_r=0.7, elbow_l=(1.0, 0.3, -0.4), elbow_r=(-1.0, 0.6, -0.4), bottle_on=0.0)
    keys = [
        (0.0, dict(gr, bottle_pos=(0.0, -0.30, 1.10), bottle_rot=(0.0, 0.0, 0.0), head=(8.0, 0.0, 0.0))),
        (0.15, dict(gr, bottle_pos=(0.0, -0.30, 1.22), head=(8.0, 0.0, 0.0))),
        (0.3, dict(gr, bottle_pos=(0.0, -0.30, 1.04), head=(8.0, 0.0, 0.0))),
        (0.45, dict(gr, bottle_pos=(0.0, -0.30, 1.22), head=(8.0, 0.0, 0.0))),
        (0.6, dict(gr, bottle_pos=(0.0, -0.30, 1.04), head=(8.0, 0.0, 0.0))),
        (1.0, dict(gr, bottle_pos=(0.0, -0.36, 1.30), bottle_rot=(70.0, 0.0, 0.0), head=(-4.0, 0.0, 0.0), spine=(-4.0, 0.0, 0.0))),
        (1.8, dict(gr, bottle_pos=(0.12, -0.34, 1.32), bottle_rot=(70.0, 0.0, 28.0), head=(-4.0, 0.0, 22.0), spine=(-4.0, 0.0, 12.0))),
        (2.8, dict(gr, bottle_pos=(-0.12, -0.34, 1.32), bottle_rot=(70.0, 0.0, -28.0), head=(-4.0, 0.0, -22.0), spine=(-4.0, 0.0, -12.0))),
        (3.6, dict(gr, bottle_pos=(0.0, -0.36, 1.36), bottle_rot=(80.0, 0.0, 0.0), head=(-8.0, 0.0, 0.0), spine=(-6.0, 0.0, 0.0))),
    ]
    return keys, 4.2, [micro(seed, 0.5)], False


# ------------------------------------------------------------------ mecânicos
def mech_idle(seed=12):
    crossed = dict(hand_l=(-0.10, -0.20, 1.17), hand_r=(0.10, -0.18, 1.20), fing_l=(-1.0, 0.2, 0.1), fing_r=(1.0, 0.2, 0.0),
                   palm_l=(0.0, 1.0, 0.2), palm_r=(0.0, 1.0, -0.2), curl_l=0.5, curl_r=0.5, elbow_l=(1.0, 0.0, -1.0), elbow_r=(-1.0, 0.0, -1.0))
    keys = [(0.0, dict(crossed, head=(0.0, 0.0, 8.0))), (2.5, dict(crossed, head=(4.0, 0.0, 28.0), pelvis=(0.012, 0.0, 0.0))),
            (5.0, dict(crossed, head=(-2.0, 0.0, -16.0), pelvis=(-0.01, 0.0, 0.0))), (7.0, dict(crossed, head=(2.0, 0.0, 0.0), pelvis=(0.0, 0.0, 0.0)))]
    return keys, 8.0, [breathing(), sway(), micro(seed)], True


def mech_kneel(seed=13):
    k = dict(pelvis=(0.0, 0.02, -0.48), prot=(16.0, 0.0, 0.0), spine=(12.0, 0.0, 0.0),
             foot_l=(0.14, -0.30, 0.075), foot_r=(-0.12, 0.42, 0.10), fpitch_r=60.0, toe_r=-50.0,
             knee_l=(0.2, -1.0, 0.4), knee_r=(-0.1, -1.0, -0.6),
             hand_l=(0.12, -0.50, 0.55), hand_r=(-0.08, -0.50, 0.52), fing_l=(0.0, -1.0, 0.0), fing_r=(0.0, -1.0, 0.0),
             palm_l=(-1.0, 0.0, 0.0), palm_r=(1.0, 0.0, 0.0), curl_l=0.85, curl_r=0.9, elbow_l=(1.0, 0.5, -1.0), elbow_r=(-1.0, 0.5, -1.0),
             head=(10.0, 0.0, 0.0))
    keys = [(0.0, k), (1.5, dict(k, head=(4.0, 0.0, 15.0))), (3.0, dict(k, head=(12.0, 0.0, -6.0)))]
    return keys, 4.0, [breathing(0.3, 0.8), micro(seed, 0.6)], True


def mech_clap(seed=14):
    a = dict(hand_l=(0.03, -0.32, 1.25), hand_r=(-0.03, -0.32, 1.26), fing_l=(-0.3, -1.0, 0.6), fing_r=(0.3, -1.0, 0.6),
             palm_l=(-1.0, 0.0, 0.0), palm_r=(1.0, 0.0, 0.0), curl_l=0.1, curl_r=0.1, elbow_l=(1.0, 0.5, -0.8), elbow_r=(-1.0, 0.5, -0.8))
    b = dict(a, hand_l=(0.13, -0.33, 1.26), hand_r=(-0.13, -0.33, 1.27))
    keys = [(0.0, dict(a, head=(-4.0, 0.0, 0.0))), (0.25, b), (0.5, a), (0.75, b), (1.0, dict(a, head=(-6.0, 0.0, 8.0))), (1.25, b), (1.5, a), (1.75, b)]
    return keys, 2.0, [breathing(0.3)], True


# ------------------------------------------------------------------ pit stop (coreografia real)
# Clipes "de trilho": o jogo toca cada um parado (timeScale 0) e posiciona o tempo pelo cronômetro da
# parada (pitCrew.ts), então cada marco do clipe cai no instante certo de cada parada, rápida ou lenta.
# Marcos (s do clipe) anotados em cada função; o mapa do jogo fica em src/game/pitBoxes.ts (TRACKS).
def D(*ds, **kw):
    out = {}
    for d in ds:
        out.update(d)
    out.update(kw)
    return out


KNEEL = D(pelvis=(0.0, 0.02, -0.48), prot=(16.0, 0.0, 0.0), spine=(12.0, 0.0, 0.0),
             foot_l=(0.14, -0.30, 0.075), foot_r=(-0.12, 0.42, 0.10), fpitch_r=60.0, toe_r=-50.0,
             knee_l=(0.2, -1.0, 0.4), knee_r=(-0.1, -1.0, -0.6))
STAND_FEET = D(pelvis=(0.0, 0.0, 0.0), prot=(0.0, 0.0, 0.0), spine=(0.0, 0.0, 0.0),
                  foot_l=(0.13, 0.0, 0.075), foot_r=(-0.13, 0.0, 0.075), fpitch_r=0.0, toe_r=0.0,
                  knee_l=(0.15, -1.0, 0.0), knee_r=(-0.15, -1.0, 0.0))
GUN_R = D(fing_r=(0.0, -1.0, 0.0), palm_r=(1.0, 0.0, 0.0), curl_r=0.95, thumb_r=0.8, elbow_r=(-1.0, 0.4, -1.0))
SUP_L = D(fing_l=(0.0, -1.0, 0.2), palm_l=(-1.0, 0.0, 0.0), curl_l=0.8, thumb_l=0.6, elbow_l=(1.0, 0.4, -1.0))


def mech_gun(seed=15):
    """Pistola: 0 prontidão · 0,30 encaixa na porca · 0,30–0,50 solta (tranco da pistola) · 0,62 recua
    · 1,00 encaixa de novo · 1,00–1,25 aperta · 1,40 braço esquerdo para cima (roda pronta) · 2,0 fim."""
    on = D(KNEEL, GUN_R, SUP_L, hand_r=(-0.02, -0.50, 0.50), hand_l=(0.08, -0.44, 0.53), head=(16.0, 0.0, 0.0))
    buzz = lambda d: D(on, hand_r=(-0.02 + d, -0.49, 0.50 + d), spine=(12.0, d * 60, 0.0))
    back = D(on, hand_r=(-0.10, -0.30, 0.62), hand_l=(0.12, -0.36, 0.58), spine=(8.0, 0.0, 0.0), head=(10.0, 0.0, -6.0))
    up = D(on, hand_l=(0.20, -0.12, 1.50), fing_l=(0.0, 0.0, 1.0), palm_l=(0.0, -1.0, 0.0), elbow_l=(1.0, 0.0, 0.0), curl_l=0.05, thumb_l=0.0,
              hand_r=(-0.08, -0.40, 0.56), spine=(4.0, 0.0, 0.0), head=(-4.0, 0.0, 10.0))
    keys = [
        (0.0, D(KNEEL, GUN_R, SUP_L, hand_r=(-0.06, -0.40, 0.62), hand_l=(0.10, -0.38, 0.60), head=(10.0, 0.0, 0.0))),
        (0.30, on), (0.35, buzz(0.012)), (0.40, buzz(-0.01)), (0.45, buzz(0.012)), (0.50, on),
        (0.62, back), (0.90, back),
        (1.00, on), (1.06, buzz(0.012)), (1.12, buzz(-0.01)), (1.18, buzz(0.012)), (1.25, on),
        (1.40, up), (1.75, D(up, head=(-6.0, 0.0, 22.0))), (2.0, up),
    ]
    return keys, 2.0, [breathing(0.4, 0.5)], False


def mech_tyre_off(seed=16):
    """Tira o pneu: 0 prontidão · 0,30 mãos no pneu · 0,70 pneu fora (puxa) · 1,20 de pé com o pneu
    · 1,60 recuou com ele · 2,2 fim. Mãos a ±0,30 m (lados do pneu)."""
    grip = D(fing_l=(0.0, -0.6, 0.6), fing_r=(0.0, -0.6, 0.6), palm_l=(-1.0, 0.0, 0.0), palm_r=(1.0, 0.0, 0.0),
                curl_l=0.85, curl_r=0.85, thumb_l=0.5, thumb_r=0.5, elbow_l=(1.0, 0.6, -0.6), elbow_r=(-1.0, 0.6, -0.6))
    keys = [
        (0.0, D(KNEEL, grip, hand_l=(0.30, -0.36, 0.60), hand_r=(-0.30, -0.36, 0.60), curl_l=0.3, curl_r=0.3, head=(12.0, 0.0, 0.0))),
        (0.30, D(KNEEL, grip, hand_l=(0.30, -0.52, 0.52), hand_r=(-0.30, -0.52, 0.52), spine=(18.0, 0.0, 0.0), head=(16.0, 0.0, 0.0))),
        (0.70, D(KNEEL, grip, hand_l=(0.30, -0.20, 0.52), hand_r=(-0.30, -0.20, 0.52), pelvis=(0.0, 0.10, -0.46), spine=(2.0, 0.0, 0.0), head=(8.0, 0.0, 0.0))),
        (1.20, D(STAND_FEET, grip, hand_l=(0.30, -0.26, 0.82), hand_r=(-0.30, -0.26, 0.82), foot_r=(-0.13, 0.20, 0.075), spine=(6.0, 0.0, 0.0), head=(6.0, 0.0, 0.0))),
        (1.60, D(STAND_FEET, grip, root=(0.0, 0.40, 0.0), hand_l=(0.30, -0.24, 0.80), hand_r=(-0.30, -0.24, 0.80), head=(4.0, 0.0, 0.0))),
        (2.2, D(STAND_FEET, grip, root=(0.0, 0.45, 0.0), hand_l=(0.30, -0.24, 0.80), hand_r=(-0.30, -0.24, 0.80), head=(2.0, 0.0, 10.0))),
    ]
    return keys, 2.2, [breathing(0.4, 0.6)], False


def mech_tyre_on(seed=17):
    """Põe o pneu novo: 0 de pé segurando · 0,30 agacha e avança · 0,60 encaixou no cubo · 0,80 solta
    · 1,20 recua de pé · 2,0 fim."""
    grip = D(fing_l=(0.0, -0.6, 0.6), fing_r=(0.0, -0.6, 0.6), palm_l=(-1.0, 0.0, 0.0), palm_r=(1.0, 0.0, 0.0),
                curl_l=0.85, curl_r=0.85, thumb_l=0.5, thumb_r=0.5, elbow_l=(1.0, 0.6, -0.6), elbow_r=(-1.0, 0.6, -0.6))
    keys = [
        (0.0, D(STAND_FEET, grip, hand_l=(0.30, -0.26, 0.80), hand_r=(-0.30, -0.26, 0.80), head=(10.0, 0.0, 0.0))),
        (0.30, D(KNEEL, grip, root=(0.0, -0.12, 0.0), hand_l=(0.30, -0.36, 0.56), hand_r=(-0.30, -0.36, 0.56), head=(14.0, 0.0, 0.0))),
        (0.60, D(KNEEL, grip, root=(0.0, -0.12, 0.0), hand_l=(0.30, -0.56, 0.52), hand_r=(-0.30, -0.56, 0.52), spine=(20.0, 0.0, 0.0), head=(16.0, 0.0, 0.0))),
        (0.80, D(KNEEL, grip, root=(0.0, -0.12, 0.0), hand_l=(0.28, -0.40, 0.58), hand_r=(-0.28, -0.40, 0.58), curl_l=0.2, curl_r=0.2, spine=(10.0, 0.0, 0.0))),
        (1.20, D(STAND_FEET, REST_ARMS, root=(0.0, 0.10, 0.0), head=(4.0, 0.0, -8.0))),
        (2.0, D(STAND_FEET, REST_ARMS, root=(0.0, 0.10, 0.0), head=(0.0, 0.0, 6.0))),
    ]
    return keys, 2.0, [breathing(0.4, 0.6)], False


def mech_jack(seed=18):
    """Macaco: 0 segurando o cabo · 0,25 puxou para baixo (carro em cima) · 1,40 segura · 1,55 solta (carro
    desce) · 1,95 deu um passo para o lado (o carro passa) · 2,4 fim."""
    hold = D(fing_l=(0.0, -1.0, 0.0), fing_r=(0.0, -1.0, 0.0), palm_l=(0.0, 0.0, -1.0), palm_r=(0.0, 0.0, -1.0),
                curl_l=0.9, curl_r=0.9, thumb_l=0.7, thumb_r=0.7, elbow_l=(1.0, 0.8, -0.3), elbow_r=(-1.0, 0.8, -0.3))
    top = D(STAND_FEET, hold, hand_l=(0.24, -0.52, 0.98), hand_r=(-0.24, -0.52, 0.98), foot_l=(0.15, -0.10, 0.075), foot_r=(-0.15, 0.25, 0.075),
               spine=(14.0, 0.0, 0.0), head=(10.0, 0.0, 0.0))
    down = D(top, hand_l=(0.24, -0.46, 0.62), hand_r=(-0.24, -0.46, 0.62), pelvis=(0.0, 0.10, -0.16), prot=(10.0, 0.0, 0.0), spine=(26.0, 0.0, 0.0), head=(18.0, 0.0, 0.0))
    keys = [
        (0.0, top), (0.25, down), (0.8, D(down, head=(14.0, 0.0, 8.0))), (1.40, down),
        (1.55, top),
        (1.95, D(STAND_FEET, REST_ARMS, root=(0.75, 0.15, 25.0), head=(0.0, 0.0, -20.0))),
        (2.4, D(STAND_FEET, REST_ARMS, root=(0.80, 0.15, 25.0), head=(0.0, 0.0, -30.0))),
    ]
    return keys, 2.4, [breathing(0.35, 0.6)], False


def mech_stab(seed=19):
    """Segura o carro pela lateral (estabilizador): ajoelhado com as duas mãos no sidepod."""
    k = D(KNEEL, hand_l=(0.18, -0.48, 0.66), hand_r=(-0.18, -0.48, 0.66), fing_l=(0.0, -1.0, 0.3), fing_r=(0.0, -1.0, 0.3),
             palm_l=(0.0, -1.0, 0.0), palm_r=(0.0, -1.0, 0.0), curl_l=0.2, curl_r=0.2, elbow_l=(1.0, 0.3, -1.0), elbow_r=(-1.0, 0.3, -1.0),
             head=(6.0, 0.0, 0.0))
    keys = [(0.0, k), (1.0, D(k, head=(2.0, 0.0, 14.0))), (2.0, D(k, head=(8.0, 0.0, -10.0))), (3.0, k)]
    return keys, 4.0, [breathing(0.3, 0.8), micro(seed, 0.5)], True


def mech_signal(seed=20):
    """Chefe da parada: 0 mão espalmada para cima (segura o carro) · 1,0 confere as rodas · 1,30 manda
    sair (braço varre para a saída) · 2,0 fim."""
    up = D(hand_r=(-0.22, -0.20, 1.92), fing_r=(0.0, 0.0, 1.0), palm_r=(0.0, -1.0, 0.0), elbow_r=(-1.0, 0.0, 0.0), curl_r=0.05, thumb_r=0.1)
    keys = [
        (0.0, D(up, head=(4.0, 0.0, 0.0))), (0.5, D(up, head=(8.0, 0.0, 25.0))), (1.0, D(up, head=(8.0, 0.0, -25.0))),
        (1.30, D(up, head=(0.0, 0.0, 0.0))),
        (1.60, D(hand_r=(-0.60, -0.45, 1.35), fing_r=(-1.0, -0.4, 0.0), palm_r=(0.0, -1.0, 0.0), elbow_r=(-1.0, 0.0, 0.0), curl_r=0.05, head=(0.0, 0.0, -30.0), spine=(0.0, 0.0, -12.0))),
        (2.0, D(REST_R, head=(0.0, 0.0, -30.0))),
    ]
    return keys, 2.0, [breathing(0.3)], False


CLIPS = {
    'seated': seated,
    'climb_in': climb_in,
    'climb_out': climb_out,
    'celebrate': celebrate,
    'wave': wave,
    'anthem': anthem,
    'trophy': trophy,
    'spray': spray,
    'mech_idle': mech_idle,
    'mech_kneel': mech_kneel,
    'mech_clap': mech_clap,
    'mech_gun': mech_gun,
    'mech_tyre_off': mech_tyre_off,
    'mech_tyre_on': mech_tyre_on,
    'mech_jack': mech_jack,
    'mech_stab': mech_stab,
    'mech_signal': mech_signal,
    'idle': idle,
    'idle_helmet': idle_helmet,
    'talk': talk,
    'helmet_on': helmet_on,
    'helmet_off': helmet_off,
}
