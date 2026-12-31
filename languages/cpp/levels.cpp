#include "game.hpp"
#include "phys.h"
#include <array>

namespace {

constexpr float kFrameForce = 60000.0f;
constexpr float kBoardForce = 9000.0f;
constexpr int kGround = -1;

void join(int a, int b, Vec3 at, float force) { phys_weld(a, b, at.x, at.y, at.z, force, force * 0.2f); }

// A post in two halves, so it can snap in the middle. Returns the upper half.
int post(Game& g, float x, float z, float h, float r) {
    const int low = g.add_part({x, h * 0.25f, z}, {r, h * 0.25f, r}, 0, Material::Timber);
    const int high = g.add_part({x, h * 0.75f, z}, {r, h * 0.25f, r}, 0, Material::Timber);
    join(kGround, low, {x, 0, z}, kFrameForce);
    join(low, high, {x, h * 0.5f, z}, kFrameForce);
    return high;
}

// A 4.5 m square tower. Each row turns the corner the other way, so the blocks interlock.
void tower(Game& g, float x, float z, int rows) {
    constexpr Vec3 along_x{0.5f, 0.25f, 0.25f}, along_z{0.25f, 0.25f, 0.5f};
    for (int r = 0; r < rows; r++) {
        const float y = 0.25f + static_cast<float>(r) * 0.5f;
        const float shift = r % 2 == 1 ? 0.5f : 0.0f;
        for (int i = 0; i < 4; i++) {
            const float a = -1.75f + static_cast<float>(i) + shift;
            g.add_part({x + a, y, z - 2.0f}, along_x, 0, Material::Stone);
            g.add_part({x + 2.0f, y, z + a}, along_z, 0, Material::Stone);
            g.add_part({x - a, y, z + 2.0f}, along_x, 0, Material::Stone);
            g.add_part({x - 2.0f, y, z - a}, along_z, 0, Material::Stone);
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
        const int brace = g.add_part({px, 3.1f, z}, {0.09f, r, 1.0f - r}, 0, Material::Timber);
        join(brace, tops[0], {px, 3.1f, z - 1.0f + r}, kFrameForce);
        join(brace, tops[1], {px, 3.1f, z + 1.0f - r}, kFrameForce);
        for (std::size_t k = 0; k < 2; k++) {
            const float bz = k == 0 ? z - 1.0f : z + 1.0f;
            if (i == spans) {
                join(last[k], tops[k], {px, h, bz}, kFrameForce);
                continue;
            }
            const int first = g.add_part({px + 1.0f, h + r, bz}, {1.0f, r, r}, 0, Material::Timber);
            join(tops[k], first, {px, h, bz}, kFrameForce);
            if (i > 0) join(last[k], first, {px, h + r, bz}, kFrameForce);
            const int second = g.add_part({px + 3.0f, h + r, bz}, {1.0f, r, r}, 0, Material::Timber);
            join(first, second, {px + 2.0f, h + r, bz}, kFrameForce);
            last[k] = second;
        }
    }
    for (int i = 0; i < spans * 8; i++)
        g.add_part({x0 + 0.25f + static_cast<float>(i) * 0.5f, h + 2.0f * r + 0.05f, z}, {0.24f, 0.05f, 1.2f}, 0, Material::Timber);
    g.add_part({x, h + 2.0f * r + 0.6f, z}, {1.0f, 0.5f, 0.6f}, 0, Material::Cart);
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
            const int beam = g.add_part({bx, h + r, wz}, {1.25f, r, r}, 0, Material::Timber);
            join(left, beam, {bx - 1.25f, h, wz}, kFrameForce);
            join(right, beam, {bx + 1.25f, h, wz}, kFrameForce);
            beams[side][i] = beam;
            for (int b = 0; b < 10; b++) {
                // The front wall, nearest the cannon, leaves a doorway on the left.
                if (side == 1 && i == 0 && b < 8) continue;
                const float y = 0.13f + static_cast<float>(b) * 0.255f;
                const int board = g.add_part({bx, y, wz}, {1.12f, 0.12f, 0.03f}, 0, Material::Timber);
                join(left, board, {bx - 1.12f, y, wz}, kBoardForce);
                join(right, board, {bx + 1.12f, y, wz}, kBoardForce);
            }
        }
    }
    for (std::size_t end = 0; end < 3; end++) {
        const float ex = x - 2.5f + static_cast<float>(end) * 2.5f;
        const int tie = g.add_part({ex, h + r, z}, {r, r, 1.88f}, 0, Material::Timber);
        join(posts[0][end], tie, {ex, h, z - 1.88f}, kFrameForce);
        join(posts[1][end], tie, {ex, h, z + 1.88f}, kFrameForce);
        const int king = g.add_part({ex, eave + rise * 0.5f - 0.1f, z}, {0.08f, rise * 0.5f - 0.1f, 0.08f}, 0, Material::Timber);
        join(tie, king, {ex, eave, z}, kFrameForce);
        if (end > 0) {
            const int beam = g.add_part({ex - 1.25f, eave + rise - 0.1f, z}, {1.25f, 0.1f, 0.1f}, 0, Material::Timber);
            join(king, beam, {ex, eave + rise - 0.2f, z}, kFrameForce);
            ridge[end - 1] = beam;
        }
    }
    join(ridge[0], ridge[1], {x, eave + rise - 0.1f, z}, kFrameForce);
    const float slope = phys_atan2(rise, 2.0f);
    const float run = phys_cos(slope) * 1.3f, drop = phys_sin(slope) * 1.3f;
    for (int i = 0; i < 10; i++) {
        const float bx = x - 2.25f + static_cast<float>(i) * 0.5f;
        const std::size_t half = i < 5 ? 0 : 1;
        for (std::size_t side = 0; side < 2; side++) {
            const float s = side == 0 ? -1.0f : 1.0f;
            const int board = g.add_part({bx, eave + rise + 0.09f - drop, z + s * run}, {0.24f, 0.03f, 1.25f}, s * slope, Material::Timber);
            join(ridge[half], board, {bx, eave + rise, z}, kBoardForce);
            join(beams[side][half], board, {bx, eave, z + s * 2.0f}, kBoardForce);
        }
    }
}

}  // namespace

std::uint32_t shots_in(Level level) {
    switch (level) {
        case Level::Cottage: return 3;
        case Level::Footbridge: return 2;
        case Level::Watchtower: return 3;
        case Level::Siege: return 8;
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
    }
}
