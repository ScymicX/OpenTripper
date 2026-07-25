precision highp float;

varying vec2 vUv;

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
uniform float u_cue;
uniform vec4 u_musicGenes;
uniform sampler2D u_reaction;
uniform vec2 u_viewCenter;
uniform float u_viewScale;
uniform float u_worldSeed;
uniform float u_worldGeneration;
uniform float u_worldProgress;

const float PI = 3.14159265359;
const float FAR_CLIP = 42.0;
const int MAX_STEPS = 64;

mat2 rotate2d(float angle) {
  float sine = sin(angle);
  float cosine = cos(angle);
  return mat2(cosine, -sine, sine, cosine);
}

float hash11(float value) {
  return fract(sin(value * 127.1 + 311.7) * 43758.5453);
}

float hash21(vec2 point) {
  point = fract(point * vec2(123.34, 456.21));
  point += dot(point, point + 45.32);
  return fract(point.x * point.y);
}

float valueNoise(vec2 point) {
  vec2 cell = floor(point);
  vec2 local = fract(point);
  local = local * local * (3.0 - 2.0 * local);
  return mix(
    mix(hash21(cell), hash21(cell + vec2(1.0, 0.0)), local.x),
    mix(hash21(cell + vec2(0.0, 1.0)), hash21(cell + 1.0), local.x),
    local.y
  );
}

float fbm(vec2 point) {
  float result = 0.0;
  float amplitude = 0.52;
  for (int octave = 0; octave < 4; octave++) {
    result += valueNoise(point) * amplitude;
    point = rotate2d(0.63) * point * 2.04 + 7.13;
    amplitude *= 0.48;
  }
  return result;
}

float ridgedFbm(vec2 point) {
  float result = 0.0;
  float amplitude = 0.55;
  for (int octave = 0; octave < 3; octave++) {
    float ridge = 1.0 - abs(valueNoise(point) * 2.0 - 1.0);
    result += ridge * ridge * amplitude;
    point = rotate2d(-0.71) * point * 2.13 + 4.37;
    amplitude *= 0.46;
  }
  return result;
}

float sdSphere(vec3 point, float radius) {
  return length(point) - radius;
}

float sdEllipsoid(vec3 point, vec3 radii) {
  float normalizedLength = length(point / radii);
  float gradientLength = length(point / (radii * radii));
  return normalizedLength * (normalizedLength - 1.0)
    / max(gradientLength, 0.0001);
}

float sdBox(vec3 point, vec3 bounds) {
  vec3 distanceToBounds = abs(point) - bounds;
  return length(max(distanceToBounds, 0.0))
    + min(max(distanceToBounds.x, max(distanceToBounds.y, distanceToBounds.z)), 0.0);
}

float sdCapsule(vec3 point, vec3 start, vec3 end, float radius) {
  vec3 fromStart = point - start;
  vec3 axis = end - start;
  float projection = clamp(
    dot(fromStart, axis) / max(dot(axis, axis), 0.0001),
    0.0,
    1.0
  );
  return length(fromStart - axis * projection) - radius;
}

float sdTorusXY(vec3 point, vec2 radii) {
  vec2 ring = vec2(length(point.xy) - radii.x, point.z);
  return length(ring) - radii.y;
}

float sdOctahedron(vec3 point, float size) {
  point = abs(point);
  return (point.x + point.y + point.z - size) * 0.57735027;
}

float smoothUnion(float first, float second, float radius) {
  float blend = clamp(0.5 + 0.5 * (second - first) / radius, 0.0, 1.0);
  return mix(second, first, blend) - radius * blend * (1.0 - blend);
}

vec2 nearestSurface(vec2 current, float distanceToSurface, float material) {
  return distanceToSurface < current.x
    ? vec2(distanceToSurface, material)
    : current;
}

float pathCenter(float z) {
  return sin(z * 0.041 + u_worldSeed * 9.0) * 1.45
    + sin(z * 0.013 + u_worldSeed * 21.0) * 0.75;
}

float terrainHeight(vec2 xz) {
  float pathDistance = abs(xz.x - pathCenter(xz.y));
  float broad = fbm(xz * vec2(0.075, 0.055) + u_worldSeed * 17.0);
  float ridges = ridgedFbm(xz * 0.13 - u_worldSeed * 11.0);
  float valley = smoothstep(0.2, 4.8, pathDistance);
  float distantMass = valley * valley * (1.1 + ridges * 2.8);
  float pathTexture = (broad - 0.5) * mix(0.22, 0.72, valley);
  return -0.82 + distantMass + pathTexture;
}

vec2 objectCoordinates(vec3 point, out vec2 cell, out float identity) {
  const float spacing = 6.4;
  cell = floor((point.xz + spacing * 0.5) / spacing);
  vec2 localXZ = mod(point.xz + spacing * 0.5, spacing) - spacing * 0.5;
  identity = hash21(cell + floor(u_worldSeed * 271.0));
  return localXZ;
}

vec2 mapScene(vec3 point) {
  vec2 result = vec2(100.0, 0.0);
  float ground = point.y - terrainHeight(point.xz);
  result = nearestSurface(result, ground * 0.72, 1.0);

  vec2 cell;
  float identity;
  vec2 localXZ = objectCoordinates(point, cell, identity);
  float side = hash21(cell + 19.7) < 0.5 ? -1.0 : 1.0;
  float corridor = 1.65 + hash21(cell + 31.1) * 1.18;
  float objectX = pathCenter(cell.y * 6.4) + side * corridor;
  vec3 local = point;
  local.x = point.x - objectX;
  local.z = localXZ.y + (hash21(cell + 7.3) - 0.5) * 1.7;
  float anchorHeight = terrainHeight(vec2(objectX, cell.y * 6.4));
  local.y -= anchorHeight;

  float type = floor(hash21(cell + u_worldSeed * 83.0) * 5.0);
  float permission = smoothstep(0.08, 0.34, identity + u_musicGenes.z * 0.18);
  float breathing = 1.0
    + sin(u_time * (0.16 + identity * 0.12) + identity * 19.0)
      * (0.025 + u_lowMid * 0.035);
  local.y /= breathing;

  if (type < 1.0) {
    float trunk = sdCapsule(
      local,
      vec3(0.0, 0.0, 0.0),
      vec3(0.0, 1.52 + identity * 0.65, 0.0),
      0.12 + u_bass * 0.035
    );
    float branchA = sdCapsule(
      local,
      vec3(0.0, 0.85, 0.0),
      vec3(-0.62, 1.45, 0.08),
      0.075
    );
    float branchB = sdCapsule(
      local,
      vec3(0.0, 1.08, 0.0),
      vec3(0.69, 1.68, -0.04),
      0.07
    );
    float crown = sdSphere(local - vec3(-0.46, 1.58, 0.02), 0.48);
    crown = smoothUnion(crown, sdSphere(local - vec3(0.45, 1.72, 0.0), 0.54), 0.22);
    crown = smoothUnion(crown, sdSphere(local - vec3(0.0, 2.02, 0.0), 0.61), 0.25);
    float organism = smoothUnion(trunk, min(branchA, branchB), 0.1);
    organism = smoothUnion(organism, crown, 0.18);
    result = nearestSurface(result, organism + (1.0 - permission) * 0.7, 2.0);
  } else if (type < 2.0) {
    vec3 headPoint = local - vec3(0.0, 1.05, 0.0);
    float head = sdEllipsoid(headPoint, vec3(0.56, 0.78, 0.43));
    float eyeLeft = sdSphere(headPoint - vec3(-0.2, 0.19, -0.37), 0.115);
    float eyeRight = sdSphere(headPoint - vec3(0.2, 0.19, -0.37), 0.115);
    head = max(head, -min(eyeLeft, eyeRight));
    float crown = sdTorusXY(
      local - vec3(0.0, 1.78, 0.0),
      vec2(0.47 + u_treble * 0.08, 0.055)
    );
    float neck = sdCapsule(local, vec3(0.0, 0.15, 0.0), vec3(0.0, 0.72, 0.0), 0.26);
    float figure = smoothUnion(head, neck, 0.13);
    figure = smoothUnion(figure, crown, 0.06);
    result = nearestSurface(result, figure + (1.0 - permission) * 0.7, 3.0);
  } else if (type < 3.0) {
    float leftPillar = sdCapsule(
      local,
      vec3(-0.62, 0.0, 0.0),
      vec3(-0.62, 1.42, 0.0),
      0.12
    );
    float rightPillar = sdCapsule(
      local,
      vec3(0.62, 0.0, 0.0),
      vec3(0.62, 1.42, 0.0),
      0.12
    );
    float arch = sdTorusXY(local - vec3(0.0, 1.4, 0.0), vec2(0.62, 0.12));
    arch = max(arch, -(local.y - 1.38));
    float gate = min(min(leftPillar, rightPillar), arch);
    result = nearestSurface(result, gate + (1.0 - permission) * 0.8, 4.0);
  } else if (type < 4.0) {
    float stem = sdCapsule(
      local,
      vec3(0.0, 0.0, 0.0),
      vec3(0.0, 1.13, 0.0),
      0.075
    );
    vec3 flowerPoint = local - vec3(0.0, 1.32, 0.0);
    float flower = sdSphere(flowerPoint, 0.24);
    for (int petalIndex = 0; petalIndex < 6; petalIndex++) {
      float angle = float(petalIndex) * PI / 3.0 + identity;
      vec3 petalPoint = flowerPoint;
      petalPoint.xy -= vec2(cos(angle), sin(angle)) * 0.38;
      petalPoint.xy *= rotate2d(-angle);
      flower = smoothUnion(
        flower,
        sdEllipsoid(petalPoint, vec3(0.3, 0.13, 0.11)),
        0.075
      );
    }
    result = nearestSurface(
      result,
      smoothUnion(stem, flower, 0.1) + (1.0 - permission) * 0.72,
      5.0
    );
  } else {
    vec3 crystalPoint = local - vec3(0.0, 0.86, 0.0);
    crystalPoint.xz *= rotate2d(identity * PI + u_phase * 0.025);
    float crystal = sdOctahedron(crystalPoint / vec3(0.62, 1.5, 0.62), 0.75) * 0.62;
    float satelliteA = sdOctahedron(
      (local - vec3(-0.46, 0.48, 0.14)) / vec3(0.36, 0.72, 0.36),
      0.68
    ) * 0.36;
    float satelliteB = sdOctahedron(
      (local - vec3(0.48, 0.57, -0.12)) / vec3(0.34, 0.82, 0.34),
      0.68
    ) * 0.34;
    crystal = smoothUnion(crystal, min(satelliteA, satelliteB), 0.08);
    result = nearestSurface(result, crystal + (1.0 - permission) * 0.75, 6.0);
  }

  return result;
}

vec3 calculateNormal(vec3 point) {
  const float epsilon = 0.004;
  vec2 offset = vec2(epsilon, -epsilon);
  return normalize(
    offset.xyy * mapScene(point + offset.xyy).x
    + offset.yyx * mapScene(point + offset.yyx).x
    + offset.yxy * mapScene(point + offset.yxy).x
    + offset.xxx * mapScene(point + offset.xxx).x
  );
}

float ambientOcclusion(vec3 point, vec3 normal) {
  float occlusion = 0.0;
  float weight = 1.0;
  for (int index = 1; index <= 4; index++) {
    float distanceFromSurface = float(index) * 0.095;
    float sceneDistance = mapScene(point + normal * distanceFromSurface).x;
    occlusion += (distanceFromSurface - sceneDistance) * weight;
    weight *= 0.55;
  }
  return clamp(1.0 - occlusion * 1.35, 0.12, 1.0);
}

vec3 jewelPalette(float phase) {
  vec3 color = 0.55 + 0.45 * cos(
    2.0 * PI * (phase + vec3(0.0, 0.27, 0.61))
  );
  return pow(max(color, 0.0), vec3(0.68));
}

vec3 skyColor(vec3 direction, vec3 rayOrigin) {
  float horizon = pow(1.0 - max(direction.y, 0.0), 3.2);
  vec3 zenith = mix(
    vec3(0.002, 0.004, 0.022),
    vec3(0.025, 0.003, 0.075),
    u_mood
  );
  vec3 horizonColor = jewelPalette(u_worldSeed + 0.17) * 0.34;
  vec3 color = mix(zenith, horizonColor, horizon);
  vec3 sunDirection = normalize(vec3(-0.42, 0.36, 0.83));
  float sun = pow(max(dot(direction, sunDirection), 0.0), 280.0);
  float aura = pow(max(dot(direction, sunDirection), 0.0), 9.0);
  color += vec3(1.0, 0.23, 0.035) * aura * 0.28;
  color += vec3(1.0, 0.82, 0.28) * sun * 2.2;
  vec2 starCell = floor(direction.xz / max(abs(direction.y), 0.08) * 230.0);
  float stars = step(0.994, hash21(starCell + floor(u_worldSeed * 91.0)));
  color += stars * vec3(0.35, 0.62, 1.0) * smoothstep(0.1, 0.65, direction.y);
  return color;
}

vec3 surfaceColor(vec3 point, vec3 normal, float material) {
  vec3 first = jewelPalette(u_worldSeed + material * 0.083 + u_musicGenes.x * 0.2);
  vec3 second = jewelPalette(u_worldSeed + 0.31 + material * 0.047 + u_mood * 0.12);
  vec2 reactionUv = fract(
    point.xz * (0.045 + material * 0.004)
      + point.xy * 0.018
      + u_worldSeed * vec2(3.7, 5.1)
  );
  vec2 chemicals = texture2D(u_reaction, reactionUv).rg;
  float reactionPattern = smoothstep(-0.1, 0.28, chemicals.y - chemicals.x * 0.48);
  float flowingInk = fbm(point.xz * 0.72 + point.y * vec2(0.28, -0.19));
  float contour = 0.5 + 0.5 * sin(
    point.y * (15.0 + u_musicGenes.w * 9.0)
      + flowingInk * 8.0
      + material * 1.7
  );
  contour = pow(contour, 7.0);
  vec3 color = mix(first * 0.35, second, reactionPattern * 0.72 + flowingInk * 0.28);
  color = mix(color, vec3(0.006, 0.004, 0.026), contour * 0.42);

  if (material < 1.5) {
    float path = smoothstep(1.5, 0.15, abs(point.x - pathCenter(point.z)));
    vec3 groundColor = mix(
      vec3(0.018, 0.025, 0.08),
      jewelPalette(u_worldSeed + point.z * 0.004) * 0.42,
      flowingInk
    );
    color = mix(groundColor, vec3(0.08, 0.32, 0.36), path * 0.38);
    float runes = pow(0.5 + 0.5 * sin(point.z * 4.2 + flowingInk * 11.0), 16.0);
    color += jewelPalette(u_worldSeed + 0.66) * runes * path * 0.38;
  } else if (material > 2.5 && material < 3.5) {
    vec2 cell;
    float identity;
    vec2 localXZ = objectCoordinates(point, cell, identity);
    float objectX = pathCenter(cell.y * 6.4)
      + (hash21(cell + 19.7) < 0.5 ? -1.0 : 1.0)
        * (1.65 + hash21(cell + 31.1) * 1.18);
    vec2 faceUv = vec2(point.x - objectX, point.y - terrainHeight(vec2(objectX, cell.y * 6.4)) - 1.05);
    float eyeBand = exp(-55.0 * abs(abs(faceUv.x) - 0.2))
      * exp(-70.0 * abs(faceUv.y - 0.19));
    color += vec3(0.15, 0.75, 1.0) * eyeBand * (0.55 + u_highMid * 0.6);
  }
  return color;
}

vec2 marchScene(vec3 rayOrigin, vec3 rayDirection) {
  float distanceAlongRay = 0.04;
  float material = 0.0;
  for (int stepIndex = 0; stepIndex < MAX_STEPS; stepIndex++) {
    vec3 point = rayOrigin + rayDirection * distanceAlongRay;
    vec2 scene = mapScene(point);
    float threshold = 0.0018 + distanceAlongRay * 0.00042;
    if (scene.x < threshold || distanceAlongRay > FAR_CLIP) {
      material = scene.y;
      break;
    }
    distanceAlongRay += max(scene.x * 0.68, 0.012);
  }
  return vec2(distanceAlongRay, material);
}

vec3 acesToneMap(vec3 color) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((color * (a * color + b)) / (color * (c * color + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = (2.0 * gl_FragCoord.xy - u_resolution.xy)
    / min(u_resolution.x, u_resolution.y);
  float worldDistance = u_worldGeneration * 18.0 + u_worldProgress * 18.0;
  float cameraX = pathCenter(worldDistance);
  float cameraHeight = terrainHeight(vec2(cameraX, worldDistance)) + 1.32;
  vec3 rayOrigin = vec3(cameraX, cameraHeight, worldDistance);
  float lookDistance = 4.8;
  float targetZ = worldDistance + lookDistance;
  float targetX = pathCenter(targetZ);
  float targetHeight = terrainHeight(vec2(targetX, targetZ)) + 0.98;
  vec3 forward = normalize(vec3(targetX, targetHeight, targetZ) - rayOrigin);
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = normalize(cross(right, forward));
  float fieldOfView = 1.06 - u_transition * 0.035;
  vec3 rayDirection = normalize(
    forward * fieldOfView + right * uv.x + up * uv.y
  );

  vec3 color = skyColor(rayDirection, rayOrigin);
  vec2 hit = marchScene(rayOrigin, rayDirection);
  if (hit.x < FAR_CLIP) {
    vec3 point = rayOrigin + rayDirection * hit.x;
    vec3 normal = calculateNormal(point);
    vec3 sunDirection = normalize(vec3(-0.42, 0.68, 0.83));
    vec3 viewDirection = -rayDirection;
    float diffuse = max(dot(normal, sunDirection), 0.0);
    float skyLight = normal.y * 0.5 + 0.5;
    float occlusion = ambientOcclusion(point, normal);
    float fresnel = pow(1.0 - max(dot(normal, viewDirection), 0.0), 3.0);
    vec3 base = surfaceColor(point, normal, hit.y);
    vec3 lit = base * (0.16 + diffuse * 0.82 + skyLight * 0.31) * occlusion;
    lit += jewelPalette(u_worldSeed + hit.y * 0.11)
      * fresnel
      * (0.18 + u_treble * 0.22);
    float sparkle = pow(max(dot(reflect(-sunDirection, normal), viewDirection), 0.0), 48.0);
    lit += vec3(1.0, 0.72, 0.25) * sparkle * (0.38 + u_beat * 0.45);
    float fog = 1.0 - exp(-hit.x * hit.x * 0.0022);
    color = mix(lit, skyColor(rayDirection, rayOrigin), fog);
  }

  float vignette = 1.0 - smoothstep(0.58, 1.58, length(uv * vec2(0.72, 1.0)));
  color *= 0.58 + vignette * 0.5;
  color += jewelPalette(u_worldSeed + 0.43)
    * u_beat
    * exp(-length(uv) * 2.2)
    * 0.022;
  color = acesToneMap(color * (1.08 + u_volume * 0.14));
  color = pow(color, vec3(1.0 / 2.2));
  gl_FragColor = vec4(color, 1.0);
}
