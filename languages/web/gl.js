// The WebGL 2 half of the contract, shared by every implementation.

const VERTEX = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 iPos;
layout(location=3) in vec4 iTurn;
layout(location=4) in vec4 iSize;
uniform mat4 uView;
uniform mat4 uLight;
out vec3 vNormal;
out vec3 vWorld;
out vec4 vLight;
out float vShade;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = iPos + turn(iTurn, aPos * iSize.xyz);
  vNormal = turn(iTurn, aNormal / iSize.xyz);
  vWorld = p;
  vShade = iSize.w;
  vLight = uLight * vec4(p, 1.0);
  gl_Position = uView * vec4(p, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vNormal;
in vec3 vWorld;
in vec4 vLight;
in float vShade;
uniform sampler2DShadow uShadow;
uniform vec3 uSun;
uniform vec3 uEye;
uniform vec3 uSky;
uniform vec4 uPaint;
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
  vec3 surface = mix(vec3(vShade), uPaint.rgb, uPaint.a);
  float haze = smoothstep(38.0, 125.0, distance(vWorld, uEye));
  color = vec4(mix(surface * light, uSky, haze), 1.0);
}`;

const DEPTH_ONLY = `#version 300 es
precision mediump float;
void main() {}`;

const SHADOW_SIZE = 2048;
const FLOATS = 11;
const CUBE_CORNERS = 36;

/** Returns the drawing half of the contract, plus setColours. Throws if WebGL 2 is missing. */
export function createGl(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("This browser has no WebGL 2, which the game needs to draw.");

    const compile = (type, source) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
    };
    const link = (fragment) => {
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, VERTEX));
        gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragment));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        const at = Object.fromEntries(["uView", "uLight", "uShadow", "uSun", "uEye", "uSky", "uPaint"].map((n) => [n, gl.getUniformLocation(p, n)]));
        return { p, at };
    };
    const main = link(FRAGMENT), depth = link(DEPTH_ONLY);

    const shadow = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shadow);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
    for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
    ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadow, 0);

    const corners = gl.createBuffer(), instances = gl.createBuffer(), vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    for (const [slot, at] of [[0, 0], [1, 12]]) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, 24, at);
    }
    for (const slot of [2, 3, 4]) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribDivisor(slot, 1);
    }

    let room = 0, sky = [0.8, 0.8, 0.8], paint = [0, 0, 0], painting = false;
    return {
        setColours(newSky, newPaint) {
            sky = newSky;
            paint = newPaint;
        },
        mesh(data) {
            gl.bindBuffer(gl.ARRAY_BUFFER, corners);
            gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        },
        instances(data) {
            gl.bindBuffer(gl.ARRAY_BUFFER, instances);
            if (data.byteLength > room) room = data.byteLength * 2;
            gl.bufferData(gl.ARRAY_BUFFER, room, gl.DYNAMIC_DRAW); // Fresh storage, so the GPU never waits.
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
        },
        beginShadow(light) {
            painting = false;
            gl.bindTexture(gl.TEXTURE_2D, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, target);
            gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
            gl.enable(gl.DEPTH_TEST);
            gl.enable(gl.CULL_FACE);
            gl.enable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(2, 4);
            gl.clear(gl.DEPTH_BUFFER_BIT);
            gl.useProgram(depth.p);
            gl.uniformMatrix4fv(depth.at.uView, false, light);
        },
        beginMain(view, light, eyeAndSun) {
            painting = true;
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.disable(gl.POLYGON_OFFSET_FILL);
            gl.clearColor(...sky, 1);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.useProgram(main.p);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, shadow);
            gl.uniform1i(main.at.uShadow, 0);
            gl.uniformMatrix4fv(main.at.uView, false, view);
            gl.uniformMatrix4fv(main.at.uLight, false, light);
            gl.uniform3fv(main.at.uEye, eyeAndSun.subarray(0, 3));
            gl.uniform3fv(main.at.uSun, eyeAndSun.subarray(3, 6));
            gl.uniform3fv(main.at.uSky, sky);
        },
        draw(first, count, from, n) {
            if (n === 0) return;
            // Balls come after the cube in the mesh, and take the language's colour.
            if (painting) gl.uniform4f(main.at.uPaint, ...paint, first >= CUBE_CORNERS ? 0.85 : 0);
            gl.bindVertexArray(vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, instances);
            const stride = FLOATS * 4, start = from * stride;
            gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, start);
            gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, start + 12);
            gl.vertexAttribPointer(4, 4, gl.FLOAT, false, stride, start + 28);
            gl.drawArraysInstanced(gl.TRIANGLES, first, count, n);
        },
    };
}
