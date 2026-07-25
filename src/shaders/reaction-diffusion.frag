precision highp float;

varying vec2 vUv;

uniform sampler2D u_state;
uniform vec2 u_texelSize;
uniform float u_time;
uniform float u_seed;
uniform float u_bass;
uniform float u_lowMid;
uniform float u_mid;
uniform float u_highMid;
uniform float u_treble;
uniform float u_cue;
uniform float u_reset;

float hash21(vec2 point) {
  point = fract(point * vec2(123.34, 456.21));
  point += dot(point, point + 45.32);
  return fract(point.x * point.y);
}

vec2 readState(vec2 uv) {
  return texture2D(u_state, fract(uv)).rg;
}

void main() {
  if (u_reset > 0.5) {
    vec2 centered = vUv - 0.5;
    float cells = hash21(floor(vUv * 22.0) + floor(u_seed * 97.0));
    float radial = length(centered - vec2(
      sin(u_seed * 11.0) * 0.16,
      cos(u_seed * 7.0) * 0.13
    ));
    float chemicalB = step(0.72, cells)
      * (1.0 - smoothstep(0.08, 0.36, radial))
      + (1.0 - smoothstep(0.025, 0.055, abs(radial - 0.22))) * 0.82;
    gl_FragColor = vec4(1.0 - chemicalB * 0.45, chemicalB, 0.0, 1.0);
    return;
  }

  vec2 center = readState(vUv);
  vec2 laplacian = readState(vUv + vec2(u_texelSize.x, 0.0))
    + readState(vUv - vec2(u_texelSize.x, 0.0))
    + readState(vUv + vec2(0.0, u_texelSize.y))
    + readState(vUv - vec2(0.0, u_texelSize.y))
    + readState(vUv + u_texelSize) * 0.2
    + readState(vUv - u_texelSize) * 0.2
    + readState(vUv + vec2(u_texelSize.x, -u_texelSize.y)) * 0.2
    + readState(vUv + vec2(-u_texelSize.x, u_texelSize.y)) * 0.2
    - center * 4.8;

  float feed = 0.031
    + u_lowMid * 0.008
    + sin(u_seed * 13.0) * 0.002;
  float kill = 0.057
    + u_highMid * 0.005
    - u_bass * 0.002;
  float reaction = center.x * center.y * center.y;
  float chemicalA = center.x
    + (0.92 * laplacian.x - reaction + feed * (1.0 - center.x));
  float chemicalB = center.y
    + (0.46 * laplacian.y + reaction - (kill + feed) * center.y);

  vec2 injectionPoint = fract(vec2(
    u_seed * 7.31 + u_time * 0.003,
    u_seed * 11.17 - u_time * 0.002
  ));
  vec2 injectionDelta = abs(vUv - injectionPoint);
  injectionDelta = min(injectionDelta, 1.0 - injectionDelta);
  float injection = (1.0 - smoothstep(0.0, 0.035, length(injectionDelta)))
    * (u_cue * 0.12 + u_mid * 0.012 + u_treble * 0.008);
  chemicalB += injection;
  chemicalA -= injection * 0.35;

  gl_FragColor = vec4(
    clamp(chemicalA, 0.0, 1.0),
    clamp(chemicalB, 0.0, 1.0),
    0.0,
    1.0
  );
}
