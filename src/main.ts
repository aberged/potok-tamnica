import { startGame, type GameOptions } from './app';

let options: GameOptions = {};

if (import.meta.env.DEV) {
  const { devOptions } = await import('./dev-tools');
  const { installDevPotok } = await import('./potok-dev');
  installDevPotok();
  options = devOptions();
}

// No top-level await below this point: the build wrapper (vite.config.ts) runs
// this code inside a plain function.

startGame(document.querySelector<HTMLElement>('#tamnica')!, options);
