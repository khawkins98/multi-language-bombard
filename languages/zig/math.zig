pub const Vec3 = extern struct {
    x: f32 = 0,
    y: f32 = 0,
    z: f32 = 0,

    pub fn init(x: f32, y: f32, z: f32) Vec3 {
        return .{ .x = x, .y = y, .z = z };
    }
    pub fn add(a: Vec3, b: Vec3) Vec3 {
        return init(a.x + b.x, a.y + b.y, a.z + b.z);
    }
    pub fn sub(a: Vec3, b: Vec3) Vec3 {
        return init(a.x - b.x, a.y - b.y, a.z - b.z);
    }
    pub fn neg(a: Vec3) Vec3 {
        return init(-a.x, -a.y, -a.z);
    }
    pub fn mul(a: Vec3, k: f32) Vec3 {
        return init(a.x * k, a.y * k, a.z * k);
    }
    pub fn dot(a: Vec3, b: Vec3) f32 {
        return a.x * b.x + a.y * b.y + a.z * b.z;
    }
    pub fn cross(a: Vec3, b: Vec3) Vec3 {
        return init(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
    }
    pub fn length(a: Vec3) f32 {
        return @sqrt(a.dot(a));
    }
    pub fn unit(a: Vec3) Vec3 {
        return a.mul(1 / a.length());
    }
    pub fn abs(a: Vec3) Vec3 {
        return init(@abs(a.x), @abs(a.y), @abs(a.z));
    }
    pub fn comp(a: Vec3, i: usize) f32 {
        return switch (i) {
            0 => a.x,
            1 => a.y,
            2 => a.z,
            else => unreachable,
        };
    }
};

pub const Quat = extern struct {
    x: f32 = 0,
    y: f32 = 0,
    z: f32 = 0,
    w: f32 = 1,

    pub fn init(x: f32, y: f32, z: f32, w: f32) Quat {
        return .{ .x = x, .y = y, .z = z, .w = w };
    }
    pub fn mul(a: Quat, b: Quat) Quat {
        return init(
            a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
            a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
            a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
            a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
        );
    }
    pub fn reversed(q: Quat) Quat {
        return init(-q.x, -q.y, -q.z, q.w);
    }
    pub fn unit(q: Quat) Quat {
        const k = 1 / @sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
        return init(q.x * k, q.y * k, q.z * k, q.w * k);
    }
};

// Evaluate in the order specified by CONTRACT.md, including the range reduction.
fn wave(x: f32, quarters: i32) f32 {
    const k = @floor(x * 0.63661977 + 0.5);
    const r = (x - k * 1.5707964) + k * 4.371139e-8;
    const s = r * r;
    const q = (@as(i32, @intFromFloat(k)) + quarters) & 3;
    const v = if (q & 1 != 0) 1 + s * (-0.5 + s * (0.041666638 + s * (-0.0013888378))) else r + r * s * (-0.16666667 + s * (0.008333331 + s * (-0.00019840874)));
    return if (q & 2 != 0) -v else v;
}
pub fn sine(x: f32) f32 {
    return wave(x, 0);
}
pub fn cosine(x: f32) f32 {
    return wave(x, 1);
}
pub fn arctangent(y: f32, x: f32) f32 {
    const ax = @abs(x);
    const ay = @abs(y);
    if (@max(ax, ay) == 0) return 0;
    const a = @min(ax, ay) / @max(ax, ay);
    const s = a * a;
    var r = a * (0.999866 + s * (-0.3302995 + s * (0.180141 + s * (-0.085133 + s * 0.0208351))));
    if (ay > ax) r = 1.5707964 - r;
    if (x < 0) r = @as(f32, @import("std").math.pi) - r;
    return if (y < 0) -r else r;
}
