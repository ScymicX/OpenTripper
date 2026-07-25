precision highp float;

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
uniform float u_buildup;
uniform float u_intensity;
uniform float u_variant;
uniform float u_patternMix;
uniform vec4 u_musicGenes;

const float PI = 3.14159265359;
const float FAR_CLIP = 36.0;
const int MAX_STEPS = 96;
const float CHAMBER_SPACING = 14.0;

mat2 rotate2d(float angle) {
  float sine = sin(angle);
  float cosine = cos(angle);
  return mat2(cosine, -sine, sine, cosine);
}

float hash21(vec2 point) {
  point = fract(point * vec2(123.34, 456.21));
  point += dot(point, point + 45.32);
  return fract(point.x * point.y);
}

float variantWeight(float variant) {
  return 1.0 - smoothstep(0.32, 0.78, abs(u_variant - variant));
}

float sdBox(vec3 point, vec3 bounds) {
  vec3 distanceToBounds = abs(point) - bounds;
  return length(max(distanceToBounds, 0.0))
    + min(max(distanceToBounds.x, max(distanceToBounds.y, distanceToBounds.z)), 0.0);
}

float sdRoundedBox(vec3 point, vec3 bounds, float radius) {
  vec3 distanceToBounds = abs(point) - bounds + radius;
  return length(max(distanceToBounds, 0.0))
    + min(max(distanceToBounds.x, max(distanceToBounds.y, distanceToBounds.z)), 0.0)
    - radius;
}

float sdRoundedRect(vec2 point, vec2 bounds, float radius) {
  vec2 distanceToBounds = abs(point) - bounds + radius;
  return length(max(distanceToBounds, 0.0))
    + min(max(distanceToBounds.x, distanceToBounds.y), 0.0)
    - radius;
}

float sdBoxFrame(vec3 point, vec3 bounds, float edge) {
  point = abs(point) - bounds;
  vec3 folded = abs(point + edge) - edge;

  float xEdge = length(max(vec3(point.x, folded.y, folded.z), 0.0))
    + min(max(point.x, max(folded.y, folded.z)), 0.0);
  float yEdge = length(max(vec3(folded.x, point.y, folded.z), 0.0))
    + min(max(folded.x, max(point.y, folded.z)), 0.0);
  float zEdge = length(max(vec3(folded.x, folded.y, point.z), 0.0))
    + min(max(folded.x, max(folded.y, point.z)), 0.0);

  return min(xEdge, min(yEdge, zEdge));
}

float sdOctahedron(vec3 point, float size) {
  point = abs(point);
  return (point.x + point.y + point.z - size) * 0.57735027;
}

float sdTorus(vec3 point, vec2 radii) {
  vec2 ring = vec2(length(point.xy) - radii.x, point.z);
  return length(ring) - radii.y;
}

float sdCapsule(vec3 point, vec3 start, vec3 end, float radius) {
  vec3 startToPoint = point - start;
  vec3 startToEnd = end - start;
  float projection = clamp(
    dot(startToPoint, startToEnd) / dot(startToEnd, startToEnd),
    0.0,
    1.0
  );
  return length(startToPoint - startToEnd * projection) - radius;
}

float sdEllipsoid(vec3 point, vec3 radii) {
  float normalizedLength = length(point / radii);
  float gradientLength = length(point / (radii * radii));
  return normalizedLength * (normalizedLength - 1.0) / gradientLength;
}

vec2 nearestSurface(vec2 current, float distanceToSurface, float material) {
  return distanceToSurface < current.x
    ? vec2(distanceToSurface, material)
    : current;
}

vec2 tunnelBendOffset(float worldZ) {
  // A bend is a lateral excursion of the corridor itself. Its entrance and
  // exit are straight, so the camera can follow the centerline without a
  // disconnected sideways sweep.
  const float bendSpacing = 31.0;
  float bendCoordinate = (
    worldZ
    - u_journey
    + u_seed * 8.7
  ) / bendSpacing;
  float bendId = floor(bendCoordinate);
  float bendProgress = fract(bendCoordinate);
  float bendEnvelope = smoothstep(0.08, 0.28, bendProgress)
    * (1.0 - smoothstep(0.72, 0.92, bendProgress));
  float bendSelection = step(
    0.68,
    hash21(vec2(
      bendId + floor(u_seed * 17.0),
      floor(u_seed * 29.0) + 4.0
    ))
  );
  // Unselected chapters still receive a barely perceptible bow; selected
  // chapters form the experiment's recognisable curve.
  float bendPermission = mix(0.18, 1.0, bendSelection);
  float bendStrength = 0.28 * bendPermission;
  float bendDirection = hash21(vec2(
    bendId * 1.73 + floor(u_seed * 13.0),
    floor(u_seed * 7.0) + 9.0
  )) * 2.0 * PI;
  vec2 direction = vec2(cos(bendDirection), sin(bendDirection));
  return direction * bendEnvelope * bendStrength;
}

vec3 twistTemple(vec3 point) {
  point.xy -= tunnelBendOffset(point.z);
  float depth = clamp((5.0 - point.z) / 11.0, 0.0, 1.0);
  // The room turns as one slow spatial gesture. Depth supplies most of the
  // spiral; time only lets it breathe, so the image never jitters per beat.
  float twist = u_time * 0.012
    + u_journey * 0.009
    + depth * (0.38 + u_mood * 0.12)
    + sin(u_time * 0.045 + u_seed * 1.7) * 0.022;
  point.xy *= rotate2d(twist);
  return point;
}

float chamberIdAt(float flowZ) {
  return floor((flowZ + 5.5) / CHAMBER_SPACING + 0.5);
}

float chamberLocalZ(float flowZ) {
  return mod(
    flowZ + 5.5 + CHAMBER_SPACING * 0.5,
    CHAMBER_SPACING
  ) - CHAMBER_SPACING * 0.5;
}

float openChamberSelection(float chamberId) {
  float generation = floor(u_seed);
  float pattern = mod(
    abs(chamberId * 3.0 + generation * 2.0 + 1.0),
    5.0
  );
  return 1.0 - step(0.5, pattern);
}

float openSpaceAmount(vec3 flowPoint) {
  float chamberId = chamberIdAt(flowPoint.z);
  float selection = openChamberSelection(chamberId);
  float localZ = chamberLocalZ(flowPoint.z);
  float envelope = 1.0 - smoothstep(2.0, 5.8, abs(localZ));
  float intensitySpace = smoothstep(0.28, 0.82, u_intensity);
  float musicalPermission = max(
    smoothstep(0.16, 0.72, u_transition),
    intensitySpace * 0.82
  );
  float transitionSpace = envelope
    * musicalPermission
    * mix(0.28, 1.0, selection);

  // Stable passages receive their own slower spatial rhythm. A different set
  // of rooms opens over tens of seconds, preventing ambient and sustained
  // music from remaining inside the same visually dense chamber.
  float calmSelectionPattern = mod(
    abs(chamberId * 5.0 + floor(u_seed) * 3.0 + 2.0),
    4.0
  );
  float calmSelection = 1.0 - step(0.5, calmSelectionPattern);
  float settledPassage = 1.0 - smoothstep(
    0.1,
    0.54,
    u_transition + u_buildup * 0.3
  );
  float calmCycle = smoothstep(
    0.24,
    0.78,
    0.5 + 0.5 * sin(u_time * 0.052 + chamberId * 1.73 + u_seed * 0.19)
  );
  float calmEnvelope = 1.0 - smoothstep(1.7, 6.1, abs(localZ));
  float calmSpace = calmSelection
    * calmEnvelope
    * settledPassage
    * calmCycle
    * 0.68;
  return max(transitionSpace, calmSpace);
}

vec2 mapScene(vec3 worldPoint) {
  vec3 point = twistTemple(worldPoint);
  float forwardFlow = u_journey;
  vec3 flowPoint = point;
  flowPoint.z -= forwardFlow;
  float openSpace = openSpaceAmount(flowPoint);
  float structureDissolve = smoothstep(0.42, 0.68, openSpace);
  float cuePermission = smoothstep(0.1, 0.62, u_cue);
  vec2 result = vec2(100.0, 0.0);
  float slowTime = u_time * 0.09 + u_journey * 0.025;
  float pulse = 1.0 + u_intensity * 0.012;
  float phaseAngle = u_phase * PI * 0.5 + u_seed * 0.31;
  float phaseShape = 0.5 + 0.5 * sin(phaseAngle);
  float phaseAspect = 0.5 + 0.5 * sin(phaseAngle + 2.1);
  float phaseRotation = 0.5 + 0.5 * sin(phaseAngle + 4.2);
  float orbitalPhase = smoothstep(
    0.34,
    0.78,
    pow(0.5 + 0.5 * sin(phaseAngle + 1.15), 3.0)
  );
  float crystalPhase = smoothstep(
    0.34,
    0.78,
    pow(0.5 + 0.5 * sin(phaseAngle + 3.25), 3.0)
  );
  float dreamPhase = smoothstep(
    0.34,
    0.78,
    pow(0.5 + 0.5 * sin(phaseAngle + 5.05), 3.0)
  );
  float build = smoothstep(0.08, 0.72, u_transition);
  // Quiet music is held by a closer, more intimate shell. Sustained loudness,
  // rhythm and buildup expand the architecture instead of zooming into it.
  float tunnelScale = mix(
    0.94,
    1.62,
    smoothstep(0.08, 0.9, u_intensity)
  );
  float latticeVariant = variantWeight(0.0);
  float orbitalVariant = variantWeight(1.0);
  float crystalVariant = variantWeight(2.0);
  float organicVariant = variantWeight(3.0);

  // Repeating depth cells provide coordinates for peripheral details. Closed
  // cross-tunnel frames are deliberately absent so they cannot read as a box
  // placed in front of the viewer.
  float portalSpacing = mix(1.72, 2.38, phaseShape)
    * mix(1.08, 0.82, u_intensity)
    * mix(1.0, 0.9, latticeVariant);
  float portalOffset = 0.75;
  float portalId = floor((flowPoint.z - portalOffset) / portalSpacing + 0.5);
  vec3 portalPoint = point;
  portalPoint.z = mod(
    flowPoint.z - portalOffset + portalSpacing * 0.5,
    portalSpacing
  ) - portalSpacing * 0.5;
  float portalPhase = portalId * (0.41 + fract(u_seed) * 0.12) + slowTime;
  portalPoint.xy *= rotate2d(
    portalId * (0.042 + phaseRotation * 0.018)
    + sin(portalPhase * 0.22) * (0.012 + phaseRotation * 0.014)
    + phaseRotation * PI * 0.035
  );

  // A rising passage temporarily rebuilds the sensation of a tunnel. Each
  // depth marker consists of four disconnected corners, so the vanishing point
  // can never become one large rectangular end wall.
  vec3 cornerPoint = portalPoint;
  cornerPoint.xy = abs(cornerPoint.xy);
  vec2 cornerBounds = vec2(
    mix(2.42, 2.72, phaseAspect),
    mix(1.42, 1.72, phaseShape)
  ) * tunnelScale;
  float horizontalCornerLength = cornerBounds.x * 0.3;
  float verticalCornerLength = cornerBounds.y * 0.34;
  float horizontalCorner = sdRoundedBox(
    vec3(
      cornerPoint.x - (
        cornerBounds.x - horizontalCornerLength * 0.5
      ),
      cornerPoint.y - cornerBounds.y,
      cornerPoint.z
    ),
    vec3(
      horizontalCornerLength * 0.5,
      0.052 + u_highMid * 0.008,
      0.1
    ),
    0.024
  );
  float verticalCorner = sdRoundedBox(
    vec3(
      cornerPoint.x - cornerBounds.x,
      cornerPoint.y - (
        cornerBounds.y - verticalCornerLength * 0.5
      ),
      cornerPoint.z
    ),
    vec3(
      0.052 + u_highMid * 0.008,
      verticalCornerLength * 0.5,
      0.1
    ),
    0.024
  );
  float buildupPortal = min(horizontalCorner, verticalCorner);
  float tunnelDrive = max(
    u_buildup,
    smoothstep(0.42, 0.9, u_intensity) * 0.76
  );
  float portalPresence = smoothstep(0.12, 0.66, tunnelDrive)
    * (0.68 + latticeVariant * 0.32);
  buildupPortal += (1.0 - portalPresence) * 0.48
    + structureDissolve * (1.0 - portalPresence) * 0.28;
  result = nearestSurface(
    result,
    buildupPortal,
    2.0 + fract(portalId * 0.173 + u_seed * 0.37) * 2.0
  );

  // During the orbital phase, circular paths grow through the rectilinear
  // temple. Their occurrence is selected by the accumulated music signature.
  vec3 orbitPointA = portalPoint;
  vec3 orbitPointB = portalPoint;
  float orbitTilt = 0.48 + phaseRotation * 0.62 + u_seed * 0.09;
  orbitPointA.xz *= rotate2d(orbitTilt);
  orbitPointB.yz *= rotate2d(-orbitTilt * 0.83);
  float orbitRadius = mix(1.08, 1.82, u_mood) + phaseAspect * 0.22;
  float orbitGate = step(
    0.76,
    hash21(vec2(portalId + floor(u_seed * 9.0), floor(u_seed * 3.0)))
  );
  float orbitalPresence = max(orbitalPhase * 0.54, orbitalVariant);
  float orbitalPermission = max(cuePermission, orbitalVariant * 0.92);
  if (
    orbitalPresence > 0.08
    && orbitalPermission > 0.08
    && orbitGate > 0.5
  ) {
    float orbitals = min(
      sdTorus(orbitPointA, vec2(orbitRadius, 0.045 + u_treble * 0.012)),
      sdTorus(orbitPointB, vec2(orbitRadius * 0.82, 0.04))
    );
    orbitals += (1.0 - orbitalPresence) * 0.34
      + (1.0 - orbitalPermission) * 0.46
      + structureDissolve * 0.8;
    result = nearestSurface(result, orbitals, 8.25 + fract(portalId * 0.27));
  }

  // Longitudinal ribs create an open architectural shell without closing the
  // view with a perpendicular frame.
  vec3 ribPoint = point;
  ribPoint.xy = abs(ribPoint.xy);
  float horizontalRib = sdRoundedBox(
    vec3(
      ribPoint.x - 2.68 * tunnelScale * pulse,
      ribPoint.y - 1.22 * tunnelScale * pulse,
      ribPoint.z
    ),
    vec3(0.075, 0.075, 40.0),
    0.025
  );
  float verticalRib = sdRoundedBox(
    vec3(
      ribPoint.x - 1.46 * tunnelScale * pulse,
      ribPoint.y - 1.9 * tunnelScale * pulse,
      ribPoint.z
    ),
    vec3(0.065, 0.065, 40.0),
    0.022
  );
  result = nearestSurface(
    result,
    min(horizontalRib, verticalRib) + dreamPhase * 0.018 + structureDissolve * 0.8,
    1.0
  );

  // Symmetric floating buttresses bridge the outer shell and the inner nave.
  vec3 cellPoint = flowPoint;
  cellPoint.xy = abs(cellPoint.xy);
  float cellId = floor((cellPoint.z + 0.86) / 1.72);
  cellPoint.z = mod(cellPoint.z + 0.86, 1.72) - 0.86;
  cellPoint.xy -= vec2(
    mix(1.95, 2.28, phaseAspect),
    mix(1.22, 1.62, phaseShape)
  ) * tunnelScale;
  cellPoint.xy *= rotate2d(
    PI * mix(0.12, 0.34, phaseRotation)
    + sin(cellId * 0.73 + u_seed) * 0.1
  );
  float buttress = sdBoxFrame(
    cellPoint,
    vec3(0.44, 0.44, 0.16),
    0.075
  );
  buttress += dreamPhase * 0.035 + structureDissolve * 0.8;
  result = nearestSurface(result, buttress, 7.2 + fract(cellId * 0.19));

  // A second phase replaces some supports with hollow crystalline organisms.
  vec3 crystalPoint = cellPoint;
  crystalPoint.xy *= rotate2d(
    slowTime * 0.72 + cellId * 0.43 + u_seed * 0.22
  );
  float crystalGate = step(
    0.78,
    hash21(vec2(cellId + floor(u_seed * 7.0), floor(u_seed * 11.0) + 3.0))
  );
  float crystalPresence = max(crystalPhase * 0.52, crystalVariant);
  float crystalPermission = max(cuePermission, crystalVariant * 0.92);
  if (
    crystalPresence > 0.08
    && crystalPermission > 0.08
    && crystalGate > 0.5
  ) {
    float crystal = abs(sdOctahedron(
      crystalPoint,
      0.46 + phaseShape * 0.16 + u_bass * 0.04
    )) - (0.025 + u_highMid * 0.01);
    crystal += (1.0 - crystalPresence) * 0.3
      + (1.0 - crystalPermission) * 0.46
      + structureDissolve * 0.8;
    result = nearestSurface(result, crystal, 6.65 + fract(cellId * 0.41));
  }

  // Hollow leaf/eye/portal glyphs make the recursive motif legible even on the
  // temple's thin frame geometry. They remain sparse, live beside the central
  // sightline and repeat at smaller apparent scales into the distance.
  const float glyphSpacing = 2.85;
  float glyphId = floor((flowPoint.z + glyphSpacing * 0.5) / glyphSpacing);
  vec3 glyphPoint = flowPoint;
  glyphPoint.z = mod(
    flowPoint.z + glyphSpacing * 0.5,
    glyphSpacing
  ) - glyphSpacing * 0.5;
  glyphPoint.x = abs(glyphPoint.x) - tunnelScale * (
    2.02 + 0.16 * sin(glyphId * 1.37 + u_seed)
  );
  glyphPoint.y -= sin(glyphId * 0.91 + u_seed * 2.0) * 0.72;
  glyphPoint.xy *= rotate2d(
    sin(glyphId * 1.17 + u_seed) * 0.38
  );
  float glyphIdentity = hash21(vec2(
    glyphId + floor(u_seed * 13.0),
    floor(u_seed * 7.0) + 5.0
  ));
  float glyphScale = 0.68 + glyphIdentity * 0.20;
  vec3 lensPoint = glyphPoint / glyphScale;
  float lensHalfHeight = 0.18 * (
    1.0 - smoothstep(0.0, 0.5, abs(lensPoint.x))
  );
  float lensProfile = max(
    abs(lensPoint.x) - 0.5,
    abs(lensPoint.y) - lensHalfHeight
  );
  float lensSolid = max(lensProfile, abs(lensPoint.z) - 0.045);
  float glyphShell = abs(lensSolid) - 0.02;
  vec3 glyphCorePoint = glyphPoint;
  glyphCorePoint.z -= 0.045;
  float glyphCore = sdEllipsoid(
    glyphCorePoint,
    vec3(0.11, 0.075, 0.05) * glyphScale
  );
  float glyphGate = step(0.28, glyphIdentity);
  float glyphVisibility = (1.0 - glyphGate) * mix(
    0.54,
    0.12,
    organicVariant
  )
    + structureDissolve * 0.62;
  result = nearestSurface(
    result,
    glyphShell + glyphVisibility,
    19.0 + glyphIdentity * 0.35
  );
  result = nearestSurface(
    result,
    glyphCore + glyphVisibility,
    20.0 + glyphIdentity * 0.35
  );

  // Recurring open chambers are spaced far apart. They carry only peripheral
  // detail; no closed frame or object is placed across the central sightline.
  vec3 sanctuaryPoint = flowPoint;
  sanctuaryPoint.z = chamberLocalZ(flowPoint.z);
  float chamberId = chamberIdAt(flowPoint.z);
  float chamberGeneration = floor(u_seed);
  float crownPattern = mod(
    abs(chamberId * 7.0 + chamberGeneration * 5.0 + 8.0),
    17.0
  );
  float crownSelection = 1.0 - step(0.5, crownPattern);
  float crownPresence = smoothstep(0.52, 0.82, dreamPhase)
    * crownSelection
    * cuePermission;
  sanctuaryPoint.xy *= rotate2d(
    -slowTime * (0.42 + phaseRotation * 0.32)
    + chamberId * 0.61
    + u_seed * 0.27
  );
  sanctuaryPoint.yz *= rotate2d(0.2 + sin(slowTime * 0.7) * 0.08);

  // Sparse mirrored relics give an open chamber scale without replacing its
  // negative space with another wall. They disappear as the tunnel reforms.
  if (openSpace > 0.04) {
    for (int index = 0; index < 4; index++) {
      float shardIndex = float(index);
      float shardAngle = shardIndex * 1.5708
        + chamberId * 0.73
        + u_seed * 0.29;
      float shardOrbit = (3.0 + shardIndex * 0.46) * tunnelScale;
      vec3 shardPoint = sanctuaryPoint;
      shardPoint.xy -= vec2(cos(shardAngle), sin(shardAngle)) * shardOrbit;
      shardPoint.z -= sin(shardAngle * 1.7 + chamberId) * 2.15;
      shardPoint.xy *= rotate2d(
        slowTime * (0.32 + shardIndex * 0.08) + shardAngle
      );
      shardPoint.xz *= rotate2d(
        slowTime * 0.24 - shardIndex * 0.41
      );
      float shard = abs(sdOctahedron(
        shardPoint,
        0.62 + shardIndex * 0.11
      )) - (0.026 + u_treble * 0.008);
      shard += (1.0 - openSpace) * 0.58;
      result = nearestSurface(result, shard, 18.0 + shardIndex * 0.19);
    }
  }

  // The dream-ecology phase grows three music-seeded mycelium strands through
  // the entire journey. They share the tunnel coordinate, so they never end.
  float organicPresence = max(dreamPhase * 0.56, organicVariant);
  float organicPermission = max(cuePermission, organicVariant * 0.9);
  if (organicPresence > 0.08 && organicPermission > 0.08) {
    for (int index = 0; index < 3; index++) {
      float strand = float(index);
      float strandPhase = strand * 2.094
        + u_seed * (0.8 + strand * 0.17)
        + flowPoint.z * mix(0.34, 0.58, u_mood);
      float strandRadius = 0.88
        + strand * 0.34
        + sin(flowPoint.z * 0.21 + strand + u_seed) * 0.18;
      vec2 strandCenter = vec2(cos(strandPhase), sin(strandPhase)) * strandRadius;
      float mycelium = length(point.xy - strandCenter)
        - (0.035 + u_lowMid * 0.025 + strand * 0.006);
      mycelium += (1.0 - organicPresence) * 0.42
        + (1.0 - organicPermission) * 0.32
        + structureDissolve * 0.68;
      result = nearestSurface(result, mycelium, 15.0 + strand * 0.22);
    }
  }

  // The rare crown grows beside the vanishing axis, leaving the imaginative
  // center empty instead of presenting one literal answer in front of it.
  if (crownPresence > 0.02) {
    vec3 dreamPoint = sanctuaryPoint;
    float crownSide = mix(
      -1.0,
      1.0,
      step(0.5, hash21(vec2(chamberId, floor(u_seed * 5.0) + 2.0)))
    );
    float crownOffset = mix(
      1.24,
      1.48,
      hash21(vec2(chamberId * 0.73 + 4.0, floor(u_seed * 7.0)))
    );
    dreamPoint.x -= crownSide * crownOffset * tunnelScale;
    dreamPoint.x += sin(dreamPoint.y * 2.2 + u_seed * 1.7) * 0.075;
    float dreamStem = sdCapsule(
      dreamPoint,
      vec3(0.0, -0.94, 0.0),
      vec3(0.0, 0.2, 0.0),
      0.085 + u_bass * 0.022
    );
    float stemAngle = atan(dreamPoint.z, dreamPoint.x);
    dreamStem += sin(
      dreamPoint.y * 19.0 + stemAngle * 7.0 + u_seed * 3.1
    ) * 0.006;
    vec3 canopyPoint = dreamPoint - vec3(0.0, 0.37, 0.0);
    float canopyAngle = atan(canopyPoint.y * 3.8, canopyPoint.x);
    float canopyRadius = length(canopyPoint.xy / vec2(0.98, 0.27));
    float dreamCanopy = abs(sdEllipsoid(
      canopyPoint,
      vec3(0.92 + u_lowMid * 0.07, 0.26, 0.4 + u_mid * 0.05)
    )) - (0.024 + u_treble * 0.009);
    dreamCanopy += sin(
      canopyAngle * 36.0 + canopyRadius * 9.0 - u_time * 0.18
    ) * 0.006;
    dreamCanopy += sin(
      canopyAngle * 13.0 - canopyRadius * 21.0 + u_seed * 2.4
    ) * 0.004;

    vec3 gillPoint = canopyPoint + vec3(0.0, 0.055, 0.025);
    float dreamGills = abs(sdEllipsoid(
      gillPoint,
      vec3(0.79 + u_lowMid * 0.05, 0.18, 0.35 + u_mid * 0.035)
    )) - (0.011 + u_treble * 0.005);
    dreamGills += sin(
      canopyAngle * 52.0 + canopyRadius * 5.0 + u_seed
    ) * 0.004;

    result = nearestSurface(result, dreamStem, 15.45);
    result = nearestSurface(result, dreamCanopy, 16.0);
    result = nearestSurface(result, dreamGills, 16.4);
  }

  // Dark monolithic blocks form a cool outer material zone and silhouette.
  vec3 wallPoint = flowPoint;
  vec2 wallId = floor((wallPoint.xy + 0.48) / 0.96);
  float wallDepthId = floor((flowPoint.z + 0.78) / 1.56);
  wallPoint.xy = mod(wallPoint.xy + 0.48, 0.96) - 0.48;
  wallPoint.z = mod(flowPoint.z + 0.78, 1.56) - 0.78;
  float wallRandom = hash21(
    wallId
    + wallDepthId * 7.1
    + floor(u_seed * 11.0)
  );
  float wallMask = step(
    (2.82 + wallRandom * 0.2) * tunnelScale,
    max(abs(point.x), abs(point.y) * 1.38)
  );
  // Outer cells change material language only when the slowly selected world
  // changes: blocks, pebbles, crystals or offset organic scales. This creates
  // chapters without making every musical tone rearrange the wall.
  float wallFamily = floor(u_variant + 0.5);
  float wall;
  if (wallFamily < 0.5) {
    wall = sdRoundedBox(
      wallPoint,
      vec3(0.43, 0.43, 0.66 - wallRandom * 0.15),
      0.055
    );
  } else if (wallFamily < 1.5) {
    vec3 pebblePoint = wallPoint;
    pebblePoint.xy *= rotate2d((wallRandom - 0.5) * 0.5);
    wall = sdEllipsoid(
      pebblePoint,
      vec3(0.43, 0.31 + wallRandom * 0.08, 0.64)
    );
  } else if (wallFamily < 2.5) {
    vec3 crystalWallPoint = wallPoint;
    crystalWallPoint.xy *= rotate2d(
      PI * (0.25 + (wallRandom - 0.5) * 0.12)
    );
    wall = sdOctahedron(
      crystalWallPoint / vec3(1.0, 1.0, 1.38),
      0.57 + wallRandom * 0.08
    );
  } else {
    vec3 scalePoint = wallPoint;
    scalePoint.xy += vec2(
      (step(0.5, mod(wallDepthId, 2.0)) - 0.5) * 0.28,
      (wallRandom - 0.5) * 0.08
    );
    scalePoint.xy *= rotate2d((wallRandom - 0.5) * 0.72);
    wall = sdRoundedBox(
      scalePoint,
      vec3(0.46, 0.24 + wallRandom * 0.07, 0.61),
      0.15
    );
  }
  wall = mix(1.0, wall, wallMask);
  wall += dreamPhase * 0.2 + structureDissolve * 0.8;
  result = nearestSurface(result, wall, 12.0 + wallRandom);

  return result;
}

vec3 calculateNormal(vec3 point) {
  vec2 offset = vec2(0.0015, -0.0015);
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

  for (int index = 1; index <= 2; index++) {
    float stepDistance = 0.07 * float(index);
    float sceneDistance = mapScene(point + normal * stepDistance).x;
    occlusion += (stepDistance - sceneDistance) * weight;
    weight *= 0.58;
  }

  return clamp(1.0 - occlusion * 2.5, 0.16, 1.0);
}

vec3 architecturePalette(float material, vec3 point) {
  float hue = fract(
    material * 0.038
    + point.z * 0.026
    - u_time * 0.012
    + u_mid * 0.06
    + u_seed * 0.137
    + u_mood * 0.18
    + sin(point.x * 2.7 + point.y * 3.6 - u_time * 0.55) * 0.035
  );
  vec3 phase = vec3(0.02, 0.31, 0.61);
  vec3 color = 0.48 + 0.44 * cos(2.0 * PI * (hue + phase));
  color = pow(max(color, 0.0), vec3(1.32)) * 0.78;
  vec3 jewelTone = color * vec3(1.08, 0.72, 1.2);
  vec3 originalPalette = mix(color, jewelTone, 0.42);

  // A controlled complementary palette keeps the tunnel readable while small
  // neighbouring color differences create latent, perceptual motion.
  float depthBand = 0.5 + 0.5 * sin(
    point.z * 0.72
    + point.x * 0.22
    - point.y * 0.17
    + material * 0.61
    + u_seed * 2.4
  );
  float warmBand = smoothstep(0.42, 0.78, depthBand);
  vec3 deepCool = mix(
    vec3(0.025, 0.08, 0.58),
    vec3(0.42, 0.018, 0.58),
    0.5 + 0.5 * sin(material * 0.77 + u_mood * 1.8)
  );
  vec3 livingWarm = mix(
    vec3(0.92, 0.055, 0.018),
    vec3(1.0, 0.48, 0.025),
    0.5 + 0.5 * sin(point.z * 0.31 + material)
  );
  vec3 visionaryPalette = mix(deepCool, livingWarm, warmBand);
  float cyanThread = pow(
    0.5 + 0.5 * sin(point.z * 1.4 + material * 2.3),
    16.0
  );
  visionaryPalette = mix(
    visionaryPalette,
    vec3(0.015, 0.78, 0.68),
    cyanThread * 0.46
  );
  vec3 palette = mix(originalPalette, visionaryPalette * 0.78, u_patternMix);
  float latticeWeight = variantWeight(0.0);
  float orbitalWeight = variantWeight(1.0);
  float crystalWeight = variantWeight(2.0);
  float organicWeight = variantWeight(3.0);
  float totalWeight = max(
    0.001,
    latticeWeight + orbitalWeight + crystalWeight + organicWeight
  );
  vec3 worldTint = (
    vec3(1.12, 0.82, 0.94) * latticeWeight
    + vec3(0.72, 0.92, 1.2) * orbitalWeight
    + vec3(0.58, 1.14, 1.18) * crystalWeight
    + vec3(1.12, 0.98, 0.58) * organicWeight
  ) / totalWeight;
  return palette * mix(vec3(1.0), worldTint, 0.3);
}

float visionaryLens(vec2 point) {
  float halfHeight = 0.225 * (
    1.0 - smoothstep(0.0, 0.5, abs(point.x))
  );
  return abs(point.y) - halfHeight;
}

vec4 visionaryPattern(vec3 point, vec3 normal, float material) {
  vec3 patternPoint = twistTemple(point);
  patternPoint.z -= u_journey;
  vec3 axis = abs(normal);
  vec2 uv;
  if (axis.x > axis.y && axis.x > axis.z) {
    uv = patternPoint.zy;
  } else if (axis.y > axis.z) {
    uv = patternPoint.xz;
  } else {
    uv = patternPoint.xy;
  }

  float scale = mix(0.46, 0.72, fract(material * 0.713 + u_seed));
  uv *= scale;
  uv *= rotate2d(
    material * 0.13
    + sin(material * 1.7 + u_seed * 2.1) * 0.16
    + u_time * 0.003
  );

  vec2 gridPoint = uv;
  gridPoint.x += floor(gridPoint.y) * 0.5;
  vec2 cell = floor(gridPoint);
  vec2 local = fract(gridPoint) - 0.5;
  float identity = hash21(cell + floor(material * 3.0) + floor(u_seed * 17.0));
  local *= rotate2d((identity - 0.5) * 0.42);
  local.x += (identity - 0.5) * 0.1;

  float lens = visionaryLens(local);
  float lensInside = 1.0 - smoothstep(-0.018, 0.026, lens);
  float lensOutline = 1.0 - smoothstep(0.018, 0.052, abs(lens));
  float pupil = (
    1.0 - smoothstep(0.052, 0.11, length(local * vec2(1.0, 1.3)))
  ) * step(0.34, identity);
  float iris = (
    1.0 - smoothstep(0.1, 0.18, length(local * vec2(1.0, 1.25)))
  ) * lensInside;

  vec2 childPoint = fract(
    gridPoint * 2.45 + vec2(identity * 2.7, identity * 1.3)
  ) - 0.5;
  childPoint *= rotate2d((identity - 0.5) * 0.7);
  float childLens = visionaryLens(childPoint);
  float childOutline = 1.0 - smoothstep(
    0.02,
    0.06,
    abs(childLens)
  );

  float contourWave = sin(
    uv.x * (5.2 + identity * 1.7)
    + sin(uv.y * 2.1 + u_seed) * 1.35
    + material * 0.8
  );
  float contour = 1.0 - smoothstep(0.0, 0.095, abs(contourWave));
  float ink = max(
    lensOutline,
    max(childOutline * 0.52, contour * 0.34)
  );
  float warmCell = lensInside * (1.0 - iris * 0.72);
  float coolCore = max(pupil, iris * 0.6);
  float recursiveThread = childOutline * (0.45 + identity * 0.45);
  return vec4(ink, warmCell, coolCore, recursiveThread);
}

vec3 materialColor(float material, vec3 point, vec3 normal) {
  if (material > 18.5) {
    if (material > 19.8) {
      return mix(
        vec3(0.015, 0.25, 0.9),
        vec3(0.01, 0.82, 0.62),
        fract(material * 3.7)
      ) * mix(0.72, 1.0, u_patternMix);
    }
    return mix(
      vec3(0.92, 0.035, 0.012),
      vec3(1.0, 0.52, 0.025),
      fract(material * 4.1)
    ) * mix(0.72, 1.0, u_patternMix);
  }

  if (material > 17.5) {
    return vec3(0.0015, 0.0035, 0.008);
  }

  if (material > 14.5) {
    vec3 organicPoint = twistTemple(point);
    organicPoint.z -= u_journey;
    organicPoint.z = mod(organicPoint.z + 12.5, 14.0) - 7.0;
    float organicHue = fract(
      organicPoint.y * 0.08
      + organicPoint.z * 0.035
      - u_time * 0.025
      + u_seed * 0.23
      + material * 0.071
    );
    vec3 organicColor = 0.52 + 0.48 * cos(
      2.0 * PI * (organicHue + vec3(0.0, 0.29, 0.63))
    );
    if (material > 15.8) {
      float crownAngle = atan(organicPoint.y * 3.8, organicPoint.x);
      float crownRadius = length(
        organicPoint.xy / vec2(1.34, 0.34)
      );
      float crownRays = 0.5 + 0.5 * sin(
        crownAngle * 34.0
        + crownRadius * 7.0
        - u_time * 0.22
        + u_seed * 2.0
      );
      float crownVeins = 0.5 + 0.5 * sin(
        crownAngle * 11.0
        - crownRadius * 24.0
        + sin(crownAngle * 5.0 + u_time * 0.13) * 2.4
      );
      organicColor = mix(
        organicColor,
        vec3(
          0.72 + crownVeins * 0.13,
          0.07 + crownRays * 0.25,
          0.01 + crownVeins * 0.035
        ),
        0.14 + crownRays * 0.2
      );

      if (material > 16.2) {
        float fineGills = pow(
          0.5 + 0.5 * sin(crownAngle * 58.0 + crownRadius * 5.0),
          2.0
        );
        organicColor = mix(
          vec3(0.12, 0.012, 0.24),
          vec3(0.72, 0.2, 0.018),
          fineGills
        );
      }
    }
    return pow(max(organicColor, 0.0), vec3(1.16)) * 0.62;
  }

  if (material > 11.5) {
    float variation = fract(material * 0.79);
    return mix(
      vec3(0.018, 0.025, 0.055),
      vec3(0.09, 0.018, 0.11),
      variation
    );
  }

  if (material > 9.5 && material < 11.5) {
    return vec3(1.0, 0.19, 0.025);
  }

  if (material < 1.5) {
    return vec3(0.035, 0.065, 0.12);
  }

  vec3 color = architecturePalette(material, point);
  vec4 pattern = visionaryPattern(point, normal, material);
  float patternMix = clamp(u_patternMix, 0.0, 1.0);
  color = mix(
    color,
    vec3(0.0025, 0.0035, 0.012),
    pattern.x * patternMix * 0.82
  );
  color = mix(
    color,
    vec3(0.96, 0.085, 0.018),
    pattern.y * patternMix * 0.34
  );
  color += vec3(0.015, 0.26, 0.92)
    * pattern.z
    * patternMix
    * (0.24 + u_highMid * 0.24);
  color += vec3(0.02, 0.88, 0.62)
    * pattern.w
    * patternMix
    * (0.11 + u_treble * 0.16);
  return color;
}

vec3 acesToneMap(vec3 color) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((color * (a * color + b)) / (color * (c * color + d) + e), 0.0, 1.0);
}

vec3 spectralPalette(float phase) {
  return 0.5 + 0.5 * cos(
    2.0 * PI * (phase + vec3(0.0, 0.32, 0.68))
  );
}

vec3 render(vec2 uv) {
  float slowTime = u_time * 0.085;
  float renderPhaseAngle = u_phase * PI * 0.5 + u_seed * 0.31;
  float dreamPhase = pow(
    0.5 + 0.5 * sin(renderPhaseAngle + 5.05),
    3.0
  );
  float cameraDistance = 6.2
    + sin(u_time * 0.12) * 0.045;
  vec2 cameraBend = tunnelBendOffset(cameraDistance);
  vec3 rayOrigin = vec3(
    cameraBend.x + sin(slowTime * 0.46) * 0.035,
    cameraBend.y + cos(slowTime * 0.39) * 0.022,
    cameraDistance
  );
  vec3 cameraFlowPoint = twistTemple(rayOrigin);
  cameraFlowPoint.z -= u_journey;
  float cameraOpenSpace = openSpaceAmount(cameraFlowPoint);
  float dreamContext = max(
    dreamPhase * (0.18 + cameraOpenSpace * 0.7),
    variantWeight(3.0) * (0.12 + cameraOpenSpace * 0.52)
  );
  float tunnelTargetDepth = -4.5
    - cameraOpenSpace * 3.0
    - u_transition * 1.15;
  vec2 targetBend = tunnelBendOffset(tunnelTargetDepth);
  vec3 tunnelTarget = vec3(
    targetBend.x + sin(u_time * 0.075) * 0.014,
    targetBend.y + cos(u_time * 0.064) * 0.01,
    tunnelTargetDepth
  );
  vec3 target = tunnelTarget;
  vec3 forward = normalize(target - rayOrigin);
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, forward);
  float cameraRoll = sin(u_time * 0.068) * 0.01;
  uv *= rotate2d(cameraRoll);
  float fieldOfView = 1.72
    + sin(u_time * 0.095) * 0.011
    + cameraOpenSpace * 0.5
    + u_transition * 0.11
    + u_buildup * 0.08
    + u_intensity * 0.19
    + u_mood * 0.008;
  vec3 rayDirection = normalize(
    forward * fieldOfView + right * uv.x + up * uv.y
  );

  float distanceAlongRay = 0.42;
  float material = 0.0;
  float coreGlow = 0.0;
  float edgeGlow = 0.0;
  float innerMist = 0.0;
  vec3 spectralGlow = vec3(0.0);

  for (int index = 0; index < MAX_STEPS; index++) {
    vec3 point = rayOrigin + rayDirection * distanceAlongRay;
    vec2 scene = mapScene(point);
    float farStepCap = mix(
      0.2,
      0.68,
      smoothstep(6.0, 27.0, distanceAlongRay)
    );
    float stepLength = clamp(scene.x * 0.74, 0.002, farStepCap);
    vec3 coreDistancePoint = twistTemple(point);
    coreDistancePoint.z -= u_journey;
    coreDistancePoint.z = mod(coreDistancePoint.z + 12.5, 14.0) - 7.0;
    float glowOrbit = 0.72 + (1.0 - u_transition) * 0.12;
    float distanceToCore = length(vec2(
      abs(length(coreDistancePoint.xy) - glowOrbit),
      coreDistancePoint.z
    ));
    coreGlow += 0.00082 / (0.012 + distanceToCore * distanceToCore);
    edgeGlow += exp(-abs(scene.x) * 18.0) * 0.00055;

    vec3 energyPoint = twistTemple(point);
    float energyRadius = length(energyPoint.xy);
    float energyAngle = atan(energyPoint.y, energyPoint.x);
    float ribbonRadius = 1.05
      + sin(energyPoint.z * 0.72 - u_time * 0.48) * 0.22
      + u_bass * 0.1;
    float generativeSymmetry = 3.0 + floor(fract(u_seed * 0.73) * 5.0);
    float helix = abs(sin(
      energyAngle * generativeSymmetry
      + energyPoint.z * 1.85
      - u_time * 0.72
      - u_journey * 0.35
    ));
    float ribbon = exp(-abs(energyRadius - ribbonRadius) * 8.0)
      * pow(max(1.0 - helix, 0.0), 8.0);
    spectralGlow += spectralPalette(
      energyAngle / (2.0 * PI)
      + energyPoint.z * 0.045
      - u_time * 0.055
      + u_seed * 0.19
    ) * ribbon * stepLength * (0.055 + u_volume * 0.09 + u_highMid * 0.035);
    innerMist += exp(-energyRadius * 0.75)
      * stepLength
      * (0.003 + u_lowMid * 0.005);

    if (scene.x < 0.0011 * (1.0 + distanceAlongRay * 0.055)) {
      if (distanceAlongRay < 1.05) {
        distanceAlongRay += 0.11;
        continue;
      }
      material = scene.y;
      break;
    }

    distanceAlongRay += max(stepLength, 0.0015);
    if (distanceAlongRay > FAR_CLIP) {
      break;
    }
  }

  vec3 background = mix(
    vec3(0.00015, 0.00025, 0.0007),
    vec3(0.018, 0.0015, 0.032),
    0.42 + uv.y * 0.24
  );
  background += vec3(0.042, 0.004, 0.035)
    * exp(-2.25 * length(uv * vec2(0.82, 1.0)));
  background = mix(
    background,
    background + vec3(0.065, 0.0, 0.095),
    dreamContext * 0.72
  );
  float centralDepth = exp(
    -length(uv * vec2(0.82, 1.12)) * 4.8
  );
  vec3 depthHazePoint = vec3(
    uv * 2.4,
    u_journey * 0.035 + u_time * 0.0015
  );
  vec3 depthHaze = vec3(0.014, 0.004, 0.026)
    + architecturePalette(0.75, depthHazePoint) * 0.018;
  background = mix(
    background,
    background * 0.62 + depthHaze,
    centralDepth * u_patternMix * 0.58
  );
  float dreamRadius = length(uv);
  float imaginationAperture = smoothstep(0.1, 0.38, dreamRadius);
  float dreamAngle = atan(uv.y, uv.x);
  float dreamSymmetry = 4.0 + floor(fract(u_seed * 0.61) * 5.0);
  float dreamFlow = sin(
    dreamAngle * dreamSymmetry
    - log(dreamRadius + 0.13) * (6.5 + u_mood * 2.0)
    + u_time * 0.34
    + u_seed * 1.9
  );
  vec3 dreamColor = spectralPalette(
    dreamFlow * 0.11 + dreamRadius * 0.17 + u_seed * 0.09
  );
  background += dreamColor
    * dreamContext
    * imaginationAperture
    * (0.022 + (0.5 + 0.5 * dreamFlow) * 0.032);
  float dreamContour = pow(max(1.0 - abs(dreamFlow), 0.0), 10.0);
  background += spectralPalette(
    dreamAngle / (2.0 * PI) + u_seed * 0.17 - u_time * 0.018
  ) * dreamContour * dreamContext * imaginationAperture * 0.052;

  // Three related central motifs crossfade over long musical travel: a soft
  // logarithmic spiral, detached counter-spiral fragments and a radial flower.
  // They share one deliberately low brightness budget.
  float pullSpiral = sin(
    dreamAngle * 6.0
    - log(dreamRadius + 0.085) * 6.8
    + u_time * 0.24
    + u_journey * 0.66
    + u_seed * 2.1
  );
  float pullBand = pow(
    max(0.5 + 0.5 * pullSpiral, 0.0),
    5.0
  );
  float fragmentSpiral = sin(
    -dreamAngle * 4.5
    - log(dreamRadius + 0.085) * 8.1
    - u_time * 0.14
    - u_journey * 0.28
    + u_seed * 5.3
  );
  float fragmentBand = pow(
    max(0.5 + 0.5 * fragmentSpiral, 0.0),
    7.0
  );
  float flowerSymmetry = 5.0 + floor(fract(u_seed * 0.83) * 4.0);
  float flowerFlow = sin(
    dreamAngle * flowerSymmetry
    + dreamRadius * 9.5
    - u_time * 0.13
    + u_seed * 3.7
  );
  float flowerBand = pow(
    max(0.5 + 0.5 * flowerFlow, 0.0),
    7.0
  );
  float pullAperture = exp(-dreamRadius * 1.75)
    * smoothstep(0.025, 0.13, dreamRadius);
  float pullBreakup = 0.32 + 0.68 * smoothstep(
    -0.35,
    0.62,
    sin(dreamAngle * 3.0 + dreamRadius * 5.5 + u_seed * 4.1)
  );
  float fragmentBreakup = smoothstep(
    0.3,
    0.78,
    0.5 + 0.5 * sin(
      dreamAngle * 5.0
      + dreamRadius * 7.0
      - u_time * 0.05
      + u_seed
    )
  );
  float motifPhase = u_journey * 0.19 + u_seed * 8.0;
  vec3 motifWeights = max(
    cos(vec3(
      motifPhase,
      motifPhase - 2.0943951,
      motifPhase - 4.1887902
    )),
    0.0
  );
  motifWeights /= max(dot(motifWeights, vec3(1.0)), 0.001);
  float centralMotif = pullBand * pullBreakup * motifWeights.x
    + fragmentBand * fragmentBreakup * motifWeights.y
    + flowerBand * (0.48 + pullBreakup * 0.52) * motifWeights.z;
  float motifStrength = min(
    0.03,
    u_buildup * (0.01 + u_highMid * 0.018)
  );
  background += spectralPalette(
    dreamAngle / (2.0 * PI)
    + dreamRadius * 0.14
    - u_time * 0.035
  ) * centralMotif * pullAperture * motifStrength;

  // A sequence of soft circular depth markers keeps a distant focus point
  // visible through every world. They are luminous atmosphere, not geometry,
  // so there can be no solid end cap at the horizon.
  float focusWarp = sin(
    dreamAngle * 3.0 + u_time * 0.055 + u_seed * 4.0
  ) * 0.026 + sin(
    dreamAngle * 7.0 - u_time * 0.038 + u_seed
  ) * 0.012;
  float focusDepth = fract(
    -log(dreamRadius + 0.018) * (1.75 + u_musicGenes.w * 0.5)
    - u_journey * (0.11 + u_intensity * 0.045)
    + focusWarp
  );
  float focusRing = exp(-abs(focusDepth - 0.5) * 11.0);
  float focusArc = 0.42 + 0.58 * smoothstep(
    -0.48,
    0.58,
    sin(dreamAngle * 2.0 + focusDepth * 5.0 + u_seed * 3.2)
  );
  float focusAperture = smoothstep(0.055, 0.17, dreamRadius)
    * exp(-dreamRadius * mix(5.2, 2.5, u_intensity));
  float focusPresence = 0.035
    + u_intensity * 0.08
    + u_buildup * 0.11
    + variantWeight(1.0) * 0.04;
  background += spectralPalette(
    focusDepth * 0.14
    + u_seed * 0.13
    + u_variant * 0.11
  ) * focusRing * focusArc * focusAperture * focusPresence;

  // Each music-seeded world keeps the same spatial grammar but develops its
  // own perceptual signature. The motion remains slow enough to read as growth
  // and transformation rather than a cut to an unrelated scene.
  float worldAperture = smoothstep(0.06, 0.24, dreamRadius)
    * exp(-dreamRadius * 1.45);
  float crystalFacet = pow(
    max(
      0.5 + 0.5 * cos(
        dreamAngle * 12.0
        - log(dreamRadius + 0.09) * 4.8
        + u_time * 0.12
      ),
      0.0
    ),
    13.0
  );
  background += vec3(0.08, 0.72, 1.0)
    * crystalFacet
    * worldAperture
    * variantWeight(2.0)
    * (0.025 + u_intensity * 0.07);
  float organicVein = pow(
    max(
      0.5 + 0.5 * sin(
        dreamAngle * (5.0 + floor(u_musicGenes.w * 4.0))
        - log(dreamRadius + 0.1) * 7.2
        + u_time * 0.18
      ),
      0.0
    ),
    10.0
  );
  background += vec3(0.72, 0.3, 0.035)
    * organicVein
    * worldAperture
    * variantWeight(3.0)
    * (0.03 + u_intensity * 0.075);

  // Sparse sub-pixel stars preserve true black across most of the OLED frame
  // while giving the void several perceived depth planes.
  vec2 starGrid = uv * 92.0 + vec2(u_seed * 13.0, u_seed * 7.0);
  vec2 starCell = floor(starGrid);
  vec2 starPoint = fract(starGrid) - 0.5;
  float starRandom = hash21(starCell);
  float starCore = pow(
    max(1.0 - length(starPoint) * 2.4, 0.0),
    18.0
  ) * step(0.97, starRandom);
  background += spectralPalette(starRandom + u_seed * 0.11)
    * starCore
    * (0.42 + u_treble * 0.75 + cameraOpenSpace * 0.68)
    * (1.0 - dreamContext * 0.38);
  float voidHorizon = exp(-7.0 * abs(uv.y + 0.08 + sin(u_time * 0.09) * 0.025));
  background += spectralPalette(
    uv.x * 0.08 + u_seed * 0.12 - u_time * 0.012
  ) * voidHorizon * cameraOpenSpace * 0.032;

  vec3 color = background;

  if (material > 0.0 && distanceAlongRay < FAR_CLIP) {
    vec3 point = rayOrigin + rayDirection * distanceAlongRay;
    vec3 normal = calculateNormal(point);
    vec3 viewDirection = -rayDirection;
    vec3 keyDirection = normalize(vec3(-0.48, 0.7, 0.56));
    vec3 fillDirection = normalize(vec3(0.72, -0.24, 0.48));

    float keyDiffuse = max(dot(normal, keyDirection), 0.0);
    float fillDiffuse = max(dot(normal, fillDirection), 0.0);
    float occlusion = ambientOcclusion(point, normal);
    float shadow = mix(0.72, 1.0, occlusion);
    float fresnel = pow(1.0 - max(dot(normal, viewDirection), 0.0), 3.0);
    vec3 halfwayDirection = normalize(keyDirection + viewDirection);
    float specular = pow(max(dot(normal, halfwayDirection), 0.0), 62.0);

    vec3 baseColor = materialColor(material, point, normal);
    vec3 keyLight = vec3(1.0, 0.3, 0.11) * keyDiffuse * shadow * 0.92;
    vec3 fillLight = vec3(0.055, 0.25, 1.0) * fillDiffuse * 0.52;
    vec3 ambient = vec3(0.04, 0.024, 0.09) * (0.5 + occlusion * 0.5);
    vec3 rim = vec3(0.12, 0.58, 1.0)
      * fresnel
      * (0.3 + u_treble * 0.65 + u_transition * 0.28);

    color = baseColor * (ambient + keyLight + fillLight) * occlusion;
    color += vec3(1.0, 0.68, 0.38) * specular * shadow * 0.78;
    color += rim;

    if (material > 9.5 && material < 11.5) {
      color += vec3(1.0, 0.11, 0.018)
        * (1.15 + u_bass * 1.05 + u_beat * 1.45);
    }

    if ((material > 11.5 && material < 14.5) || material > 17.5) {
      vec3 reflectionDirection = reflect(-viewDirection, normal);
      float reflectionBand = 0.5 + 0.5 * sin(
        reflectionDirection.y * 8.0
        + reflectionDirection.x * 5.0
        - u_time * 0.16
        + material * 0.7
      );
      vec3 mirrorTint = spectralPalette(
        reflectionBand * 0.18
        + reflectionDirection.y * 0.11
        + u_seed * 0.09
      );
      float mirrorEdge = pow(fresnel, 0.62);
      float relicBoost = mix(1.0, 2.25, step(17.5, material));
      color = baseColor * (0.025 + keyDiffuse * 0.08);
      color += mirrorTint
        * (mirrorEdge * 0.42 + specular * 1.35 + fillDiffuse * 0.055)
        * relicBoost;
      color += vec3(1.0, 0.34, 0.08)
        * pow(max(dot(normal, keyDirection), 0.0), 12.0)
        * 0.16;
    }

    if (material > 14.5 && material < 17.5) {
      color += baseColor
        * (0.045 + u_volume * 0.12 + u_lowMid * 0.1 + u_beat * 0.08);
      color += vec3(1.0, 0.12, 0.035)
        * smoothstep(15.72, 16.0, material)
        * (0.025 + u_bass * 0.1);
    }

    if (material > 18.5) {
      float glyphCoreMask = step(19.8, material);
      vec3 glyphGlow = mix(
        vec3(0.7, 0.025, 0.004),
        vec3(0.005, 0.34, 0.78),
        glyphCoreMask
      );
      color += glyphGlow * (0.16 + u_patternMix * 0.16);
      color += spectralPalette(
        material * 0.13 + u_seed * 0.17
      ) * (0.04 + u_highMid * 0.07 + u_patternMix * 0.06);
    }

    float fog = 1.0 - exp(
      -distanceAlongRay
      * distanceAlongRay
      * (0.0065 + cameraOpenSpace * 0.026)
    );
    color = mix(color, background + vec3(0.025, 0.004, 0.035), fog * 0.78);

    float voidFade = cameraOpenSpace * 0.94;
    if (material > 17.5) {
      voidFade *= 0.14;
    } else if (material > 9.5 && material < 11.5) {
      voidFade *= 0.4;
    }
    color = mix(color, background, voidFade);
  }

  coreGlow = min(coreGlow, 2.8);
  color += vec3(1.0, 0.075, 0.015)
    * coreGlow
    * (0.12 + u_volume * 0.28 + u_beat * 0.24);
  color += vec3(0.075, 0.18, 0.5)
    * edgeGlow
    * (0.35 + u_highMid * 0.8 + u_treble);
  color += spectralGlow;
  color += spectralPalette(u_time * 0.025 + uv.y * 0.08)
    * innerMist
    * (0.24 + u_buildup * 0.16);

  return color;
}

void main() {
  vec2 baseUv = (2.0 * gl_FragCoord.xy - u_resolution.xy)
    / min(u_resolution.x, u_resolution.y);

  // Bloom and temporal feedback soften the single raymarched sample.
  vec3 color = render(baseUv);

  float vignette = smoothstep(1.58, 0.26, length(baseUv * vec2(0.72, 1.0)));
  color *= 0.63 + vignette * 0.48;

  float grain = hash21(gl_FragCoord.xy + fract(u_time) * 127.0) - 0.5;
  color += grain * 0.006;
  color = acesToneMap(max(color, 0.0));
  color = pow(color, vec3(1.0 / 2.2));

  gl_FragColor = vec4(color, 1.0);
}
