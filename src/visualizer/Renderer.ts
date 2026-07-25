import {
  Clock,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  TextureLoader,
  type Texture,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import bloomShader from '../shaders/bloom.frag?protected-raw';
import blurShader from '../shaders/blur.frag?protected-raw';
import compositeShader from '../shaders/composite.frag?protected-raw';
import copyShader from '../shaders/copy.frag?protected-raw';
import fragmentShader from '../shaders/psychedelic.frag?protected-raw';
import reactionDiffusionShader from '../shaders/reaction-diffusion.frag?protected-raw';
import surrealCompositeShader from '../shaders/surreal-composite.frag?protected-raw';
import surrealShader from '../shaders/surreal-world.frag?protected-raw';
import vertexShader from '../shaders/screen.vert?protected-raw';
import type { AudioLevelSource } from './AudioAnalyzer';
import { createShaderUniforms } from './ShaderUniforms';

const MAX_PIXEL_RATIO = 1.25;
const MIN_RENDER_SCALE = 0.45;
const MAX_RENDER_SCALE = 0.86;
const QUALITY_SAMPLE_DURATION = 1200;
const BLOOM_SCALE = 0.4;
// Fifty frames per second remains fluid for the slow spatial motion while
// leaving meaningful idle time for the GPU instead of turning spare capacity
// into heat.
const TARGET_FRAME_DURATION = 1000 / 50;
const REACTION_SIZE = 256;
const SURREAL_CHILD_SCALE = 0.62;
const STORY_SIZE = 12;
const BRAND_TEXTURE_URL = `${import.meta.env.BASE_URL}denniezorg-logo.svg`;

export class Renderer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly clock = new Clock();
  private readonly geometry = new PlaneGeometry(2, 2);
  private readonly uniforms = createShaderUniforms();
  private readonly audioAnalyzer: AudioLevelSource;
  private readonly drawingBufferSize = new Vector2(1, 1);

  private readonly worldMaterial: ShaderMaterial;
  private readonly surrealMaterial: ShaderMaterial;
  private readonly surrealCompositeMaterial: ShaderMaterial;
  private readonly reactionMaterial: ShaderMaterial;
  private readonly bloomMaterial: ShaderMaterial;
  private readonly blurMaterial: ShaderMaterial;
  private readonly compositeMaterial: ShaderMaterial;
  private readonly copyMaterial: ShaderMaterial;
  private readonly brandTexture: Texture;
  private readonly screen: Mesh;

  private readonly sceneTarget: WebGLRenderTarget;
  private readonly bloomTargetA: WebGLRenderTarget;
  private readonly bloomTargetB: WebGLRenderTarget;
  private readonly historyTargets: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly reactionTargets: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly surrealParentTarget: WebGLRenderTarget;
  private readonly surrealChildTarget: WebGLRenderTarget;
  private historyReadIndex = 0;
  private reactionReadIndex = 0;
  private reactionResetFrames = 2;

  private animationFrameId: number | null = null;
  private renderScale = 0.78;
  private qualityWindowStartedAt = performance.now();
  private qualityFrameCount = 0;
  private lastRenderAt = performance.now();
  private lastPresentedAt = 0;
  private hasPresentedFrame = false;
  private journey = 0;
  private journeySpeed = 0.28;
  private musicSignature = 0.173;
  private smoothedSignature = 0.173;
  // Geometry identity stays fixed for the duration of a track/session. The
  // continuously accumulating signature remains available through musicGenes,
  // but may not flip hash/floor based scene decisions between frames.
  private visualSeed = 0.173;
  private spectralMood = 0.5;
  private previousBeat = 0;
  private worldPhase = 0;
  private fastEnergy = 0;
  private slowEnergy = 0;
  private beatMomentum = 0;
  private transitionStrength = 0;
  private buildupStrength = 0;
  private musicalIntensity = 0;
  private worldVariant = 0;
  private targetWorldVariant = 0;
  private discoveryCooldown = 0;
  private fastBrightness = 0;
  private slowBrightness = 0;
  private sceneCue = 0;
  private cueCooldown = 0;
  private storyChapter = 0;
  private readonly storySeeds = [0.173, 0.419, 0.731, 0.293];
  private storyInitializedFromMusic = false;
  private rhythmicDensity = 0;
  private spectralComplexity = 0.2;
  private dynamicContrast = 0;
  private activePassMaterial: ShaderMaterial | null = null;
  private surrealShaderFailed = false;
  private surrealShaderFailureLog = '';
  private surrealProbeFrames = 0;
  private surrealLivenessChecked = false;
  private visionaryPatternEnabled =
    new URLSearchParams(window.location.search).get('pattern') !== 'off';
  private readonly buildupPreview = Math.min(
    1,
    Math.max(
      0,
      Number.parseFloat(
        new URLSearchParams(window.location.search).get('buildup') ?? '0'
      ) || 0
    )
  );
  private readonly intensityPreview = Math.min(
    1,
    Math.max(
      0,
      Number.parseFloat(
        new URLSearchParams(window.location.search).get('intensity') ?? '0'
      ) || 0
    )
  );
  private readonly variantPreview = Math.min(
    3,
    Math.max(
      -1,
      Number.parseFloat(
        new URLSearchParams(window.location.search).get('variant') ?? '-1'
      )
    )
  );
  // Infinite Temple remains the primary experience. The more literal
  // Visionary Prototype is kept as an experiment behind ?world=visionary and W.
  private useSurrealWorld =
    new URLSearchParams(window.location.search).get('world') === 'visionary';

  constructor(container: HTMLElement, audioAnalyzer: AudioLevelSource) {
    this.audioAnalyzer = audioAnalyzer;
    this.renderer = new WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.setPixelRatio(this.getPixelRatio());
    this.renderer.debug.onShaderError = (
      gl,
      program,
      vertexShader,
      fragmentShader,
    ) => {
      const programLog = gl.getProgramInfoLog(program) ?? '';
      const vertexLog = gl.getShaderInfoLog(vertexShader) ?? '';
      const fragmentLog = gl.getShaderInfoLog(fragmentShader) ?? '';
      console.error(
        '[OpenTripper] WebGL shader failed.',
        `program: ${programLog}`,
        `fragment: ${fragmentLog}`,
        `vertex: ${vertexLog}`,
      );
      if (this.activePassMaterial === this.surrealMaterial) {
        this.surrealShaderFailed = true;
        this.surrealShaderFailureLog = [programLog, fragmentLog, vertexLog]
          .filter(Boolean)
          .join(' | ')
          .replace(/\s+/g, ' ')
          .trim();
      }
    };
    container.append(this.renderer.domElement);
    this.uniforms.u_patternMix.value = this.visionaryPatternEnabled ? 1 : 0;

    this.worldMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
    });
    this.surrealMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader: surrealShader,
      uniforms: {
        ...this.uniforms,
        u_viewCenter: { value: new Vector2() },
        u_viewScale: { value: 1 },
        u_worldSeed: { value: 0.173 },
        u_worldGeneration: { value: 0 },
        u_worldProgress: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.surrealCompositeMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader: surrealCompositeShader,
      uniforms: {
        u_parent: { value: null },
        u_child: { value: null },
        u_resolution: { value: new Vector2(1, 1) },
        u_progress: { value: 0 },
        u_portalCenter: { value: new Vector2() },
        u_portalRadius: { value: 0.2 },
        u_portalType: { value: 0 },
        u_viewScale: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.reactionMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader: reactionDiffusionShader,
      uniforms: {
        u_state: { value: null },
        u_texelSize: { value: new Vector2(1 / REACTION_SIZE, 1 / REACTION_SIZE) },
        u_time: { value: 0 },
        u_seed: { value: 0.173 },
        u_bass: { value: 0 },
        u_lowMid: { value: 0 },
        u_mid: { value: 0 },
        u_highMid: { value: 0 },
        u_treble: { value: 0 },
        u_cue: { value: 0 },
        u_reset: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.bloomMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader: bloomShader,
      uniforms: {
        u_texture: { value: null },
        u_texelSize: { value: new Vector2(1, 1) },
        u_threshold: { value: 0.68 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.blurMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader: blurShader,
      uniforms: {
        u_texture: { value: null },
        u_texelSize: { value: new Vector2(1, 1) },
        u_direction: { value: new Vector2(1, 0) },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.brandTexture = new TextureLoader().load(BRAND_TEXTURE_URL);
    this.brandTexture.colorSpace = SRGBColorSpace;
    this.compositeMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader: compositeShader,
      uniforms: {
        u_scene: { value: null },
        u_bloom: { value: null },
        u_history: { value: null },
        u_brand: { value: this.brandTexture },
        u_resolution: { value: new Vector2(1, 1) },
        u_time: { value: 0 },
        u_volume: { value: 0 },
        u_bass: { value: 0 },
        u_lowMid: { value: 0 },
        u_mid: { value: 0 },
        u_highMid: { value: 0 },
        u_treble: { value: 0 },
        u_beat: { value: 0 },
        u_journey: { value: 0 },
        u_phase: { value: 0 },
        u_transition: { value: 0 },
        u_seed: { value: 0.173 },
        u_mood: { value: 0.5 },
        u_worldStyle: { value: this.useSurrealWorld ? 1 : 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.copyMaterial = new ShaderMaterial({
      vertexShader,
      fragmentShader: copyShader,
      uniforms: {
        u_texture: { value: null },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.screen = new Mesh(this.geometry, this.worldMaterial);
    this.scene.add(this.screen);

    this.sceneTarget = this.createRenderTarget();
    this.surrealParentTarget = this.createRenderTarget();
    this.surrealChildTarget = this.createRenderTarget();
    this.bloomTargetA = this.createRenderTarget();
    this.bloomTargetB = this.createRenderTarget();
    this.historyTargets = [this.createRenderTarget(), this.createRenderTarget()];
    this.reactionTargets = [this.createReactionTarget(), this.createReactionTarget()];
    this.uniforms.u_reaction.value = this.reactionTargets[0].texture;

    this.resize();
    window.addEventListener('resize', this.resize);
  }

  start(): void {
    if (this.animationFrameId !== null) {
      return;
    }

    this.clock.start();
    this.render();
  }

  stop(): void {
    if (this.animationFrameId === null) {
      return;
    }

    cancelAnimationFrame(this.animationFrameId);
    this.animationFrameId = null;
    this.clock.stop();
  }

  dispose(): void {
    this.stop();
    window.removeEventListener('resize', this.resize);

    this.geometry.dispose();
    this.worldMaterial.dispose();
    this.surrealMaterial.dispose();
    this.surrealCompositeMaterial.dispose();
    this.reactionMaterial.dispose();
    this.bloomMaterial.dispose();
    this.blurMaterial.dispose();
    this.compositeMaterial.dispose();
    this.copyMaterial.dispose();
    this.brandTexture.dispose();
    this.sceneTarget.dispose();
    this.surrealParentTarget.dispose();
    this.surrealChildTarget.dispose();
    this.bloomTargetA.dispose();
    this.bloomTargetB.dispose();
    this.historyTargets.forEach((target) => target.dispose());
    this.reactionTargets.forEach((target) => target.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  toggleWorld(): string {
    this.useSurrealWorld = !this.useSurrealWorld;
    if (this.useSurrealWorld) {
      this.surrealShaderFailed = false;
      this.surrealShaderFailureLog = '';
      this.surrealProbeFrames = 0;
      this.surrealLivenessChecked = false;
    }
    this.uniforms.u_worldStyle.value = this.useSurrealWorld ? 1 : 0;
    this.compositeMaterial.uniforms.u_worldStyle.value = this.useSurrealWorld ? 1 : 0;
    this.clearHistory();
    return this.useSurrealWorld ? 'Visionary Prototype' : 'Infinite Temple';
  }

  toggleVisionaryPattern(): string {
    this.visionaryPatternEnabled = !this.visionaryPatternEnabled;
    this.uniforms.u_patternMix.value = this.visionaryPatternEnabled ? 1 : 0;
    this.clearHistory();
    return this.visionaryPatternEnabled
      ? 'Living Lattice: aan'
      : 'Living Lattice: uit';
  }

  private createRenderTarget(): WebGLRenderTarget {
    return new WebGLRenderTarget(1, 1, {
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      format: RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  private createReactionTarget(): WebGLRenderTarget {
    const target = this.createRenderTarget();
    target.setSize(REACTION_SIZE, REACTION_SIZE);
    target.texture.wrapS = RepeatWrapping;
    target.texture.wrapT = RepeatWrapping;
    return target;
  }

  private readonly resize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;

    this.renderer.setPixelRatio(this.getPixelRatio());
    this.renderer.setSize(width, height, false);
    this.renderer.getDrawingBufferSize(this.drawingBufferSize);

    const renderWidth = Math.max(1, Math.floor(this.drawingBufferSize.x));
    const renderHeight = Math.max(1, Math.floor(this.drawingBufferSize.y));
    const bloomWidth = Math.max(1, Math.floor(renderWidth * BLOOM_SCALE));
    const bloomHeight = Math.max(1, Math.floor(renderHeight * BLOOM_SCALE));

    this.sceneTarget.setSize(renderWidth, renderHeight);
    this.surrealParentTarget.setSize(renderWidth, renderHeight);
    this.surrealChildTarget.setSize(
      Math.max(1, Math.floor(renderWidth * SURREAL_CHILD_SCALE)),
      Math.max(1, Math.floor(renderHeight * SURREAL_CHILD_SCALE)),
    );
    this.historyTargets.forEach((target) => target.setSize(renderWidth, renderHeight));
    this.bloomTargetA.setSize(bloomWidth, bloomHeight);
    this.bloomTargetB.setSize(bloomWidth, bloomHeight);

    this.uniforms.u_resolution.value.copy(this.drawingBufferSize);
    this.surrealCompositeMaterial.uniforms.u_resolution.value.copy(
      this.drawingBufferSize,
    );
    this.compositeMaterial.uniforms.u_resolution.value.copy(this.drawingBufferSize);
    this.bloomMaterial.uniforms.u_texelSize.value.set(
      1 / renderWidth,
      1 / renderHeight,
    );
    this.blurMaterial.uniforms.u_texelSize.value.set(
      1 / bloomWidth,
      1 / bloomHeight,
    );

    this.clearHistory();
  };

  private clearHistory(): void {
    this.historyTargets.forEach((target) => {
      this.renderer.setRenderTarget(target);
      this.renderer.clear();
    });
    this.historyReadIndex = 0;
    this.renderer.setRenderTarget(null);
  }

  private readonly render = (): void => {
    const now = performance.now();
    if (this.hasPresentedFrame) {
      const timeSincePresentation = now - this.lastPresentedAt;

      if (timeSincePresentation < TARGET_FRAME_DURATION - 1.25) {
        this.animationFrameId = requestAnimationFrame(this.render);
        return;
      }

      this.lastPresentedAt = now - (timeSincePresentation % TARGET_FRAME_DURATION);
    } else {
      this.hasPresentedFrame = true;
      this.lastPresentedAt = now;
    }
    const audio = this.audioAnalyzer.getLevels();
    const elapsedTime = this.clock.getElapsedTime();
    const deltaSeconds = Math.min((now - this.lastRenderAt) / 1000, 0.1);
    this.lastRenderAt = now;
    this.updateGenerativeState(audio, deltaSeconds);

    this.uniforms.u_time.value = elapsedTime;
    this.uniforms.u_volume.value = audio.volume;
    this.uniforms.u_bass.value = audio.bass;
    this.uniforms.u_lowMid.value = audio.lowMid;
    this.uniforms.u_mid.value = audio.mid;
    this.uniforms.u_highMid.value = audio.highMid;
    this.uniforms.u_treble.value = audio.treble;
    this.uniforms.u_beat.value = audio.beat;
    this.uniforms.u_journey.value = this.journey;
    this.uniforms.u_phase.value = this.worldPhase + this.spectralMood * 0.16;
    this.uniforms.u_transition.value = this.transitionStrength;
    this.uniforms.u_buildup.value = Math.max(
      this.buildupStrength,
      this.buildupPreview
    );
    this.uniforms.u_intensity.value = Math.max(
      this.musicalIntensity,
      this.intensityPreview
    );
    this.uniforms.u_variant.value = this.variantPreview >= 0
      ? this.variantPreview
      : this.worldVariant;
    this.uniforms.u_seed.value = this.visualSeed;
    this.uniforms.u_mood.value = this.spectralMood;
    this.uniforms.u_cue.value = this.sceneCue;
    this.uniforms.u_storySeeds.value.set(
      this.storySeeds[0],
      this.storySeeds[1],
      this.storySeeds[2],
      this.storySeeds[3],
    );
    this.uniforms.u_storyChapter.value = this.storyChapter;
    this.uniforms.u_musicGenes.value.set(
      this.smoothedSignature - Math.floor(this.smoothedSignature),
      this.spectralMood,
      this.rhythmicDensity,
      this.spectralComplexity + this.dynamicContrast * 0.35,
    );

    const compositeUniforms = this.compositeMaterial.uniforms;
    compositeUniforms.u_time.value = elapsedTime;
    compositeUniforms.u_volume.value = audio.volume;
    compositeUniforms.u_bass.value = audio.bass;
    compositeUniforms.u_lowMid.value = audio.lowMid;
    compositeUniforms.u_mid.value = audio.mid;
    compositeUniforms.u_highMid.value = audio.highMid;
    compositeUniforms.u_treble.value = audio.treble;
    compositeUniforms.u_beat.value = audio.beat;
    compositeUniforms.u_journey.value = this.journey;
    compositeUniforms.u_phase.value = this.worldPhase + this.spectralMood * 0.16;
    compositeUniforms.u_transition.value = this.transitionStrength;
    compositeUniforms.u_seed.value = this.visualSeed;
    compositeUniforms.u_mood.value = this.spectralMood;

    if (this.useSurrealWorld) {
      this.renderReaction(audio, elapsedTime);
    }

    if (this.useSurrealWorld) {
      this.renderSurrealWorld();
    } else {
      this.renderPass(this.worldMaterial, this.sceneTarget);
    }
    if (this.useSurrealWorld) {
      this.surrealProbeFrames += 1;
      const emptyOutput = !this.surrealLivenessChecked
        && this.surrealProbeFrames >= 4
        && !this.hasVisibleSurrealOutput();
      if (this.surrealShaderFailed || emptyOutput) {
        this.activateTempleFallback(
          this.surrealShaderFailed ? 'shader' : 'empty-output',
          this.surrealShaderFailureLog,
        );
        this.renderPass(this.worldMaterial, this.sceneTarget);
      }
    }
    this.renderBloom();
    this.renderComposite();

    this.updateRenderQuality(now);
    this.animationFrameId = requestAnimationFrame(this.render);
  };

  private updateGenerativeState(
    audio: ReturnType<AudioLevelSource['getLevels']>,
    deltaSeconds: number,
  ): void {
    const energy =
      audio.volume * 0.48
      + audio.bass * 0.24
      + audio.lowMid * 0.12
      + audio.mid * 0.09
      + audio.highMid * 0.045
      + audio.treble * 0.025;
    const beatStarted = audio.beat > 0.48 && this.previousBeat <= 0.48;
    const brightness = audio.highMid * 0.64 + audio.treble * 0.36;

    const fastResponse = energy > this.fastEnergy ? 16 : 7;
    const brightnessResponse = brightness > this.fastBrightness ? 18 : 8;
    const fastInterpolation = 1 - Math.exp(-fastResponse * deltaSeconds);
    const brightnessInterpolation = 1 - Math.exp(
      -brightnessResponse * deltaSeconds
    );
    const slowInterpolation = 1 - Math.exp(-0.48 * deltaSeconds);
    this.fastEnergy += (energy - this.fastEnergy) * fastInterpolation;
    this.slowEnergy += (energy - this.slowEnergy) * slowInterpolation;
    this.fastBrightness += (
      brightness - this.fastBrightness
    ) * brightnessInterpolation;
    this.slowBrightness += (brightness - this.slowBrightness) * slowInterpolation;
    this.beatMomentum *= Math.exp(-1.35 * deltaSeconds);
    if (beatStarted) {
      this.beatMomentum = Math.min(1, this.beatMomentum + 0.34 + audio.bass * 0.28);
    }

    // A causal musical look-ahead: rising energy and brightening harmonics
    // announce an approaching change before the strongest beat lands.
    const energyRise = Math.max(0, this.fastEnergy - this.slowEnergy);
    const spectralRise = Math.max(0, this.fastBrightness - this.slowBrightness);
    const transitionTarget = Math.min(
      1,
      energyRise * 5.4
        + spectralRise * 4.2
        + this.beatMomentum * 0.42
        + audio.beat * 0.2,
    );
    const transitionResponse = transitionTarget > this.transitionStrength ? 13 : 0.78;
    const transitionInterpolation = 1 - Math.exp(-transitionResponse * deltaSeconds);
    this.transitionStrength += (
      transitionTarget - this.transitionStrength
    ) * transitionInterpolation;

    // A buildup is a sustained rise, not one isolated kick. Slow attack lets
    // the journey visibly gather momentum; the faster release clears it after
    // the musical peak without leaving the tunnel at full speed.
    const buildupDrive = Math.min(
      1,
      energyRise * 10.5
        + spectralRise * 7.5
        + this.transitionStrength * 0.16
        + this.beatMomentum * 0.08
    );
    const buildupTarget = energy > 0.035
      ? Math.min(1, Math.max(0, (buildupDrive - 0.08) * 1.9))
      : 0;
    const buildupResponse = buildupTarget > this.buildupStrength ? 1.35 : 0.85;
    const buildupInterpolation = 1 - Math.exp(
      -buildupResponse * deltaSeconds
    );
    this.buildupStrength += (
      buildupTarget - this.buildupStrength
    ) * buildupInterpolation;
    const effectiveBuildup = Math.max(
      this.buildupStrength,
      this.buildupPreview
    );
    const intensityTarget = Math.min(
      1,
      energy * 2.45
        + this.rhythmicDensity * 0.18
        + this.beatMomentum * 0.16
        + this.transitionStrength * 0.2
        + effectiveBuildup * 0.4
    );
    const intensityResponse = intensityTarget > this.musicalIntensity
      ? 4.2
      : 1.15;
    const intensityInterpolation = 1 - Math.exp(
      -intensityResponse * deltaSeconds
    );
    this.musicalIntensity += (
      intensityTarget - this.musicalIntensity
    ) * intensityInterpolation;

    // Special world changes share one musical landing cue. The cooldown keeps
    // ordinary consecutive beats from launching unrelated phases.
    this.cueCooldown = Math.max(0, this.cueCooldown - deltaSeconds);
    this.discoveryCooldown = Math.max(
      0,
      this.discoveryCooldown - deltaSeconds
    );
    this.sceneCue *= Math.exp(-0.24 * deltaSeconds);
    const onsetStrength = energyRise * 5.8 + spectralRise * 4.6;
    const cueLanded = onsetStrength > 0.26
      || (beatStarted && transitionTarget > 0.46);
    if (cueLanded && this.cueCooldown <= 0) {
      this.sceneCue = Math.min(1, 0.68 + onsetStrength * 0.5);
      this.cueCooldown = 5.5;
      if (this.discoveryCooldown <= 0) {
        const discoverySeed = this.generateStorySeed(
          this.musicSignature
            + this.storyChapter * 3.17
            + this.spectralMood * 5.3
            + this.spectralComplexity * 7.1
        );
        let nextVariant = Math.floor(discoverySeed * 4);
        if (nextVariant === Math.round(this.targetWorldVariant)) {
          nextVariant = (nextVariant + 1 + Math.floor(discoverySeed * 3)) % 4;
        }
        this.targetWorldVariant = nextVariant;
        this.discoveryCooldown = 18 + discoverySeed * 18;
      }
    }
    const activeVariantTarget = this.variantPreview >= 0
      ? this.variantPreview
      : this.targetWorldVariant;
    const variantInterpolation = 1 - Math.exp(-0.38 * deltaSeconds);
    this.worldVariant += (
      activeVariantTarget - this.worldVariant
    ) * variantInterpolation;

    const calmExploration = 1 - Math.min(
      1,
      energy * 3.2 + this.transitionStrength * 1.4 + audio.beat * 0.7,
    );
    this.worldPhase += deltaSeconds * (
      0.008
        + energy * 0.03
        + this.transitionStrength * 0.17
        + effectiveBuildup * 0.16
        + calmExploration * 0.018
    );
    const journeySpeedTarget = 0.25
      + calmExploration * 0.045
      + this.fastEnergy * 1.15
      + this.beatMomentum * 0.22
      + this.transitionStrength * 0.45
      + effectiveBuildup * 2.2
      + effectiveBuildup * effectiveBuildup * 2.1;
    const journeySpeedResponse = journeySpeedTarget > this.journeySpeed
      ? 5.5
      : 1.1;
    const journeySpeedInterpolation = 1 - Math.exp(
      -journeySpeedResponse * deltaSeconds
    );
    this.journeySpeed += (
      journeySpeedTarget - this.journeySpeed
    ) * journeySpeedInterpolation;
    this.journey += deltaSeconds * this.journeySpeed;

    const spectralTotal =
      audio.bass
      + audio.lowMid
      + audio.mid
      + audio.highMid
      + audio.treble
      + 0.0001;
    const moodTarget = (
      audio.bass * 0.08
      + audio.lowMid * 0.28
      + audio.mid * 0.5
      + audio.highMid * 0.74
      + audio.treble * 0.96
    ) / spectralTotal;
    const moodInterpolation = 1 - Math.exp(-0.42 * deltaSeconds);
    this.spectralMood += (moodTarget - this.spectralMood) * moodInterpolation;

    this.musicSignature += deltaSeconds * (
      audio.bass * 0.071
      + audio.lowMid * 0.113
      + audio.mid * 0.173
      + audio.highMid * 0.239
      + audio.treble * 0.307
    );

    if (beatStarted) {
      this.musicSignature +=
        audio.bass * 0.37
        + audio.lowMid * 0.23
        + audio.mid * 0.19
        + audio.highMid * 0.13
        + audio.treble * 0.08;
    }

    const signatureInterpolation = 1 - Math.exp(-0.75 * deltaSeconds);
    this.smoothedSignature += (
      this.musicSignature - this.smoothedSignature
    ) * signatureInterpolation;
    this.rhythmicDensity *= Math.exp(-0.58 * deltaSeconds);
    if (beatStarted) {
      this.rhythmicDensity = Math.min(1, this.rhythmicDensity + 0.21);
    }
    const bandMean = spectralTotal / 5;
    const spectralSpread = (
      Math.abs(audio.bass - bandMean)
        + Math.abs(audio.lowMid - bandMean)
        + Math.abs(audio.mid - bandMean)
        + Math.abs(audio.highMid - bandMean)
        + Math.abs(audio.treble - bandMean)
    ) / Math.max(spectralTotal, 0.0001);
    const geneInterpolation = 1 - Math.exp(-0.3 * deltaSeconds);
    this.spectralComplexity += (
      Math.min(1, spectralSpread) - this.spectralComplexity
    ) * geneInterpolation;
    const contrastTarget = Math.min(
      1,
      Math.abs(this.fastEnergy - this.slowEnergy) * 4.0
        + this.transitionStrength * 0.45,
    );
    this.dynamicContrast += (
      contrastTarget - this.dynamicContrast
    ) * geneInterpolation;
    this.updateStoryDirector(audio);
    this.previousBeat = audio.beat;
  }

  private updateStoryDirector(
    audio: ReturnType<AudioLevelSource['getLevels']>,
  ): void {
    const audibleEnergy = audio.bass
      + audio.lowMid
      + audio.mid
      + audio.highMid
      + audio.treble;
    if (!this.storyInitializedFromMusic && audibleEnergy > 0.025) {
      const openingImprint = this.musicSignature
        + audio.bass * 1.17
        + audio.lowMid * 2.03
        + audio.mid * 3.11
        + audio.highMid * 4.07
        + audio.treble * 5.13;
      this.storySeeds[1] = this.generateStorySeed(openingImprint);
      this.storySeeds[2] = this.generateStorySeed(openingImprint + 11.71);
      this.storySeeds[3] = this.generateStorySeed(openingImprint + 23.17);
      this.visualSeed = this.generateStorySeed(openingImprint + 2.73);
      const openingVariantSeed = this.generateStorySeed(openingImprint + 5.61);
      this.targetWorldVariant = Math.floor(openingVariantSeed * 4);
      this.worldVariant = this.targetWorldVariant;
      this.discoveryCooldown = 20 + openingVariantSeed * 16;
      this.storyInitializedFromMusic = true;
    }

    const nextChapter = Math.floor(this.journey / 12);
    while (this.storyChapter < nextChapter) {
      this.storyChapter += 1;
      this.storySeeds.shift();
      const musicImprint = this.musicSignature
        + audio.bass * 1.17
        + audio.lowMid * 2.03
        + audio.mid * 3.11
        + audio.highMid * 4.07
        + audio.treble * 5.13
        + this.storyChapter * 7.31;
      const generatedSeed = this.generateStorySeed(musicImprint);
      this.storySeeds.push(generatedSeed);
    }
  }

  private generateStorySeed(value: number): number {
    const raw = Math.sin(value * 12.9898 + 78.233) * 43758.5453;
    return raw - Math.floor(raw);
  }

  private renderReaction(
    audio: ReturnType<AudioLevelSource['getLevels']>,
    elapsedTime: number,
  ): void {
    const writeIndex = 1 - this.reactionReadIndex;
    const uniforms = this.reactionMaterial.uniforms;
    uniforms.u_state.value = this.reactionTargets[this.reactionReadIndex].texture;
    uniforms.u_time.value = elapsedTime;
    uniforms.u_seed.value = this.storySeeds[1];
    uniforms.u_bass.value = audio.bass;
    uniforms.u_lowMid.value = audio.lowMid;
    uniforms.u_mid.value = audio.mid;
    uniforms.u_highMid.value = audio.highMid;
    uniforms.u_treble.value = audio.treble;
    uniforms.u_cue.value = this.sceneCue;
    uniforms.u_reset.value = this.reactionResetFrames > 0 ? 1 : 0;
    this.renderPass(this.reactionMaterial, this.reactionTargets[writeIndex]);
    this.reactionReadIndex = writeIndex;
    this.reactionResetFrames = Math.max(0, this.reactionResetFrames - 1);
    this.uniforms.u_reaction.value = this.reactionTargets[this.reactionReadIndex].texture;
  }

  private renderSurrealWorld(): void {
    const travel = this.journey / STORY_SIZE;
    const generation = Math.floor(travel);
    const progress = travel - generation;
    const currentSeed = this.getStorySeed(generation);
    const nextSeed = this.getStorySeed(generation + 1);
    const currentType = Math.floor(
      this.hash11(currentSeed * 79 + generation * 3.7) * 8,
    );
    const portalCenter = this.getPortalCenter(currentType, currentSeed);
    const portalRadius = this.getPortalRadius(currentType, currentSeed);
    const approach = this.smoothstep(0.04, 0.96, progress);
    const zoom = Math.pow(1 / portalRadius, approach);
    const surrealUniforms = this.surrealMaterial.uniforms;

    surrealUniforms.u_resolution.value.set(
      this.surrealParentTarget.width,
      this.surrealParentTarget.height,
    );
    surrealUniforms.u_viewCenter.value.copy(portalCenter).multiplyScalar(approach);
    surrealUniforms.u_viewScale.value = zoom;
    surrealUniforms.u_worldSeed.value = currentSeed;
    surrealUniforms.u_worldGeneration.value = generation;
    surrealUniforms.u_worldProgress.value = progress;
    this.renderPass(this.surrealMaterial, this.surrealParentTarget);

    surrealUniforms.u_resolution.value.set(
      this.surrealChildTarget.width,
      this.surrealChildTarget.height,
    );
    surrealUniforms.u_viewCenter.value
      .copy(portalCenter)
      .multiplyScalar((approach - 1) / portalRadius);
    surrealUniforms.u_viewScale.value = zoom * portalRadius;
    surrealUniforms.u_worldSeed.value = nextSeed;
    surrealUniforms.u_worldGeneration.value = generation + 1;
    surrealUniforms.u_worldProgress.value = 0;
    this.renderPass(this.surrealMaterial, this.surrealChildTarget);
    surrealUniforms.u_resolution.value.copy(this.drawingBufferSize);

    const compositeUniforms = this.surrealCompositeMaterial.uniforms;
    compositeUniforms.u_parent.value = this.surrealParentTarget.texture;
    compositeUniforms.u_child.value = this.surrealChildTarget.texture;
    compositeUniforms.u_progress.value = progress;
    compositeUniforms.u_portalCenter.value.copy(portalCenter);
    compositeUniforms.u_portalRadius.value = portalRadius;
    compositeUniforms.u_portalType.value = currentType;
    compositeUniforms.u_viewScale.value = zoom;
    this.renderPass(this.surrealCompositeMaterial, this.sceneTarget);
  }

  private getStorySeed(generation: number): number {
    const relative = generation - this.storyChapter;
    if (relative < -0.5) return this.storySeeds[0];
    if (relative < 0.5) return this.storySeeds[1];
    if (relative < 1.5) return this.storySeeds[2];
    return this.storySeeds[3];
  }

  private getPortalCenter(type: number, seed: number): Vector2 {
    const side = this.hash11(seed * 29) < 0.5 ? -1 : 1;
    if (type < 1) return new Vector2(side * 0.31, 0.17);
    if (type < 2) return new Vector2(0, 0.02);
    if (type < 3) return new Vector2(side * 0.24, 0.47);
    if (type < 4) return new Vector2(0, 0.05);
    if (type < 5) return new Vector2(0, 0.08);
    if (type < 6) return new Vector2(side * 0.29, 0.19);
    if (type < 7) return new Vector2(-side * 0.23, 0.25);
    return new Vector2(side * 0.42, 0.31);
  }

  private getPortalRadius(type: number, seed: number): number {
    const variation = this.hash11(seed * 43);
    if (type < 2) return 0.15 + variation * 0.025;
    if (type < 4) return 0.18 + variation * 0.035;
    return 0.2 + variation * 0.04;
  }

  private hash11(value: number): number {
    const raw = Math.sin(value * 127.1 + 311.7) * 43758.5453;
    return raw - Math.floor(raw);
  }

  private smoothstep(edge0: number, edge1: number, value: number): number {
    const normalized = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
    return normalized * normalized * (3 - 2 * normalized);
  }

  private renderBloom(): void {
    this.bloomMaterial.uniforms.u_texture.value = this.sceneTarget.texture;
    this.renderPass(this.bloomMaterial, this.bloomTargetA);

    this.blurMaterial.uniforms.u_texture.value = this.bloomTargetA.texture;
    this.blurMaterial.uniforms.u_direction.value.set(1.35, 0);
    this.renderPass(this.blurMaterial, this.bloomTargetB);

    this.blurMaterial.uniforms.u_texture.value = this.bloomTargetB.texture;
    this.blurMaterial.uniforms.u_direction.value.set(0, 1.35);
    this.renderPass(this.blurMaterial, this.bloomTargetA);

  }

  private renderComposite(): void {
    const historyWriteIndex = 1 - this.historyReadIndex;
    const historyRead = this.historyTargets[this.historyReadIndex];
    const historyWrite = this.historyTargets[historyWriteIndex];

    this.compositeMaterial.uniforms.u_scene.value = this.sceneTarget.texture;
    this.compositeMaterial.uniforms.u_bloom.value = this.bloomTargetA.texture;
    this.compositeMaterial.uniforms.u_history.value = historyRead.texture;
    this.renderPass(this.compositeMaterial, historyWrite);

    this.copyMaterial.uniforms.u_texture.value = historyWrite.texture;
    this.renderPass(this.copyMaterial, null);
    this.historyReadIndex = historyWriteIndex;
  }

  private renderPass(
    material: ShaderMaterial,
    target: WebGLRenderTarget | null,
  ): void {
    this.screen.material = material;
    this.renderer.setRenderTarget(target);
    this.activePassMaterial = material;
    try {
      this.renderer.render(this.scene, this.camera);
    } finally {
      this.activePassMaterial = null;
    }
  }

  private hasVisibleSurrealOutput(): boolean {
    this.surrealLivenessChecked = true;
    const pixel = new Uint8Array(4);
    const fractions = [0.12, 0.3, 0.5, 0.7, 0.88];
    for (const yFraction of fractions) {
      for (const xFraction of fractions) {
        this.renderer.readRenderTargetPixels(
          this.sceneTarget,
          Math.min(
            this.sceneTarget.width - 1,
            Math.max(0, Math.floor(this.sceneTarget.width * xFraction)),
          ),
          Math.min(
            this.sceneTarget.height - 1,
            Math.max(0, Math.floor(this.sceneTarget.height * yFraction)),
          ),
          1,
          1,
          pixel,
        );
        if (pixel[0] > 2 || pixel[1] > 2 || pixel[2] > 2) {
          return true;
        }
      }
    }
    return false;
  }

  private activateTempleFallback(
    reason: 'shader' | 'empty-output',
    shaderLog: string,
  ): void {
    if (!this.useSurrealWorld) {
      return;
    }
    this.useSurrealWorld = false;
    this.uniforms.u_worldStyle.value = 0;
    this.compositeMaterial.uniforms.u_worldStyle.value = 0;
    this.clearHistory();
    window.dispatchEvent(new CustomEvent('opentripper-render-fallback', {
      detail: {
        reason,
        shaderLog: shaderLog || 'Geen compilelog ontvangen',
      },
    }));
  }

  private getPixelRatio(): number {
    return Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO) * this.renderScale;
  }

  private updateRenderQuality(now: number): void {
    this.qualityFrameCount += 1;
    const elapsed = now - this.qualityWindowStartedAt;

    if (elapsed < QUALITY_SAMPLE_DURATION) {
      return;
    }

    const framesPerSecond = (this.qualityFrameCount * 1000) / elapsed;
    let nextScale = this.renderScale;

    if (framesPerSecond < 45 && this.renderScale > MIN_RENDER_SCALE) {
      nextScale = Math.max(MIN_RENDER_SCALE, this.renderScale - 0.12);
    } else if (framesPerSecond < 55 && this.renderScale > MIN_RENDER_SCALE) {
      nextScale = Math.max(MIN_RENDER_SCALE, this.renderScale - 0.07);
    } else if (
      framesPerSecond > 49
      && this.renderScale < MAX_RENDER_SCALE
    ) {
      nextScale = Math.min(MAX_RENDER_SCALE, this.renderScale + 0.03);
    }

    if (nextScale !== this.renderScale) {
      this.renderScale = nextScale;
      this.resize();
    }

    this.qualityFrameCount = 0;
    this.qualityWindowStartedAt = now;
  }
}
