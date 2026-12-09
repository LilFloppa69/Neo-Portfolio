#version 330

in vec3 fragLocalPosition;

uniform float uTime;
uniform float uJetPower;       // 0.0 -> 1.0
uniform float uJetDirection;   // +1.0 = top jet, -1.0 = bottom jet
uniform float uSpinFactor;     // 0.0 -> 1.0
uniform float uQuasarMode;     // 0.0 = normal, 1.0 = quasar
uniform vec3 uCameraDirection; // normalized direction from black hole to camera

out vec4 finalColor;

// ======================================
// NOISE
// ======================================

float hash21(vec2 p)
{
    return fract(
        sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123
    );
}

float noise2d(vec2 p)
{
    vec2 i = floor(p);
    vec2 f = fract(p);

    f = f * f * (3.0 - 2.0 * f);

    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));

    return mix(
        mix(a, b, f.x),
        mix(c, d, f.x),
        f.y
    );
}

float fbm(vec2 p)
{
    float value = 0.0;
    float amplitude = 0.5;

    mat2 rotation = mat2(
        1.6, 1.2,
        -1.2, 1.6
    );

    for (int i = 0; i < 4; i++)
    {
        value += amplitude * noise2d(p);
        p = rotation * p * 1.12;
        amplitude *= 0.5;
    }

    return value;
}

// ======================================
// MAIN
// ======================================

void main()
{
    float power = clamp(uJetPower, 0.0, 1.0);
    float spin = clamp(uSpinFactor, 0.0, 1.0);
    float quasar = clamp(uQuasarMode, 0.0, 1.0);

    // ----------------------------------
    // LOCAL JET COORDS
    // Assumption for Part 3:
    // x,z = radial around jet axis
    // y   = 0 at base, 1 at tip
    // ----------------------------------

    vec3 p = fragLocalPosition;

    float axial = clamp(p.y, 0.0, 1.0);
    vec2 radialPos = p.xz;
    float radial = length(radialPos);

    // ----------------------------------
    // DYNAMIC JET PROFILE
    // ----------------------------------

    float baseRadius = mix(0.18, 0.28, power);
    float tipRadius = mix(0.035, 0.10, power) + quasar * 0.04;

    float profile = smoothstep(0.0, 1.0, axial);

    float plumeRadius = mix(baseRadius, tipRadius, profile);
    plumeRadius *= mix(1.0, 1.18, quasar);

    // Turbulent distortion
    vec2 flow = radialPos * (7.0 - axial * 3.5);
    flow += vec2(
        uTime * 0.55 * uJetDirection + axial * 7.0,
        -uTime * 0.28 + axial * 3.0
    );

    float turbulence = fbm(flow);
    float fineNoise = fbm(flow * 2.4 + vec2(0.0, uTime * 0.18));

    float radiusWarp =
        (turbulence - 0.5) * 0.11 +
        (fineNoise - 0.5) * 0.05;

    float effectiveRadius = plumeRadius * (1.0 + radiusWarp);

    // Extended halo for quasar-like jet sheath
    float maxVisibleRadius = effectiveRadius * mix(1.55, 1.95, quasar);

    if (radial > maxVisibleRadius)
    {
        discard;
    }

    // ----------------------------------
    // CORE / SHEATH / HALO
    // ----------------------------------

    float core = 1.0 - smoothstep(
        0.0,
        max(effectiveRadius * 0.34, 0.0001),
        radial
    );

    float sheath = 1.0 - smoothstep(
        effectiveRadius * 0.20,
        effectiveRadius,
        radial
    );

    float halo = 1.0 - smoothstep(
        effectiveRadius * 0.70,
        maxVisibleRadius,
        radial
    );

    // ----------------------------------
    // AXIAL ENERGY
    // ----------------------------------

    float launchBoost = 1.0 - smoothstep(0.0, 0.14, axial);
    float bodyEnvelope = mix(
        1.10 - 0.72 * axial,
        1.18 - 0.18 * axial,
        quasar
    );
    bodyEnvelope = max(bodyEnvelope, 0.0);

    float tipFade = 1.0 - smoothstep(0.83, 1.0, axial);

    float axialEnergy =
        bodyEnvelope +
        launchBoost * 0.42 +
        tipFade * 0.10;

    // ----------------------------------
    // VIEW / BEAMING
    // ----------------------------------

    vec3 axis = vec3(
        0.0,
        (uJetDirection >= 0.0 ? 1.0 : -1.0),
        0.0
    );

    vec3 camDir = normalize(uCameraDirection);

    // How aligned the camera is with the jet axis.
    float viewAlignment = abs(dot(camDir, axis));

    // Standard jet: mostly visible when viewed near axis.
    float standardVisibility = mix(
        0.08,
        1.0,
        pow(viewAlignment, 2.15)
    );

    // Quasar jet: still visible from side due to bright sheath.
    float quasarVisibility = mix(
        0.55,
        1.0,
        pow(viewAlignment, 0.65)
    );

    float visibility = mix(
        standardVisibility,
        quasarVisibility,
        quasar
    );

    // Approaching jet brighter, receding jet dimmer.
    float forwardBeaming = max(dot(camDir, axis), 0.0);

    float beaming =
        1.0 +
        forwardBeaming * (
            0.70 +
            power * 0.90 +
            spin * 0.35
        );

    // ----------------------------------
    // COLOR
    // ----------------------------------

    vec3 coreColor = vec3(
        1.00, 0.99, 0.97
    );

    vec3 sheathColor = mix(
        vec3(0.56, 0.77, 1.00),
        vec3(0.74, 0.88, 1.00),
        power
    );

    vec3 haloColor = mix(
        vec3(0.28, 0.52, 0.95),
        vec3(0.55, 0.82, 1.00),
        quasar
    );

    // Slight warm launch zone near the base
    vec3 launchWarm = vec3(1.00, 0.86, 0.62);

    vec3 color = mix(sheathColor, coreColor, core);
    color = mix(color, haloColor, halo * 0.40);

    float warmMix = launchBoost * 0.18 * (1.0 - quasar * 0.45);
    color = mix(color, launchWarm, warmMix);

    // Turbulent plasma brightness
    float plasmaDetail =
        0.75 +
        turbulence * 0.45 +
        fineNoise * 0.25;

    float intensity =
        (0.20 + power * 1.25 + spin * 0.30) *
        beaming *
        axialEnergy *
        plasmaDetail;

    color *= intensity;

    // ----------------------------------
    // ALPHA
    // ----------------------------------

    float bodyAlpha =
        max(core * 1.10, sheath * 0.82);

    float haloAlpha =
        halo * mix(0.10, 0.32, power + quasar * 0.25);

    float alpha =
        (bodyAlpha + haloAlpha) *
        visibility *
        mix(0.70, 1.10, power);

    alpha *= mix(1.0, 1.20, quasar);
    alpha = clamp(alpha, 0.0, 1.0);

    if (alpha < 0.01)
    {
        discard;
    }

    finalColor = vec4(color, alpha);
}
