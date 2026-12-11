/**
 * Carregamento antecipado: enquanto o jogador navega pelos menus, baixa e prepara (decodifica o
 * Draco, monta os bancos de modelos) tudo o que a corrida usa. Os carregadores guardam o resultado,
 * então ao apertar LARGAR a tela de "CARREGANDO" só monta a cena. Um item por vez e só quando o
 * navegador está ocioso, para não engasgar o menu nem a prévia 3D da pista.
 */
const MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || window.innerWidth < 900;

const idle = (): Promise<void> => new Promise((res) => {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(() => res(), { timeout: 1500 }); else setTimeout(res, 200);
});

/** Só os bytes (ficam no cache do navegador/aparelho): a leitura depois é instantânea. */
const warm = (url: string): Promise<void> => fetch(url).then((r) => r.arrayBuffer()).then(() => undefined, () => undefined);

let started = false;
export function prefetchRace(): void {
  if (started) return;
  started = true;
  void (async () => {
    const steps: (() => Promise<unknown>)[] = [
      () => import('./RaceScene'),
      () => import('./evoGlb').then((m) => m.preloadEvo([...m.TEAM_MODELS], MOBILE ? [] : [...m.TEAM_MODELS])),
      () => import('./Scenery').then((m) => m.loadProps()),
      () => import('./people').then((m) => m.loadPeople()),
      () => import('./humans').then((m) => m.loadHumans()),
      () => import('./cockpit').then((m) => Promise.all([m.loadCockpit(), m.loadPhotoCockpit()])),
      () => import('./realAssets').then((m) => Promise.all(['asphalt_diff.jpg', 'asphalt_nor.jpg', 'grass_diff.jpg', 'grass_nor.jpg', 'gravel_diff.jpg', 'gravel_nor.jpg', 'fabric_nor.jpg', 'suede_nor.jpg']
        .map((f) => m.realTexture(f, f.includes('_diff'))))),
      () => Promise.all(['asphalt_rough.jpg', 'suede_rough.jpg', 'leather_nor.jpg', 'leather_rough.jpg', 'sand_diff.jpg', 'sand_nor.jpg', 'concrete_diff.jpg', 'concrete_nor.jpg'].map((f) => warm(`./textures/${f}`))),
      () => Promise.all(['side_mid.webp', 'side_soft.webp', 'side_hard.webp', 'tread_slick_nor.png'].map((f) => warm(`./textures/tyres/${f}`))),
    ];
    for (const s of steps) { await idle(); await s().catch(() => undefined); }
  })();
}

/** Céu da pista escolhida (e o do pôr do sol), assim que a tela da etapa aparece. */
const skies = new Set<string>();
export function prefetchSky(layout: string, wet: boolean, night: boolean): void {
  void Promise.all([import('./Scenery'), import('./realAssets')]).then(([sc, ra]) => {
    const names = [ra.HDRI_FOR[wet ? 'wet' : night ? 'night' : sc.themeOf(layout)]];
    if (!wet && !night) names.push('kloppenheim_06_puresky');
    for (const n of names) {
      const url = `./hdri/${MOBILE ? '1k/' : ''}${n}.hdr`;
      if (!skies.has(url)) { skies.add(url); void warm(url); }
    }
  });
}
