precision highp float;

varying vec2 vUv;

uniform sampler2D u_scene;
uniform sampler2D u_bloom;
uniform sampler2D u_history;
uniform sampler2D u_brand;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_volume;
uniform float u_bass;
uniform float u_lowMid;
uniform float u_mid;
uniform float u_highMid;
uniform float u_treble;
uniform float u_beat;
uniform float u_journey;
uniform float u_phase;
uniform float u_transition;
uniform float u_seed;
uniform float u_mood;
uniform float u_worldStyle;

const float PI = 3.14159265359;

mat2 rotate2d(float angle) {
  float sine = sin(angle);
  float cosine = cos(angle);
  return mat2(cosine, -sine, sine, cosine);
}

float hash11(float value) {
  return fract(sin(value * 127.1 + 311.7) * 43758.5453);
}

vec3 sampleChromatic(sampler2D image, vec2 uv, vec2 direction, float amount) {
  vec2 offset = direction * amount;
  return vec3(
    texture2D(image, uv + offset).r,
    texture2D(image, uv).g,
    texture2D(image, uv - offset).b
  );
}

void main() {
  float openWorld = clamp(u_worldStyle, 0.0, 1.0);
  float dreamPhase = pow(
    0.5 + 0.5 * sin(u_phase * PI * 0.5 + u_seed * 0.31 + 5.05),
    3.0
  );
  vec2 centered = vUv - 0.5;
  centered.x *= u_resolution.x / max(u_resolution.y, 1.0);
  float radius = length(centered);
  vec2 radialDirection = radius > 0.0001 ? centered / radius : vec2(0.0);

  float breathing = (
    sin(u_time * 0.24 + u_seed) * 0.0022
      + u_bass * 0.005
      + u_beat * 0.002
  ) * mix(1.0, 0.32, openWorld);
  float lensCurve = mix(
    -0.055 - u_lowMid * 0.018,
    -0.012 - u_lowMid * 0.004,
    openWorld
  );
  vec2 sceneUv = vUv + radialDirection * radius * radius * lensCurve;
  sceneUv += radialDirection
    * sin(radius * 34.0 - u_time * 3.8)
    * u_beat
    * 0.0015
    * mix(1.0, 0.26, openWorld);
  sceneUv = 0.5 + (sceneUv - 0.5) * (1.0 - breathing);
  sceneUv = mix(sceneUv, vUv, openWorld);

  float chromaticAmount = 0.00052
    + u_highMid * 0.00072
    + u_treble * 0.00055
    + u_beat * 0.00024;
  chromaticAmount = mix(chromaticAmount, 0.00042, openWorld);
  vec3 sceneColor = sampleChromatic(
    u_scene,
    clamp(sceneUv, 0.001, 0.999),
    radialDirection,
    chromaticAmount
  );

  vec2 bloomUv = 0.5 + (sceneUv - 0.5) * mix(
    0.992 - u_bass * 0.006,
    0.998,
    openWorld
  );
  vec3 bloom = texture2D(u_bloom, clamp(bloomUv, 0.001, 0.999)).rgb;

  // The previous frame drifts inward and rotates by a fraction of a degree.
  // This creates persistent psychedelic afterimages without smearing the focus.
  vec2 historyPoint = vUv - 0.5;
  float feedbackDirection = mix(-1.0, 1.0, step(0.5, fract(u_seed * 0.37)));
  historyPoint *= rotate2d(
    feedbackDirection * (0.00065 + u_mid * 0.0008 + u_mood * 0.00035)
      * mix(1.0, 0.38, openWorld)
  );
  historyPoint *= mix(
    1.0035 + u_bass * 0.0018,
    1.0015 + u_bass * 0.001,
    openWorld
  );
  historyPoint += radialDirection
    * sin(radius * 18.0 + u_time * 0.9)
    * (0.00022 + u_volume * 0.0003)
    * mix(1.0, 0.24, openWorld);
  historyPoint.x += sin(u_time * 0.21 + vUv.y * 8.0)
    * 0.00045
    * openWorld;
  historyPoint = mix(historyPoint, vUv - 0.5, openWorld);
  vec2 historyUv = historyPoint + 0.5;
  vec3 history = sampleChromatic(
    u_history,
    clamp(historyUv, 0.002, 0.998),
    radialDirection,
    0.0008 + u_treble * 0.0008
  );

  float historyVignette = smoothstep(0.82, 0.18, radius);
  float feedback = (
    0.052
    + u_volume * 0.055
    + u_bass * 0.018
    + dreamPhase * 0.018
  ) * historyVignette * mix(1.0, 0.54, openWorld);
  vec3 color = sceneColor;
  color += bloom
    * (0.17 + u_volume * 0.29 + u_beat * 0.075)
    * mix(1.0, 0.82, openWorld);
  color += history * feedback;

  // A faint spectral halo adds motion even during quieter musical passages.
  float haloRadius = mix(0.24, 0.38, u_mood)
    + sin(u_time * 0.24 + u_phase) * 0.025;
  float halo = exp(-5.5 * abs(radius - haloRadius));
  vec3 haloColor = 0.5 + 0.5 * cos(
    2.0 * PI * (
      u_time * 0.035
      + radius
      + u_seed * 0.13
      + vec3(0.0, 0.33, 0.67)
    )
  );
  color += haloColor
    * halo
    * (0.004 + u_volume * 0.015 + dreamPhase * 0.006)
    * mix(1.0, 0.08, openWorld);

  // A rare signature travels toward the viewer as a faint reflection inside
  // the same chamber rhythm as the world, never as a fixed UI watermark.
  float brandChamber = floor((u_journey + 4.0) / 14.0);
  float brandLocal = fract((u_journey + 4.0) / 14.0);
  float brandSelected = step(
    0.84,
    hash11(brandChamber + floor(u_seed * 3.0) * 7.0)
  );
  float brandEnvelope = smoothstep(0.08, 0.28, brandLocal)
    * (1.0 - smoothstep(0.68, 0.92, brandLocal));
  float brandPresence = brandSelected
    * brandEnvelope
    * (0.42 + u_transition * 0.58);
  float brandApproach = smoothstep(0.08, 0.88, brandLocal);
  float brandWidth = mix(0.24, 0.78, brandApproach);
  vec2 brandPoint = vUv - 0.5;
  brandPoint -= vec2(
    sin(u_seed * 2.3 + brandChamber) * 0.08,
    cos(u_seed * 1.7 + brandChamber * 0.61) * 0.045
  ) * brandEnvelope;
  brandPoint *= rotate2d(
    sin(u_time * 0.17 + brandChamber) * 0.035
  );
  brandPoint += radialDirection
    * sin(radius * 21.0 - u_time * 0.7)
    * 0.0018;
  vec2 brandUv = brandPoint / vec2(brandWidth, brandWidth / 3.61) + 0.5;
  float brandBounds = step(0.0, brandUv.x)
    * step(brandUv.x, 1.0)
    * step(0.0, brandUv.y)
    * step(brandUv.y, 1.0);
  vec4 brand = texture2D(u_brand, clamp(brandUv, 0.0, 1.0));
  float brandAlpha = brand.a
    * brandBounds
    * brandPresence
    * (0.075 + u_volume * 0.055 + u_beat * 0.045);
  vec3 brandTint = mix(
    brand.rgb,
    haloColor * (0.55 + brand.rgb * 0.65),
    0.34 + u_mood * 0.22
  );
  color += brandTint * brandAlpha * (1.0 - color * 0.45);

  color *= mix(0.86, 1.06, openWorld);
  float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luminance), color, mix(1.0, 1.18, openWorld));
  color = color / (
    1.0
      + max(color - 0.62, 0.0)
      * mix(0.44, 0.24, openWorld)
  );
  float vignette = mix(
    smoothstep(0.86, 0.16, radius),
    smoothstep(1.18, 0.28, radius),
    openWorld
  );
  color *= mix(
    0.16 + vignette * 0.88,
    0.28 + vignette * 0.76,
    openWorld
  );
  color = max(color - vec3(0.0045), 0.0);

  gl_FragColor = vec4(max(color, 0.0), 1.0);
}
