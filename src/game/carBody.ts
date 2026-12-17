/**
 * Carroceria por categoria da carreira: F1 e F2 correm com o EVO-29 (tools/blender/evo29.py →
 * public/models/teams/evo29.glb), cada equipe com a sua pintura; F3 e F4 seguem com o carro
 * próprio de cada equipe. Sem dependências (a interface importa sem puxar o three.js).
 */
export function bodyFor(cat?: string): string | undefined {
  return cat === 'F1' || cat === 'F2' ? 'evo29' : undefined;
}
