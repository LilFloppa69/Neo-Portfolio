import diskVertexSource from "./shaders/DISK_VERTEX_SHADER.glsl?raw";
import diskFragmentSource from "./shaders/DISK_FRAGMENT_SHADER.glsl?raw";
import coronaVertexSource from "./shaders/CORONA_VERTEX_SHADER.glsl?raw";
import coronaFragmentSource from "./shaders/CORONA_FRAGMENT_SHADER.glsl?raw";
import lensingFragmentSource from "./shaders/LENSING_FRAGMENT_SHADER.glsl?raw";
import planetLensingFragmentSource from "./shaders/PLANET_LENSING_FRAGMENT_SHADER.glsl?raw";
import bloomBrightFragmentSource from "./shaders/BLOOM_BRIGHT_FRAGMENT_SHADER.glsl?raw";
import bloomBlurFragmentSource from "./shaders/BLOOM_BLUR_FRAGMENT_SHADER.glsl?raw";
import finalCompositeFragmentSource from "./shaders/FINAL_COMPOSITE_FRAGMENT_SHADER.glsl?raw";
import jetVertexSource from "./shaders/JET_VERTEX_SHADER.glsl?raw";
import jetFragmentSource from "./shaders/JET_FRAGMENT_SHADER.glsl?raw";

export function toWebGL2(source) {
  const cleaned = source.replace(/^\s*#version\s+330\s*/m, "#version 300 es\n");
  return cleaned.replace(
    /#version 300 es\s*/,
    "#version 300 es\nprecision highp float;\nprecision highp int;\n",
  );
}

export const shaderSources = {
  diskVertex: toWebGL2(diskVertexSource),
  diskFragment: toWebGL2(diskFragmentSource),
  coronaVertex: toWebGL2(coronaVertexSource),
  coronaFragment: toWebGL2(coronaFragmentSource),
  lensingFragment: toWebGL2(lensingFragmentSource),
  planetLensingFragment: toWebGL2(planetLensingFragmentSource),
  bloomBrightFragment: toWebGL2(bloomBrightFragmentSource),
  bloomBlurFragment: toWebGL2(bloomBlurFragmentSource),
  finalCompositeFragment: toWebGL2(finalCompositeFragmentSource),
  jetVertex: toWebGL2(jetVertexSource),
  jetFragment: toWebGL2(jetFragmentSource),
};

export const basicVertex = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec3 aNormal;
uniform mat4 uMVP;
out vec3 vNormal;
void main(){ vNormal = aNormal; gl_Position = uMVP * vec4(aPosition, 1.0); }
`;
export const basicFragment = `#version 300 es
precision highp float;
in vec3 vNormal;
uniform vec4 uColor;
out vec4 outColor;
void main(){ vec3 n = normalize(vNormal); vec3 light = normalize(vec3(-0.45, 0.78, 0.52)); float diffuse = 0.22 + 0.78 * max(dot(n, light), 0.0); outColor = vec4(uColor.rgb * diffuse, uColor.a); }
`;
export const lineVertex = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec4 aColor;
uniform mat4 uViewProjection;
out vec4 vColor;
void main(){ vColor = aColor; gl_Position = uViewProjection * vec4(aPosition,1.0); }
`;
export const lineFragment = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main(){ outColor = vColor; }
`;
export const particleVertex = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec4 aColor;
in float aSize;
uniform mat4 uViewProjection;
uniform float uViewportScale;
out vec4 vColor;
void main(){ vColor = aColor; gl_Position = uViewProjection * vec4(aPosition,1.0); gl_PointSize = clamp(aSize * uViewportScale / max(gl_Position.w,0.2), 1.0, 18.0); }
`;
export const particleFragment = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main(){ vec2 p = abs(gl_PointCoord - 0.5); float d = max(p.x,p.y); float alpha = (1.0 - smoothstep(0.30,0.5,d)) * vColor.a; if(alpha < 0.01) discard; outColor = vec4(vColor.rgb, alpha); }
`;
export const copyVertex = `#version 300 es
precision highp float;
in vec3 vertexPosition;
in vec2 vertexTexCoord;
out vec2 fragTexCoord;
void main(){ fragTexCoord = vertexTexCoord; gl_Position = vec4(vertexPosition,1.0); }
`;
export const copyFragment = `#version 300 es
precision highp float;
in vec2 fragTexCoord;
uniform sampler2D texture0;
out vec4 finalColor;
void main(){ finalColor = texture(texture0,fragTexCoord); }
`;
