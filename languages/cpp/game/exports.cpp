// The functions the page calls. The contract is in ../../CONTRACT.md.
#include "draw.hpp"
#include <memory>

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))

namespace {

struct App {
    Game game;
    DrawingList drawing;
};

App& app(std::uint64_t handle) { return *reinterpret_cast<App*>(static_cast<std::uintptr_t>(handle)); }

Level level_from(int i) {
    switch (i) {
        case 0: return Level::Cottage;
        case 1: return Level::Footbridge;
        case 2: return Level::Watchtower;
        case 4: return Level::SmallManor;
        case 5: return Level::Manor;
        case 6: return Level::GreatManor;
        case 7: return Level::RomanFort;
        case 8: return Level::SquareKeep;
        case 9: return Level::RoundCastle;
        case 10: return Level::StarFort;
        default: return Level::Siege;
    }
}

ShotKind shot_from(int i) {
    switch (i) {
        case 1: return ShotKind::Boulder;
        case 2: return ShotKind::Bomb;
        case 3: return ShotKind::Bouncy;
        case 4: return ShotKind::Grapeshot;
        default: return ShotKind::IronBall;
    }
}

}  // namespace

EXPORT(game_new) std::uint64_t game_new() { return reinterpret_cast<std::uintptr_t>(std::make_unique<App>().release()); }

EXPORT(game_start) void game_start(std::uint64_t h, int level, int free_play) { app(h).game.start(level_from(level), free_play != 0); }

EXPORT(game_rules) void game_rules(std::uint64_t h) { app(h).game.tick(); }

EXPORT(game_draw) void game_draw(std::uint64_t h, int stress) { app(h).drawing.draw(app(h).game, stress != 0); }

EXPORT(game_turn) void game_turn(std::uint64_t h, float dx, float dy) { app(h).game.turn(dx, dy); }

EXPORT(game_jump) void game_jump(std::uint64_t h, int toggle) { app(h).game.jump(toggle != 0); }
EXPORT(game_move) void game_move(std::uint64_t h, float forward, float right, float up) { app(h).game.move(forward, right, up); }

EXPORT(game_aim_at) void game_aim_at(std::uint64_t h, float x, float y, float z) { app(h).game.aim_at({x, y, z}); }

EXPORT(game_pick) void game_pick(std::uint64_t h, int shot) { app(h).game.pick(shot_from(shot)); }

EXPORT(game_fire) int game_fire(std::uint64_t h) { return app(h).game.fire(); }

EXPORT(game_read) float game_read(std::uint64_t h, int what) {
    const Game& game = app(h).game;
    switch (what) {
        case 0: return static_cast<float>(game.phase.kind);
        case 1: return game.score;
        case 2: return static_cast<float>(game.stars());
        case 3: return static_cast<float>(game.shots_left);
        case 4: return static_cast<float>(game.bombs_left);
        case 5: return static_cast<float>(game.reload);
        case 6: return static_cast<float>(game.live_parts());
        case 7: return static_cast<float>(phys_awake());
        case 8: return static_cast<float>(phys_broken());
        case 9: return static_cast<float>(game.cracked);
        case 10: return game.ring.x;
        case 11: return game.ring.y;
        case 12: return game.ring.z;
        case 13: return static_cast<float>(game.dummies.size());
        case 14: return static_cast<float>(game.dummies_down());
        case 15: return game.eye.x;
        case 16: return game.eye.y;
        case 17: return game.eye.z;
        case 18: return game.yaw;
        case 19: return game.pitch;
        case 20: return game.flying ? 1 : 0;
        default: return 0;
    }
}
