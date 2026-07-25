import type { AudioLevels, AudioLevelSource } from './AudioAnalyzer';

const EMPTY_LEVELS: AudioLevels = {
  volume: 0,
  bass: 0,
  lowMid: 0,
  mid: 0,
  highMid: 0,
  treble: 0,
  beat: 0,
};

const AUDIO_KEYS = [
  'volume',
  'bass',
  'lowMid',
  'mid',
  'highMid',
  'treble',
] as const;

const ANALYSER_FFT_SIZE = 1024;

export class BrowserAudioAnalyzer implements AudioLevelSource {
  private readonly levels: AudioLevels = { ...EMPTY_LEVELS };
  private readonly targetLevels: AudioLevels = { ...EMPTY_LEVELS };
  private readonly frequencyData = new Uint8Array(ANALYSER_FFT_SIZE / 2);
  private readonly timeDomainData = new Uint8Array(ANALYSER_FFT_SIZE);

  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: AudioNode | null = null;
  private stream: MediaStream | null = null;
  private audioElement: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private bassAverage = 0;
  private previousBass = 0;
  private lastBeatAt = Number.NEGATIVE_INFINITY;
  private lastUpdateAt = performance.now();

  async listAudioInputs(): Promise<MediaDeviceInfo[]> {
    const permissionStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: false,
    });
    permissionStream.getTracks().forEach((track) => track.stop());
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((device) => device.kind === 'audioinput');
  }

  async useAudioInput(deviceId?: string): Promise<string> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        autoGainControl: false,
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
      },
      video: false,
    });
    await this.attachStream(stream);
    const label = stream.getAudioTracks()[0]?.label.trim();
    return label || 'Microphone / line-in';
  }

  async useSharedAudio(): Promise<string> {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      audio: true,
      video: true,
    });

    if (stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error(
        'No audio was shared. Choose a tab or screen and enable “Share audio”.',
      );
    }

    await this.attachStream(stream);
    return 'Shared computer audio';
  }

  async useFile(file: File): Promise<string> {
    this.clearSource();
    const context = await this.getContext();
    const analyser = this.createAnalyser(context);
    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio(objectUrl);
    audio.loop = true;
    audio.preload = 'auto';

    const source = context.createMediaElementSource(audio);
    source.connect(analyser);
    analyser.connect(context.destination);

    this.analyser = analyser;
    this.sourceNode = source;
    this.audioElement = audio;
    this.objectUrl = objectUrl;

    try {
      await audio.play();
    } catch (error) {
      this.clearSource();
      throw error;
    }

    return file.name;
  }

  async toggleFilePlayback(): Promise<boolean | null> {
    if (!this.audioElement) {
      return null;
    }

    if (this.audioElement.paused) {
      await this.audioElement.play();
      return true;
    }

    this.audioElement.pause();
    return false;
  }

  getLevels(): AudioLevels {
    const now = performance.now();
    const deltaSeconds = Math.min((now - this.lastUpdateAt) / 1000, 0.1);
    this.lastUpdateAt = now;

    if (this.analyser && this.context) {
      this.analyser.getByteFrequencyData(this.frequencyData);
      this.analyser.getByteTimeDomainData(this.timeDomainData);
      this.updateTargets(now);
    }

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

  dispose(): void {
    this.clearSource();
    void this.context?.close();
    this.context = null;
  }

  private async attachStream(stream: MediaStream): Promise<void> {
    this.clearSource();
    const context = await this.getContext();
    const analyser = this.createAnalyser(context);
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);

    this.stream = stream;
    this.analyser = analyser;
    this.sourceNode = source;
  }

  private async getContext(): Promise<AudioContext> {
    this.context ??= new AudioContext({ latencyHint: 'interactive' });
    if (this.context.state === 'suspended') {
      await this.context.resume();
    }
    return this.context;
  }

  private createAnalyser(context: AudioContext): AnalyserNode {
    const analyser = context.createAnalyser();
    analyser.fftSize = ANALYSER_FFT_SIZE;
    analyser.smoothingTimeConstant = 0.32;
    analyser.minDecibels = -92;
    analyser.maxDecibels = -12;
    return analyser;
  }

  private updateTargets(now: number): void {
    if (!this.analyser || !this.context) {
      return;
    }

    let squaredAmplitude = 0;
    for (const sample of this.timeDomainData) {
      const centered = (sample - 128) / 128;
      squaredAmplitude += centered * centered;
    }
    const rms = Math.sqrt(squaredAmplitude / this.timeDomainData.length);
    this.targetLevels.volume = this.clamp(rms * 2.8);
    this.targetLevels.bass = this.readBand(24, 160);
    this.targetLevels.lowMid = this.readBand(160, 420);
    this.targetLevels.mid = this.readBand(420, 2000);
    this.targetLevels.highMid = this.readBand(2000, 6000);
    this.targetLevels.treble = this.readBand(6000, 16000);

    const bass = this.targetLevels.bass;
    if (this.bassAverage === 0) {
      this.bassAverage = bass;
    }
    const bassRise = Math.max(0, bass - this.previousBass);
    const threshold = Math.max(0.09, this.bassAverage * 1.28);
    const isBeat = (bass > threshold
      || (bassRise > 0.045 && bass > this.bassAverage * 1.12))
      && this.targetLevels.volume > 0.03
      && now - this.lastBeatAt > 150;

    if (isBeat) {
      const strength = 0.52 + (bass - threshold) * 3.8;
      this.levels.beat = Math.max(this.levels.beat, this.clamp(strength));
      this.lastBeatAt = now;
    }
    this.previousBass = bass;
    this.bassAverage += (bass - this.bassAverage) * 0.045;
  }

  private readBand(lowFrequency: number, highFrequency: number): number {
    if (!this.analyser || !this.context) {
      return 0;
    }

    const binWidth = this.context.sampleRate / this.analyser.fftSize;
    const start = Math.max(1, Math.floor(lowFrequency / binWidth));
    const end = Math.min(
      this.frequencyData.length - 1,
      Math.ceil(highFrequency / binWidth),
    );
    let total = 0;
    for (let index = start; index <= end; index += 1) {
      total += this.frequencyData[index] / 255;
    }
    const average = total / Math.max(1, end - start + 1);
    return this.clamp(Math.pow(average, 0.78) * 1.22);
  }

  private clearSource(): void {
    this.sourceNode?.disconnect();
    this.sourceNode = null;
    this.analyser?.disconnect();
    this.analyser = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;

    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement.removeAttribute('src');
      this.audioElement.load();
      this.audioElement = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }

    Object.assign(this.targetLevels, EMPTY_LEVELS);
    this.levels.beat = 0;
  }

  private clamp(value: number): number {
    return Math.min(Math.max(value, 0), 1);
  }
}
