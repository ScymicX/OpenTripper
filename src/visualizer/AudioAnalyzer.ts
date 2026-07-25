export interface AudioLevels {
  volume: number;
  bass: number;
  lowMid: number;
  mid: number;
  highMid: number;
  treble: number;
  beat: number;
}

export interface AudioLevelSource {
  getLevels(): AudioLevels;
}

export type AudioAnalyzerState = 'connecting' | 'active' | 'disconnected';

export interface AudioStatus {
  state: AudioAnalyzerState;
  sourceTitle: string | null;
}

type StatusListener = (status: AudioStatus) => void;

const AUDIO_KEYS = [
  'volume',
  'bass',
  'lowMid',
  'mid',
  'highMid',
  'treble',
] as const;

const EMPTY_LEVELS: AudioLevels = {
  volume: 0,
  bass: 0,
  lowMid: 0,
  mid: 0,
  highMid: 0,
  treble: 0,
  beat: 0,
};

export class AudioAnalyzer implements AudioLevelSource {
  private readonly listeners = new Set<StatusListener>();
  private readonly levels: AudioLevels = { ...EMPTY_LEVELS };
  private readonly targetLevels: AudioLevels = { ...EMPTY_LEVELS };
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private disposed = false;
  private bassAverage = 0;
  private previousBass = 0;
  private lastBeatAt = Number.NEGATIVE_INFINITY;
  private lastUpdateAt = performance.now();
  private status: AudioStatus = {
    state: 'connecting',
    sourceTitle: 'Standaard Windows-uitgang',
  };

  constructor() {
    this.connect();
  }

  getLevels(): AudioLevels {
    const now = performance.now();
    const deltaSeconds = Math.min((now - this.lastUpdateAt) / 1000, 0.1);
    this.lastUpdateAt = now;

    for (const key of AUDIO_KEYS) {
      const current = this.levels[key];
      const target = this.targetLevels[key];
      const responseRate = target > current ? 46 : 9;
      const interpolation = 1 - Math.exp(-responseRate * deltaSeconds);
      this.levels[key] = current + (target - current) * interpolation;
    }

    this.levels.beat *= Math.exp(-7.5 * deltaSeconds);
    return this.levels;
  }

  subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.socket?.close();
    this.listeners.clear();
  }

  private connect(): void {
    if (this.disposed) {
      return;
    }

    this.updateStatus('connecting');
    const host =
      window.location.port === '8765'
        ? window.location.host
        : '127.0.0.1:8765';
    const socket = new WebSocket(`ws://${host}/audio`);
    this.socket = socket;

    socket.addEventListener('open', () => this.updateStatus('active'));
    socket.addEventListener('message', (event) => {
      try {
        const values = JSON.parse(String(event.data)) as Record<string, number>;
        this.updateAudio(values);
      } catch (error) {
        console.error('Ongeldige audiowaarden ontvangen.', error);
      }
    });
    socket.addEventListener('close', this.handleDisconnect);
    socket.addEventListener('error', () => socket.close());
  }

  private readonly handleDisconnect = (): void => {
    for (const key of AUDIO_KEYS) {
      this.targetLevels[key] = 0;
    }
    this.levels.beat = 0;
    this.updateStatus('disconnected');

    if (!this.disposed) {
      this.reconnectTimer = window.setTimeout(() => this.connect(), 1500);
    }
  };

  private updateStatus(state: AudioAnalyzerState): void {
    this.status = {
      state,
      sourceTitle: 'Standaard Windows-uitgang',
    };
    this.listeners.forEach((listener) => listener(this.status));
  }

  private updateAudio(values: Record<string, number>): void {
    for (const key of AUDIO_KEYS) {
      this.targetLevels[key] = this.clampLevel(values[key]);
    }

    const now = performance.now();
    const bass = this.targetLevels.bass;
    const volume = this.targetLevels.volume;

    if (this.bassAverage === 0) {
      this.bassAverage = bass;
    }

    const bassRise = Math.max(0, bass - this.previousBass);
    const threshold = Math.max(0.09, this.bassAverage * 1.28);
    const isBeat =
      (bass > threshold
        || (bassRise > 0.045 && bass > this.bassAverage * 1.12))
      && volume > 0.03
      && now - this.lastBeatAt > 150;

    if (isBeat) {
      const strength = 0.55 + (bass - threshold) * 3.5;
      this.levels.beat = Math.max(this.levels.beat, Math.min(strength, 1));
      this.lastBeatAt = now;
    }

    this.previousBass = bass;
    this.bassAverage += (bass - this.bassAverage) * 0.045;
  }

  private clampLevel(value: number | undefined): number {
    return Number.isFinite(value) ? Math.min(Math.max(value ?? 0, 0), 1) : 0;
  }
}
