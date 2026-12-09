#version 330

in vec3 fragLocalPosition;

uniform float uTime;
uniform float uSpin;
uniform float uIntensity;
uniform float uInnerRadius;
uniform float uDiskInnerRadius;
uniform vec3 uCameraLocalPosition;

out vec4 finalColor;


// ==========================================
// 3D HASH
// ==========================================

float hash31(vec3 p)
{
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);

    return fract((p.x + p.y) * p.z);
}


// ==========================================
// 3D VALUE NOISE
// ==========================================

float noise3d(vec3 p)
{
    vec3 i = floor(p);
    vec3 f = fract(p);

    f = f * f * (3.0 - 2.0 * f);

    float a = hash31(i);
    float b = hash31(i + vec3(1,0,0));
    float c = hash31(i + vec3(0,1,0));
    float d = hash31(i + vec3(1,1,0));

    float e = hash31(i + vec3(0,0,1));
    float f1 = hash31(i + vec3(1,0,1));
    float g = hash31(i + vec3(0,1,1));
    float h = hash31(i + vec3(1,1,1));

    float x1 = mix(a,b,f.x);
    float x2 = mix(c,d,f.x);
    float x3 = mix(e,f1,f.x);
    float x4 = mix(g,h,f.x);

    return mix(
        mix(x1,x2,f.y),
        mix(x3,x4,f.y),
        f.z
    );
}


// ==========================================
// FRACTAL BROWNIAN MOTION
// ==========================================

float fbm(vec3 p)
{
    float value = 0.0;
    float amplitude = 0.5;

    for(int i = 0; i < 4; i++)
    {
        value += noise3d(p) * amplitude;

        p = p * 2.03 + vec3(
            13.1,
            7.7,
            19.3
        );

        amplitude *= 0.5;
    }

    return value;
}


// ==========================================
// SPHERICAL COORDINATES
// ==========================================

float safeRadius(vec3 p)
{
    return max(length(p), 0.0001);
}


// ==========================================
// VOLUMETRIC CORONA RAYMARCHING
// ==========================================

void main()
{
    // ======================================
    // CAMERA RAY
    // ======================================

    vec3 rayOrigin = uCameraLocalPosition;
    vec3 rayDirection = normalize(
        fragLocalPosition - rayOrigin
    );

    // ======================================
    // UNIT PROXY-SPHERE INTERSECTION
    // ======================================

    float b = dot(rayOrigin, rayDirection);
    float c = dot(rayOrigin, rayOrigin) - 1.0;
    float discriminant = b * b - c;

    if (discriminant <= 0.0)
        discard;

    float root = sqrt(discriminant);
    float tNear = -b - root;
    float tFar = -b + root;
    float tStart = max(tNear, 0.0);

    if (tFar <= tStart)
        discard;

    // ======================================
    // RAYMARCH CONFIGURATION
    // ======================================

    const int STEPS = 64;
    float stepLength = (tFar - tStart) / float(STEPS);

    float innerRadius = clamp(uInnerRadius, 0.20, 0.86);
    float diskRadius = clamp(
        uDiskInnerRadius,
        innerRadius + 0.03,
        0.90
    );

    float time = mod(uTime, 4096.0);
    float spinDirection = (uSpin < 0.0) ? -1.0 : 1.0;

    vec3 accumulatedColor = vec3(0.0);
    float transmittance = 1.0;

    // ======================================
    // VOLUMETRIC INTEGRATION
    // ======================================

    for (int i = 0; i < STEPS; i++)
    {
        float t = tStart + (float(i) + 0.5) * stepLength;
        vec3 p = rayOrigin + rayDirection * t;
        float radius = max(length(p), 0.0001);

        if (radius <= innerRadius + 0.015 || radius >= 0.995)
            continue;

        vec3 radialDirection = p / radius;
        float theta = atan(p.z, p.x);
        float latitude = asin(clamp(radialDirection.y, -1.0, 1.0));

        // ==================================
        // DIFFERENTIAL ROTATION / ADVECTION
        // ==================================

        float orbitalInfluence = pow(
            innerRadius / max(radius, innerRadius),
            1.15
        );

        // The angular velocity varies with radius. The sign follows black-hole spin.
        float angularRate =
            (2.40 + abs(uSpin) * 1.50) * orbitalInfluence;

        // Material coordinates rotate around the vertical (Y) axis.
        // All visible spiral/filament features below use this same advected angle.
        float materialAngle =
            theta - spinDirection * time * angularRate;

        // Small radial and vertical fluctuations keep the flow alive without
        // making the whole corona pulse or expand into a giant sphere.
        float flowRadius = radius +
            0.012 * sin(time * 0.28 + theta * 2.0);

        float flowLatitude = latitude
            + sin(materialAngle * 2.0 + flowRadius * 9.0 - time * 0.34) * 0.032
            + sin(materialAngle * 5.0 - flowRadius * 6.5 + time * 0.22) * 0.014;

        flowLatitude = clamp(flowLatitude, -1.48, 1.48);

        // ==================================
        // TURBULENCE FIELD
        // ==================================

        vec3 q = vec3(
            materialAngle * 3.0,
            flowLatitude * 5.0,
            flowRadius * 8.5 + time * 0.045
        );

        float broadNoise = fbm(q);
        float fineNoise = fbm(
            q * 2.15 + vec3(5.2, 1.7, 8.4)
        );

        float cloud = smoothstep(
            0.36,
            0.76,
            mix(broadNoise, fineNoise, 0.42)
        );

        // ==================================
        // ADVECTED SPIRAL MOTION
        // ==================================

        float logRadius = log(
            max(radius / max(innerRadius, 0.0001), 1.001)
        );

        float spiralPhase =
            materialAngle * 4.6
            - logRadius * 3.2
            + flowLatitude * 2.4
            + broadNoise * 1.5;

        float spiralBand = 0.5 + 0.5 * cos(spiralPhase);

        // One broad asymmetric feature makes the direction of rotation readable.
        float rotatingLobe = 0.5 + 0.5 * cos(
            materialAngle - 0.55 + flowLatitude * 1.7
        );

        float motionMask = clamp(
            spiralBand * 0.72 + rotatingLobe * 0.28,
            0.0,
            1.0
        );

        // ==================================
        // MAGNETIC FILAMENTS
        // ==================================

        float filamentA = pow(
            max(
                0.0,
                cos(
                    materialAngle * 8.0
                    + flowRadius * 11.0
                    + flowLatitude * 6.0
                    + broadNoise * 2.4
                )
            ),
            12.0
        );

        float filamentB = pow(
            max(
                0.0,
                sin(
                    materialAngle * 5.0
                    - flowRadius * 8.0
                    + flowLatitude * 4.0
                    + fineNoise * 2.0
                )
            ),
            9.0
        );

        float filament = clamp(
            filamentA * 0.58 + filamentB * 0.27 + motionMask * 0.15,
            0.0,
            1.0
        );

        // ==================================
        // FULL SPHERICAL PLASMA COATING
        // ==================================

        // This radial shell has NO latitude mask: it covers every latitude,
        // from the upper pole through the equator to the lower pole.
        // Move it slightly inward and thin it a little versus the previous version.
        // ==================================
        // COMPACT NEAR-HORIZON CORONA
        // ==================================

        float shellCenter = clamp(
            innerRadius * 1.34,
            innerRadius + 0.055,
            0.88
        );

        
        float shellThickness = 0.045;

        // One compact, continuous spherical plasma shell.
        float sphericalShell = exp(
            -pow(
                (radius - shellCenter) / shellThickness,
                2.0
            )
        );

        float sphericalCoating = sphericalShell * (
            0.72
            + cloud * 0.09
            + filament * 0.09
            + motionMask * 0.10
        );

        // ==================================
        // EQUATORIAL HOT BAND + UPPER/LOWER DETAIL
        // ==================================

        float torusCenter =
            shellCenter + 0.018 + 0.020 * (1.0 - orbitalInfluence);

        float torusThickness = 0.052;

        float torusProfile = exp(
            -pow((radius - torusCenter) / torusThickness, 2.0)
        );

        float equatorialBand = exp(
            -pow(abs(flowLatitude) / 0.25, 2.0)
        );

        float upperArch = exp(
            -pow((flowLatitude - 0.38) / 0.34, 2.0)
        ) * exp(
            -pow((radius - (shellCenter + 0.025)) / 0.105, 2.0)
        );

        float lowerArc = exp(
            -pow((flowLatitude + 0.38) / 0.34, 2.0)
        ) * exp(
            -pow((radius - (shellCenter + 0.010)) / 0.105, 2.0)
        );

        float diskCoupling = exp(
            -pow((radius - diskRadius) / 0.095, 2.0)
        ) * exp(
            -pow(abs(flowLatitude) / 0.32, 2.0)
        );

        // Fade only at the proxy boundary.
        float outerFade = 1.0 - smoothstep(
            0.91,
            0.995,
            radius
        );

        // ==================================
        // DENSITY
        // ==================================

        float density = outerFade * (
            sphericalCoating * (
                0.16
                + cloud * 0.08
                + filament * 0.12
                + motionMask * 0.12
            )
            + torusProfile * equatorialBand *
                (0.035 + motionMask * 0.035)
            + upperArch * 0.009
            + lowerArc * 0.009
            + diskCoupling * 0.035
        );

        // Keep volumetric emission subordinate
        // to the optically lensed accretion disk.
        density *= (0.92 + orbitalInfluence * 0.12) * 0.72;


        density = clamp(
            density,
            0.0,
            0.65
        );

        if (density < 0.001)
            continue;

        // ==================================
        // TEMPERATURE / COLOR
        // ==================================

        float temperature = clamp(
            0.16
            + cloud * 0.16
            + filament * 0.25
            + motionMask * 0.18
            + diskCoupling * 0.28
            + equatorialBand * 0.08,
            0.0,
            1.0
        );

        vec3 coolColor = vec3(0.10, 0.012, 0.003);
        vec3 orangeColor = vec3(0.85, 0.20, 0.03);
        vec3 hotColor = vec3(1.0, 0.70, 0.30);

        vec3 plasmaColor = mix(
            coolColor,
            orangeColor,
            smoothstep(0.08, 0.60, temperature)
        );

        plasmaColor = mix(
            plasmaColor,
            hotColor,
            clamp(
                filament * 0.28
                + diskCoupling * 0.36
                + motionMask * 0.24,
                0.0,
                0.88
            )
        );

        // ==================================
        // VOLUMETRIC ABSORPTION / EMISSION
        // ==================================

        float extinction = density * stepLength * 4.6;
        float sampleAlpha = 1.0 - exp(-extinction);

        float emission =
            0.78
            + cloud * 0.20
            + filament * 0.38
            + diskCoupling * 0.24
            + motionMask * 0.28;

        accumulatedColor +=
            transmittance * plasmaColor * sampleAlpha * emission;

        transmittance *= (1.0 - sampleAlpha);

        if (transmittance < 0.01)
            break;
    }

    // ======================================
    // FINAL ALPHA COMPOSITING
    // ======================================

    float opacity = 1.0 - transmittance;

    if (opacity < 0.005)
        discard;

    vec3 finalRGB = accumulatedColor / max(opacity, 0.0001);
    finalRGB *= uIntensity;

    finalColor = vec4(finalRGB, opacity);
}
