// WebGL renderer. Group opaque instances once and reuse them in both passes.
const std = @import("std");
const math = @import("math.zig");
const Vec3 = math.Vec3;
const v = Vec3.init;
const gl = @import("graphics/gl.zig");
const List = std.ArrayListUnmanaged;
const alloc = std.heap.wasm_allocator;

const shadow_size = 2048;
const cube = 36;
const rings = 12;
const sides = 18;
const sphere = rings * sides * 6;
const Thing = [21]f32;
const Instance = [22]f32;
const Matrix = [16]f32;
const glass = 4;
const shot = 7;
const tints = [_][3]f32{
    .{ 1, 1, 1 },         .{ 1.12, 0.92, 0.68 }, .{ 1.15, 0.62, 0.5 },
    .{ 1, 0.99, 0.95 },   .{ 0.75, 1, 1.05 },    .{ 1, 1, 1.05 },
    .{ 1.25, 1, 0.35 },   .{ 1, 1, 1 },          .{ 0.8, 0.9, 1.1 },
    .{ 1.1, 0.22, 0.15 },
};

fn f(i: usize) f32 {
    return @floatFromInt(i);
}
fn times(a: Matrix, b: Matrix) Matrix {
    var m: Matrix = @splat(0);
    for (0..4) |c| {
        for (0..4) |r| {
            for (0..4) |k| m[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
        }
    }
    return m;
}
fn look(eye: Vec3, dir: Vec3) Matrix {
    const s = dir.cross(v(0, 1, 0)).unit();
    const u = s.cross(dir);
    return .{ s.x, u.x, -dir.x, 0, s.y, u.y, -dir.y, 0, s.z, u.z, -dir.z, 0, -s.dot(eye), -u.dot(eye), dir.dot(eye), 1 };
}
fn perspective(half_tan: f32, aspect: f32, near: f32, far: f32) Matrix {
    const scale = 1 / half_tan;
    return .{ scale / aspect, 0, 0, 0, 0, scale, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0 };
}
fn ortho(half: f32, near: f32, far: f32) Matrix {
    return .{ 1 / half, 0, 0, 0, 0, 1 / half, 0, 0, 0, 0, 2 / (near - far), 0, 0, 0, (far + near) / (near - far), 1 };
}

const Plane = struct { normal: Vec3, offset: f32, len: f32 };
fn viewSides(m: Matrix) [4]Plane {
    var planes: [4]Plane = undefined;
    for (&planes, 0..) |*p, i| {
        const sign: f32 = if (i % 2 == 0) 1 else -1;
        const row = i / 2;
        const n = v(m[3] + sign * m[row], m[7] + sign * m[4 + row], m[11] + sign * m[8 + row]);
        p.* = .{ .normal = n, .offset = m[15] + sign * m[12 + row], .len = n.length() };
    }
    return planes;
}

// Each vertex consists of a position followed by a normal.
fn mesh() void {
    var vertices: [cube + sphere][6]f32 = undefined;
    var n: usize = 0;
    const quad = [_][2]f32{ .{ -1, -1 }, .{ 1, -1 }, .{ 1, 1 }, .{ -1, -1 }, .{ 1, 1 }, .{ -1, 1 } };
    for (0..3) |axis| {
        for ([_]f32{ -1, 1 }) |sign| {
            for (quad) |uv| {
                var point: [6]f32 = @splat(0);
                point[axis] = sign;
                point[axis + 3] = sign;
                point[(axis + 1) % 3] = uv[0] * sign;
                point[(axis + 2) % 3] = uv[1];
                vertices[n] = point;
                n += 1;
            }
        }
    }
    const tri = [_][2]usize{ .{ 0, 0 }, .{ 0, 1 }, .{ 1, 1 }, .{ 0, 0 }, .{ 1, 1 }, .{ 1, 0 } };
    const pi: f32 = std.math.pi;
    for (0..rings) |i| {
        for (0..sides) |j| {
            for (tri) |d| {
                const a = pi * f(i + d[0]) / rings;
                const b = 2 * pi * f(j + d[1]) / sides;
                const sa = math.sine(a);
                const x = sa * math.cosine(b);
                const y = math.cosine(a);
                const z = sa * math.sine(b);
                vertices[n] = .{ x, y, z, x, y, z };
                n += 1;
            }
        }
    }
    gl.gl_buffer_data(gl.ArrayBuffer, @ptrCast(&vertices), vertices.len * 6, gl.StaticDraw);
}

fn uniform(prog: u32, name: []const u8) u32 {
    return gl.gl_uniform(prog, name.ptr, name.len);
}
const Program = struct {
    id: u32,
    view: u32,
    light: u32 = 0,
    shadow: u32 = 0,
    sun: u32 = 0,
    eye: u32 = 0,
    sky: u32 = 0,
    fn init(fragment: u32) Program {
        const id = gl.gl_program(0, fragment);
        return .{ .id = id, .view = uniform(id, "uView") };
    }
};

const Pane = struct {
    index: usize,
    dist: f32,
    fn farther(_: void, a: Pane, b: Pane) bool {
        return if (a.dist != b.dist) a.dist > b.dist else a.index < b.index;
    }
};

fn draw(first: usize, count: usize, from: usize, n: usize) void {
    if (n == 0) return;
    const stride = @sizeOf(Instance);
    const start = from * stride;
    inline for ([_]u32{ 3, 4, 3, 4, 4, 4 }, [_]u32{ 0, 12, 28, 40, 56, 72 }, 2..) |size, offset, slot| {
        gl.gl_vertex_attrib_pointer(slot, size, gl.Float, 0, stride, start + offset);
    }
    gl.gl_draw_arrays_instanced(gl.Triangles, first, count, n);
}

// Keep the base tint even when rendering stress, so cracks can use the same buffer.
inline fn put(dst: *Instance, src: *const Thing, paint: [3]f32) void {
    const shade = src[10];
    const kind: i32 = @intFromFloat(src[12]);
    @memcpy(dst[0..10], src[0..10]);
    if (kind == shot) {
        inline for (0..3) |i| dst[10 + i] = shade * 0.15 + paint[i] * 0.85;
    } else {
        const tint = tints[if (kind >= 0 and kind < tints.len) @as(usize, @intCast(kind)) else 0];
        inline for (0..3) |i| dst[10 + i] = tint[i] * shade;
    }
    dst[13] = if (kind == glass) 0.38 else if (kind == 9) -1 else 1;
    dst[14..18].* = .{ src[13], src[14], src[15], src[19] };
    dst[18..22].* = .{ src[16], src[17], src[18], src[20] };
}

const Graphics = struct {
    sun: Vec3,
    light: Matrix,
    main: Program,
    depth: Program,
    shadow: u32,
    target: u32,
    instances: u32,
    vao: u32,
    room: usize = 0,
    view: Matrix = @splat(0),
    input: List(f32) = .empty,
    list: List(Instance) = .empty,
    groups: [4]List(usize) = @splat(.empty),
    panes: List(Pane) = .empty,

    fn init() Graphics {
        const sun = v(0.45, 0.75, 0.5).unit();
        const light = times(ortho(34, 1, 140), look(v(-2, 2, 4).add(sun.mul(70)), sun.neg()));

        var main = Program.init(1);
        main.light = uniform(main.id, "uLight");
        main.shadow = uniform(main.id, "uShadow");
        main.sun = uniform(main.id, "uSun");
        main.eye = uniform(main.id, "uEye");
        main.sky = uniform(main.id, "uSky");
        const depth = Program.init(2);

        const shadow = gl.gl_create_texture();
        gl.gl_bind_texture(gl.Texture2d, shadow);
        gl.gl_tex_storage_2d(gl.Texture2d, 1, gl.DepthComponent24, shadow_size, shadow_size);
        gl.gl_tex_parameter_i(gl.Texture2d, gl.TextureMinFilter, gl.Linear);
        gl.gl_tex_parameter_i(gl.Texture2d, gl.TextureMagFilter, gl.Linear);
        gl.gl_tex_parameter_i(gl.Texture2d, gl.TextureWrapS, gl.ClampToEdge);
        gl.gl_tex_parameter_i(gl.Texture2d, gl.TextureWrapT, gl.ClampToEdge);
        gl.gl_tex_parameter_i(gl.Texture2d, gl.TextureCompareMode, gl.CompareRefToTexture);
        gl.gl_tex_parameter_i(gl.Texture2d, gl.TextureCompareFunc, gl.Lequal);
        const target = gl.gl_create_framebuffer();
        gl.gl_bind_framebuffer(gl.Framebuffer, target);
        gl.gl_framebuffer_texture_2d(gl.Framebuffer, gl.DepthAttachment, gl.Texture2d, shadow, 0);

        const corners = gl.gl_create_buffer();
        const instances = gl.gl_create_buffer();
        const vao = gl.gl_create_vertex_array();
        gl.gl_bind_vertex_array(vao);
        gl.gl_bind_buffer(gl.ArrayBuffer, corners);
        mesh();
        inline for (0..2) |i| {
            gl.gl_enable_vertex_attrib_array(i);
            gl.gl_vertex_attrib_pointer(i, 3, gl.Float, 0, 24, 12 * i);
        }
        for (2..8) |i| {
            gl.gl_enable_vertex_attrib_array(i);
            gl.gl_vertex_attrib_divisor(i, 1);
        }
        return .{ .sun = sun, .light = light, .main = main, .depth = depth, .shadow = shadow, .target = target, .instances = instances, .vao = vao };
    }

    fn frame(g: *Graphics, n: usize, width: u32, height: u32) void {
        g.input.resize(alloc, 12 + n * 21) catch @trap();
        const input = g.input.items;
        gl.gfx_in(input.ptr, input.len);
        const eye = v(input[0], input[1], input[2]);
        const dir = v(input[3], input[4], input[5]);
        const sky = input[6..9].*;
        const paint = input[9..12].*;
        const things = std.mem.bytesAsSlice(Thing, std.mem.sliceAsBytes(input[12..]));

        const aspect = f(width) / f(height);
        const half = std.math.clamp(0.62 / aspect, 0.42, 0.85);
        g.view = times(perspective(half, aspect, 0.1, 400), look(eye, dir));
        const edges = viewSides(g.view);

        // Solids behind the camera still cast shadows. Glass only needs a visible pass.
        for (&g.groups) |*group| {
            group.clearRetainingCapacity();
            group.ensureTotalCapacity(alloc, n) catch @trap();
        }
        g.panes.clearRetainingCapacity();
        for (things, 0..) |*s, i| {
            const p = v(s[0], s[1], s[2]);
            const reach = v(s[7], s[8], s[9]).length();
            const seen = for (edges) |edge| {
                if (edge.normal.dot(p) + edge.offset < -reach * edge.len) break false;
            } else true;
            if (s[12] == glass) {
                if (!seen) continue;
                const delta = p.sub(eye);
                g.panes.append(alloc, .{ .index = i, .dist = delta.dot(delta) }) catch @trap();
            } else {
                const ball: usize = if (s[11] != 0) 2 else 0;
                g.groups[ball + @as(usize, @intFromBool(seen))].appendAssumeCapacity(i);
            }
        }
        std.mem.sortUnstable(Pane, g.panes.items, {}, Pane.farther);

        const hidden_boxes = g.groups[0].items.len;
        const boxes = g.groups[1].items.len;
        const hidden_balls = g.groups[2].items.len;
        const balls = g.groups[3].items.len;
        const first_ball = hidden_boxes + boxes;
        const first_glass = first_ball + hidden_balls + balls;
        const total = first_glass + g.panes.items.len;
        g.list.resize(alloc, total) catch @trap();
        var out = g.list.items;
        for (g.groups) |group| {
            for (out[0..group.items.len], group.items) |*dst, index| put(dst, &things[index], paint);
            out = out[group.items.len..];
        }
        for (out, g.panes.items) |*dst, pane| put(dst, &things[pane.index], paint);

        gl.gl_bind_vertex_array(g.vao);
        gl.gl_bind_buffer(gl.ArrayBuffer, g.instances);
        g.room = @max(g.room, total * @sizeOf(Instance));
        gl.gl_buffer_alloc(gl.ArrayBuffer, g.room, gl.DynamicDraw);
        if (total > 0) gl.gl_buffer_sub_data(gl.ArrayBuffer, 0, @ptrCast(g.list.items.ptr), total * 22);

        gl.gl_active_texture(gl.Texture0);
        gl.gl_bind_texture(gl.Texture2d, 0);
        gl.gl_bind_framebuffer(gl.Framebuffer, g.target);
        gl.gl_viewport(0, 0, shadow_size, shadow_size);
        gl.gl_enable(gl.DepthTest);
        gl.gl_enable(gl.CullFace);
        gl.gl_enable(gl.PolygonOffsetFill);
        gl.gl_polygon_offset(2, 4);
        gl.gl_clear(gl.DepthBufferBit);
        gl.gl_use_program(g.depth.id);
        gl.gl_uniform_matrix_4fv(g.depth.view, 0, &g.light, 16);
        draw(0, cube, 0, first_ball);
        draw(cube, sphere, first_ball, hidden_balls + balls);

        gl.gl_bind_framebuffer(gl.Framebuffer, 0);
        gl.gl_viewport(0, 0, width, height);
        gl.gl_disable(gl.PolygonOffsetFill);
        gl.gl_clear_color(sky[0], sky[1], sky[2], 1);
        gl.gl_clear(gl.ColorBufferBit | gl.DepthBufferBit);
        gl.gl_use_program(g.main.id);
        gl.gl_bind_texture(gl.Texture2d, g.shadow);
        gl.gl_uniform_1i(g.main.shadow, 0);
        gl.gl_uniform_matrix_4fv(g.main.view, 0, &g.view, 16);
        gl.gl_uniform_matrix_4fv(g.main.light, 0, &g.light, 16);
        gl.gl_uniform_3f(g.main.eye, eye.x, eye.y, eye.z);
        gl.gl_uniform_3f(g.main.sun, g.sun.x, g.sun.y, g.sun.z);
        gl.gl_uniform_3f(g.main.sky, sky[0], sky[1], sky[2]);
        draw(0, cube, hidden_boxes, boxes);
        draw(cube, sphere, first_ball + hidden_balls, balls);

        gl.gl_enable(gl.Blend);
        gl.gl_blend_func(gl.SrcAlpha, gl.OneMinusSrcAlpha);
        gl.gl_depth_mask(0);
        draw(0, cube, first_glass, g.panes.items.len);
        gl.gl_depth_mask(1);
        gl.gl_disable(gl.Blend);
    }

    fn row(g: *const Graphics, i: usize, p: Vec3) f32 {
        const m = &g.view;
        return m[i] * p.x + m[i + 4] * p.y + m[i + 8] * p.z + m[i + 12];
    }
};

fn graphics(h: u64) *Graphics {
    return @ptrFromInt(@as(usize, @intCast(h)));
}

export fn gfx_new() u64 {
    const g = alloc.create(Graphics) catch @trap();
    g.* = Graphics.init();
    return @intFromPtr(g);
}
export fn gfx_frame(h: u64, count: usize, width: u32, height: u32) void {
    graphics(h).frame(count, width, height);
}
export fn gfx_place(h: u64, x: f32, y: f32, z: f32) void {
    const g = graphics(h);
    const p = v(x, y, z);
    const w = g.row(3, p);
    const out = [2]f32{ g.row(0, p) / w * 0.5 + 0.5, 0.5 - g.row(1, p) / w * 0.5 };
    gl.gfx_out(&out, 2);
}
