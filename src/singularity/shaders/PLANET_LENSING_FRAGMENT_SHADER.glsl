
#version 330

in vec2 fragTexCoord;

uniform sampler2D texture0;
uniform sampler2D uDiskMask;

uniform vec2 uLensCenter;
uniform float uAspectRatio;
uniform float uTanHalfFov;

uniform float uEinsteinRadius;
uniform float uShadowRadius;
uniform float uLensWeight;
uniform float uLensStrength;
uniform float uSpin;

out vec4 finalColor;

void main()
{
    // =====================================
    // SCREEN SPACE ANGLE
    // =====================================

    vec2 screenDelta =
        fragTexCoord - uLensCenter;

    vec2 theta = vec2(
        screenDelta.x * uAspectRatio,
        screenDelta.y
    ) * (2.0 * max(uTanHalfFov, 0.0001));

    float thetaRadius = length(theta);

    float safeRadius = max(
        thetaRadius,
        0.000001
    );

    float lensWeight = clamp(
        uLensWeight,
        0.0,
        1.0
    );

    float shadowRadius = max(
        uShadowRadius,
        0.00001
    );

    float einsteinRadius = max(
        uEinsteinRadius,
        0.0
    );

    vec2 direction =
        theta / safeRadius;

    // =====================================
    // GRAVITATIONAL DEFLECTION
    // =====================================

    float pointLensBend =
        max(uLensStrength, 0.0) *
        einsteinRadius * einsteinRadius /
        max(
            thetaRadius,
            shadowRadius * 0.85
        );

    // Additional short-range radial bending.
    float legacyFalloff = exp(
        -thetaRadius /
        max(shadowRadius * 4.0, 0.0001) *
        0.9
    );

    float legacyBend =
        0.18 * shadowRadius * shadowRadius /
        max(
            thetaRadius,
            shadowRadius * 0.85
        );

    legacyBend *= legacyFalloff;

    float totalBend =
        (pointLensBend + legacyBend) *
        lensWeight;

    vec2 beta =
        theta - direction * totalBend;

    // =====================================
    // FRAME DRAGGING
    // =====================================

    vec2 tangent = vec2(
        -direction.y,
        direction.x
    );

    float frameDragAmount =
        clamp(uSpin, -0.95, 0.95) *
        0.050 *
        exp(-pow(
            thetaRadius /
            max(shadowRadius * 1.8, 0.0001),
            1.35
        ));

    beta +=
        tangent *
        frameDragAmount *
        shadowRadius *
        0.55 *
        lensWeight;

    // =====================================
    // SOURCE UV
    // =====================================

    vec2 sourceDelta = vec2(
        beta.x /
        max(
            2.0 * uTanHalfFov * uAspectRatio,
            0.0001
        ),

        beta.y /
        max(
            2.0 * uTanHalfFov,
            0.0001
        )
    );

    vec2 sourceUV =
        uLensCenter + sourceDelta;

    // Prevent edge texture repetition.
    if (
        sourceUV.x <= 0.001 ||
        sourceUV.x >= 0.999 ||
        sourceUV.y <= 0.001 ||
        sourceUV.y >= 0.999
    )
    {
        discard;
    }

    vec4 source =
        texture(texture0, sourceUV);

    if (source.a <= 0.008)
    {
        discard;
    }

    // =====================================
    // BLACK HOLE SHADOW OCCLUSION
    // =====================================

    float shadowVisibility = smoothstep(
        shadowRadius * 0.98,
        shadowRadius * 1.12,
        thetaRadius
    );

    // Foreground planets remain visible.
    // Background planets respect the shadow.
    float visibility = mix(
        1.0,
        shadowVisibility,
        lensWeight
    );

    // =====================================
    // ACCRETION DISK OCCLUSION
    // =====================================

    float diskCoverage =
        texture(
            uDiskMask,
            fragTexCoord
        ).a;

    float diskOcclusion = smoothstep(
        0.04,
        0.42,
        diskCoverage
    );

    visibility *= mix(
        1.0,
        1.0 - diskOcclusion,
        lensWeight
    );

    // =====================================
    // FINAL PLANET COLOR
    // =====================================

    source.a *= clamp(
        visibility,
        0.0,
        1.0
    );

    if (source.a <= 0.006)
    {
        discard;
    }

    finalColor = vec4(
        source.rgb,
        source.a
    );
}
