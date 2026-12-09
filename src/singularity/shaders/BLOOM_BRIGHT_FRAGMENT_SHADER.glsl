#version 330

in vec2 fragTexCoord;

uniform sampler2D texture0;

uniform float uThreshold;
uniform float uStrength;

out vec4 finalColor;

void main()
{
    vec3 source = texture(
        texture0,
        fragTexCoord
    ).rgb;

    // Calculate perceived brightness
    float luminance = dot(
        source,
        vec3(0.2126, 0.7152, 0.0722)
    );

    // Extract bright pixels
    float contribution = smoothstep(
        uThreshold,
        uThreshold + 0.18,
        luminance
    );

    vec3 brightColor =
        source * contribution * uStrength;

    finalColor = vec4(
        brightColor,
        1.0
    );
}
