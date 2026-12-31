//! Safe wrappers over the WebGL 2 and host imports.

pub const TEXTURE_2D: i32 = 0x0DE1;
pub const DEPTH_COMPONENT24: i32 = 0x81A6;
pub const TEXTURE_MIN_FILTER: i32 = 0x2801;
pub const TEXTURE_MAG_FILTER: i32 = 0x2800;
pub const TEXTURE_WRAP_S: i32 = 0x2802;
pub const TEXTURE_WRAP_T: i32 = 0x2803;
pub const LINEAR: i32 = 0x2601;
pub const CLAMP_TO_EDGE: i32 = 0x812F;
pub const TEXTURE_COMPARE_MODE: i32 = 0x884C;
pub const TEXTURE_COMPARE_FUNC: i32 = 0x884D;
pub const COMPARE_REF_TO_TEXTURE: i32 = 0x884E;
pub const LEQUAL: i32 = 0x0203;
pub const FRAMEBUFFER: i32 = 0x8D40;
pub const DEPTH_ATTACHMENT: i32 = 0x8D00;
pub const ARRAY_BUFFER: i32 = 0x8892;
pub const STATIC_DRAW: i32 = 0x88E4;
pub const DYNAMIC_DRAW: i32 = 0x88E8;
pub const FLOAT: i32 = 0x1406;
pub const TRIANGLES: i32 = 0x0004;
pub const TEXTURE0: i32 = 0x84C0;
pub const DEPTH_TEST: i32 = 0x0B71;
pub const CULL_FACE: i32 = 0x0B44;
pub const POLYGON_OFFSET_FILL: i32 = 0x8037;
pub const DEPTH_BUFFER_BIT: i32 = 0x0100;
pub const COLOR_BUFFER_BIT: i32 = 0x4000;
pub const BLEND: i32 = 0x0BE2;
pub const SRC_ALPHA: i32 = 0x0302;
pub const ONE_MINUS_SRC_ALPHA: i32 = 0x0303;

unsafe extern "C" {
    fn gfx_in(data: *mut f32, floats: usize);
    fn gfx_out(data: *const f32, floats: usize);
    safe fn gl_program(vs: i32, fs: i32) -> i32;
    fn gl_uniform(prog: i32, name: *const u8, len: usize) -> i32;
    safe fn gl_create_texture() -> i32;
    safe fn gl_create_framebuffer() -> i32;
    safe fn gl_create_buffer() -> i32;
    safe fn gl_create_vertex_array() -> i32;
    safe fn gl_bind_texture(target: i32, tex: i32);
    safe fn gl_tex_storage_2d(target: i32, levels: i32, format: i32, width: i32, height: i32);
    safe fn gl_tex_parameter_i(target: i32, pname: i32, param: i32);
    safe fn gl_bind_framebuffer(target: i32, fb: i32);
    safe fn gl_framebuffer_texture_2d(target: i32, attachment: i32, textarget: i32, tex: i32, level: i32);
    safe fn gl_bind_vertex_array(vao: i32);
    safe fn gl_bind_buffer(target: i32, buf: i32);
    safe fn gl_buffer_alloc(target: i32, size: usize, usage: i32);
    fn gl_buffer_data(target: i32, data: *const f32, floats: usize, usage: i32);
    fn gl_buffer_sub_data(target: i32, offset: usize, data: *const f32, floats: usize);
    safe fn gl_enable_vertex_attrib_array(index: i32);
    safe fn gl_vertex_attrib_pointer(index: i32, size: i32, kind: i32, normalized: i32, stride: i32, offset: i32);
    safe fn gl_vertex_attrib_divisor(index: i32, divisor: i32);
    safe fn gl_active_texture(texture: i32);
    safe fn gl_viewport(x: i32, y: i32, width: i32, height: i32);
    safe fn gl_enable(cap: i32);
    safe fn gl_disable(cap: i32);
    safe fn gl_polygon_offset(factor: f32, units: f32);
    safe fn gl_clear_color(r: f32, g: f32, b: f32, a: f32);
    safe fn gl_clear(mask: i32);
    safe fn gl_use_program(prog: i32);
    safe fn gl_uniform_1i(loc: i32, value: i32);
    safe fn gl_uniform_3f(loc: i32, x: f32, y: f32, z: f32);
    fn gl_uniform_matrix_4fv(loc: i32, transpose: i32, data: *const f32, floats: usize);
    safe fn gl_blend_func(sfactor: i32, dfactor: i32);
    safe fn gl_depth_mask(flag: i32);
    safe fn gl_draw_arrays_instanced(mode: i32, first: i32, count: i32, instance_count: i32);
}

pub fn read_in(buf: &mut [f32]) {
    unsafe { gfx_in(buf.as_mut_ptr(), buf.len()) }
}

pub fn write_out(buf: &[f32]) {
    unsafe { gfx_out(buf.as_ptr(), buf.len()) }
}

pub fn program(vs: i32, fs: i32) -> i32 {
    gl_program(vs, fs)
}

pub fn uniform(prog: i32, name: &[u8]) -> i32 {
    unsafe { gl_uniform(prog, name.as_ptr(), name.len()) }
}

pub fn create_texture() -> i32 {
    gl_create_texture()
}

pub fn create_framebuffer() -> i32 {
    gl_create_framebuffer()
}

pub fn create_buffer() -> i32 {
    gl_create_buffer()
}

pub fn create_vertex_array() -> i32 {
    gl_create_vertex_array()
}

pub fn bind_texture(target: i32, tex: i32) {
    gl_bind_texture(target, tex)
}

pub fn tex_storage_2d(target: i32, levels: i32, format: i32, width: i32, height: i32) {
    gl_tex_storage_2d(target, levels, format, width, height)
}

pub fn tex_parameter_i(target: i32, pname: i32, param: i32) {
    gl_tex_parameter_i(target, pname, param)
}

pub fn bind_framebuffer(target: i32, fb: i32) {
    gl_bind_framebuffer(target, fb)
}

pub fn framebuffer_texture_2d(target: i32, attachment: i32, textarget: i32, tex: i32, level: i32) {
    gl_framebuffer_texture_2d(target, attachment, textarget, tex, level)
}

pub fn bind_vertex_array(vao: i32) {
    gl_bind_vertex_array(vao)
}

pub fn bind_buffer(target: i32, buf: i32) {
    gl_bind_buffer(target, buf)
}

pub fn buffer_alloc(target: i32, size: usize, usage: i32) {
    gl_buffer_alloc(target, size, usage)
}

pub fn buffer_data(target: i32, data: &[f32], usage: i32) {
    unsafe { gl_buffer_data(target, data.as_ptr(), data.len(), usage) }
}

pub fn buffer_sub_data(target: i32, offset: usize, data: &[f32]) {
    unsafe { gl_buffer_sub_data(target, offset, data.as_ptr(), data.len()) }
}

pub fn enable_vertex_attrib_array(index: i32) {
    gl_enable_vertex_attrib_array(index)
}

pub fn vertex_attrib_pointer(index: i32, size: i32, kind: i32, normalized: bool, stride: i32, offset: i32) {
    gl_vertex_attrib_pointer(index, size, kind, i32::from(normalized), stride, offset)
}

pub fn vertex_attrib_divisor(index: i32, divisor: i32) {
    gl_vertex_attrib_divisor(index, divisor)
}

pub fn active_texture(texture: i32) {
    gl_active_texture(texture)
}

pub fn viewport(x: i32, y: i32, width: i32, height: i32) {
    gl_viewport(x, y, width, height)
}

pub fn enable(cap: i32) {
    gl_enable(cap)
}

pub fn disable(cap: i32) {
    gl_disable(cap)
}

pub fn polygon_offset(factor: f32, units: f32) {
    gl_polygon_offset(factor, units)
}

pub fn clear_color(r: f32, g: f32, b: f32, a: f32) {
    gl_clear_color(r, g, b, a)
}

pub fn clear(mask: i32) {
    gl_clear(mask)
}

pub fn use_program(prog: i32) {
    gl_use_program(prog)
}

pub fn uniform_1i(loc: i32, value: i32) {
    gl_uniform_1i(loc, value)
}

pub fn uniform_3f(loc: i32, x: f32, y: f32, z: f32) {
    gl_uniform_3f(loc, x, y, z)
}

pub fn uniform_matrix_4fv(loc: i32, transpose: bool, data: &[f32; 16]) {
    unsafe { gl_uniform_matrix_4fv(loc, i32::from(transpose), data.as_ptr(), data.len()) }
}

pub fn blend_func(sfactor: i32, dfactor: i32) {
    gl_blend_func(sfactor, dfactor)
}

pub fn depth_mask(flag: bool) {
    gl_depth_mask(i32::from(flag))
}

pub fn draw_arrays_instanced(mode: i32, first: i32, count: i32, instance_count: i32) {
    gl_draw_arrays_instanced(mode, first, count, instance_count)
}
