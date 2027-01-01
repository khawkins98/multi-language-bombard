// The programs that run on the graphics card. GLSL is a language of its own, so every graphics module uses these.

const VERTEX = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 iPos;
layout(location=3) in vec4 iTurn;
layout(location=4) in vec3 iSize;
layout(location=5) in vec4 iColour;
layout(location=6) in vec4 iStressNeg;
layout(location=7) in vec4 iStressPos;
uniform mat4 uView;
uniform mat4 uLight;
out vec3 vNormal;
out vec3 vWorld;
out vec4 vLight;
out vec4 vColour;
out vec3 vLocal;
out vec3 vSize;
out vec4 vStressNeg;
out vec4 vStressPos;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = iPos + turn(iTurn, aPos * iSize);
  vNormal = turn(iTurn, aNormal / iSize);
  vWorld = p;
  vColour = iColour;
  vLocal = aPos;
  vSize = iSize;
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
in vec3 vSize;
in vec4 vStressNeg;
in vec4 vStressPos;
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
  // Opaque cloth. Fade out the weave as the threads get smaller than a pixel.
  if (vColour.a < 0.0) {
    vec2 uv = vLocal.xy;
    if (vSize.y < vSize.z) uv.y = vLocal.z;
    vec2 thread = uv * 100.0;
    float weave = sin(thread.x) * sin(thread.y);
    float detail = 1.0 - smoothstep(1.0, 3.0, length(fwidth(thread)));
    float stripe = vSize.y < vSize.z ? cos(uv.x * 15.708) : 0.25 - abs(uv.y);
    base = mix(base, vec3(1.0, 0.9, 0.65), smoothstep(-0.02, 0.02, stripe));
    base *= 0.94 + 0.06 * weave * detail;
  }
  float dmg = clamp(vStressPos.w, 0.0, 1.0);
  if (vStressNeg.x >= 0.0) {
    vec3 u = clamp(vLocal, -1.0, 1.0) * 0.5 + 0.5;
    vec3 sv = mix(vStressNeg.xyz, vStressPos.xyz, u);
    float faceStress = max(sv.x, max(sv.y, sv.z));
    float along = (vSize.x >= vSize.y && vSize.x >= vSize.z) ? vLocal.x
                : (vSize.y >= vSize.z) ? vLocal.y : vLocal.z;
    float midStress = vStressNeg.w * max(0.0, 1.0 - along * along);
    float localStress = max(max(faceStress, midStress), dmg);
    base = heatColour(localStress);
    if (dmg > 0.01) {
      float crack = smoothstep(0.35, 0.95, abs(sin(dot(vLocal * vSize, vec3(19.0, 23.0, 17.0)))));
      base *= mix(1.0, 0.65, dmg * crack);
    }
  } else if (dmg > 0.01) {
    float f1 = abs(sin(dot(vLocal * vSize, vec3(17.0, 29.0, 13.0))));
    float f2 = abs(sin(dot(vLocal * vSize, vec3(31.0, 11.0, 23.0))));
    float crack = smoothstep(0.65, 0.98, max(f1, f2));
    base *= mix(1.0, 0.58, dmg * 0.45 + dmg * crack * 0.55);
  }
  float sun = 0.62 * facing * lit;
  vec3 light = uSky * (0.42 + 0.18 * n.y) + vec3(sun);
  float haze = smoothstep(38.0, 125.0, distance(vWorld, uEye));
  color = vec4(mix(base * light, uSky, haze), abs(vColour.a));
}`;

const DEPTH_ONLY = `#version 300 es
precision mediump float;
void main() {}`;

/** By number, because that is how the other languages ask for them. */
export const SHADERS = [VERTEX, FRAGMENT, DEPTH_ONLY];
