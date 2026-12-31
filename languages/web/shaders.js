// The programs that run on the graphics card. GLSL is a language of its own, so every graphics module uses these.

const VERTEX = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 iPos;
layout(location=3) in vec4 iTurn;
layout(location=4) in vec3 iSize;
layout(location=5) in vec4 iColour;
uniform mat4 uView;
uniform mat4 uLight;
out vec3 vNormal;
out vec3 vWorld;
out vec4 vLight;
out vec4 vColour;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = iPos + turn(iTurn, aPos * iSize);
  vNormal = turn(iTurn, aNormal / iSize);
  vWorld = p;
  vColour = iColour;
  vLight = uLight * vec4(p, 1.0);
  gl_Position = uView * vec4(p, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vNormal;
in vec3 vWorld;
in vec4 vLight;
in vec4 vColour;
uniform sampler2DShadow uShadow;
uniform vec3 uSun;
uniform vec3 uEye;
uniform vec3 uSky;
out vec4 color;
void main() {
  vec3 n = normalize(vNormal);
  float facing = max(dot(n, uSun), 0.0);
  vec3 s = vLight.xyz * 0.5 + 0.5;
  float lit = 1.0;
  if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0 && s.z < 1.0) {
    float t = 0.7 / float(textureSize(uShadow, 0).x);
    s.z -= 0.0012;
    lit = 0.25 * (texture(uShadow, s + vec3(-t, -t, 0.0)) + texture(uShadow, s + vec3(t, -t, 0.0))
        + texture(uShadow, s + vec3(-t, t, 0.0)) + texture(uShadow, s + vec3(t, t, 0.0)));
  }
  float sun = 0.62 * facing * lit;
  vec3 light = uSky * (0.42 + 0.18 * n.y) + vec3(sun);
  float haze = smoothstep(38.0, 125.0, distance(vWorld, uEye));
  color = vec4(mix(vColour.rgb * light, uSky, haze), vColour.a);
}`;

const DEPTH_ONLY = `#version 300 es
precision mediump float;
void main() {}`;

/** By number, because that is how the other languages ask for them. */
export const SHADERS = [VERTEX, FRAGMENT, DEPTH_ONLY];
