import './style.css';
import { AudioAnalyzer, type AudioLevelSource } from './visualizer/AudioAnalyzer';
import { BrowserAudioAnalyzer } from './visualizer/BrowserAudioAnalyzer';
import { mountExperienceGate } from './visualizer/ExperienceGate';
import { Renderer } from './visualizer/Renderer';

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('Application root "#app" was not found.');
}

let audioSource: AudioLevelSource | null = null;
let renderer: Renderer | null = null;
let worldToastTimer: number | null = null;

window.addEventListener('opentripper-render-fallback', (event) => {
  const detail = (event as CustomEvent<{
    reason: 'shader' | 'empty-output';
    shaderLog: string;
  }>).detail;
  if (detail.reason === 'shader') {
    showWorldMode(`Shaderfout: ${detail.shaderLog.slice(0, 260)}`);
    return;
  }
  showWorldMode('Beeldcontrole: de nieuwe wereld gaf geen zichtbare pixels');
});

function showWorldMode(title: string): void {
  let toast = document.querySelector<HTMLElement>('.world-mode-toast');
  if (!toast) {
    toast = document.createElement('aside');
    toast.className = 'world-mode-toast';
    app?.append(toast);
  }
  toast.textContent = title;
  toast.classList.remove('is-hidden');
  if (worldToastTimer !== null) {
    window.clearTimeout(worldToastTimer);
  }
  worldToastTimer = window.setTimeout(() => {
    toast?.classList.add('is-hidden');
  }, 2200);
}

try {
  const usesWindowsHost = window.location.port === '8765';
  const previewMode = new URLSearchParams(window.location.search).has('preview');
  audioSource = usesWindowsHost
    ? new AudioAnalyzer()
    : new BrowserAudioAnalyzer();
  renderer = new Renderer(app, audioSource);
  renderer.start();

  if (audioSource instanceof BrowserAudioAnalyzer && !previewMode) {
    mountExperienceGate(app, audioSource);
  }
  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (key === 'w') {
      const worldTitle = renderer?.toggleWorld();
      if (worldTitle) {
        showWorldMode(worldTitle);
      }
    } else if (key === 'p') {
      const patternTitle = renderer?.toggleVisionaryPattern();
      if (patternTitle) {
        showWorldMode(patternTitle);
      }
    }
  });
} catch (error) {
  console.error(error);
  app.innerHTML = `
    <main class="error-message">
      <h1>The visualizer could not start</h1>
      <p>Check whether WebGL is enabled and reload the page.</p>
    </main>
  `;
}

window.addEventListener('beforeunload', () => {
  renderer?.dispose();
  if (audioSource instanceof AudioAnalyzer) {
    audioSource.dispose();
  } else if (audioSource instanceof BrowserAudioAnalyzer) {
    audioSource.dispose();
  }
});
