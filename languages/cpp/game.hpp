// The game's state and rules. Drawing lives in draw.hpp.
#pragma once
#include "math.hpp"
#include "page.hpp"
#include "phys.hpp"
#include <cstddef>
#include <cstdint>
#include <vector>

enum class Material : std::uint8_t { Timber, Stone, Cart, Rubble, Shot };
enum class ShotKind : std::uint8_t { IronBall, Boulder, Bomb, Bouncy };
enum class Level : std::uint8_t { Cottage, Footbridge, Watchtower, Siege };

struct ShotSpec {
    float speed, radius, density, bounce, crack, shade;
};

ShotSpec spec(ShotKind kind);
std::uint32_t shots_in(Level level);
void play(Sound sound, float energy, Vec3 at);

struct Part {
    Vec3 half;
    float mass{};
    float shade{};
    Material material{};
    ShotKind shot{};  // Only means something when material is Shot.
    bool live = true;
    bool spent = false;  // A shot that has already done its damage.
};

struct Phase {
    enum class Kind : std::uint8_t { Settling, Playing, Ending, Finished };
    Kind kind = Kind::Finished;
    std::uint32_t left = 0;  // Only means something while Settling or Ending.
};

struct Fuse {
    std::size_t slot;
    std::uint32_t left;
};

inline constexpr Vec3 kEye{0.0f, 2.5f, 30.0f};

struct Game {
    std::vector<Part> parts{};
    std::vector<Pose> poses{};
    std::vector<Fuse> fuses{};
    Phase phase{};
    bool free_play = false;
    ShotKind picked = ShotKind::IronBall;
    std::uint32_t shots_left = 0;
    std::uint32_t bombs_left = 0;
    std::uint32_t reload = 0;
    std::uint32_t cracked = 0;
    float start_total = 0;
    float score = 0;
    float yaw = 0;
    float pitch = 0.06f;
    float kick = 0;
    Vec3 ring{};

    void start(Level level, bool free);
    void tick();
    void turn(float dx, float dy);
    void aim_at(Vec3 target);
    void pick(ShotKind kind);
    bool fire();

    int add_part(Vec3 at, Vec3 half, float tilt, Material material);

    [[nodiscard]] Vec3 aim_dir() const;
    [[nodiscard]] Vec3 barrel_base() const;
    [[nodiscard]] Vec3 flight(float time) const;
    [[nodiscard]] std::uint32_t stars() const;
    [[nodiscard]] std::size_t live_parts() const;

private:
    [[nodiscard]] Vec3 muzzle() const;
    [[nodiscard]] float standing() const;
    void read_poses();
    void move_ring();
    void take_hits();
    void burn_fuses();
    void crack(Vec3 at, float radius);
    void make_sounds() const;
};

// Places a level's parts. The rules never look at the level again once it is built.
void build_level(Game& game, Level level);
