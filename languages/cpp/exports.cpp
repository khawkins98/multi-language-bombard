// The functions the page calls. The contract is in ../CONTRACT.md.
#include "draw.hpp"
#include "phys.h"
#include <algorithm>
#include <memory>

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))

namespace {

struct App {
    Game game;
    Renderer renderer;
};

App& app(std::uint64_t handle) { return *reinterpret_cast<App*>(static_cast<std::uintptr_t>(handle)); }

template <typename Enum>
Enum from_index(int i, Enum last) {
    return static_cast<Enum>(std::clamp(i, 0, static_cast<int>(last)));
}

}  // namespace

EXPORT(game_new) std::uint64_t game_new() { return reinterpret_cast<std::uintptr_t>(std::make_unique<App>().release()); }

EXPORT(game_start) void game_start(std::uint64_t h, int level, int free_play) { app(h).game.start(from_index(level, Level::Siege), free_play != 0); }

EXPORT(game_physics) void game_physics(std::uint64_t) { phys_step(); }

EXPORT(game_rules) void game_rules(std::uint64_t h) { app(h).game.tick(); }

EXPORT(game_draw) void game_draw(std::uint64_t h, float aspect) { app(h).renderer.draw(app(h).game, aspect); }

EXPORT(game_turn) void game_turn(std::uint64_t h, float dx, float dy) { app(h).game.turn(dx, dy); }

EXPORT(game_aim_at) void game_aim_at(std::uint64_t h, float x, float y, float z) { app(h).game.aim_at({x, y, z}); }

EXPORT(game_pick) void game_pick(std::uint64_t h, int shot) { app(h).game.pick(from_index(shot, ShotKind::Bouncy)); }

EXPORT(game_fire) int game_fire(std::uint64_t h) { return app(h).game.fire(); }

EXPORT(game_read) float game_read(std::uint64_t h, int what) {
    const auto& [game, renderer] = app(h);
    switch (what) {
        case 0: return static_cast<float>(game.phase().kind);
        case 1: return game.score();
        case 2: return static_cast<float>(game.stars());
        case 3: return static_cast<float>(game.shots_left());
        case 4: return static_cast<float>(game.bombs_left());
        case 5: return static_cast<float>(game.reload());
        case 6: return static_cast<float>(game.live_parts());
        case 7: return static_cast<float>(phys_awake());
        case 8: return static_cast<float>(phys_broken());
        case 9: return static_cast<float>(game.cracked());
        case 10: return renderer.ring_x();
        case 11: return renderer.ring_y();
        default: return 0;
    }
}
