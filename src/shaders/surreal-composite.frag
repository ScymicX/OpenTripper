precision highp float;

varying vec2 vUv;

uniform sampler2D u_parent;
uniform sampler2D u_child;
uniform vec2 u_resolution;
uniform float u_progress;
uniform vec2 u_portalCenter;
uniform float u_portalRadius;
uniform float u_transition;

void main() {
  vec2 point = vUv - vec2(0.5, 0.48);
  point.x *= u_resolution.x / max(u_resolution.y, 1.0);
  float progress = smoothstep(0.06, 0.98, u_progress);
  float distantWindow = 1.0 - smoothstep(
    mix(0.035, 1.25, progress),
    mix(0.055, 1.45, progress),
    length(point * vec2(1.0, 1.34))
  );
  float succession = smoothstep(0.76, 0.985, u_progress);
  float reveal = max(distantWindow * smoothstep(0.12, 0.48, u_progress), succession);
  reveal = reveal * reveal * (3.0 - 2.0 * reveal);
  vec3 parent = texture2D(u_parent, vUv).rgb;
  vec3 child = texture2D(u_child, vUv).rgb;
  float rim = exp(-62.0 * abs(
    length(point * vec2(1.0, 1.34)) - mix(0.045, 1.34, progress)
  ));
  vec3 color = mix(parent, child, reveal);
  color += vec3(0.08, 0.34, 0.48) * rim * (1.0 - succession) * 0.16;
  gl_FragColor = vec4(color, 1.0);
}
