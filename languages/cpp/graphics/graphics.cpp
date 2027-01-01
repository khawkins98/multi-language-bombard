// The graphics module written in C++. The contract is in ../../CONTRACT.md.
#include "../math.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <memory>
#include <numbers>
#include <span>
#include <string_view>
#include <vector>

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))
#define IMPORT(name) extern "C" __attribute__((import_module("env"), import_name(#name)))

IMPORT(gfx_in) void gfx_in(float* data, std::size_t floats);
IMPORT(gfx_out) void gfx_out(const float* data, std::size_t floats);
IMPORT(gl_program) int gl_program(int vs, int fs);
IMPORT(gl_uniform) int gl_uniform(int prog, const char* name, std::size_t len);
IMPORT(gl_create_texture) int gl_create_texture();
IMPORT(gl_create_framebuffer) int gl_create_framebuffer();
IMPORT(gl_create_buffer) int gl_create_buffer();
IMPORT(gl_create_vertex_array) int gl_create_vertex_array();
IMPORT(gl_bind_texture) void gl_bind_texture(int target, int tex);
IMPORT(gl_tex_storage_2d) void gl_tex_storage_2d(int target, int levels, int format, int width, int height);
IMPORT(gl_tex_parameter_i) void gl_tex_parameter_i(int target, int pname, int param);
IMPORT(gl_bind_framebuffer) void gl_bind_framebuffer(int target, int fb);
IMPORT(gl_framebuffer_texture_2d) void gl_framebuffer_texture_2d(int target, int attachment, int textarget, int tex, int level);
IMPORT(gl_bind_vertex_array) void gl_bind_vertex_array(int vao);
IMPORT(gl_bind_buffer) void gl_bind_buffer(int target, int buf);
IMPORT(gl_buffer_alloc) void gl_buffer_alloc(int target, std::size_t size, int usage);
IMPORT(gl_buffer_data) void gl_buffer_data(int target, const float* data, std::size_t floats, int usage);
IMPORT(gl_buffer_sub_data) void gl_buffer_sub_data(int target, std::size_t offset, const float* data, std::size_t floats);
IMPORT(gl_enable_vertex_attrib_array) void gl_enable_vertex_attrib_array(int index);
IMPORT(gl_vertex_attrib_pointer) void gl_vertex_attrib_pointer(int index, int size, int type, int normalized, int stride, int offset);
IMPORT(gl_vertex_attrib_divisor) void gl_vertex_attrib_divisor(int index, int divisor);
IMPORT(gl_active_texture) void gl_active_texture(int texture);
IMPORT(gl_viewport) void gl_viewport(int x, int y, int width, int height);
IMPORT(gl_enable) void gl_enable(int cap);
IMPORT(gl_disable) void gl_disable(int cap);
IMPORT(gl_polygon_offset) void gl_polygon_offset(float factor, float units);
IMPORT(gl_clear_color) void gl_clear_color(float r, float g, float b, float a);
IMPORT(gl_clear) void gl_clear(int mask);
IMPORT(gl_use_program) void gl_use_program(int prog);
IMPORT(gl_uniform_1i) void gl_uniform_1i(int loc, int value);
IMPORT(gl_uniform_3f) void gl_uniform_3f(int loc, float x, float y, float z);
IMPORT(gl_uniform_matrix_4fv) void gl_uniform_matrix_4fv(int loc, int transpose, const float* data, std::size_t floats);
IMPORT(gl_blend_func) void gl_blend_func(int sfactor, int dfactor);
IMPORT(gl_depth_mask) void gl_depth_mask(int flag);
IMPORT(gl_draw_arrays_instanced) void gl_draw_arrays_instanced(int mode, int first, int count, int instance_count);

namespace {

constexpr int kShadowSize = 2048;
constexpr std::size_t kThing = 21;
constexpr std::size_t kInst = 22;
constexpr int kCubeCorners = 36;
constexpr int kRings = 12;
constexpr int kSides = 18;
constexpr int kLookGlass = 4;
constexpr int kLookShot = 7;
constexpr float kGlassAlpha = 0.38f;

constexpr int kTexture2d = 0x0DE1;
constexpr int kDepthComponent24 = 0x81A6;
constexpr int kTextureMinFilter = 0x2801;
constexpr int kTextureMagFilter = 0x2800;
constexpr int kTextureWrapS = 0x2802;
constexpr int kTextureWrapT = 0x2803;
constexpr int kLinear = 0x2601;
constexpr int kClampToEdge = 0x812F;
constexpr int kTextureCompareMode = 0x884C;
constexpr int kTextureCompareFunc = 0x884D;
constexpr int kCompareRefToTexture = 0x884E;
constexpr int kLequal = 0x0203;
constexpr int kFramebuffer = 0x8D40;
constexpr int kDepthAttachment = 0x8D00;
constexpr int kArrayBuffer = 0x8892;
constexpr int kStaticDraw = 0x88E4;
constexpr int kDynamicDraw = 0x88E8;
constexpr int kFloat = 0x1406;
constexpr int kTriangles = 0x0004;
constexpr int kTexture0 = 0x84C0;
constexpr int kDepthTest = 0x0B71;
constexpr int kCullFace = 0x0B44;
constexpr int kPolygonOffsetFill = 0x8037;
constexpr int kDepthBufferBit = 0x0100;
constexpr int kColorBufferBit = 0x4000;
constexpr int kBlend = 0x0BE2;
constexpr int kSrcAlpha = 0x0302;
constexpr int kOneMinusSrcAlpha = 0x0303;

using Mat4 = std::array<float, 16>;

constexpr std::array<std::array<float, 3>, 10> kTints = {{
    {1.0f, 1.0f, 1.0f},
    {1.12f, 0.92f, 0.68f},
    {1.15f, 0.62f, 0.5f},
    {1.0f, 0.99f, 0.95f},
    {0.75f, 1.0f, 1.05f},
    {1.0f, 1.0f, 1.05f},
    {1.25f, 1.0f, 0.35f},
    {1.0f, 1.0f, 1.0f},
    {0.8f, 0.9f, 1.1f},
    {1.1f, 0.22f, 0.15f},
}};

Mat4 times(const Mat4& a, const Mat4& b) {
    Mat4 m{};
    for (int c = 0; c < 4; ++c) {
        for (int r = 0; r < 4; ++r) {
            for (int k = 0; k < 4; ++k) { m[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; }
        }
    }
    return m;
}

Mat4 look(Vec3 eye, Vec3 dir) {
    const Vec3 s = unit(cross(dir, {0, 1, 0}));
    const Vec3 u = cross(s, dir);
    return {s.x, u.x, -dir.x, 0, s.y, u.y, -dir.y, 0, s.z, u.z, -dir.z, 0, -dot(s, eye), -dot(u, eye), dot(dir, eye), 1};
}

Mat4 perspective(float half_tan, float aspect, float near, float far) {
    const float f = 1.0f / half_tan;
    return {f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2.0f * far * near) / (near - far), 0};
}

Mat4 ortho(float half, float near, float far) {
    return {1.0f / half, 0, 0, 0, 0, 1.0f / half, 0, 0, 0, 0, 2.0f / (near - far), 0, 0, 0, (far + near) / (near - far), 1};
}

struct Plane {
    float a, b, c, d, len;
};

std::array<Plane, 4> view_sides(const Mat4& m) {
    constexpr std::pair<float, int> kSpec[4] = {{1.0f, 0}, {-1.0f, 0}, {1.0f, 1}, {-1.0f, 1}};
    std::array<Plane, 4> out{};
    for (int i = 0; i < 4; ++i) {
        const auto [sign, row] = kSpec[i];
        const float a = m[3] + sign * m[row];
        const float b = m[7] + sign * m[4 + row];
        const float c = m[11] + sign * m[8 + row];
        const float d = m[15] + sign * m[12 + row];
        out[i] = {a, b, c, d, std::sqrt((a * a + b * b) + c * c)};
    }
    return out;
}

std::vector<float> build_mesh() {
    std::vector<float> m;
    m.reserve((kCubeCorners + kRings * kSides * 6) * 6);
    constexpr int kQuad[6][2] = {{-1, -1}, {1, -1}, {1, 1}, {-1, -1}, {1, 1}, {-1, 1}};
    for (int axis = 0; axis < 3; ++axis) {
        for (float s : {-1.0f, 1.0f}) {
            for (const auto& uv : kQuad) {
                float p[3]{}, n[3]{};
                p[axis] = n[axis] = s;
                p[(axis + 1) % 3] = static_cast<float>(uv[0]) * s;
                p[(axis + 2) % 3] = static_cast<float>(uv[1]);
                m.insert(m.end(), {p[0], p[1], p[2], n[0], n[1], n[2]});
            }
        }
    }
    constexpr int kTri[6][2] = {{0, 0}, {0, 1}, {1, 1}, {0, 0}, {1, 1}, {1, 0}};
    for (int i = 0; i < kRings; ++i) {
        for (int j = 0; j < kSides; ++j) {
            for (const auto& d : kTri) {
                const float a = (std::numbers::pi_v<float> * static_cast<float>(i + d[0])) / static_cast<float>(kRings);
                const float b = (2.0f * std::numbers::pi_v<float> * static_cast<float>(j + d[1])) / static_cast<float>(kSides);
                const float sa = sine(a);
                const Vec3 p{sa * cosine(b), cosine(a), sa * sine(b)};
                m.insert(m.end(), {p.x, p.y, p.z, p.x, p.y, p.z});
            }
        }
    }
    return m;
}

int uniform(int prog, std::string_view name) { return gl_uniform(prog, name.data(), name.size()); }

struct Program {
    int id{};
    int u_view{};
    int u_light{};
    int u_shadow{};
    int u_sun{};
    int u_eye{};
    int u_sky{};
};

struct Glass {
    std::size_t offset;
    float dist;
};

struct Graphics {
    Vec3 sun;
    Mat4 light;
    Program main_prog;
    Program depth_prog;
    int shadow{};
    int target{};
    int instances{};
    int vao{};
    int sphere_corners{};
    std::size_t room{};
    Mat4 view{};
    std::vector<float> in;
    std::vector<float> list;
    std::array<std::vector<std::size_t>, 4> groups;
    std::vector<Glass> glass;

    Graphics() {
        sun = unit({0.45f, 0.75f, 0.5f});
        light = times(ortho(34.0f, 1.0f, 140.0f), look({-2.0f + sun.x * 70.0f, 2.0f + sun.y * 70.0f, 4.0f + sun.z * 70.0f}, -sun));

        main_prog.id = gl_program(0, 1);
        main_prog.u_view = uniform(main_prog.id, "uView");
        main_prog.u_light = uniform(main_prog.id, "uLight");
        main_prog.u_shadow = uniform(main_prog.id, "uShadow");
        main_prog.u_sun = uniform(main_prog.id, "uSun");
        main_prog.u_eye = uniform(main_prog.id, "uEye");
        main_prog.u_sky = uniform(main_prog.id, "uSky");

        depth_prog.id = gl_program(0, 2);
        depth_prog.u_view = uniform(depth_prog.id, "uView");

        shadow = gl_create_texture();
        gl_bind_texture(kTexture2d, shadow);
        gl_tex_storage_2d(kTexture2d, 1, kDepthComponent24, kShadowSize, kShadowSize);
        gl_tex_parameter_i(kTexture2d, kTextureMinFilter, kLinear);
        gl_tex_parameter_i(kTexture2d, kTextureMagFilter, kLinear);
        gl_tex_parameter_i(kTexture2d, kTextureWrapS, kClampToEdge);
        gl_tex_parameter_i(kTexture2d, kTextureWrapT, kClampToEdge);
        gl_tex_parameter_i(kTexture2d, kTextureCompareMode, kCompareRefToTexture);
        gl_tex_parameter_i(kTexture2d, kTextureCompareFunc, kLequal);

        target = gl_create_framebuffer();
        gl_bind_framebuffer(kFramebuffer, target);
        gl_framebuffer_texture_2d(kFramebuffer, kDepthAttachment, kTexture2d, shadow, 0);

        const int corners = gl_create_buffer();
        instances = gl_create_buffer();
        vao = gl_create_vertex_array();
        const std::vector<float> shape = build_mesh();
        sphere_corners = static_cast<int>(shape.size() / 6) - kCubeCorners;

        gl_bind_vertex_array(vao);
        gl_bind_buffer(kArrayBuffer, corners);
        gl_buffer_data(kArrayBuffer, shape.data(), shape.size(), kStaticDraw);
        gl_enable_vertex_attrib_array(0);
        gl_vertex_attrib_pointer(0, 3, kFloat, 0, 24, 0);
        gl_enable_vertex_attrib_array(1);
        gl_vertex_attrib_pointer(1, 3, kFloat, 0, 24, 12);
        for (int slot = 2; slot <= 7; ++slot) {
            gl_enable_vertex_attrib_array(slot);
            gl_vertex_attrib_divisor(slot, 1);
        }
    }

    void draw(int first, int count, int from, int n) const {
        if (n == 0) return;
        constexpr int kStride = kInst * 4;
        const int start = from * kStride;
        gl_vertex_attrib_pointer(2, 3, kFloat, 0, kStride, start);
        gl_vertex_attrib_pointer(3, 4, kFloat, 0, kStride, start + 12);
        gl_vertex_attrib_pointer(4, 3, kFloat, 0, kStride, start + 28);
        gl_vertex_attrib_pointer(5, 4, kFloat, 0, kStride, start + 40);
        gl_vertex_attrib_pointer(6, 4, kFloat, 0, kStride, start + 56);
        gl_vertex_attrib_pointer(7, 4, kFloat, 0, kStride, start + 72);
        gl_draw_arrays_instanced(kTriangles, first, count, n);
    }

    __attribute__((always_inline)) void put(std::span<float, kInst> dst, std::span<const float, kThing> src, const std::array<float, 3>& paint) const {
        const float shade = src[10];
        const int kind = static_cast<int>(src[12]);
        const float s13 = src[13], s14 = src[14], s15 = src[15], s16 = src[16];
        const float s17 = src[17], s18 = src[18], s19 = src[19], s20 = src[20];
        std::memcpy(dst.data(), src.data(), 10 * sizeof(float));
        if (kind == kLookShot) {
            dst[10] = shade * 0.15f + paint[0] * 0.85f;
            dst[11] = shade * 0.15f + paint[1] * 0.85f;
            dst[12] = shade * 0.15f + paint[2] * 0.85f;
        } else {
            const auto& tint = kTints[(kind >= 0 && kind < 10) ? static_cast<std::size_t>(kind) : 0];
            dst[10] = tint[0] * shade;
            dst[11] = tint[1] * shade;
            dst[12] = tint[2] * shade;
        }
        dst[13] = (kind == kLookGlass) ? kGlassAlpha : kind == 9 ? -1.0f : 1.0f;
        dst[14] = s13;
        dst[15] = s14;
        dst[16] = s15;
        dst[17] = s19;
        dst[18] = s16;
        dst[19] = s17;
        dst[20] = s18;
        dst[21] = s20;
    }

    void frame(int count, int width, int height) {
        const std::size_t n = static_cast<std::size_t>(count);
        in.resize(12 + n * kThing);
        gfx_in(in.data(), in.size());

        const Vec3 eye{in[0], in[1], in[2]};
        const Vec3 dir{in[3], in[4], in[5]};
        const std::array<float, 3> sky{in[6], in[7], in[8]};
        const std::array<float, 3> paint{in[9], in[10], in[11]};

        const float aspect = static_cast<float>(width) / static_cast<float>(height);
        const float half_tan = std::min(std::max(0.62f / aspect, 0.42f), 0.85f);
        view = times(perspective(half_tan, aspect, 0.1f, 400.0f), look(eye, dir));
        const auto edges = view_sides(view);

        for (auto& g : groups) { g.clear(); }
        glass.clear();

        const std::span<const float> in_span(in);
        std::size_t k = 12;
        for (int i = 0; i < count; ++i, k += kThing) {
            const std::span<const float, kThing> s(in_span.subspan(k, kThing));
            const float x = s[0], y = s[1], z = s[2];
            const float hx = s[7], hy = s[8], hz = s[9];
            const float reach = std::sqrt((hx * hx + hy * hy) + hz * hz);
            bool seen = true;
            for (const auto& p : edges) {
                if (((p.a * x + p.b * y) + p.c * z) + p.d < -reach * p.len) {
                    seen = false;
                    break;
                }
            }
            const int kind = static_cast<int>(s[12]);
            if (kind == kLookGlass) {
                if (!seen) continue;
                const float dx = x - eye.x, dy = y - eye.y, dz = z - eye.z;
                glass.push_back({k, (dx * dx + dy * dy) + dz * dz});
            } else {
                const int ball = s[11] != 0.0f ? 2 : 0;
                groups[static_cast<std::size_t>(ball + (seen ? 1 : 0))].push_back(k);
            }
        }
        std::sort(glass.begin(), glass.end(), [](Glass a, Glass b) { return a.dist != b.dist ? a.dist > b.dist : a.offset < b.offset; });

        const std::size_t total = groups[0].size() + groups[1].size() + groups[2].size() + groups[3].size() + glass.size();
        if (list.size() < total * kInst) { list.resize(total * kInst * 2); }
        const std::span<float> list_span(list);
        std::size_t to = 0;
        for (const auto& g : groups) {
            for (std::size_t off : g) {
                put(std::span<float, kInst>(list_span.subspan(to, kInst)),
                    std::span<const float, kThing>(in_span.subspan(off, kThing)),
                    paint);
                to += kInst;
            }
        }
        for (const auto& g : glass) {
            put(std::span<float, kInst>(list_span.subspan(to, kInst)),
                std::span<const float, kThing>(in_span.subspan(g.offset, kThing)),
                paint);
            to += kInst;
        }

        const int hidden_boxes = static_cast<int>(groups[0].size());
        const int boxes = static_cast<int>(groups[1].size());
        const int hidden_balls = static_cast<int>(groups[2].size());
        const int balls = static_cast<int>(groups[3].size());
        const int glass_count = static_cast<int>(glass.size());
        const int first_ball = hidden_boxes + boxes;
        const int first_glass = first_ball + hidden_balls + balls;

        gl_bind_vertex_array(vao);
        gl_bind_buffer(kArrayBuffer, instances);
        room = std::max(room, total * kInst * 4);
        gl_buffer_alloc(kArrayBuffer, room, kDynamicDraw);
        if (total > 0) { gl_buffer_sub_data(kArrayBuffer, 0, list.data(), total * kInst); }

        gl_active_texture(kTexture0);
        gl_bind_texture(kTexture2d, 0);
        gl_bind_framebuffer(kFramebuffer, target);
        gl_viewport(0, 0, kShadowSize, kShadowSize);
        gl_enable(kDepthTest);
        gl_enable(kCullFace);
        gl_enable(kPolygonOffsetFill);
        gl_polygon_offset(2.0f, 4.0f);
        gl_clear(kDepthBufferBit);
        gl_use_program(depth_prog.id);
        gl_uniform_matrix_4fv(depth_prog.u_view, 0, light.data(), 16);
        draw(0, kCubeCorners, 0, first_ball);
        draw(kCubeCorners, sphere_corners, first_ball, hidden_balls + balls);

        gl_bind_framebuffer(kFramebuffer, 0);
        gl_viewport(0, 0, width, height);
        gl_disable(kPolygonOffsetFill);
        gl_clear_color(sky[0], sky[1], sky[2], 1.0f);
        gl_clear(kColorBufferBit | kDepthBufferBit);
        gl_use_program(main_prog.id);
        gl_bind_texture(kTexture2d, shadow);
        gl_uniform_1i(main_prog.u_shadow, 0);
        gl_uniform_matrix_4fv(main_prog.u_view, 0, view.data(), 16);
        gl_uniform_matrix_4fv(main_prog.u_light, 0, light.data(), 16);
        gl_uniform_3f(main_prog.u_eye, eye.x, eye.y, eye.z);
        gl_uniform_3f(main_prog.u_sun, sun.x, sun.y, sun.z);
        gl_uniform_3f(main_prog.u_sky, sky[0], sky[1], sky[2]);
        draw(0, kCubeCorners, hidden_boxes, boxes);
        draw(kCubeCorners, sphere_corners, first_ball + hidden_balls, balls);

        gl_enable(kBlend);
        gl_blend_func(kSrcAlpha, kOneMinusSrcAlpha);
        gl_depth_mask(0);
        draw(0, kCubeCorners, first_glass, glass_count);
        gl_depth_mask(1);
        gl_disable(kBlend);
    }

    void place(float x, float y, float z) const {
        auto row = [&](int i) { return ((view[i] * x + view[i + 4] * y) + view[i + 8] * z) + view[i + 12]; };
        const float w = row(3);
        const float out[2] = {(row(0) / w) * 0.5f + 0.5f, 0.5f - (row(1) / w) * 0.5f};
        gfx_out(out, 2);
    }
};

Graphics& at(std::uint64_t handle) { return *reinterpret_cast<Graphics*>(static_cast<std::uintptr_t>(handle)); }

}  // namespace

EXPORT(gfx_new) std::uint64_t gfx_new() {
    auto g = std::make_unique<Graphics>();
    return static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(g.release()));
}

EXPORT(gfx_frame) void gfx_frame(std::uint64_t h, int count, int width, int height) { at(h).frame(count, width, height); }

EXPORT(gfx_place) void gfx_place(std::uint64_t h, float x, float y, float z) { at(h).place(x, y, z); }
