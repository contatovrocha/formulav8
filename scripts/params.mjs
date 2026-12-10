// Grava public/models/evo26-params.json a partir de src/simulation/params.ts (fonte única).
// Uso: npm run params
import { writeFileSync } from 'node:fs';
import { EVO26 } from '../src/simulation/params.ts';
writeFileSync(new URL('../public/models/evo26-params.json', import.meta.url), JSON.stringify(EVO26, null, 2) + '\n');
console.log('evo26-params.json atualizado');
