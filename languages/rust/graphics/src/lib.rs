//! The graphics module written in Rust. The contract is in ../../CONTRACT.md.

mod gl;

use math::{Vec3, cos, sin, v3};
use std::f32::consts::{PI, TAU};

const SHADOW_SIZE: i32 = 2048;
const THING: usize = 14;
const CUBE_CORNERS: i32 = 36;
const RINGS: usize = 12;
const SIDES: usize = 18;
const LOOK_GLASS: i32 = 4;
const LOOK_SHOT: i32 = 7;
const GLASS_ALPHA: f32 = 0.38;

const TINTS: [[f32; 3]; 9] = [
    [1.0, 1.0, 1.0],
    [1.12, 0.92, 0.68],
    [1.15, 0.62, 0.5],
    [1.0, 0.99, 0.95],
    [0.75, 1.0, 1.05],
    [1.0, 1.0, 1.05],
    [1.25, 1.0, 0.35],
    [1.0, 1.0, 1.0],
    [0.8, 0.9, 1.1],
];

const HEAT: [[f32; 3]; 5] = [[0.16, 0.28, 0.62], [0.45, 0.68, 0.82], [0.98, 0.9, 0.6], [0.96, 0.55, 0.25], [0.78, 0.1, 0.12]];

type Mat4 = [f32; 16];

fn times(a: &Mat4, b: &Mat4) -> Mat4 {
    let mut m = [0.0f32; 16];
    for c in 0..4 {
        for r in 0..4 {
            for k in 0..4 {
                m[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
            }
        }
    }
    m
}

fn look(eye: Vec3, dir: Vec3) -> Mat4 {
    let s = dir.cross(v3(0.0, 1.0, 0.0)).unit();
    let u = s.cross(dir);
    [s.x, u.x, -dir.x, 0.0, s.y, u.y, -dir.y, 0.0, s.z, u.z, -dir.z, 0.0, -s.dot(eye), -u.dot(eye), dir.dot(eye), 1.0]
}

fn perspective(half_tan: f32, aspect: f32, near: f32, far: f32) -> Mat4 {
    let f = 1.0 / half_tan;
    [
        f / aspect,
        0.0,
        0.0,
        0.0,
        0.0,
        f,
        0.0,
        0.0,
        0.0,
        0.0,
        (far + near) / (near - far),
        -1.0,
        0.0,
        0.0,
        (2.0 * far * near) / (near - far),
        0.0,
    ]
}

fn ortho(half: f32, near: f32, far: f32) -> Mat4 {
    [1.0 / half, 0.0, 0.0, 0.0, 0.0, 1.0 / half, 0.0, 0.0, 0.0, 0.0, 2.0 / (near - far), 0.0, 0.0, 0.0, (far + near) / (near - far), 1.0]
}

#[derive(Clone, Copy)]
struct Plane {
    a: f32,
    b: f32,
    c: f32,
    d: f32,
    len: f32,
}

fn view_sides(m: &Mat4) -> [Plane; 4] {
    [(1.0, 0), (-1.0, 0), (1.0, 1), (-1.0, 1)].map(|(sign, row)| {
        let a = m[3] + sign * m[row];
        let b = m[7] + sign * m[4 + row];
        let c = m[11] + sign * m[8 + row];
        let d = m[15] + sign * m[12 + row];
        Plane { a, b, c, d, len: ((a * a + b * b) + c * c).sqrt() }
    })
}

fn build_mesh() -> Vec<f32> {
    let mut m = Vec::with_capacity((CUBE_CORNERS as usize + RINGS * SIDES * 6) * 6);
    for axis in 0..3 {
        for s in [-1.0f32, 1.0] {
            for [u, v] in [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] {
                let mut p = [0.0f32; 3];
                let mut n = [0.0f32; 3];
                p[axis] = s;
                n[axis] = s;
                p[(axis + 1) % 3] = u as f32 * s;
                p[(axis + 2) % 3] = v as f32;
                m.extend_from_slice(&p);
                m.extend_from_slice(&n);
            }
        }
    }
    for i in 0..RINGS {
        for j in 0..SIDES {
            for [di, dj] in [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]] {
                let a = (PI * (i + di) as f32) / RINGS as f32;
                let b = (TAU * (j + dj) as f32) / SIDES as f32;
                let sa = sin(a);
                let p = [sa * cos(b), cos(a), sa * sin(b)];
                m.extend_from_slice(&p);
                m.extend_from_slice(&p);
            }
        }
    }
    m
}

struct MainProgram {
    id: i32,
    u_view: i32,
    u_light: i32,
    u_shadow: i32,
    u_sun: i32,
    u_eye: i32,
    u_sky: i32,
}

struct Graphics {
    sun: Vec3,
    light: Mat4,
    main: MainProgram,
    depth: i32,
    depth_view: i32,
    shadow: i32,
    target: i32,
    instances: i32,
    vao: i32,
    sphere_corners: i32,
    room: usize,
    view: Mat4,
    input: Vec<f32>,
    list: Vec<f32>,
    groups: [Vec<usize>; 4],
    glass: Vec<(usize, f32)>,
}

impl Graphics {
    fn new() -> Graphics {
        let sun = v3(0.45, 0.75, 0.5).unit();
        let light = times(&ortho(34.0, 1.0, 140.0), &look(v3(-2.0 + sun.x * 70.0, 2.0 + sun.y * 70.0, 4.0 + sun.z * 70.0), -sun));

        let main_id = gl::program(0, 1);
        let main = MainProgram {
            id: main_id,
            u_view: gl::uniform(main_id, b"uView"),
            u_light: gl::uniform(main_id, b"uLight"),
            u_shadow: gl::uniform(main_id, b"uShadow"),
            u_sun: gl::uniform(main_id, b"uSun"),
            u_eye: gl::uniform(main_id, b"uEye"),
            u_sky: gl::uniform(main_id, b"uSky"),
        };
        let depth = gl::program(0, 2);
        let depth_view = gl::uniform(depth, b"uView");

        let shadow = gl::create_texture();
        gl::bind_texture(gl::TEXTURE_2D, shadow);
        gl::tex_storage_2d(gl::TEXTURE_2D, 1, gl::DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
        for (k, v) in [
            (gl::TEXTURE_MIN_FILTER, gl::LINEAR),
            (gl::TEXTURE_MAG_FILTER, gl::LINEAR),
            (gl::TEXTURE_WRAP_S, gl::CLAMP_TO_EDGE),
            (gl::TEXTURE_WRAP_T, gl::CLAMP_TO_EDGE),
            (gl::TEXTURE_COMPARE_MODE, gl::COMPARE_REF_TO_TEXTURE),
            (gl::TEXTURE_COMPARE_FUNC, gl::LEQUAL),
        ] {
            gl::tex_parameter_i(gl::TEXTURE_2D, k, v);
        }
        let target = gl::create_framebuffer();
        gl::bind_framebuffer(gl::FRAMEBUFFER, target);
        gl::framebuffer_texture_2d(gl::FRAMEBUFFER, gl::DEPTH_ATTACHMENT, gl::TEXTURE_2D, shadow, 0);

        let corners = gl::create_buffer();
        let instances = gl::create_buffer();
        let vao = gl::create_vertex_array();
        let shape = build_mesh();
        let sphere_corners = (shape.len() / 6) as i32 - CUBE_CORNERS;

        gl::bind_vertex_array(vao);
        gl::bind_buffer(gl::ARRAY_BUFFER, corners);
        gl::buffer_data(gl::ARRAY_BUFFER, &shape, gl::STATIC_DRAW);
        for (slot, offset) in [(0, 0), (1, 12)] {
            gl::enable_vertex_attrib_array(slot);
            gl::vertex_attrib_pointer(slot, 3, gl::FLOAT, false, 24, offset);
        }
        for slot in 2..=5 {
            gl::enable_vertex_attrib_array(slot);
            gl::vertex_attrib_divisor(slot, 1);
        }

        Graphics {
            sun,
            light,
            main,
            depth,
            depth_view,
            shadow,
            target,
            instances,
            vao,
            sphere_corners,
            room: 0,
            view: [0.0; 16],
            input: Vec::new(),
            list: Vec::new(),
            groups: Default::default(),
            glass: Vec::new(),
        }
    }

    fn draw_batch(&self, first: i32, count: i32, from: i32, n: i32) {
        if n == 0 {
            return;
        }
        let stride = (THING * 4) as i32;
        let start = from * stride;
        gl::vertex_attrib_pointer(2, 3, gl::FLOAT, false, stride, start);
        gl::vertex_attrib_pointer(3, 4, gl::FLOAT, false, stride, start + 12);
        gl::vertex_attrib_pointer(4, 3, gl::FLOAT, false, stride, start + 28);
        gl::vertex_attrib_pointer(5, 4, gl::FLOAT, false, stride, start + 40);
        gl::draw_arrays_instanced(gl::TRIANGLES, first, count, n);
    }

    fn put(&mut self, to: usize, from: usize, paint: [f32; 3]) {
        self.list[to..to + 10].copy_from_slice(&self.input[from..from + 10]);
        let shade = self.input[from + 10];
        let kind = self.input[from + 12] as i32;
        let stress = self.input[from + 13];
        let colour = if stress >= 0.0 {
            let t = stress.min(1.0).sqrt() * 4.0;
            let k = (t as usize).min(3);
            let f = t - k as f32;
            [0, 1, 2].map(|c| HEAT[k][c] + (HEAT[k + 1][c] - HEAT[k][c]) * f)
        } else if kind == LOOK_SHOT {
            paint.map(|v| shade * 0.15 + v * 0.85)
        } else {
            let tint = TINTS[if (0..9).contains(&kind) { kind as usize } else { 0 }];
            tint.map(|v| v * shade)
        };
        self.list[to + 10..to + 13].copy_from_slice(&colour);
        self.list[to + 13] = if kind == LOOK_GLASS { GLASS_ALPHA } else { 1.0 };
    }

    fn frame(&mut self, count: usize, width: i32, height: i32) {
        self.input.resize(12 + count * THING, 0.0);
        gl::read_in(&mut self.input);

        let eye = v3(self.input[0], self.input[1], self.input[2]);
        let dir = v3(self.input[3], self.input[4], self.input[5]);
        let sky = [self.input[6], self.input[7], self.input[8]];
        let paint = [self.input[9], self.input[10], self.input[11]];

        let aspect = width as f32 / height as f32;
        let half_tan = (0.62 / aspect).clamp(0.42, 0.85);
        self.view = times(&perspective(half_tan, aspect, 0.1, 400.0), &look(eye, dir));
        let edges = view_sides(&self.view);

        for g in &mut self.groups {
            g.clear();
        }
        self.glass.clear();

        for i in 0..count {
            let k = 12 + i * THING;
            let (x, y, z) = (self.input[k], self.input[k + 1], self.input[k + 2]);
            let (hx, hy, hz) = (self.input[k + 7], self.input[k + 8], self.input[k + 9]);
            let reach = ((hx * hx + hy * hy) + hz * hz).sqrt();
            let seen = edges.iter().all(|p| ((p.a * x + p.b * y) + p.c * z) + p.d >= -reach * p.len);
            let kind = self.input[k + 12] as i32;
            if kind == LOOK_GLASS {
                if !seen {
                    continue;
                }
                let (dx, dy, dz) = (x - eye.x, y - eye.y, z - eye.z);
                self.glass.push((i, (dx * dx + dy * dy) + dz * dz));
            } else {
                let ball = if self.input[k + 11] != 0.0 { 2 } else { 0 };
                self.groups[ball + usize::from(seen)].push(i);
            }
        }
        self.glass.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

        let total: usize = self.groups.iter().map(Vec::len).sum::<usize>() + self.glass.len();
        if self.list.len() < total * THING {
            self.list.resize(total * THING * 2, 0.0);
        }
        let mut to = 0;
        for group in 0..4 {
            let len = self.groups[group].len();
            for j in 0..len {
                let i = self.groups[group][j];
                self.put(to * THING, 12 + i * THING, paint);
                to += 1;
            }
        }
        for j in 0..self.glass.len() {
            let i = self.glass[j].0;
            self.put(to * THING, 12 + i * THING, paint);
            to += 1;
        }

        let (hidden_boxes, boxes, hidden_balls, balls, glass) = (
            self.groups[0].len() as i32,
            self.groups[1].len() as i32,
            self.groups[2].len() as i32,
            self.groups[3].len() as i32,
            self.glass.len() as i32,
        );
        let first_ball = hidden_boxes + boxes;
        let first_glass = first_ball + hidden_balls + balls;

        gl::bind_vertex_array(self.vao);
        gl::bind_buffer(gl::ARRAY_BUFFER, self.instances);
        self.room = self.room.max(total * THING * 4);
        gl::buffer_alloc(gl::ARRAY_BUFFER, self.room, gl::DYNAMIC_DRAW);
        if total > 0 {
            gl::buffer_sub_data(gl::ARRAY_BUFFER, 0, &self.list[..total * THING]);
        }

        gl::active_texture(gl::TEXTURE0);
        gl::bind_texture(gl::TEXTURE_2D, 0);
        gl::bind_framebuffer(gl::FRAMEBUFFER, self.target);
        gl::viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
        gl::enable(gl::DEPTH_TEST);
        gl::enable(gl::CULL_FACE);
        gl::enable(gl::POLYGON_OFFSET_FILL);
        gl::polygon_offset(2.0, 4.0);
        gl::clear(gl::DEPTH_BUFFER_BIT);
        gl::use_program(self.depth);
        gl::uniform_matrix_4fv(self.depth_view, false, &self.light);
        self.draw_batch(0, CUBE_CORNERS, 0, first_ball);
        self.draw_batch(CUBE_CORNERS, self.sphere_corners, first_ball, hidden_balls + balls);

        gl::bind_framebuffer(gl::FRAMEBUFFER, 0);
        gl::viewport(0, 0, width, height);
        gl::disable(gl::POLYGON_OFFSET_FILL);
        gl::clear_color(sky[0], sky[1], sky[2], 1.0);
        gl::clear(gl::COLOR_BUFFER_BIT | gl::DEPTH_BUFFER_BIT);
        gl::use_program(self.main.id);
        gl::bind_texture(gl::TEXTURE_2D, self.shadow);
        gl::uniform_1i(self.main.u_shadow, 0);
        gl::uniform_matrix_4fv(self.main.u_view, false, &self.view);
        gl::uniform_matrix_4fv(self.main.u_light, false, &self.light);
        gl::uniform_3f(self.main.u_eye, eye.x, eye.y, eye.z);
        gl::uniform_3f(self.main.u_sun, self.sun.x, self.sun.y, self.sun.z);
        gl::uniform_3f(self.main.u_sky, sky[0], sky[1], sky[2]);
        self.draw_batch(0, CUBE_CORNERS, hidden_boxes, boxes);
        self.draw_batch(CUBE_CORNERS, self.sphere_corners, first_ball + hidden_balls, balls);

        gl::enable(gl::BLEND);
        gl::blend_func(gl::SRC_ALPHA, gl::ONE_MINUS_SRC_ALPHA);
        gl::depth_mask(false);
        self.draw_batch(0, CUBE_CORNERS, first_glass, glass);
        gl::depth_mask(true);
        gl::disable(gl::BLEND);
    }

    fn place(&self, x: f32, y: f32, z: f32) {
        let row = |i: usize| ((self.view[i] * x + self.view[i + 4] * y) + self.view[i + 8] * z) + self.view[i + 12];
        let w = row(3);
        gl::write_out(&[(row(0) / w) * 0.5 + 0.5, 0.5 - (row(1) / w) * 0.5]);
    }
}

unsafe fn at<'a>(h: u64) -> &'a mut Graphics {
    unsafe { &mut *(h as *mut Graphics) }
}

#[unsafe(no_mangle)]
pub extern "C" fn gfx_new() -> u64 {
    Box::into_raw(Box::new(Graphics::new())) as u64
}

#[unsafe(no_mangle)]
pub extern "C" fn gfx_frame(h: u64, count: i32, width: i32, height: i32) {
    unsafe { at(h).frame(count.max(0) as usize, width, height) }
}

#[unsafe(no_mangle)]
pub extern "C" fn gfx_place(h: u64, x: f32, y: f32, z: f32) {
    unsafe { at(h).place(x, y, z) }
}
