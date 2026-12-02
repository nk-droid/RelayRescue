import './game.css';
import { App, type Route } from './ui/App.ts';

/** The feed card leaves a short-lived note about where to go. */
const readRoute = (): Route => {
  try {
    const raw = window.localStorage.getItem('relay-rescue:route');
    window.localStorage.removeItem('relay-rescue:route');
    const [route, at] = (raw ?? '').split('|');
    if (Date.now() - Number(at) > 30_000) return 'home';
    return route === 'journey' ? 'journey' : 'home';
  } catch {
    return 'home';
  }
};

const root = document.getElementById('app');
if (root) {
  root.replaceChildren();
  void new App(root).launch(readRoute());
}
