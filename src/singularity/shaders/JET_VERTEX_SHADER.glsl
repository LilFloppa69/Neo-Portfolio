#version 330

in vec3 vertexPosition;

uniform mat4 mvp;
uniform float uJetPower;
uniform float uQuasarMode;

out vec3 fragLocalPosition;

void main()
{
    float power = clamp(uJetPower, 0.0, 1.0);
    float quasar = clamp(uQuasarMode, 0.0, 1.0);

    float axial = clamp(vertexPosition.y, 0.0, 1.0);

    // Match the radius profile in JET_FRAGMENT_SHADER.
    float baseRadius = mix(0.18, 0.28, power);

    float tipRadius =
        mix(0.035, 0.10, power) +
        quasar * 0.04;

    float profile = smoothstep(0.0, 1.0, axial);

    float plumeRadius = mix(
        baseRadius,
        tipRadius,
        profile
    );

    plumeRadius *= mix(1.0, 1.18, quasar);

    // Keep the jet geometry inside its plasma profile.
    float geometryFill = 0.72;

    vec3 localPosition = vec3(
        vertexPosition.x * plumeRadius * geometryFill,
        axial,
        vertexPosition.z * plumeRadius * geometryFill
    );

    fragLocalPosition = localPosition;

    gl_Position = mvp * vec4(localPosition, 1.0);
}
