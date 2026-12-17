import type { Notice } from '../career/notices';

/** Prévia dos cartões sem correr (?previa=avisos). */
const t = 'GP do Vale Rubro · F4 · Etapa 3/6';
export const DEMO_NOTICES: Notice[] = [
  { id: 'd1', kind: 'win', tag: t, celebrate: true, big: 'P1', title: 'Primeira vitória da carreira!', text: 'Você venceu pela primeira vez, no GP do Vale Rubro. Ninguém esquece a primeira.', at: 0 },
  { id: 'd2', kind: 'star', tag: t, celebrate: true, img: './media/trofeus/estrela.webp', title: 'Piloto Estrela da etapa', text: 'Você foi o destaque do GP do Vale Rubro: vitória largando de P6.', at: 0 },
  { id: 'd3', kind: 'trophy', tag: t, celebrate: true, img: './media/trofeus/vale.webp', title: 'Troféu novo: Autódromo Vale Rubro', text: 'O troféu deste circuito agora é seu. Ele fica na sua ficha de piloto.', at: 0 },
  { id: 'd4', kind: 'fastest', tag: t, celebrate: true, big: '1:21.384', title: 'Volta mais rápida', text: 'A volta mais rápida do GP do Vale Rubro foi sua.', at: 0 },
  { id: 'd5', kind: 'lead', tag: t, celebrate: true, big: 'P1', title: 'Líder do campeonato!', text: 'Você assumiu a ponta da F4 com 118 pontos.', at: 0 },
  { id: 'd6', kind: 'offer', tag: t, celebrate: true, title: 'A Brasa quer você', text: 'A Brasa (F3) quer você para 2028. A proposta chega com certeza no fim da temporada.', at: 0 },
  { id: 'd7', kind: 'board', tag: t, big: '+6', title: 'A diretoria gostou', text: 'Diretoria da Falume: 58% → 64%. Confiança geral 66% (Renova).', at: 0 },
  { id: 'd8', kind: 'money', tag: t, big: 'R$ 420 mil', title: 'Ganhos da etapa', text: 'Prêmio, salário e patrocínios desta etapa já estão na sua conta.', at: 0 },
];
