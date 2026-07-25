import type { BrowserAudioAnalyzer } from './BrowserAudioAnalyzer';

const SUPPORT_URL = import.meta.env.VITE_SUPPORT_URL?.trim();
const LOGO_URL = `${import.meta.env.BASE_URL}denniezorg-logo.svg`;

export function mountExperienceGate(
  container: HTMLElement,
  analyzer: BrowserAudioAnalyzer,
): void {
  const usesMobileFlow = isMobileExperience();
  const gate = document.createElement('section');
  gate.className = 'experience-gate';
  gate.classList.toggle('experience-gate--mobile', usesMobileFlow);
  gate.innerHTML = `
    <div class="experience-panel">
      <img class="experience-logo" src="${LOGO_URL}" alt="DennieZorg">
      <p class="experience-kicker">OPEN TRIPPER</p>
      <h1>Let your music open the world.</h1>
      <p class="experience-intro">
        Choose an audio source. Everything is analysed and rendered on this
        device; your audio is never uploaded.
      </p>
      <div class="experience-desktop-note" role="note">
        <strong>Desktop or laptop recommended</strong>
        <span>
          For the full experience, use headphones and Chrome or Edge.
          Phones and tablets get a one-tap browser flow.
        </span>
      </div>
      <div class="experience-mobile-note" role="note">
        <strong>Share audio and go</strong>
        <span>
          Tap Start. If your phone asks what to share, choose your screen and
          include audio.
        </span>
      </div>
      <div class="source-options" role="group" aria-label="Choose an audio source">
        <button class="source-option source-option--mobile-start" type="button" data-source="mobile-start">
          <span>Start</span>
          <small>Share all audio and enter OpenTripper</small>
        </button>
        <button class="source-option source-option--file source-option--primary" type="button" data-source="file">
          <span>Play a music file</span>
          <small>Most reliable · MP3, WAV, FLAC and more</small>
        </button>
        <button class="source-option source-option--input" type="button" data-source="input">
          <span>Microphone or line-in</span>
          <small>Speakers, instruments, mixers and audio interfaces</small>
        </button>
        <button class="source-option source-option--shared" type="button" data-source="shared">
          <span>Share computer audio</span>
          <small>Desktop Chrome/Edge · enable “Share audio”</small>
        </button>
      </div>
      <input class="audio-file-input" type="file" accept="audio/*,.flac" hidden>
      <div class="input-device-picker" hidden>
        <label for="audio-input-device">Choose your audio input</label>
        <div>
          <select id="audio-input-device"></select>
          <button type="button" class="input-device-confirm">Use input</button>
        </div>
      </div>
      <p class="experience-status" role="status" aria-live="polite"></p>
      <div class="experience-footer">
        <p>Contains moving patterns and occasional flashes.</p>
      </div>
    </div>
  `;

  const panel = gate.querySelector<HTMLElement>('.experience-panel');
  const status = gate.querySelector<HTMLElement>('.experience-status');
  const fileInput = gate.querySelector<HTMLInputElement>('.audio-file-input');
  const buttons = Array.from(
    gate.querySelectorAll<HTMLButtonElement>('.source-option'),
  );
  const footer = gate.querySelector<HTMLElement>('.experience-footer');
  const inputPicker = gate.querySelector<HTMLElement>('.input-device-picker');
  const inputSelect = gate.querySelector<HTMLSelectElement>('#audio-input-device');
  const inputConfirm = gate.querySelector<HTMLButtonElement>('.input-device-confirm');

  if (
    !panel
    || !status
    || !fileInput
    || !footer
    || !inputPicker
    || !inputSelect
    || !inputConfirm
  ) {
    throw new Error('The web experience controls could not be created.');
  }

  if (SUPPORT_URL) {
    const support = document.createElement('a');
    support.className = 'support-link';
    support.href = SUPPORT_URL;
    support.target = '_blank';
    support.rel = 'noopener noreferrer';
    support.textContent = 'Support DennieZorg';
    footer.append(support);
  }

  const setBusy = (busy: boolean, message = ''): void => {
    buttons.forEach((button) => {
      button.disabled = busy;
    });
    status.textContent = message;
    panel.classList.toggle('is-busy', busy);
  };

  const enterExperience = async (sourceTitle: string): Promise<void> => {
    showSourceBadge(container, sourceTitle, analyzer);
    gate.classList.add('is-leaving');
    window.setTimeout(() => gate.remove(), 700);

    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // Fullscreen requires a separate gesture in some browsers. The F shortcut
      // in the source badge remains available in that case.
    }
  };

  const activate = async (
    message: string,
    operation: () => Promise<string>,
  ): Promise<void> => {
    setBusy(true, message);
    try {
      const sourceTitle = await operation();
      await enterExperience(sourceTitle);
    } catch (error) {
      console.error(error);
      const reason = error instanceof Error ? error.message : 'Audio access failed.';
      setBusy(false, reason);
    }
  };

  const startMobileAudio = async (): Promise<string> => {
    if (typeof navigator.mediaDevices?.getDisplayMedia === 'function') {
      try {
        return await analyzer.useSharedAudio();
      } catch (error) {
        if (isAudioShareCancellation(error)) {
          throw error;
        }
      }
    }

    return analyzer.useAudioInput();
  };

  gate.querySelector('[data-source="mobile-start"]')?.addEventListener(
    'click',
    () => {
      void activate(
        'Share your screen and include audio…',
        startMobileAudio,
      );
    },
  );
  gate.querySelector('[data-source="file"]')?.addEventListener('click', () => {
    fileInput.click();
  });
  gate.querySelector('[data-source="input"]')?.addEventListener('click', () => {
    void (async () => {
      setBusy(true, 'Waiting for audio permission…');
      try {
        const devices = await analyzer.listAudioInputs();
        if (devices.length <= 1) {
          const sourceTitle = await analyzer.useAudioInput(devices[0]?.deviceId);
          await enterExperience(sourceTitle);
          return;
        }

        inputSelect.replaceChildren(...devices.map((device, index) => {
          const option = document.createElement('option');
          option.value = device.deviceId;
          option.textContent = device.label || `Audio input ${index + 1}`;
          return option;
        }));
        inputPicker.hidden = false;
        setBusy(false, 'Select the input connected to your equipment.');
        inputSelect.focus();
      } catch (error) {
        console.error(error);
        const reason = error instanceof Error ? error.message : 'Audio access failed.';
        setBusy(false, reason);
      }
    })();
  });
  inputConfirm.addEventListener('click', () => {
    void activate(
      'Connecting to audio input…',
      () => analyzer.useAudioInput(inputSelect.value),
    );
  });
  gate.querySelector('[data-source="shared"]')?.addEventListener('click', () => {
    void activate(
      'Choose a screen or tab and enable “Share audio”…',
      () => analyzer.useSharedAudio(),
    );
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) {
      void activate(`Opening ${file.name}…`, () => analyzer.useFile(file));
    }
  });

  container.append(gate);
}

function isAudioShareCancellation(error: unknown): boolean {
  return error instanceof DOMException
    && (error.name === 'NotAllowedError' || error.name === 'AbortError');
}

function isMobileExperience(): boolean {
  const userAgentIdentifiesMobile = /Android|iPhone|iPad|iPod/i.test(
    navigator.userAgent,
  );
  const iPadUsingDesktopIdentity =
    navigator.maxTouchPoints > 1
    && /Mac/i.test(navigator.platform);
  const compactTouchDevice = window.matchMedia(
    '(pointer: coarse) and (max-width: 900px)',
  ).matches;
  const forcedMobilePreview = new URLSearchParams(
    window.location.search,
  ).has('mobile-preview');

  return userAgentIdentifiesMobile
    || iPadUsingDesktopIdentity
    || compactTouchDevice
    || forcedMobilePreview;
}

function showSourceBadge(
  container: HTMLElement,
  sourceTitle: string,
  analyzer: BrowserAudioAnalyzer,
): void {
  const badge = document.createElement('aside');
  badge.className = 'source-badge';

  const title = document.createElement('strong');
  title.textContent = sourceTitle;
  const hint = document.createElement('span');
  hint.textContent = 'W change world · F fullscreen · R source · Space play/pause';
  badge.append(title, hint);
  container.append(badge);
  window.setTimeout(() => badge.classList.add('is-hidden'), 6000);

  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() === 'f') {
      event.preventDefault();
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else {
        void document.documentElement.requestFullscreen();
      }
    }
    if (event.key.toLowerCase() === 'r') {
      window.location.reload();
    }
    if (event.code === 'Space') {
      event.preventDefault();
      void analyzer.toggleFilePlayback();
    }
  });
}
