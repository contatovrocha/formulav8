import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './ui/App';
import { MusicPlayer } from './ui/MusicPlayer';
import { ConfirmHost } from './ui/Confirm';
import { NoticeHost } from './ui/Notices';
import './ui/styles.css';
import './ui/screens.css';
import './ui/board.css';
import { prefetchRace } from './game/prefetch';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <MusicPlayer />
    <NoticeHost />
    <ConfirmHost />
  </React.StrictMode>,
);

// corrida carregando em segundo plano enquanto o jogador está nos menus
setTimeout(prefetchRace, 2500);

// guarda o jogo no aparelho: da segunda vez abre sem baixar de novo (só no site publicado)
if ('serviceWorker' in navigator && location.protocol === 'https:' && !/^(localhost|127\.)/.test(location.hostname)) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => undefined); });
}
