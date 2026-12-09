#version 330

in vec2 fragTexCoord;

uniform float uTime;
uniform float uGM;
uniform float uInnerRadius;
uniform float uDiskInnerRadius;
uniform float uOuterRadius;
uniform float uHalfExtent;
uniform float uInflow;
uniform vec3 uCameraPosition;
uniform float uLightSpeed;

uniform float uDopplerStrength;
uniform float uSpin;
uniform float uColorTemperature;
out vec4 finalColor;

// ======================================
// PROCEDURAL NOISE
// ======================================

float hash21(vec2 p)
{
    return fract(
        sin(dot(p, vec2(127.1, 311.7)))
        * 43758.5453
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

// ======================================
// FRACTAL BROWNIAN MOTION
// ======================================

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

        p = rotation * p;
        amplitude *= 0.5;
    }

    return value;
}

vec3 mixPalette(
    vec3 a,
    vec3 b,
    vec3 c,
    vec3 d,
    float t
) {
    t = clamp(t, 0.0, 1.0);

    if (t < 0.333333)
        return mix(a, b, t * 3.0);

    if (t < 0.666667)
        return mix(b, c, (t - 0.333333) * 3.0);

    return mix(c, d, (t - 0.666667) * 3.0);
}

// ======================================
// MAIN PLASMA SHADER
// ======================================

void main()
{
    // Convert UV into local disk coordinates
    vec2 p = (
        fragTexCoord - vec2(0.5)
    ) * (2.0 * uHalfExtent);

    float r = length(p);

    float colorT = clamp(uColorTemperature, 0.0, 1.0);

    // ======================================
    // RED ORANGE
    // ======================================

    vec3 redInner = vec3(0.66, 0.24, 0.22);
    vec3 redMiddle = vec3(0.42, 0.02, 0.02);
    vec3 redOuter = vec3(0.07, 0.002, 0.002);

    // ======================================
    // WARM ORANGE
    // ======================================

    vec3 warmInner = vec3(1.0, 0.93, 0.70);
    vec3 warmMiddle = vec3(1.0, 0.34, 0.055);
    vec3 warmOuter = vec3(0.28, 0.018, 0.006);

    // ======================================
    // NEUTRAL GOLD
    // ======================================

    vec3 neutralInner = vec3(1.0, 0.98, 0.86);
    vec3 neutralMiddle = vec3(1.0, 0.66, 0.22);
    vec3 neutralOuter = vec3(0.42, 0.11, 0.035);

    // ======================================
    // COOL BLUE
    // ======================================

    vec3 coolInner = vec3(0.92, 0.97, 1.0);
    vec3 coolMiddle = vec3(0.38, 0.68, 1.0);
    vec3 coolOuter = vec3(0.03, 0.08, 0.24);

    // ======================================
    // FINAL COLOR GRADIENT
    // ======================================

    vec3 innerColor = mixPalette(
        redInner, warmInner, neutralInner, coolInner, colorT
    );

    vec3 middleColor = mixPalette(
        redMiddle, warmMiddle, neutralMiddle, coolMiddle, colorT
    );

    vec3 outerColor = mixPalette(
        redOuter, warmOuter, neutralOuter, coolOuter, colorT
    );
    
    // ==================================
    // DISK BOUNDARIES + OUTER HALO
    // ==================================

    const float GLOW_WIDTH = 0.85;

    if (
        r < uInnerRadius ||
        r > uOuterRadius + GLOW_WIDTH
    )
    {
        discard;
    }

    
    // ======================================
    // CLEAN OUTER DISK EDGE
    // ======================================

    if (r > uOuterRadius)
    {
        discard;
    }


    float radial = clamp(
        (r - uInnerRadius) /
        (uOuterRadius - uInnerRadius),
        0.0,
        1.0
    );

    
    // ==================================
    // POLAR COORDINATES
    // ==================================

    float theta = atan(p.y, p.x);

    // ======================================
    // RELATIVISTIC DOPPLER BEAMING
    // ======================================

    // ======================================
    // 3D CAMERA DIRECTION
    // ======================================

    // Current disk fragment position
    // Relative to black hole center
    vec3 diskPoint = vec3(
        p.x,
        0.0,
        p.y
    );

    // Direction from disk fragment to camera
    vec3 toCameraVector =
        uCameraPosition - diskPoint;

    vec3 toCamera =
        toCameraVector /
        max(length(toCameraVector), 0.0001);


    // ======================================
    // ORBITAL VELOCITY DIRECTION
    // ======================================

    vec3 orbitalTangent = vec3(
        -sin(theta),
        0.0,
        cos(theta)
    );


    // ======================================
    // APPROACHING / RECEDING
    // ======================================

    float towardCamera = clamp(
        dot(orbitalTangent, toCamera),
        -1.0,
        1.0
    );

    // Kerr-inspired frame dragging
    float spinInfluence =
        clamp(uSpin, -0.95, 0.95)
        * 0.25
        * pow(
            uInnerRadius / max(r, uInnerRadius),
            1.5
        );

    float orbitalVelocity = sqrt(
        uGM / max(r, 0.001)
    ) * (1.0 + spinInfluence);

    // Normalize velocity against light speed
    float beta = clamp(
        orbitalVelocity / max(uLightSpeed, 0.001),
        0.0,
        0.65
    );

    // Relativistic Doppler factor
    float dopplerFactor =
        sqrt(max(1.0 - beta * beta, 0.001)) /
        max(1.0 - beta * towardCamera, 0.25);

    // Approximate relativistic intensity boost
    float dopplerBoost = clamp(
        pow(dopplerFactor, 3.0),
        0.55,
        2.2
    );

    // Keplerian angular velocity
    float omega = sqrt(
        uGM / max(r * r * r, 0.001)
    ) * (1.0 + spinInfluence);

        // ==================================
    // RADIAL ADVECTION (STABLE)
    // ==================================

    // Tetap ada gerakan radial kecil,
    // tapi tidak drift terus selamanya.
    float localInflow =
        uInflow * (0.35 + 0.65 * (1.0 - radial));

    float radialOscillation =
        (0.025 + localInflow * 0.80) *
        sin(uTime * 0.22 + r * 2.7);

    float sourceRadius =
        r + radialOscillation;

    // Rotasi tetap jadi gerakan utama
    float sourceAngle =
        theta - omega * uTime * 0.85;

    vec2 flow = vec2(
        cos(sourceAngle),
        sin(sourceAngle)
    ) * sourceRadius;

    flow *= 1.7;

    // ==================================
    // DOMAIN WARPING
    // ==================================

    float warpX = fbm(
        flow * 0.55 +
        vec2(uTime * 0.018, 0.0)
    );

    float warpY = fbm(
        flow * 0.55 +
        vec2(0.0, -uTime * 0.024)
    );

    vec2 warpedFlow = flow +
        0.42 * vec2(
            warpX - 0.5,
            warpY - 0.5
        );

    // ==================================
    // MULTI-SCALE TURBULENCE
    // ==================================

    float broadNoise = fbm(
        warpedFlow * 0.82
    );

    float fineNoise = fbm(
        warpedFlow * 2.0 +
        vec2(uTime * 0.028, -uTime * 0.042)
    );

    float turbulence = clamp(
        broadNoise * 0.60 +
        fineNoise * 0.40,
        0.0,
        1.0
    );

    // ==================================
    // STABLE RING / FILAMENT STRUCTURE
    // ==================================

    // Ini yang bikin disk tetap punya
    // struktur garis/lapisan yang stabil
    float ringPhase =
        r * 28.0 -
        sourceAngle * 0.32 +
        broadNoise * 0.65;

    float ringBands =
        0.5 + 0.5 * sin(ringPhase);

    ringBands = smoothstep(
        0.08,
        0.92,
        ringBands
    );

    float spiralPattern = sin(
        sourceAngle * 5.0 +
        sourceRadius * 2.6 +
        broadNoise * 2.4
    );

    float filaments = smoothstep(
        0.50,
        0.90,
        turbulence * 0.82 +
        spiralPattern * 0.18
    );

    // ==================================
    // TEMPERATURE COLOR GRADIENT
    // ==================================


    vec3 color = mix(
        innerColor,
        middleColor,
        smoothstep(0.02, 0.55, radial)
    );

    color = mix(
        color,
        outerColor,
        smoothstep(0.45, 1.0, radial)
    );

    // ==================================
    // PLASMA INTENSITY
    // ==================================

    float brightness = mix(
        0.62,
        1.16,
        turbulence
    );

    brightness *= mix(
        0.94,
        1.06,
        ringBands
    );

    // Inner disk gets additional brightness
    float innerHeat = 1.0 - smoothstep(
        0.0,
        0.65,
        radial
    );

    brightness += innerHeat * 0.35;

    // ==================================
    // INNER PLASMA RIM
    // ==================================

    float innerRim = exp(
        -pow((radial - 0.025) / 0.045, 2.0)
    );

    brightness += innerRim * 0.35;

    color +=
        vec3(1.0, 0.78, 0.38)
        * innerRim * 0.25;

    color *= brightness;

    color *= mix(
        0.97,
        1.03,
        ringBands
    );

    // Hot plasma filaments
    color +=
        vec3(1.0, 0.72, 0.36)
        * filaments * 0.16;

    // Fine hot details
    color +=
        vec3(1.0, 0.90, 0.65)
        * pow(fineNoise, 3.0) * 0.08;

    // Apply relativistic brightness variation
    color *= mix(
        1.0,
        dopplerBoost,
        uDopplerStrength
    );


    // ======================================
    // GRAVITATIONAL REDSHIFT
    // ======================================

    // Schwarzschild radius
    float schwarzschildRadius =
        2.0 * uGM /
        max(uLightSpeed * uLightSpeed, 0.001);

    // Gravitational frequency shift
    float gravitationalRedshift = sqrt(
        max(
            1.0 - schwarzschildRadius /
            max(r, schwarzschildRadius + 0.001),
            0.001
        )
    );

    // Redshift intensity
    float redshiftAmount = clamp(
        1.0 - gravitationalRedshift,
        0.0,
        0.65
    );

    // Relativistic brightness reduction
    float gravitationalDim = pow(
        gravitationalRedshift,
        3.0
    );

    color *= mix(
        1.0,
        gravitationalDim,
        0.35
    );

    // Shift plasma toward warmer red
    vec3 redshiftedColor =
        color * vec3(1.0, 0.82, 0.64);

    color = mix(
        color,
        redshiftedColor,
        redshiftAmount * 0.65
    );


        // Soft disk edges
    float innerFade = smoothstep(
        0.0, 0.06, radial
    );

    float outerFade = 1.0 - smoothstep(
        0.78, 0.98, radial
    );

    float edgeAlpha =
        innerFade * outerFade;

    // bikin ujung luar lebih bersih
    edgeAlpha = smoothstep(
        0.02,
        0.98,
        edgeAlpha
    );

    if (edgeAlpha < 0.015)
    {
        discard;
    }

    color *= edgeAlpha;

    finalColor = vec4(
        color,
        edgeAlpha
    );
}
