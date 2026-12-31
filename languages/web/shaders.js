// The programs that run on the graphics card. GLSL is a language of its own, so every graphics module uses these.

const VERTEX = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 iPos;
layout(location=3) in vec4 iTurn;
layout(location=4) in vec3 iSize;
layout(location=5) in vec4 iColour;
layout(location=6) in vec3 iStressNeg;
layout(location=7) in vec3 iStressPos;
uniform mat4 uView;
uniform mat4 uLight;
out vec3 vNormal;
out vec3 vWorld;
out vec4 vLight;
out vec4 vColour;
out vec3 vLocal;
out vec3 vStressNeg;
out vec3 vStressPos;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = iPos + turn(iTurn, aPos * iSize);
  vNormal = turn(iTurn, aNormal / iSize);
  vWorld = p;
  vColour = iColour;
  vLocal = aPos;
  vStressNeg = iStressNeg;
  vStressPos = iStressPos;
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
in vec3 vLocal;
in vec3 vStressNeg;
in vec3 vStressPos;
uniform sampler2DShadow uShadow;
uniform vec3 uSun;
uniform vec3 uEye;
uniform vec3 uSky;
out vec4 color;
vec3 heatColour(float stress) {
  float t = sqrt(clamp(stress, 0.0, 1.0)) * 4.0;
  vec3 c0 = vec3(0.16, 0.28, 0.62);
  vec3 c1 = vec3(0.45, 0.68, 0.82);
  vec3 c2 = vec3(0.98, 0.90, 0.60);
  vec3 c3 = vec3(0.96, 0.55, 0.25);
  vec3 c4 = vec3(0.78, 0.10, 0.12);
  if (t < 1.0) return mix(c0, c1, t);
  if (t < 2.0) return mix(c1, c2, t - 1.0);
  if (t < 3.0) return mix(c2, c3, t - 2.0);
  return mix(c3, c4, t - 3.0);
}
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
  vec3 base = vColour.rgb;
  if (vStressNeg.x >= 0.0) {
    vec3 u = clamp(vLocal, -1.0, 1.0) * 0.5 + 0.5;
    vec3 sv = mix(vStressNeg, vStressPos, u);
    float localStress = max(sv.x, max(sv.y, sv.z));
    base = heatColour(localStress);
  }
  float sun = 0.62 * facing * lit;
  vec3 light = uSky * (0.42 + 0.18 * n.y) + vec3(sun);
  float haze = smoothstep(38.0, 125.0, distance(vWorld, uEye));
  color = vec4(mix(base * light, uSky, haze), vColour.a);
}`;

const DEPTH_ONLY = `#version 300 es
precision mediump float;
void main() {}`;

/** By number, because that is how the other languages ask for them. */
export const SHADERS = [VERTEX, FRAGMENT, DEPTH_ONLY];
