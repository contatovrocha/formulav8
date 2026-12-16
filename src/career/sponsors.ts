/**
 * Banco de patrocinadoras da Formula V8. Empresas FICTÍCIAS (nomes e logos criados para o jogo).
 * As marcas do criador (Falume, V8, E-commerce Million, Hall School, Clube do RØI) não estão aqui:
 * elas são donas das equipes que levam o nome delas e nunca saem.
 *
 * Nível (tier): onde a empresa investe e quanto. `base` = valor anual de um contrato de equipe na
 * categoria mais alta em que ela atua (R$). Uma categoria abaixo vale ~30% disso.
 */
import type { RacingCategory } from './types';

export type SponsorTier = 'master' | 'oficial' | 'apoio' | 'local';
export type SponsorPref = 'equipe' | 'piloto' | 'ambos';
export type LogoShape = 'circle' | 'hex' | 'slash' | 'square' | 'wave' | 'star';

export interface Sponsor {
  id: string; name: string; sector: string; tier: SponsorTier;
  /** valor anual de referência de um contrato de equipe na categoria de cima dela (R$) */
  base: number;
  /** 0 = só aposta em quem já é estrela · 1 = adora promessa */
  risk: number;
  /** temporadas que aguenta resultado ruim antes de sair */
  loyalty: number;
  pref: SponsorPref;
  /** cores da logo: fundo, letra */
  colors: [string, string];
  shape: LogoShape;
  /** sigla da logo */
  mark: string;
}

export const TIER_CATS: Record<SponsorTier, RacingCategory[]> = {
  master: ['F1', 'F2'], oficial: ['F2', 'F3'], apoio: ['F3', 'F4'], local: ['F4'],
};
/** contratos que cada empresa sustenta ao mesmo tempo */
export const TIER_DEALS: Record<SponsorTier, number> = { master: 3, oficial: 3, apoio: 3, local: 2 };
export const TIER_LABEL: Record<SponsorTier, string> = { master: 'MASTER', oficial: 'OFICIAL', apoio: 'APOIO', local: 'LOCAL' };

const S = (id: string, name: string, sector: string, tier: SponsorTier, base: number, risk: number, loyalty: number, pref: SponsorPref, colors: [string, string], shape: LogoShape, mark: string): Sponsor =>
  ({ id, name, sector, tier, base, risk, loyalty, pref, colors, shape, mark });

export const SPONSOR_DB: Sponsor[] = [
  // ---------------------------------------------------------------- master (F1 e F2): R$ 30 a 150 mi/ano
  S('meridia', 'Banco Meridia', 'banco', 'master', 140e6, 0.2, 3, 'equipe', ['#0b2a5b', '#f2c14e'], 'circle', 'M'),
  S('voltara', 'Voltara Energia', 'energia', 'master', 120e6, 0.35, 2, 'ambos', ['#ffcc00', '#111318'], 'slash', 'V'),
  S('nexo', 'Nexo Telecom', 'telecom', 'master', 95e6, 0.5, 2, 'ambos', ['#6a1bd1', '#ffffff'], 'wave', 'NX'),
  S('altamar', 'Altamar Seguros', 'seguros', 'master', 80e6, 0.15, 3, 'equipe', ['#00586f', '#ffffff'], 'hex', 'A'),
  S('quanta', 'Quanta Cloud', 'tecnologia', 'master', 110e6, 0.7, 2, 'piloto', ['#00c2a8', '#0b0f14'], 'square', 'Q'),
  S('rubra', 'Rubra Bebidas', 'bebida', 'master', 70e6, 0.45, 2, 'ambos', ['#c8102e', '#ffffff'], 'star', 'R'),
  S('orbe', 'Orbe Aviação', 'aviação', 'master', 55e6, 0.25, 3, 'equipe', ['#1d4ed8', '#e5eefc'], 'circle', 'O'),
  S('primus', 'Primus Varejo', 'varejo', 'master', 35e6, 0.55, 1, 'ambos', ['#ff6a00', '#ffffff'], 'square', 'P'),
  // ---------------------------------------------------------------- oficial (F2 e F3): R$ 3 a 30 mi/ano
  S('cobalto', 'Cobalto Pagamentos', 'fintech', 'oficial', 28e6, 0.65, 2, 'piloto', ['#1e3a8a', '#7dd3fc'], 'hex', 'C'),
  S('trilha', 'Trilha Pneus', 'pneus', 'oficial', 24e6, 0.3, 3, 'equipe', ['#111318', '#facc15'], 'circle', 'T'),
  S('lumen', 'Lumen Óptica', 'óptica', 'oficial', 9e6, 0.5, 2, 'piloto', ['#f8fafc', '#0f172a'], 'circle', 'L'),
  S('sertao', 'Sertão Agro', 'agro', 'oficial', 22e6, 0.2, 3, 'equipe', ['#3f6212', '#fde68a'], 'wave', 'SA'),
  S('ferrovale', 'Ferrovale Logística', 'logística', 'oficial', 18e6, 0.3, 2, 'equipe', ['#374151', '#f97316'], 'slash', 'FV'),
  S('brisa', 'Brisa Móvel', 'telecom', 'oficial', 15e6, 0.6, 2, 'ambos', ['#0ea5e9', '#ffffff'], 'wave', 'B'),
  S('pulso', 'Pulso Saúde', 'saúde', 'oficial', 12e6, 0.4, 2, 'ambos', ['#e11d48', '#ffffff'], 'star', 'P+'),
  S('tecela', 'Tecelã Moda', 'moda', 'oficial', 7e6, 0.75, 1, 'piloto', ['#111111', '#f5d0fe'], 'square', 'TM'),
  S('basalto', 'Basalto Construções', 'construção', 'oficial', 16e6, 0.2, 3, 'equipe', ['#57534e', '#fafaf9'], 'hex', 'BC'),
  S('atalaia', 'Atalaia Seguros', 'seguros', 'oficial', 11e6, 0.25, 2, 'equipe', ['#14532d', '#bbf7d0'], 'circle', 'AT'),
  S('kairo', 'Kairo Games', 'games', 'oficial', 14e6, 0.85, 1, 'piloto', ['#7c3aed', '#fde047'], 'star', 'K'),
  S('taberna', 'Taberna Norte Cervejas', 'bebida', 'oficial', 10e6, 0.45, 2, 'ambos', ['#78350f', '#fcd34d'], 'circle', 'TN'),
  // ---------------------------------------------------------------- apoio (F3 e F4): R$ 300 mil a 3 mi/ano
  S('faisca', 'Faísca Energéticos', 'bebida', 'apoio', 3e6, 0.8, 1, 'piloto', ['#a3e635', '#111318'], 'slash', 'F'),
  S('rotasul', 'Rota Sul Transportes', 'logística', 'apoio', 2.2e6, 0.3, 2, 'equipe', ['#b91c1c', '#ffffff'], 'slash', 'RS'),
  S('pixelforte', 'Pixel Forte', 'tecnologia', 'apoio', 1.8e6, 0.7, 1, 'ambos', ['#2563eb', '#ffffff'], 'square', 'PX'),
  S('cafeserrano', 'Café Serrano', 'alimentos', 'apoio', 1.2e6, 0.4, 3, 'equipe', ['#3b2412', '#f5deb3'], 'circle', 'CS'),
  S('acoleve', 'Aço Leve Peças', 'autopeças', 'apoio', 2.6e6, 0.35, 2, 'equipe', ['#9ca3af', '#111827'], 'hex', 'AL'),
  S('balanco', 'Balanço Contabilidade', 'serviços', 'apoio', 0.6e6, 0.3, 2, 'equipe', ['#0f766e', '#ffffff'], 'star', 'BC'),
  S('nimbus', 'Nimbus Internet', 'telecom', 'apoio', 1.5e6, 0.55, 2, 'ambos', ['#38bdf8', '#0c4a6e'], 'wave', 'N'),
  S('oasis', 'Oásis Águas', 'bebida', 'apoio', 0.9e6, 0.4, 2, 'equipe', ['#06b6d4', '#ffffff'], 'wave', 'OA'),
  S('trevo', 'Trevo Farma', 'saúde', 'apoio', 1.4e6, 0.3, 2, 'equipe', ['#16a34a', '#ffffff'], 'star', 'TF'),
  S('cardume', 'Cardume Pescados', 'alimentos', 'apoio', 0.5e6, 0.5, 1, 'ambos', ['#1e40af', '#fef08a'], 'wave', 'CP'),
  S('atelievela', 'Ateliê Vela', 'moda', 'apoio', 0.7e6, 0.8, 1, 'piloto', ['#fb7185', '#111111'], 'circle', 'AV'),
  S('fornalha', 'Fornalha Grill', 'alimentos', 'apoio', 0.8e6, 0.45, 2, 'ambos', ['#ea580c', '#1c1917'], 'slash', 'FG'),
  S('prumo', 'Prumo Imóveis', 'imóveis', 'apoio', 1.9e6, 0.25, 3, 'equipe', ['#1f2937', '#fbbf24'], 'hex', 'PI'),
  S('ladrilho', 'Ladrilho Casa', 'varejo', 'apoio', 0.6e6, 0.35, 2, 'equipe', ['#c2410c', '#fff7ed'], 'square', 'LC'),
  S('ponteiro', 'Ponteiro Relógios', 'relógios', 'apoio', 2.4e6, 0.6, 2, 'piloto', ['#0a0a0a', '#d4af37'], 'circle', 'PR'),
  // ---------------------------------------------------------------- local (F4): R$ 50 a 300 mil/ano
  S('zeturbo', 'Oficina do Zé Turbo', 'oficina', 'local', 0.12e6, 0.6, 2, 'ambos', ['#111827', '#f97316'], 'slash', 'ZT'),
  S('paodourado', 'Padaria Pão Dourado', 'alimentos', 'local', 0.06e6, 0.5, 3, 'equipe', ['#facc15', '#78350f'], 'circle', 'PD'),
  S('pistao', 'Auto Peças Pistão', 'autopeças', 'local', 0.25e6, 0.4, 2, 'equipe', ['#dc2626', '#ffffff'], 'hex', 'AP'),
  S('espuma', 'Lava-Jato Espuma', 'serviços', 'local', 0.08e6, 0.6, 1, 'ambos', ['#60a5fa', '#ffffff'], 'wave', 'LJ'),
  S('fornovelho', 'Pizzaria Forno Velho', 'alimentos', 'local', 0.1e6, 0.5, 2, 'ambos', ['#166534', '#fef3c7'], 'circle', 'FV'),
  S('arranque', 'Academia Arranque', 'fitness', 'local', 0.15e6, 0.75, 1, 'piloto', ['#18181b', '#a3e635'], 'star', 'AA'),
  S('visaoclara', 'Ótica Visão Clara', 'óptica', 'local', 0.09e6, 0.4, 2, 'piloto', ['#e0f2fe', '#0369a1'], 'circle', 'VC'),
  S('bandeira', 'Mercadinho Bandeira', 'varejo', 'local', 0.07e6, 0.35, 3, 'equipe', ['#15803d', '#fde047'], 'square', 'MB'),
  S('prelo', 'Gráfica Prelo', 'serviços', 'local', 0.05e6, 0.5, 2, 'equipe', ['#4338ca', '#ffffff'], 'square', 'GP'),
  S('curva1', 'Escola de Kart Curva 1', 'kart', 'local', 0.28e6, 0.9, 2, 'piloto', ['#f43f5e', '#ffffff'], 'slash', 'C1'),
];

export const sponsorById = (id: string) => SPONSOR_DB.find((s) => s.id === id);
