"""Lê src/game/look.json: a mesma configuração visual que o jogo usa (src/game/visual.ts)."""
import json, os
LOOK_PATH = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'game', 'look.json')
with open(LOOK_PATH, encoding='utf-8') as f:
    LOOK = json.load(f)


def rgba(key):
    r, g, b = LOOK['pbr'][key]['color']
    return (r, g, b, 1.0)


def game_to_blender(v):
    """Socket do jogo (x esquerda, y cima, z frente) -> Blender do EVO-26 (frente = -Y)."""
    x, y, z = v
    return (x, -z, y)
