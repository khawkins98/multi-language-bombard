// Where two shapes meet.
#include "world.hpp"
#include <limits>

namespace {

// A face must be this much worse than an edge, or than the other part's face, before it loses. It keeps piles steady.
constexpr float kFacesFirst = 0.004f;
constexpr float kFar = std::numeric_limits<float>::max();

using Three = std::array<float, 3>;
constexpr Three list(Vec3 v) { return {v.x, v.y, v.z}; }
constexpr Vec3 vector(const Three& v) { return {v[0], v[1], v[2]}; }

// A corner of the shape two faces share: two coordinates across the first face, and the gap to it.
struct Corner {
    float u, v, gap;
};
struct Outline {
    std::size_t count = 0;
    Corner corners[8];

    void add(Corner c) { corners[count++] = c; }
};

// Cuts away what lies past `limit` along u or v, on the side of `sign`.
Outline cut(const Outline& in, float Corner::* along, float sign, float limit) {
    Outline out;
    for (std::size_t i = 0; i < in.count; i++) {
        const Corner& p = in.corners[i];
        const Corner& q = in.corners[i + 1 < in.count ? i + 1 : 0];
        const float dp = sign * (p.*along) - limit, dq = sign * (q.*along) - limit;
        if (dp <= 0) out.add(p);
        if ((dp <= 0) != (dq <= 0)) {
            const float t = dp / (dp - dq);
            out.add({p.u + (q.u - p.u) * t, p.v + (q.v - p.v) * t, p.gap + (q.gap - p.gap) * t});
        }
    }
    return out;
}

// Keeps up to four corners that span the widest area, favouring deep overlap and keeping the choice steady.
Outline four_of(const Outline& in, float margin) {
    Outline near;
    for (std::size_t i = 0; i < in.count; i++) if (in.corners[i].gap <= margin) near.add(in.corners[i]);
    if (near.count <= 4) return near;
    constexpr float kBias = 0.95f;
    const float tol = kMargin * kMargin;
    Outline out;
    auto take = [&](std::size_t idx) {
        out.add(near.corners[idx]);
        near.corners[idx] = near.corners[--near.count];
    };
    std::size_t best_i = near.count;
    float best = -kFar;
    for (std::size_t i = 0; i < near.count; i++) {
        const float score = -near.corners[i].gap - 0.45359612f * near.corners[i].u + 0.89120736f * near.corners[i].v;
        if (best_i == near.count || score > best + 0.05f * std::fabs(best)) best = score, best_i = i;
    }
    take(best_i);
    const Corner a = out.corners[0];
    best = 0;
    best_i = near.count;
    for (std::size_t i = 0; i < near.count; i++) {
        const float du = near.corners[i].u - a.u, dv = near.corners[i].v - a.v, deep = most(0.0f, -near.corners[i].gap);
        const float score = du * du + dv * dv + 4.0f * deep * deep;
        if (kBias * score > best) best = score, best_i = i;
    }
    if (best < tol || best_i == near.count) return out;
    take(best_i);
    const Corner b = out.corners[1];
    best = tol;
    best_i = near.count;
    float best_area = 0;
    const float bau = b.u - a.u, bav = b.v - a.v;
    for (std::size_t i = 0; i < near.count; i++) {
        const float area = bau * (near.corners[i].v - a.v) - bav * (near.corners[i].u - a.u);
        if (kBias * std::fabs(area) >= best) best = std::fabs(area), best_i = i, best_area = area;
    }
    if (best_i == near.count) return out;
    take(best_i);
    const Corner c = out.corners[2];
    best = tol;
    best_i = near.count;
    const float sign = best_area < 0 ? -1.0f : 1.0f;
    for (std::size_t i = 0; i < near.count; i++) {
        const Corner& p = near.corners[i];
        const float u1 = sign * ((p.u - a.u) * bav - (p.v - a.v) * bau);
        const float u2 = sign * ((p.u - b.u) * (c.v - b.v) - (p.v - b.v) * (c.u - b.u));
        const float u3 = sign * ((p.u - c.u) * (a.v - c.v) - (p.v - c.v) * (a.u - c.u));
        const float score = most(u1, most(u2, u3));
        if (kBias * score > best) best = score, best_i = i;
    }
    if (best_i < near.count) take(best_i);
    return out;
}

// Lays the face of `other` that looks at face `k` of `box` onto that face. `to_other` and `turn` place the other part in
// the first one's frame; turn[i][j] is how much the other's axis j points along axis i.
Outline shared_face(const Three& box, const Three& other, const Three& to_other, const std::array<Three, 3>& turn, std::size_t k, float sign) {
    std::size_t j = 0;
    for (std::size_t i = 1; i < 3; i++) if (std::fabs(turn[k][i]) > std::fabs(turn[k][j])) j = i;
    const std::size_t u = (k + 1) % 3, v = (k + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3;
    const float side = sign * turn[k][j] > 0 ? -other[j] : other[j];
    Outline face;
    for (const auto& [s1, s2] : {std::array{-1.0f, -1.0f}, {1.0f, -1.0f}, {1.0f, 1.0f}, {-1.0f, 1.0f}}) {
        const auto along = [&](std::size_t i) { return to_other[i] + turn[i][j] * side + turn[i][j1] * (s1 * other[j1]) + turn[i][j2] * (s2 * other[j2]); };
        face.add({along(u), along(v), sign * along(k) - box[k]});
    }
    for (const float s : {-1.0f, 1.0f}) {
        face = cut(face, &Corner::u, s, box[u]);
        face = cut(face, &Corner::v, s, box[v]);
    }
    return four_of(face, kMargin);
}

bool boxes(const Body& a, const Body& b, int hint, Manifold& out) {
    const Vec3 apart = b.at - a.at;
    const Three to_b = list(to_local(a.axes, apart)), to_a = list(-to_local(b.axes, apart)), ha = list(a.half), hb = list(b.half);
    std::array<Three, 3> turn{}, size{};  // How b's axes lie along a's, and the same without signs.
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) {
        const auto r = static_cast<std::size_t>(i), c = static_cast<std::size_t>(j);
        turn[r][c] = dot(a.axes[i], b.axes[j]);
        size[r][c] = std::fabs(turn[r][c]);
    }

    // The widest gap between them along any face of either, or along any pair of edges. If one is wide enough, they are apart.
    float widest = -kFar, best_face = -kFar;
    std::size_t face = 0;
    for (std::size_t i = 0; i < 3; i++) {
        const float gap = std::fabs(to_b[i]) - (ha[i] + hb[0] * size[i][0] + hb[1] * size[i][1] + hb[2] * size[i][2]);
        if (gap > kMargin) return false;
        const float score = gap + (static_cast<int>(i) == hint ? 0.005f : 0.0f);
        if (score > best_face) best_face = score, widest = gap, face = i;
    }
    for (std::size_t j = 0; j < 3; j++) {
        const float gap = std::fabs(to_a[j]) - (hb[j] + ha[0] * size[0][j] + ha[1] * size[1][j] + ha[2] * size[2][j]);
        if (gap > kMargin) return false;
        const float score = gap + (static_cast<int>(3 + j) == hint ? 0.005f : -kFacesFirst);
        if (score > best_face) best_face = score, widest = gap, face = 3 + j;
    }
    float edge = -kFar;
    std::size_t edge_a = 0, edge_b = 0;
    for (std::size_t i = 0; i < 3; i++) for (std::size_t j = 0; j < 3; j++) {
        const float l2 = 1.0f - turn[i][j] * turn[i][j];
        if (l2 < 0.003f) continue;  // Nearly parallel, so a face tells as much.
        const std::size_t i1 = (i + 1) % 3, i2 = (i + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3;
        const float middle = std::fabs(to_b[i2] * turn[i1][j] - to_b[i1] * turn[i2][j]);
        const float span = ha[i1] * size[i2][j] + ha[i2] * size[i1][j] + hb[j1] * size[i][j2] + hb[j2] * size[i][j1];
        const float inv = 1.0f / std::sqrt(l2), gap = (middle - span) * inv;
        if (gap > kMargin) return false;
        // Skip edge cross products that lie along a face of either box; the face handles those with up to four points.
        const float limit = 0.1f / inv;
        if (size[i1][j] <= limit || size[i2][j] <= limit || size[i][j1] <= limit || size[i][j2] <= limit) continue;
        if (gap > edge) edge = gap, edge_a = i, edge_b = j;
    }

    if (edge > best_face + kFacesFirst) {
        const Vec3 ea = a.axes[static_cast<int>(edge_a)], eb = b.axes[static_cast<int>(edge_b)];
        Vec3 n = unit(cross(ea, eb));
        if (dot(n, apart) < 0) n = -n;
        // The middle of the edge of each that reaches farthest towards the other.
        const Vec3 na = to_local(a.axes, n), nb = to_local(b.axes, n);
        const Vec3 pa = a.axes * Vec3{edge_a == 0 ? 0 : std::copysign(ha[0], na.x), edge_a == 1 ? 0 : std::copysign(ha[1], na.y), edge_a == 2 ? 0 : std::copysign(ha[2], na.z)};
        const Vec3 pb = apart - b.axes * Vec3{edge_b == 0 ? 0 : std::copysign(hb[0], nb.x), edge_b == 1 ? 0 : std::copysign(hb[1], nb.y), edge_b == 2 ? 0 : std::copysign(hb[2], nb.z)};
        // Then the closest place on each.
        const Vec3 between = pb - pa;
        const float cosine = turn[edge_a][edge_b], along_a = dot(between, ea), along_b = dot(between, eb), k = 1.0f / (1.0f - cosine * cosine);
        const Vec3 qa = pa + ea * ((along_a - cosine * along_b) * k), qb = pb + eb * ((cosine * along_a - along_b) * k);
        const Vec3 middle = (qa + qb) * 0.5f;
        out.normal = n;
        out.count = 1;
        out.axis = -1;
        out.points[0] = {middle, middle - apart, edge};
        return true;
    }

    const bool on_a = face < 3;
    const std::size_t k = face % 3;
    const Body& box = on_a ? a : b;
    const float sign = (on_a ? to_b[k] : to_a[k]) < 0 ? -1.0f : 1.0f;
    std::array<Three, 3> back{};
    if (!on_a) for (std::size_t i = 0; i < 3; i++) for (std::size_t j = 0; j < 3; j++) back[i][j] = turn[j][i];
    const Outline shared = on_a ? shared_face(ha, hb, to_b, turn, k, sign) : shared_face(hb, ha, to_a, back, k, sign);
    if (shared.count == 0) return false;
    out.normal = box.axes[static_cast<int>(k)] * (on_a ? sign : -sign);
    out.axis = static_cast<int>(face);
    out.count = 0;
    for (std::size_t i = 0; i < shared.count; i++) {
        const Corner& c = shared.corners[i];
        Three place{};
        place[(k + 1) % 3] = c.u;
        place[(k + 2) % 3] = c.v;
        place[k] = sign * ((on_a ? ha[k] : hb[k]) + c.gap * 0.5f);
        const Vec3 p = box.axes * vector(place);
        out.points[out.count++] = on_a ? Point{p, p - apart, c.gap} : Point{p + apart, p, c.gap};
    }
    return true;
}

// `approach` is how far the ball moves towards the box in the coming step.
bool ball_and_box(const Body& ball, const Body& box, Vec3 approach, bool ball_first, Manifold& out) {
    const Vec3 middle = to_local(box.axes, ball.at - box.at);
    const float radius = ball.half.x;
    const Vec3 closest = {least(most(middle.x, -box.half.x), box.half.x), least(most(middle.y, -box.half.y), box.half.y), least(most(middle.z, -box.half.z), box.half.z)};
    const Vec3 off = middle - closest;
    const float distance = length(off);
    Vec3 n, on_box;
    float gap = 0;
    if (distance > 1e-6f) {
        gap = distance - radius;
        n = off * (1.0f / distance);
        on_box = closest;
        if (gap > kMargin) {
            // Not there yet. A fast ball could be past a thin board by the next step, so look along its path.
            const Vec3 path = to_local(box.axes, approach);
            const Three from = list(middle), move = list(path), half = list(box.half);
            float enter = 0, leave = 1;
            std::size_t axis = 3;
            for (std::size_t i = 0; i < 3; i++) {
                const float reach = half[i] + radius;
                if (std::fabs(move[i]) < 1e-9f) {
                    if (std::fabs(from[i]) > reach) return false;
                    continue;
                }
                const float side = move[i] < 0 ? 1.0f : -1.0f;
                const float t0 = (side * reach - from[i]) / move[i], t1 = (-side * reach - from[i]) / move[i];
                if (t0 > enter) enter = t0, axis = i;
                leave = least(leave, t1);
            }
            if (axis == 3 || enter > leave) return false;
            const float side = move[axis] < 0 ? 1.0f : -1.0f;
            Three normal{}, place = list(middle + path * enter);
            normal[axis] = side;
            place[axis] = side * half[axis];
            n = vector(normal);
            on_box = vector(place);
            gap = side * from[axis] - half[axis] - radius;
        }
    } else {
        // The ball's middle is inside. Push it out the shortest way.
        const Vec3 deep = box.half - absolute(middle);
        const float side_x = middle.x < 0 ? -1.0f : 1.0f, side_y = middle.y < 0 ? -1.0f : 1.0f, side_z = middle.z < 0 ? -1.0f : 1.0f;
        if (deep.x <= deep.y && deep.x <= deep.z) n = {side_x, 0, 0}, gap = -deep.x - radius;
        else if (deep.y <= deep.z) n = {0, side_y, 0}, gap = -deep.y - radius;
        else n = {0, 0, side_z}, gap = -deep.z - radius;
        on_box = middle;
    }
    const Vec3 normal = box.axes * n, from_box = box.axes * on_box, from_ball = normal * -radius;
    out.count = 1;
    out.normal = ball_first ? -normal : normal;
    out.points[0] = ball_first ? Point{from_ball, from_box, gap} : Point{from_box, from_ball, gap};
    return true;
}

bool balls(const Body& a, const Body& b, Manifold& out) {
    const Vec3 apart = b.at - a.at;
    const float distance = length(apart), gap = distance - a.half.x - b.half.x;
    if (gap > kMargin) return false;
    const Vec3 n = distance > 1e-6f ? apart * (1.0f / distance) : Vec3{0, 1, 0};
    out.normal = n;
    out.count = 1;
    out.points[0] = {n * a.half.x, n * -b.half.x, gap};
    return true;
}

}  // namespace

// `approach` is how far b moves in the coming step, as seen from a.
bool collide(const Body& a, const Body& b, Vec3 approach, int hint, Manifold& out) {
    if (a.ball && b.ball) return balls(a, b, out);
    if (b.ball) return ball_and_box(b, a, approach, false, out);
    if (a.ball) return ball_and_box(a, b, -approach, true, out);
    return boxes(a, b, hint, out);
}

bool collide_ground(const Body& b, const Aabb& box, Vec3 velocity, Manifold& out) {
    // The ground has no other side, so look as far ahead as the part falls in one step.
    const float margin = kMargin + most(-velocity.y * kStep, 0);
    if (box.low.y > margin || std::fabs(b.at.x) > 150 || std::fabs(b.at.z) > 150) return false;
    out.normal = {0, 1, 0};
    out.count = 0;
    if (b.ball) {
        out.points[out.count++] = {{b.at.x, 0, b.at.z}, {0, -b.half.x, 0}, b.at.y - b.half.x};
        return true;
    }
    Outline all, corners;
    const Vec3 x = b.axes.x * b.half.x, y = b.axes.y * b.half.y, z = b.axes.z * b.half.z;
    for (const float sx : {-1.0f, 1.0f}) for (const float sy : {-1.0f, 1.0f}) for (const float sz : {-1.0f, 1.0f}) {
        const Vec3 p = b.at + x * sx + y * sy + z * sz;
        all.add({p.x, p.z, p.y});
    }
    // Keep only the 4 lowest corners so a thin buried box never includes its top corners.
    for (int k = 0; k < 4; k++) {
        std::size_t best = 0;
        for (std::size_t i = 1; i < all.count; i++) if (all.corners[i].gap < all.corners[best].gap) best = i;
        corners.add(all.corners[best]);
        all.corners[best] = all.corners[--all.count];
    }
    const Outline low = four_of(corners, margin);
    for (std::size_t i = 0; i < low.count; i++) {
        const Vec3 p{low.corners[i].u, low.corners[i].gap * 0.5f, low.corners[i].v};
        out.points[out.count++] = {p, p - b.at, low.corners[i].gap};
    }
    return out.count > 0;
}

float meet(const Body& b, Vec3 from, Vec3 to) {
    if (b.ball) {
        const Vec3 d = to - from, o = from - b.at;
        const float aa = dot(d, d), half_b = dot(o, d), c = dot(o, o) - b.half.x * b.half.x, under = half_b * half_b - aa * c;
        if (under < 0 || aa == 0) return 2;
        const float t = (-half_b - std::sqrt(under)) / aa;
        return t < 0 ? 2 : t;
    }
    const Three o = list(to_local(b.axes, from - b.at)), d = list(to_local(b.axes, to - from)), half = list(b.half);
    float enter = -1, leave = 2;
    for (std::size_t i = 0; i < 3; i++) {
        if (std::fabs(d[i]) < 1e-9f) {
            if (std::fabs(o[i]) > half[i]) return 2;
            continue;
        }
        const float side = d[i] < 0 ? 1.0f : -1.0f;
        enter = most(enter, (side * half[i] - o[i]) / d[i]);
        leave = least(leave, (-side * half[i] - o[i]) / d[i]);
    }
    return enter < 0 || enter > leave ? 2 : enter;
}
