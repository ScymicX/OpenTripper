precision highp float;

varying vec2 vUv;

uniform sampler2D u_texture;
uniform vec2 u_texelSize;
uniform vec2 u_direction;

void main() {
  vec2 offset = u_texelSize * u_direction;
  vec3 color = texture2D(u_texture, vUv).rgb * 0.227027;
  color += texture2D(u_texture, vUv + offset * 1.384615).rgb * 0.316216;
  color += texture2D(u_texture, vUv - offset * 1.384615).rgb * 0.316216;
  color += texture2D(u_texture, vUv + offset * 3.230769).rgb * 0.070270;
  color += texture2D(u_texture, vUv - offset * 3.230769).rgb * 0.070270;

  gl_FragColor = vec4(color, 1.0);
}
