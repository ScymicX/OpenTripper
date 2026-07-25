precision highp float;

varying vec2 vUv;

uniform sampler2D u_texture;
uniform vec2 u_texelSize;
uniform float u_threshold;

vec3 brightSample(vec2 uv) {
  vec3 color = texture2D(u_texture, uv).rgb;
  float brightness = max(color.r, max(color.g, color.b));
  float contribution = smoothstep(
    u_threshold - 0.16,
    u_threshold + 0.24,
    brightness
  );
  return color * contribution;
}

void main() {
  vec2 offset = u_texelSize * 1.5;
  vec3 color = brightSample(vUv) * 0.24;
  color += brightSample(vUv + vec2(offset.x, 0.0)) * 0.12;
  color += brightSample(vUv - vec2(offset.x, 0.0)) * 0.12;
  color += brightSample(vUv + vec2(0.0, offset.y)) * 0.12;
  color += brightSample(vUv - vec2(0.0, offset.y)) * 0.12;
  color += brightSample(vUv + offset) * 0.07;
  color += brightSample(vUv - offset) * 0.07;
  color += brightSample(vUv + vec2(offset.x, -offset.y)) * 0.07;
  color += brightSample(vUv + vec2(-offset.x, offset.y)) * 0.07;

  gl_FragColor = vec4(color, 1.0);
}
