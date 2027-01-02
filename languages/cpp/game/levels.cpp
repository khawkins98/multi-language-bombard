#include "game.hpp"
#include <algorithm>
#include <array>
#include <cmath>

namespace {

constexpr float kFrameForce = 60000.0f;
constexpr float kFrameTorque = 12000.0f;
constexpr float kNailForce = 9000.0f;
constexpr float kNailTorque = 400.0f;
constexpr float kLoose = 2.0f;
constexpr int kGround = -1;

void join(int a, int b, Vec3 at) { phys_weld(a, b, at.x, at.y, at.z, kFrameForce, kFrameTorque, 0); }

// Holds just as hard, but can turn a little: walls sink more than posts do, and would bend a stiff floor until it broke.
void pin(int a, int b, Vec3 at) { phys_weld(a, b, at.x, at.y, at.z, kFrameForce, kFrameTorque, kLoose); }

// Nails hold a board at both ends, but not one that sticks out: long boards levering on one beam shake it apart.
void nail(int a, int b, Vec3 at) { phys_weld(a, b, at.x, at.y, at.z, kNailForce, kNailTorque, kLoose); }

// A post in two halves, so it can snap in the middle. Returns the upper half.
int post(Game& g, float x, float z, float h, float r) {
    const int low = g.add_part({x, h * 0.25f, z}, {r, h * 0.25f, r}, Material::Timber);
    const int high = g.add_part({x, h * 0.75f, z}, {r, h * 0.25f, r}, Material::Timber);
    join(kGround, low, {x, 0, z});
    join(low, high, {x, h * 0.5f, z});
    return high;
}

// A 4.5 m square tower. Each row turns the corner the other way, so the blocks interlock.
void tower(Game& g, float x, float z, int rows) {
    constexpr Vec3 along_x{0.5f, 0.25f, 0.25f}, along_z{0.25f, 0.25f, 0.5f};
    for (int r = 0; r < rows; r++) {
        const float y = 0.25f + static_cast<float>(r) * 0.5f;
        const float shift = r % 2 == 1 ? 0.5f : 0.0f;
        // The nine-course gate towers have two brick bands and a crenellated top.
        const auto material = rows == 9 && (r == 2 || r == 6) ? Material::Brick : Material::Stone;
        for (int i = 0; i < 4; i++) {
            if (rows == 9 && r == 8 && i % 2 == 1) continue;
            const float a = -1.75f + static_cast<float>(i) + shift;
            g.add_part({x + a, y, z - 2.0f}, along_x, material);
            g.add_part({x + 2.0f, y, z + a}, along_z, material);
            g.add_part({x - a, y, z + 2.0f}, along_x, material);
            g.add_part({x - 2.0f, y, z - a}, along_z, material);
        }
    }
}

// A timber trestle bridge along x: 4 m spans, 5 m high, with an 800 kg cart in the middle.
void bridge(Game& g, float x, float z, int spans) {
    constexpr float h = 5.0f, r = 0.15f;
    const float x0 = x - static_cast<float>(spans) * 2.0f;
    std::array<int, 2> last{kGround, kGround};
    for (int i = 0; i <= spans; i++) {
        const float px = x0 + static_cast<float>(i) * 4.0f;
        const int near_post = post(g, px, z - 1.0f, h, r);
        const int far_post = post(g, px, z + 1.0f, h, r);
        const std::array tops{near_post, far_post};
        const int brace = g.add_part({px, 3.1f, z}, {0.09f, r, 1.0f - r}, Material::Timber);
        join(brace, tops[0], {px, 3.1f, z - 1.0f + r});
        join(brace, tops[1], {px, 3.1f, z + 1.0f - r});
        for (std::size_t k = 0; k < 2; k++) {
            const float bz = k == 0 ? z - 1.0f : z + 1.0f;
            if (i == spans) {
                join(last[k], tops[k], {px, h, bz});
                continue;
            }
            const int first = g.add_part({px + 1.0f, h + r, bz}, {1.0f, r, r}, Material::Timber);
            join(tops[k], first, {px, h, bz});
            if (i > 0) join(last[k], first, {px, h + r, bz});
            const int second = g.add_part({px + 3.0f, h + r, bz}, {1.0f, r, r}, Material::Timber);
            join(first, second, {px + 2.0f, h + r, bz});
            last[k] = second;
        }
    }
    for (int i = 0; i < spans * 8; i++)
        g.add_part({x0 + 0.25f + static_cast<float>(i) * 0.5f, h + 2.0f * r + 0.05f, z}, {0.24f, 0.05f, 1.2f}, Material::Timber);
    g.add_part({x, h + 2.0f * r + 0.6f, z}, {1.0f, 0.5f, 0.6f}, Material::Cart);
}

// A one-storey timber cottage, 5 m by 4 m, with boarded walls and a pitched roof.
void cottage(Game& g, float x, float z) {
    constexpr float h = 2.6f, r = 0.12f, eave = h + 2.0f * r, rise = 1.4f;
    std::array<std::array<int, 3>, 2> posts{};
    std::array<std::array<int, 2>, 2> beams{};
    std::array<int, 2> ridge{};
    for (std::size_t side = 0; side < 2; side++) {
        const float wz = side == 0 ? z - 2.0f : z + 2.0f;
        for (std::size_t i = 0; i < 3; i++) posts[side][i] = post(g, x - 2.5f + static_cast<float>(i) * 2.5f, wz, h, r);
        for (std::size_t i = 0; i < 2; i++) {
            const float bx = x - 1.25f + static_cast<float>(i) * 2.5f;
            const int left = posts[side][i], right = posts[side][i + 1];
            const int beam = g.add_part({bx, h + r, wz}, {1.25f, r, r}, Material::Timber);
            join(left, beam, {bx - 1.25f, h, wz});
            join(right, beam, {bx + 1.25f, h, wz});
            beams[side][i] = beam;
            for (int b = 0; b < 10; b++) {
                // The front wall, nearest the cannon, leaves a doorway on the left.
                if (side == 1 && i == 0 && b < 8) continue;
                const float y = 0.13f + static_cast<float>(b) * 0.255f;
                const int board = g.add_part({bx, y, wz}, {1.12f, 0.12f, 0.03f}, Material::Timber);
                nail(left, board, {bx - 1.12f, y, wz});
                nail(right, board, {bx + 1.12f, y, wz});
            }
        }
    }
    for (std::size_t end = 0; end < 3; end++) {
        const float ex = x - 2.5f + static_cast<float>(end) * 2.5f;
        const int tie = g.add_part({ex, h + r, z}, {r, r, 1.88f}, Material::Timber);
        join(posts[0][end], tie, {ex, h, z - 1.88f});
        join(posts[1][end], tie, {ex, h, z + 1.88f});
        const int king = g.add_part({ex, eave + rise * 0.5f - 0.1f, z}, {0.08f, rise * 0.5f - 0.1f, 0.08f}, Material::Timber);
        join(tie, king, {ex, eave, z});
        if (end > 0) {
            const int beam = g.add_part({ex - 1.25f, eave + rise - 0.1f, z}, {1.25f, 0.1f, 0.1f}, Material::Timber);
            join(king, beam, {ex, eave + rise - 0.2f, z});
            ridge[end - 1] = beam;
        }
    }
    join(ridge[0], ridge[1], {x, eave + rise - 0.1f, z});
    const float slope = arctangent(rise, 2.0f);
    const float run = cosine(slope) * 1.3f, drop = sine(slope) * 1.3f;
    for (int i = 0; i < 10; i++) {
        const float bx = x - 2.25f + static_cast<float>(i) * 0.5f;
        const std::size_t half = i < 5 ? 0 : 1;
        for (std::size_t side = 0; side < 2; side++) {
            const float s = side == 0 ? -1.0f : 1.0f;
            const int board = g.add_part({bx, eave + rise + 0.09f - drop, z + s * run}, {0.24f, 0.03f, 1.25f}, Material::Timber, {sine(s * slope * 0.5f), 0, 0, cosine(slope * 0.5f)});
            nail(ridge[half], board, {bx, eave + rise, z});
            nail(beams[side][half], board, {bx, eave, z + s * 2.0f});
        }
    }
}

// ---------------------------------------------------------------- the manor

// Beams carry the walls above, up to three storeys of them.
constexpr float kBeamForce = 150000.0f;
constexpr float kBeamTorque = 30000.0f;
constexpr float kMortarForce = 90000.0f;
constexpr float kMortarTorque = 9000.0f;
constexpr float kPuttyForce = 3000.0f;
constexpr float kBay = 3.0f;       // Metres along the wall, and between floors.
constexpr float kColumn = 0.3f;    // Half a brick.
constexpr float kWall = 0.15f;     // Half the thickness of a wall.
constexpr int kBayColumns = 10;
constexpr int kNothing = -2;

// One side of the building. `top` is the part now on top of each column, so the next course knows what to stand on.
struct Wall {
    Vec3 from;
    bool along_x;
    int columns;
    int door;  // The bay with a door on the ground floor, or -1.
    std::vector<int> top;

    [[nodiscard]] Vec3 at(float along, float y) const { return along_x ? Vec3{from.x + along, y, from.z} : Vec3{from.x, y, from.z + along}; }
    [[nodiscard]] Vec3 size(float along, float up, float across) const { return along_x ? Vec3{along, up, across} : Vec3{across, up, along}; }
};

enum class Gap : std::uint8_t { None, Opening, Lintel };

// What belongs at a column of a course: windows from courses 3 to 6, a door up to course 5, and a beam over each.
Gap gap_at(const Wall& w, int column, int course, bool ground_floor) {
    const int in = column % kBayColumns;
    const bool door = ground_floor && column / kBayColumns == w.door;
    const int first = door ? 0 : 3, beam = door ? 6 : 7;
    if (course >= first && course < beam && in >= 3 && in < 7) return Gap::Opening;
    if (course == beam && in >= 2 && in < 8) return Gap::Lintel;
    return Gap::None;
}

// Lays a part across some columns and fixes it to everything under it.
int lay(Game& g, Wall& w, int first, int columns, float y, float up, float across, Material material, float force, float torque) {
    const float half = static_cast<float>(columns) * kColumn * 0.5f;
    const int slot = g.add_part(w.at(static_cast<float>(first) * kColumn + half, y), w.size(half - 0.005f, up, across), material);
    int last = kNothing;
    for (int c = first; c < first + columns; c++) {
        const int below = w.top[static_cast<std::size_t>(c)];
        if (below != last && below != kNothing) {
            const Vec3 p = w.at((static_cast<float>(c) + 0.5f) * kColumn, y - up);
            phys_weld(below, slot, p.x, p.y, p.z, force, torque, 0);
        }
        last = below;
        w.top[static_cast<std::size_t>(c)] = slot;
    }
    return slot;
}

// One storey of brick with its windows and door, then a timber beam all along the top.
void raise_wall(Game& g, Wall& w, float base, bool ground_floor) {
    for (int course = 0; course < 9; course++) {
        const float y = base + (static_cast<float>(course) + 0.5f) * kColumn;
        for (int c = 0; c < w.columns;) {
            const Gap gap = gap_at(w, c, course, ground_floor);
            if (gap == Gap::Opening) {
                if (course == 3 && gap_at(w, c, 0, ground_floor) == Gap::None)
                    for (int pane = c; pane < c + 4; pane += 2) lay(g, w, pane, 2, base + 0.9f + 0.57f, 0.57f, 0.03f, Material::Glass, kPuttyForce, kPuttyForce * 0.2f);
                // Nothing rests on glass or on an open door.
                for (int k = c; k < c + 4; k++) w.top[static_cast<std::size_t>(k)] = kNothing;
                c += 4;
            } else if (gap == Gap::Lintel) {
                lay(g, w, c, 6, y, kWall, kWall, Material::Timber, kBeamForce, kBeamTorque);
                c += 6;
            } else {
                // Every other course starts half a brick along.
                const bool whole = (c + course) % 2 == 0 && c + 1 < w.columns && gap_at(w, c + 1, course, ground_floor) == Gap::None;
                lay(g, w, c, whole ? 2 : 1, y, kWall, kWall, Material::Brick, kMortarForce, kMortarTorque);
                c += whole ? 2 : 1;
            }
        }
    }
    for (int c = 0; c < w.columns; c += kBayColumns)
        lay(g, w, c, std::min(kBayColumns, w.columns - c), base + 2.85f, kWall, kWall, Material::Timber, kBeamForce, kBeamTorque);
}

// Stiff until something hits it, then limp. Ten parts, 1.8 m tall, facing the cannon.
void dummy(Game& g, Vec3 feet) {
    const int figure = static_cast<int>(g.dummies.size());
    const auto part = [&](float x, float y, Vec3 half) { return g.add_part(feet + Vec3{x, y, 0}, half, Material::Dummy); };
    const auto limb = [&](int a, int b, float x, float y, float bend) {
        phys_limb(a, b, feet.x + x, feet.y + y, feet.z, 5000, 250, bend, figure);
    };
    const int pelvis = part(0, 0.95f, {0.16f, 0.085f, 0.1f});
    const int torso = part(0, 1.3f, {0.18f, 0.26f, 0.11f});
    const int head = part(0, 1.7f, {0.09f, 0.12f, 0.1f});
    limb(pelvis, torso, 0, 1.037f, 0.6f);
    limb(torso, head, 0, 1.57f, 0.7f);
    for (const float s : {-1.0f, 1.0f}) {
        const int shin = part(s * 0.09f, 0.22f, {0.06f, 0.22f, 0.11f});
        const int thigh = part(s * 0.09f, 0.655f, {0.065f, 0.205f, 0.075f});
        const int arm = part(s * 0.245f, 1.4f, {0.05f, 0.155f, 0.055f});
        const int forearm = part(s * 0.245f, 1.08f, {0.045f, 0.155f, 0.05f});
        limb(thigh, shin, s * 0.09f, 0.445f, 1.6f);
        limb(pelvis, thigh, s * 0.09f, 0.865f, 1.4f);
        limb(torso, arm, s * 0.21f, 1.5f, 2.0f);
        limb(arm, forearm, s * 0.245f, 1.24f, 1.8f);
    }
    g.dummies.push_back({.head = static_cast<std::size_t>(head)});
}

// Brick walls with glass windows, floors of boards on girders and posts, and a flat roof with a parapet.
// The front stays at z = 2, however deep the building is.
void manor(Game& g, int wide, int deep, int storeys, int dummies) {
    const float w = static_cast<float>(wide) * kBay * 0.5f, d = static_cast<float>(deep) * kBay * 0.5f;
    const float z = 2.0f - d, inside_x = w - 2 * kWall, inside_z = d - 2 * kWall;
    const int long_columns = wide * kBayColumns, short_columns = deep * kBayColumns - 2;
    const auto wall = [](Vec3 from, bool along_x, int columns, int door) {
        return Wall{from, along_x, columns, door, std::vector<int>(static_cast<std::size_t>(columns), kGround)};
    };
    Wall back = wall({-w, 0, z - d + kWall}, true, long_columns, -1), front = wall({-w, 0, z + d - kWall}, true, long_columns, wide / 2);
    Wall left = wall({-w + kWall, 0, z - inside_z}, false, short_columns, -1), right = wall({w - kWall, 0, z - inside_z}, false, short_columns, -1);
    // The girder to the right of each inner crossing on the floor below, by row then bay.
    std::vector<int> girders(static_cast<std::size_t>(wide * (deep - 1)), kGround);
    const auto girder = [&](int row, int bay) -> int& { return girders[static_cast<std::size_t>((row - 1) * wide + bay)]; };

    for (int storey = 0; storey < storeys; storey++) {
        const float base = static_cast<float>(storey) * kBay, beam = base + 2.85f, floor = base + kBay;
        for (Wall* side : {&back, &front, &left, &right}) raise_wall(g, *side, base, storey == 0);
        for (Wall* side : {&left, &right}) {
            const float x = side == &left ? -w + kWall : w - kWall;
            const std::size_t end = side == &left ? 0 : static_cast<std::size_t>(long_columns - 1);
            pin(back.top[end], side->top.front(), {x, beam, z - inside_z});
            pin(front.top[end], side->top.back(), {x, beam, z + inside_z});
        }
        for (int row = 1; row < deep; row++) {
            const float gz = z - d + static_cast<float>(row) * kBay;
            const auto column = static_cast<std::size_t>(row * kBayColumns - 1);
            int before = kNothing;
            for (int bay = 0; bay < wide; bay++) {
                const float x0 = std::max(-inside_x, -w + static_cast<float>(bay) * kBay), x1 = std::min(inside_x, -w + static_cast<float>(bay + 1) * kBay);
                const int slot = g.add_part({(x0 + x1) * 0.5f, beam, gz}, {(x1 - x0) * 0.5f - 0.005f, 0.15f, 0.12f}, Material::Timber);
                if (bay == 0) {
                    pin(left.top[column], slot, {x0, beam, gz});
                } else {
                    // Upper posts stand on the floorboards, which are 8 cm thick.
                    const float foot = storey == 0 ? 0.0f : base + 0.08f, half = (base + 2.7f - foot) * 0.5f;
                    const int post = g.add_part({x0, foot + half, gz}, {0.12f, half, 0.12f}, Material::Timber);
                    pin(storey == 0 ? kGround : girder(row, bay), post, {x0, base, gz});
                    pin(post, before, {x0, base + 2.7f, gz});
                    pin(post, slot, {x0, base + 2.7f, gz});
                    girder(row, bay) = slot;
                }
                if (bay == wide - 1) pin(right.top[column], slot, {x1, beam, gz});
                before = slot;
                if (bay == 0) girder(row, 0) = slot;
            }
        }
        const int boards = static_cast<int>(inside_x * 4.0f);
        for (int row = 0; row < deep; row++) {
            const float z0 = row == 0 ? z - inside_z : z - d + static_cast<float>(row) * kBay;
            const float z1 = row == deep - 1 ? z + inside_z : z - d + static_cast<float>(row + 1) * kBay;
            // Each board is held to the next, and the end ones to the walls. Otherwise they slide past each other and the
            // middle of a long wall leans out.
            const float middle = (z0 + z1) * 0.5f;
            const auto side_column = static_cast<std::size_t>((middle - z + inside_z) / kColumn);
            int last = left.top[side_column];
            for (int i = 0; i < boards; i++) {
                const float x = -inside_x + (static_cast<float>(i) + 0.5f) * 0.5f;
                const int bay = std::min(static_cast<int>((x + w) / kBay), wide - 1);
                const auto column = static_cast<std::size_t>((x + w) / kColumn);
                const int slot = g.add_part({x, floor + 0.04f, middle}, {0.24f, 0.04f, (z1 - z0) * 0.5f - 0.005f}, Material::Timber);
                nail(row == 0 ? back.top[column] : girder(row, bay), slot, {x, floor, z0});
                nail(row == deep - 1 ? front.top[column] : girder(row + 1, bay), slot, {x, floor, z1});
                nail(last, slot, {x - 0.25f, floor, middle});
                last = slot;
            }
            nail(right.top[side_column], last, {inside_x, floor, middle});
        }
    }

    const float roof = static_cast<float>(storeys) * kBay;
    for (Wall* side : {&back, &front, &left, &right})
        for (int course = 0; course < 2; course++)
            for (int c = 0; c + 1 < side->columns; c += course == 0 ? 2 : 4)
                lay(g, *side, c, 2, roof + (static_cast<float>(course) + 0.5f) * kColumn, kWall, kWall, Material::Brick, kMortarForce, kMortarTorque);

    // Some on guard between the raised bricks along the front, some on the ground, some at the windows upstairs.
    for (int i = 0; i < dummies; i++) {
        const int along = i / 3 * 2 % wide + i / 3 * 2 / wide % 2;
        const float bay = -w + (static_cast<float>(along) + 0.5f) * kBay;
        if (i % 3 == 0) dummy(g, {-w + static_cast<float>((along * kBayColumns + 4) / 4 * 4 + 3) * kColumn, roof + kColumn, front.from.z});
        else if (i % 3 == 1) dummy(g, {bay + 0.6f, 0, 3.2f + static_cast<float>(i % 2)});
        else dummy(g, {bay, kBay + 0.08f, z + inside_z - 0.6f});
    }
}

// Alternate half stones at the ends. Narrow pairs of stones leave an
// opening through two courses, with a full stone spanning it above.
void curtain(Game& g, float x, float z, float angle, float length, int count, int rows, bool gate) {
    const auto width = length / static_cast<float>(count);
    const auto turn = Quat{0, sine(angle * 0.5f), 0, cosine(angle * 0.5f)};
    for (int r = 0; r <= rows; r++) {
        // Leave a three-metre passage. The lintel bears on both jambs.
        if (gate && r < 6) {
            const auto edge = r == 5 ? 1.8f : 1.2f;
            const auto half = (length * 0.5f - edge) * 0.25f;
            const auto y = (static_cast<float>(r) + 0.5f) * 0.6f;
            for (int k = 0; k < 2; k++) {
                const auto offset = edge + (2.0f * static_cast<float>(k) + 1.0f) * half;
                g.add_part({-offset, y, z}, {half - 0.005f, 0.3f, 0.3f}, Material::Stone);
                g.add_part({offset, y, z}, {half - 0.005f, 0.3f, 0.3f}, Material::Stone);
            }
            if (r == 5) {
                g.add_part({0.0f, y, z}, {1.795f, 0.3f, 0.3f}, Material::Stone);
            }
            continue;
        }
        const auto slit = r == 3 || r == 4;
        const auto shift = !slit && r < rows && r % 2 == 1;
        for (int i = 0; i < count + static_cast<int>(shift); i++) {
            if (r == rows && i % 2 == 1) continue;
            float lo = (shift && i > 0 ? static_cast<float>(i) - 0.5f : static_cast<float>(i)) * width;
            float hi = (i == count ? static_cast<float>(count) : static_cast<float>(i) + (shift ? 0.5f : 1.0f)) * width;
            if (slit && i % 2 == 1) lo += 0.12f;
            if (slit && i % 2 == 0 && i + 1 < count) hi -= 0.12f;
            const auto d = (lo + hi - length) * 0.5f;
            g.add_part({x + d * cosine(angle), (static_cast<float>(r) + 0.5f) * 0.6f, z - d * sine(angle)}, {(hi - lo) * 0.5f - 0.005f, 0.3f, 0.3f}, Material::Stone, turn);
        }
    }
}

void turret(Game& g, float x, float z) {
    for (int r = 0; r <= 11; r++) {
        for (int i = 0; i < 12; i++) {
            if (r == 11 && i % 2 == 1) continue;
            const auto a = (static_cast<float>(i) + static_cast<float>(r % 2) * 0.5f) * 0.5235988f;
            g.add_part({x + 1.92f * sine(a), (static_cast<float>(r) + 0.5f) * 0.6f, z + 1.92f * cosine(a)}, {0.46f, 0.3f, 0.18f}, Material::Stone, Quat{0, sine(a * 0.5f), 0, cosine(a * 0.5f)});
        }
    }
}

void platform(Game& g, bool canopy, float height) {
    std::array<int, 2> beams{};
    for (int k = 0; k < 2; k++) {
        const auto z = k == 0 ? -1.25f : 1.25f;
        const auto left = post(g, -1.75f, z, 3, 0.15f);
        const auto right = post(g, 1.75f, z, 3, 0.15f);
        const auto beam = g.add_part({0, 3.15f, z}, {2, 0.15f, 0.15f}, Material::Timber);
        join(left, beam, {-1.75f, 3, z});
        join(right, beam, {1.75f, 3, z});
        beams[k] = beam;
        if (canopy) {
            const auto pole = g.add_part({0, 4.96f, z}, {0.1f, 1.54f, 0.1f}, Material::Timber);
            join(beam, pole, {0, 3.3f, z});
            const auto sheet = g.add_part({0, 6.54f, z}, {2.4f, 0.04f, 1.24f}, Material::Cloth);
            nail(pole, sheet, {0, 6.5f, z});
        }
    }
    for (int i = 0; i < 8; i++) {
        const auto x = (static_cast<float>(i) - 3.5f) * 0.5f;
        const auto board = g.add_part({x, 3.36f, 0}, {0.24f, 0.06f, 1.5f}, Material::Timber);
        nail(beams[0], board, {x, 3.3f, -1.25f});
        nail(beams[1], board, {x, 3.3f, 1.25f});
    }
    // Each timber course supports the shorter one above it. The top is flush with the deck.
    for (int i = 0; i < 9; i++) {
        const auto depth = 2.06f - static_cast<float>(i) * 0.2f;
        g.add_part({2.8f, (static_cast<float>(i) + 0.5f) * 0.38f, depth - 1.5f}, {0.75f, 0.19f, depth}, Material::Timber);
    }
    const auto mast = post(g, -1, -3, height, 0.09f);
    const auto flag = g.add_part({0.11f, height - 0.7f, -3}, {1, 0.6f, 0.04f}, Material::Cloth);
    nail(mast, flag, {-0.9f, height - 0.7f, -3});
}

void fort(Game& g, Level level) {
    const auto side = 1.5707964f;
    if (level == Level::RomanFort) {
        curtain(g, 0, -5, 0, 16, 16, 5, false);
        for (float s : {-1.0f, 1.0f}) {
            curtain(g, s * 7.7f, 0, side, 9.38f, 10, 5, false);
            curtain(g, s * 4.8f, 5, 0, 6.4f, 6, 5, false);
            tower(g, s * 4, 7.6f, 9);
        }
        platform(g, true, 8);
    } else if (level == Level::SquareKeep) {
        for (float s : {-1.0f, 1.0f}) {
            curtain(g, 0, s * 4, 0, 10, 6, 13, s > 0);
            curtain(g, s * 4.7f, 0, side, 7.38f, 6, 13, false);
            for (float x : {-4.3f, 4.3f}) {
                curtain(g, x, s * 4.61f, 0, 1.4f, 1, 15, false);
            }
        }
        platform(g, false, 11);
    } else if (level == Level::RoundCastle) {
        for (float s : {-1.0f, 1.0f}) {
            curtain(g, 0, s * 5, 0, 9.64f, 8, 7, s > 0);
            curtain(g, s * 7, 0, side, 5.64f, 4, 7, false);
            turret(g, -7, s * 5);
            turret(g, 7, s * 5);
        }
        platform(g, false, 9);
    } else {
        for (float s : {-1.0f, 1.0f}) {
            curtain(g, 0, s * 5, 0, 6.58f, 4, 5, s > 0);
            curtain(g, s * 5, 0, side, 6.58f, 4, 5, false);
            for (float t : {-1.0f, 1.0f}) {
                const auto a = s * t * 0.4f;
                curtain(g, t * 3.6f, s * 5.64f, side, 1.86f, 2, 5, false);
                curtain(g, s * 5.64f, t * 3.6f, 0, 1.86f, 2, 5, false);
                curtain(g, t * 5.98f, s * 7.61f, -a, 4.54f, 4, 6, false);
                curtain(g, s * 7.61f, t * 5.98f, a - side, 4.54f, 4, 6, false);
            }
        }
        platform(g, false, 7);
    }
}

}  // namespace

std::uint32_t shots_in(Level level) {
    switch (level) {
        case Level::Cottage: return 3;
        case Level::Footbridge: return 2;
        case Level::Watchtower: return 3;
        case Level::Siege: return 8;
        case Level::SmallManor: return 6;
        case Level::Manor: return 8;
        case Level::GreatManor: return 12;
        case Level::RomanFort: return 10;
        case Level::SquareKeep: return 6;
        case Level::RoundCastle: return 8;
        case Level::StarFort: return 12;
    }
    return 0;
}

void build_level(Game& game, Level level) {
    switch (level) {
        case Level::Cottage: cottage(game, 0, 0); break;
        case Level::Footbridge: bridge(game, 0, -2, 5); break;
        case Level::Watchtower: tower(game, 0, 0, 20); break;
        case Level::Siege:
            tower(game, -7, 0, 20);
            bridge(game, 9, -2, 5);
            tower(game, -14, -8, 20);
            tower(game, -1, -12, 20);
            tower(game, 7, -14, 20);
            tower(game, -21, 0, 20);
            break;
        case Level::SmallManor: manor(game, 4, 2, 2, 6); break;
        case Level::Manor: manor(game, 6, 3, 3, 12); break;
        case Level::GreatManor: manor(game, 8, 4, 4, 20); break;
        case Level::RomanFort:
        case Level::SquareKeep:
        case Level::RoundCastle:
        case Level::StarFort: fort(game, level); break;
    }
}
