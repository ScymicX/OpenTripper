import { Vector2, Vector4, type IUniform, type Texture } from 'three';

export interface VisualizerUniforms {
  [uniform: string]: IUniform;
  u_time: IUniform<number>;
  u_resolution: IUniform<Vector2>;
  u_volume: IUniform<number>;
  u_bass: IUniform<number>;
  u_lowMid: IUniform<number>;
  u_mid: IUniform<number>;
  u_highMid: IUniform<number>;
  u_treble: IUniform<number>;
  u_beat: IUniform<number>;
  u_journey: IUniform<number>;
  u_phase: IUniform<number>;
  u_transition: IUniform<number>;
  u_seed: IUniform<number>;
  u_mood: IUniform<number>;
  u_cue: IUniform<number>;
  u_buildup: IUniform<number>;
  u_intensity: IUniform<number>;
  u_variant: IUniform<number>;
  u_patternMix: IUniform<number>;
  u_storySeeds: IUniform<Vector4>;
  u_storyChapter: IUniform<number>;
  u_worldStyle: IUniform<number>;
  u_musicGenes: IUniform<Vector4>;
  u_reaction: IUniform<Texture | null>;
}

export function createShaderUniforms(): VisualizerUniforms {
  return {
    u_time: { value: 0 },
    u_resolution: { value: new Vector2(1, 1) },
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
    u_cue: { value: 0 },
    u_buildup: { value: 0 },
    u_intensity: { value: 0 },
    u_variant: { value: 0 },
    u_patternMix: { value: 1 },
    u_storySeeds: { value: new Vector4(0.173, 0.419, 0.731, 0.293) },
    u_storyChapter: { value: 0 },
    u_worldStyle: { value: 1 },
    u_musicGenes: { value: new Vector4(0.173, 0.5, 0, 0.2) },
    u_reaction: { value: null },
  };
}
