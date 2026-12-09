#version 330

in vec2 fragTexCoord;

uniform sampler2D texture0;
uniform sampler2D uDiskTexture;
uniform sampler2D uDiskMap;       // BARU: disk dilihat dari atas
uniform float uDiskHalfExtent;    // BARU: 7.0

// Screen parameters
uniform vec2 uLensCenter;
uniform float uAspectRatio;
uniform float uCoreRadius;
uniform float uSpin;

// Camera basis
uniform vec3 uCameraPosition;
uniform vec3 uCameraForward;
uniform vec3 uCameraRight;
uniform vec3 uCameraUp;

uniform float uTanHalfFov;

// Schwarzschild geometry
uniform float uSchwarzschildRadius;

// Accretion disk boundaries
uniform float uDiskInnerRadius;
uniform float uDiskOuterRadius;
uniform float uDiskTilt;

out vec4 finalColor;

// ==========================================
// SCHWARZSCHILD NULL GEODESIC
// ==========================================

// State:
// x = radial coordinate r
// y = radial velocity dr/dlambda
// z = orbital angle phi
//
// Impact parameter is conserved.

vec3 geodesicDerivative(
    vec3 state,
    float impactParameter,
    float rs
)
{
    float r = max(
        state.x,
        rs * 1.002
    );

    float b2 =
        impactParameter * impactParameter;

    float radialAcceleration =
        b2 / (r * r * r) *
        (1.0 - 1.5 * rs / r);

    float angularVelocity =
        impactParameter / (r * r);

    return vec3(
        state.y,
        radialAcceleration,
        angularVelocity
    );
}

// ==========================================
// RECONSTRUCT 3D ORBITAL POSITION
// ==========================================

vec3 reconstructRayPosition(
    vec3 state,
    vec3 radialAxis,
    vec3 tangentAxis
)
{
    return state.x * (
        cos(state.z) * radialAxis +
        sin(state.z) * tangentAxis
    );
}

vec3 worldToDiskLocal(vec3 worldPosition)
{
    float c = cos(uDiskTilt);
    float s = sin(uDiskTilt);

    return vec3(
        worldPosition.x,
        worldPosition.y * c + worldPosition.z * s,
        -worldPosition.y * s + worldPosition.z * c
    );
}

// ==========================================
// PROJECT A WORLD DISK HIT INTO THE SOURCE DISK BUFFER
// ==========================================

bool sampleDiskAtPosition(vec3 hitPosition, out vec3 diskColor)
{
    diskColor = vec3(0.0);

    float halfExtent = max(uDiskHalfExtent, 0.001);
    vec3 localHit = worldToDiskLocal(hitPosition);

    vec2 mapUV =
        localHit.xz / (2.0 * halfExtent) + 0.5;
    // Reject positions outside the actual source-map domain.
    if (mapUV.x < 0.0 || mapUV.x > 1.0 ||
        mapUV.y < 0.0 || mapUV.y > 1.0)
        return false;

    // Sample inside texel centers. This avoids edge wrap/clamp artifacts
    // when a bent ray lands close to the outer edge of the source map.
    vec2 texel = 0.5 / vec2(textureSize(uDiskMap, 0));
    vec2 safeUV = clamp(mapUV, texel, vec2(1.0) - texel);

    vec3 candidate = texture(uDiskMap, safeUV).rgb;
    float luminance = dot(candidate, vec3(0.2126, 0.7152, 0.0722));

    if (luminance <= 0.00035)
        return false;

    diskColor = candidate;
    return true;
}

// ==========================================
// BACKWARD PHOTON TRACING
// MILESTONE 13 - DISK RECONSTRUCTION
// ==========================================

bool tracePhoton(
    vec3 initialDirection,
    out vec3 diskColor,
    out float impactParameter,
    out float closestRadius
)
{
    diskColor = vec3(0.0);
    impactParameter = 0.0;

    const float PI = 3.14159265358979323846;

    float rs = max(uSchwarzschildRadius, 0.0001);
    float captureRadius = rs * 1.005;
    float initialRadius = length(uCameraPosition);
    closestRadius = initialRadius;

    if (initialRadius <= captureRadius + 0.001)
        return false;

    // The Schwarzschild trajectory lies in the plane spanned by the
    // observer radius and the initial photon direction.
    vec3 radialAxis = uCameraPosition / initialRadius;
    vec3 angularMomentum = cross(uCameraPosition, initialDirection);
    float angularMomentumLength = length(angularMomentum);

    float metricFactor = max(1.0 - rs / initialRadius, 0.02);
    impactParameter = angularMomentumLength / sqrt(metricFactor);

    vec3 tangentAxis;
    if (angularMomentumLength > 0.000001)
    {
        vec3 orbitNormal = angularMomentum / angularMomentumLength;
        tangentAxis = normalize(cross(orbitNormal, radialAxis));
    }
    else
    {
        vec3 fallbackAxis = abs(radialAxis.y) < 0.9
            ? vec3(0.0, 1.0, 0.0)
            : vec3(1.0, 0.0, 0.0);
        tangentAxis = normalize(cross(fallbackAxis, radialAxis));
    }

    vec3 state = vec3(
        initialRadius,
        dot(initialDirection, radialAxis),
        0.0
    );

    float innerDisk = max(uDiskInnerRadius, 0.0);
    float outerDisk = max(uDiskOuterRadius, innerDisk + 0.001);
    float radialInset = max((outerDisk - innerDisk) * 0.002, 0.008);
    float safeInner = innerDisk + radialInset;
    float safeOuter = outerDisk - radialInset;
    float minimumRadius = initialRadius;

    // Exact intersection geometry between the ray's orbital plane and the
    // disk plane (world Y = 0). Along the orbit:
    // y(phi) = r * (A*cos(phi) + B*sin(phi)).
    // Its roots are separated by PI. This avoids sign-change misses at
    // exact edge-on angles and avoids treating merely-near-plane rays as
    // coplanar, which created the missing upper/lower image regions.
    vec3 localRadial =
        worldToDiskLocal(radialAxis);

    vec3 localTangent =
        worldToDiskLocal(tangentAxis);

    float planeA = localRadial.y;
    float planeB = localTangent.y;
    float planeAmplitude = length(vec2(planeA, planeB));
    bool orbitCoplanar = planeAmplitude < 0.00001;

    float nextPlaneCrossing = 0.0;
    if (!orbitCoplanar)
    {
        float baseAngle = atan(-planeA, planeB);
        nextPlaneCrossing = mod(baseAngle, PI);

        // Skip the root at phi = 0 when the observer itself lies in the
        // equatorial plane. The next physical crossing is one half-orbit on.
        if (nextPlaneCrossing < 0.0001)
            nextPlaneCrossing += PI;
    }

    // Bounded RK4 integration. The small near-field step is retained so the
    // plane crossing is not skipped close to the photon sphere.
    for (int i = 0; i < 512; i++)
    {
        float r = max(state.x, captureRadius);
        if (r <= captureRadius)
        {
            minimumRadius = min(minimumRadius, captureRadius);
            break;
        }

        float stepSize = clamp(r * 0.014, 0.003, 0.14);

        // Larger steps are safe only in the weak-field region. The step
        // becomes small again before the ray reaches the disk/photon sphere.
        if (r > outerDisk * 1.6)
            stepSize = clamp(r * 0.035, 0.14, 1.0);

        vec3 k1 = geodesicDerivative(state, impactParameter, rs);
        vec3 k2 = geodesicDerivative(
            state + 0.5 * stepSize * k1,
            impactParameter,
            rs
        );
        vec3 k3 = geodesicDerivative(
            state + 0.5 * stepSize * k2,
            impactParameter,
            rs
        );
        vec3 k4 = geodesicDerivative(
            state + stepSize * k3,
            impactParameter,
            rs
        );

        vec3 nextState = state + (stepSize / 6.0) *
            (k1 + 2.0 * k2 + 2.0 * k3 + k4);

        if (nextState.x <= captureRadius)
        {
            minimumRadius = min(minimumRadius, captureRadius);
            break;
        }

        minimumRadius = min(minimumRadius, nextState.x);

        if (orbitCoplanar)
        {
            // A ray whose complete orbital plane is the disk plane has no
            // isolated plane crossing. Find its first radial entry into the
            // annulus instead (the exact edge-on center-row case).
            float r0 = state.x;
            float r1 = nextState.x;
            float t = -1.0;

            if (r0 >= safeInner && r0 <= safeOuter)
            {
                t = 0.001;
            }
            else if (r0 > safeOuter && r1 <= safeOuter &&
                     abs(r0 - r1) > 0.00001)
            {
                t = (r0 - safeOuter) / (r0 - r1);
            }
            else if (r0 < safeInner && r1 >= safeInner &&
                     abs(r1 - r0) > 0.00001)
            {
                t = (safeInner - r0) / (r1 - r0);
            }
            else if (r1 >= safeInner && r1 <= safeOuter)
            {
                t = 1.0;
            }

            if (t >= 0.0 && t <= 1.0)
            {
                float hitRadius = mix(r0, r1, t);
                float hitPhi = mix(state.z, nextState.z, t);
                vec3 hitPosition = reconstructRayPosition(
                    vec3(hitRadius, 0.0, hitPhi),
                    radialAxis,
                    tangentAxis
                );

                if (hitRadius >= innerDisk && hitRadius <= outerDisk &&
                    sampleDiskAtPosition(hitPosition, diskColor))
                {
                    closestRadius = min(minimumRadius, hitRadius);
                    return true;
                }
            }
        }
        else
        {
            // Process every equatorial-plane crossing within this RK4 step.
            // The loop is intentionally bounded; with the current adaptive
            // step, a step cannot span more than one full half-orbit.
            for (int crossingIndex = 0; crossingIndex < 3; crossingIndex++)
            {
                if (nextPlaneCrossing > state.z + 0.000001 &&
                    nextPlaneCrossing <= nextState.z + 0.000001)
                {
                    float deltaPhi = max(nextState.z - state.z, 0.000001);
                    float t = clamp(
                        (nextPlaneCrossing - state.z) / deltaPhi,
                        0.0,
                        1.0
                    );

                    float hitRadius = mix(state.x, nextState.x, t);

                    if (hitRadius >= innerDisk && hitRadius <= outerDisk)
                    {
                        vec3 hitPosition = reconstructRayPosition(
                            vec3(hitRadius, 0.0, nextPlaneCrossing),
                            radialAxis,
                            tangentAxis
                        );

                        if (sampleDiskAtPosition(hitPosition, diskColor))
                        {
                            closestRadius = min(minimumRadius, hitRadius);
                            return true;
                        }
                    }

                    // If this crossing was in the central hole, outside the
                    // annulus, or sampled transparent plasma, keep tracing to
                    // the next crossing. This is needed for the secondary
                    // upper/lower disk images around an edge-on black hole.
                    nextPlaneCrossing += PI;
                }
            }
        }

        // Once the ray has passed its turning point and escaped well beyond
        // the observer radius, it cannot encounter the disk again.
        if (nextState.x > initialRadius * 1.5 && nextState.y > 0.0)
            break;

        state = nextState;
    }

    closestRadius = minimumRadius;
    return false;
}

// ==========================================
// MAIN COMPOSITING
// ==========================================

void main()
{
    // Base scene WITHOUT the normal disk rendering.
    vec3 result = texture(texture0, fragTexCoord).rgb;

    // Screen coordinates centered on the black-hole shadow.
    vec2 delta = fragTexCoord - uLensCenter;
    delta.x *= uAspectRatio;
    float safeCore = max(uCoreRadius, 0.0001);

    // Build the camera ray for this output pixel.
    vec2 screenOffset = (fragTexCoord - vec2(0.5)) * 2.0;    vec3 rayDirection = normalize(
        uCameraForward +
        uCameraRight * (screenOffset.x * uAspectRatio * uTanHalfFov) +
        uCameraUp * (screenOffset.y * uTanHalfFov)
    );

    const float DISK_GAIN = 1.12;

    // The ray tracer returns both the disk source and geometric quantities
    // used by the direct fallback and the critical photon-ring mask.
    vec3 tracedDiskColor = vec3(0.0);
    float rayImpactParameter = 0.0;
    float closestRayRadius = length(uCameraPosition);
    bool diskHit = tracePhoton(
        rayDirection,
        tracedDiskColor,
        rayImpactParameter,
        closestRayRadius
    );

    // DEBUG: tampilkan warna asli hasil ray tracing
    finalColor = vec4(
        diskHit
            ? clamp(tracedDiskColor, vec3(0.0), vec3(1.0))
            : vec3(0.0),
        1.0
    );

    return;

    // sampleDiskAtPosition() already rejects empty/black source texels, so a
    // successful hit is the authoritative source mask. Do not infer a hit
    // from luminance again: doing so allowed the direct layer to leak through
    // soft plasma edges and create a doubled, un-lensed disk.
    float tracedMask = diskHit ? 1.0 : 0.0;

    // Schwarzschild shadow: anti-alias the edge by approximately one pixel.
    // The ray integrator is Schwarzschild, so keep the critical shadow
    // centered and circular. Spin is used only as a subtle brightness cue
    // below; shifting the shadow would make it disagree with the ray paths.
    float shadowRadius = length(delta);
    float shadowAA = max(fwidth(shadowRadius), safeCore * 0.004);
    float coreMask = 1.0 - smoothstep(
        safeCore - shadowAA,
        safeCore + shadowAA,
        shadowRadius
    );

    // Direct projection is only a fallback for weakly deflected rays. Near
    // the photon sphere it is suppressed, otherwise it would overlay a second
    // flat disk on top of the reconstructed lensed image.
    float rs = max(uSchwarzschildRadius, 0.0001);
    float nearFieldLensing = 1.0 - smoothstep(
        rs * 3.0,
        rs * 10.0,
        closestRayRadius
    );

    vec3 directDiskColor = texture(uDiskTexture, fragTexCoord).rgb;
    float directLum = dot(directDiskColor, vec3(0.2126, 0.7152, 0.0722));
    float directDiskMask = smoothstep(0.00035, 0.012, directLum);
    float directFallbackMask =
        directDiskMask *
        (1.0 - tracedMask) *
        (1.0 - coreMask) *
        (1.0 - nearFieldLensing);

    result = mix(
        result,
        directDiskColor * DISK_GAIN,
        directFallbackMask
    );

    // Gambar bayangan event horizon LEBIH DULU sebelum disk hasil ray-tracing,
    // sehingga bagian depan accretion disk tetap terlihat melintas di depan sphere.
    const vec3 blackHoleColor = vec3(0.0015, 0.0015, 0.003);
    result = mix(result, blackHoleColor, coreMask);

    // Reconstructed source image from the backward-traced photon.
    result = mix(
        result,
        tracedDiskColor * DISK_GAIN,
        tracedMask
    );

    // ======================================
    // PHOTON RING — CRITICAL-IMPACT-PARAMETER MASK
    // ======================================
    // For Schwarzschild, b_crit = 3*sqrt(3)*GM/c^2 = 2.5980762*rs.
    // The ring is now tied to each traced ray's impact parameter rather than
    // an unrelated hand-drawn circle at 1.15 times the shadow radius.
    float criticalImpact = 2.5980762 * rs;
    float impactPixelWidth = max(fwidth(rayImpactParameter), criticalImpact * 0.006);
    float ringWidth = max(criticalImpact * 0.035, impactPixelWidth * 1.35);
    float impactOffset = rayImpactParameter - criticalImpact;

    // Keep the ring just outside the critical curve; rays below b_crit are
    // captured and must not contribute a bright ring inside the shadow.
    float ringGate = smoothstep(
        0.0,
        ringWidth * 0.12,
        impactOffset
    );
    float ringBand = exp(-pow(
        (impactOffset - ringWidth * 0.32) / ringWidth,
        2.0
    ));

    // A ray must actually approach the photon-sphere region. This rejects
    // outward-going rays that happen to have a similar impact parameter.
    float nearPhotonSphere = 1.0 - smoothstep(
        rs * 1.8,
        rs * 4.0,
        closestRayRadius
    );

    // Redam photon ring di balik plasma disk depan agar cincin tetap berada di belakang disk.
    float tracedLum = dot(tracedDiskColor, vec3(0.2126, 0.7152, 0.0722));
    float frontDiskOcclusion = clamp(tracedLum * 3.0, 0.0, 1.0) * tracedMask;

    ringBand *= ringGate * nearPhotonSphere * (1.0 - coreMask) * (1.0 - frontDiskOcclusion);

    float ringAngle = atan(delta.y, delta.x);
    float ringAsymmetry = clamp(uSpin, -0.95, 0.95);
    float brightnessBias = 1.0 +
        0.18 * ringAsymmetry * cos(ringAngle - 0.65);

    vec3 ringColor = mix(
        vec3(1.0, 0.30, 0.09),
        vec3(1.0, 0.92, 0.76),
        smoothstep(0.15, 0.80, ringBand)
    );

    result += ringColor * ringBand * 0.92 * brightnessBias;

    finalColor = vec4(result, 1.0);
}
