/**
 * Fotos, bandeiras e textos das telas (pilotos fictícios gerados por IA no Figma, circuitos fictícios,
 * patrocinadores do dono do jogo). Nenhuma pessoa, marca ou circuito real.
 * Fotos originais em project-files/telas-novas/fotos-ia; bandeiras do pacote flag-icons (MIT).
 */
import type { LayoutId } from '../game/Track';
import { RIVALS, teamById, type Team } from '../career/teams';

/** País de cada piloto (código ISO das bandeiras em public/flags). */
export const DRIVER_COUNTRY: Record<string, string> = {
  r3: 'it', r4: 'jp', r1: 'br', r2: 'se', r13: 'it', r14: 'fr', r11: 'es', r12: 'ar', r5: 'pt', r6: 'fi',
  r15: 'no', r16: 'gb', r7: 'br', r8: 'uy', r17: 'mx', r18: 'at', r19: 'us', r20: 'jp', r9: 'de', r10: 'fr', r21: 'dk', r22: 'jp',
};

export const COUNTRY_NAME: Record<string, string> = {
  it: 'Itália', jp: 'Japão', br: 'Brasil', se: 'Suécia', fr: 'França', es: 'Espanha', ar: 'Argentina', pt: 'Portugal', fi: 'Finlândia',
  no: 'Noruega', gb: 'Reino Unido', uy: 'Uruguai', mx: 'México', at: 'Áustria', us: 'Estados Unidos', de: 'Alemanha', dk: 'Dinamarca',
  ae: 'Emirados Árabes', ca: 'Canadá', sg: 'Singapura',
};

const NAT_CODE: Record<string, string> = Object.fromEntries(Object.entries(COUNTRY_NAME).map(([k, v]) => [v.toLowerCase(), k]));
/** Código do país pela nacionalidade digitada pelo jogador ("Brasil" → br). */
export const countryOf = (nationality?: string) => NAT_CODE[(nationality ?? 'Brasil').trim().toLowerCase()] ?? 'br';

export const flagUrl = (code: string) => `./flags/${code}.svg`;
export const photoUrl = (id: string) => `./media/pilotos/${id}.webp`;
/** Foto do dono do jogo (Victor Rocha), recorte 600×800 como a dos outros pilotos. */
export const OWNER_PHOTO = './media/pilotos/victor-rocha.webp';
/** Sua foto: a enviada no perfil ou, sem ela, a do Victor (piloto do jogo). */
export const myPhoto = (driver?: { photo?: string } | null): string => driver?.photo || OWNER_PHOTO;
export const circuitPhoto = (layout: LayoutId) => `./media/circuitos/${layout}.webp`;

export function Flag({ code, className = '' }: { code: string; className?: string }) {
  return <img className={`flag ${className}`} src={flagUrl(code)} alt={COUNTRY_NAME[code] ?? code} draggable={false} />;
}

/** País de cada circuito (fictício, mas com casa). */
export const CIRCUIT_COUNTRY: Record<LayoutId, string> = { vale: 'br', costa: 'it', serra: 'at', planicie: 'ae', lago: 'ca', porto: 'sg', baia: 'pt', jardim: 'dk', selva: 'us', neon: 'jp' } as Record<LayoutId, string>;

/** Cor da equipe que funciona como fundo de cartão (a cor do carro; muito escura → acento). */
export function teamTone(t: Team): [string, string] {
  const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
  const base = lum(t.color) < 0.18 ? t.accent : lum(t.color) > 0.85 ? t.accent : t.color;
  return [base, t.card[1]];
}

export const driverTeam = (id: string): Team => teamById(RIVALS.find((r) => r.id === id)?.team ?? 'fc');

/** Patrocinadores oficiais (marcas do dono do jogo). */
export const SPONSORS: { id: string; name: string; role: string; text: string[]; where: string }[] = [
  { id: 'falume', name: 'Falume', role: 'Patrocinadora principal',
    text: ['A Falume é a patrocinadora principal da Formula V8 e dá nome à equipe FALUME Racing (carro FL-07, azul e branco).',
      'O balão de conversa do símbolo é a cara da marca: comunicação rápida, direta e sempre ligada.'],
    where: 'Pórtico e luzes da largada, asfalto do grid, placas da pista e laterais dos carros.' },
  { id: 'v8', name: 'V8', role: 'Marca-mãe do jogo',
    text: ['V8 é a marca que reúne os projetos do criador do jogo (v8.ia.br) e dá nome à própria Formula V8.',
      'Também batiza a V8 Racing Team, a equipe laranja e prata que lidera o ritmo do grid com o V8-R26.'],
    where: 'Bico e asa traseira dos carros, placas da pista e macacões.' },
  { id: 'million', name: 'E-commerce Million', role: 'Patrocinadora oficial',
    text: ['O E-commerce Million é uma mentoria para vendedores de Mercado Livre e Shopee, com o Método DGE para escalar o faturamento das lojas.',
      'No grid, patrocina a E-COMMERCE MILLION Motorsport, de preto e dourado, com o carro EM-26.'],
    where: 'Laterais dos carros, placas da pista e a equipe E-COMMERCE MILLION Motorsport.' },
  { id: 'hallschool', name: 'Hall School', role: 'Patrocinadora oficial',
    text: ['A Hall School é uma escola para adolescentes e jovens com o conceito de tecnologia e inteligência artificial: aprender criando com as ferramentas do futuro.',
      'No grid, dá nome à HALL SCHOOL Racing, de azul-claro e branco, com o carro HS-03.'],
    where: 'Placas da pista e a equipe HALL SCHOOL Racing.' },
  { id: 'clubedoroi', name: 'Clube do RØI', role: 'Patrocinadora oficial',
    text: ['O Clube do RØI é um clube fechado de empresários que atua no Brasil para fomentar o empresariado brasileiro.',
      'No grid, dá nome à CLUBE DO RØI Works, de preto e amarelo, com o carro R-Ø1.'],
    where: 'Placas da pista e a equipe CLUBE DO RØI Works.' },
];
