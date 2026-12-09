#version 330

in vec2 fragTexCoord;

uniform sampler2D texture0;
uniform sampler2D uBloomTexture;

uniform float uBloomStrength;
uniform float uExposure;
uniform float uVignetteStrength;
uniform float uAspectRatio;

out vec4 finalColor;


// ==========================================
// ACES FILMIC TONEMAPPING
// ==========================================

vec3 acesToneMap(vec3 x)
{
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;

    return clamp(
        (x * (a * x + b)) /
        (x * (c * x + d) + e),
        0.0,
        1.0
    );
}


// ==========================================
// MAIN COMPOSITING
// ==========================================

void main()
{
    // Original gravitationally processed scene
    vec3 sceneColor = texture(
        texture0,
        fragTexCoord
    ).rgb;


    // ======================================
    // BLOOM INTEGRATION
    // ======================================

    vec3 bloomColor = vec3(0.0);

    if(uBloomStrength > 0.0001)
    {
        bloomColor = texture(
            uBloomTexture,
            fragTexCoord
        ).rgb;
    }

    vec3 hdrColor =
        sceneColor +
        bloomColor * uBloomStrength;

    hdrColor *= uExposure;


    // ======================================
    // FILMIC TONEMAPPING
    // ======================================

    vec3 mappedColor = acesToneMap(
        max(hdrColor, vec3(0.0))
    );


    // ======================================
    // CINEMATIC VIGNETTE
    // ======================================

    vec2 centeredUV =
        (fragTexCoord - vec2(0.5)) *
        vec2(max(uAspectRatio, 0.001), 1.0);

    float radialDistance = length(centeredUV);

    float vignette = 1.0 -
        smoothstep(
            0.35,
            1.05,
            radialDistance
        ) * clamp(
            uVignetteStrength,
            0.0,
            0.5
        );

    mappedColor *= vignette;


    // ======================================
    // FINAL OUTPUT
    // ======================================

    finalColor = vec4(
        mappedColor,
        1.0
    );
}
