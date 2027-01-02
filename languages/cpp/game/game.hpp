// The game's state and rules. Drawing lives in draw.cpp.
#pragma once
#include "../math.hpp"
#include "page.hpp"
#include "phys.hpp"
#include <cstddef>
#include <cstdint>
#include <vector>

enum class Material : std::uint8_t { Timber, Stone, Cart, Cloth, Brick, Glass, Rubble, Dummy, Shot };
enum class ShotKind : std::uint8_t { IronBall, Boulder, Bomb, Bouncy, Grapeshot };
enum class Level : std::uint8_t { Cottage, Footbridge, Watchtower, Siege, SmallManor, Manor, GreatManor, RomanFort, SquareKeep, RoundCastle, StarFort };

struct ShotSpec {
    float speed, radius, density, bounce, crack, shade;
    int count = 1;  // Balls in one shot.
};

struct MaterialSpec {
    float density, friction, strength, shade;
    Look look;
};

ShotSpec spec(ShotKind kind);
MaterialSpec spec(Material material);
std::uint32_t shots_in(Level level);
void play(Sound sound, float energy, Vec3 at);

struct Part {
    Vec3 half;
    float mass{};  // Counts towards the score. 0 for shots and dummies.
    float shade{};
    Material material{};
    Look look{};
    ShotKind shot{};  // Only means something when material is Shot.
    bool live = true;
    bool spent = false;  // A shot that has already done its damage.
    std::uint8_t gen = 0;  // Fracture generation: 0 original, 2 rubble.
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

struct Dummy {
    std::size_t head;
    float height = 0;  // Of the head when play starts.
    bool down = false;
};

struct Game {
    std::vector<Part> parts{};
    std::vector<Pose> poses{};
    std::vector<Fuse> fuses{};
    std::vector<Dummy> dummies{};
    Phase phase{};
    bool free_play = false;
    ShotKind picked = ShotKind::IronBall;
    std::uint32_t shots_left = 0;
    std::uint32_t bombs_left = 0;
    std::uint32_t reload = 0;
    std::uint32_t cracked = 0;
    float start_total = 0;
    float score = 0;
    Vec3 eye{0.0f, 2.5f, 30.0f};
    float yaw = 0;
    float pitch = 0.06f;
    float kick = 0;
    float step_offset = 0;
    float vertical_speed = 0;
    bool flying = false;
    Vec3 ring{};

    void start(Level level, bool free);
    void tick();
    void turn(float dx, float dy);
    void jump(bool toggle_flight);
    void move(float forward, float right, float up);
    void aim_at(Vec3 target);
    void pick(ShotKind kind);
    bool fire();

    int add_part(Vec3 at, Vec3 half, Material material, Quat turn = {});

    [[nodiscard]] Vec3 aim_dir() const;
    [[nodiscard]] Vec3 barrel_base() const;
    [[nodiscard]] Vec3 flight(float time) const;
    [[nodiscard]] std::uint32_t stars() const;
    [[nodiscard]] std::size_t live_parts() const;
    [[nodiscard]] std::size_t dummies_down() const;

private:
    struct Clearance { float floor = 2.5f, ceiling = 60.0f; };
    [[nodiscard]] Clearance clearance(float x, float z, float rise) const;
    [[nodiscard]] bool grounded() const;
    void vertical(float target);
    void walk(float x, float z, bool stairs);
    [[nodiscard]] Vec3 muzzle() const;
    [[nodiscard]] float standing() const;
    void read_poses();
    void move_ring();
    void take_hits();
    void take_crushed();
    void burn_fuses();
    void crack(Vec3 at, float radius);
    void split(std::size_t slot, int nx, int ny, int nz, float spall = 0.0f);
    void split_at(std::size_t slot, int axis, float t, bool transfer_joints = true);
    void watch_dummies();
    void make_sounds() const;
};

// Places a level's parts. The rules never look at the level again once it is built.
void build_level(Game& game, Level level);
