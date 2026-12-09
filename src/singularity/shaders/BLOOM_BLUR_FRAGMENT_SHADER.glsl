#version 330

in vec2 fragTexCoord;

uniform sampler2D texture0;

uniform vec2 uTexelSize;
uniform vec2 uDirection;

out vec4 finalColor;

void main()
{
    vec2 stepUV =
        uTexelSize * uDirection;

    vec3 result = texture(
        texture0,
        fragTexCoord
    ).rgb * 0.227027;

    result += texture(
        texture0,
        fragTexCoord + stepUV
    ).rgb * 0.1945946;

    result += texture(
        texture0,
        fragTexCoord - stepUV
    ).rgb * 0.1945946;

    result += texture(
        texture0,
        fragTexCoord + stepUV * 2.0
    ).rgb * 0.1216216;

    result += texture(
        texture0,
        fragTexCoord - stepUV * 2.0
    ).rgb * 0.1216216;

    result += texture(
        texture0,
        fragTexCoord + stepUV * 3.0
    ).rgb * 0.054054;

    result += texture(
        texture0,
        fragTexCoord - stepUV * 3.0
    ).rgb * 0.054054;

    result += texture(
        texture0,
        fragTexCoord + stepUV * 4.0
    ).rgb * 0.016216;

    result += texture(
        texture0,
        fragTexCoord - stepUV * 4.0
    ).rgb * 0.016216;

    finalColor = vec4(result, 1.0);
}
