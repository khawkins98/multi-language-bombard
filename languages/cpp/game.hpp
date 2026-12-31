// The game's state and rules. Drawing lives in draw.hpp.
#pragma once
#include "math.hpp"
#include <cstddef>
#include <cstdint>
#include <vector>

enum class Material : std::uint8_t { Timber, Stone, Cart, Rubble, Shot };
enum class ShotKind : std::uint8_t { IronBall, Boulder, Bomb, Bouncy };
enum class Sound : std::uint8_t { Fire, Timber, Stone, Ground, Bounce, Snap, Crack, Blast };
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

struct Pose {
    Vec3 at;
    Quat turn;
};
static_assert(sizeof(Pose) == 7 * sizeof(float), "the physics layer writes seven floats per part");

inline constexpr Vec3 kEye{0.0f, 2.5f, 30.0f};

class Game {
public:
    void start(Level level, bool free_play);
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

    [[nodiscard]] const std::vector<Part>& parts() const { return parts_; }
    [[nodiscard]] const std::vector<Pose>& poses() const { return poses_; }
    [[nodiscard]] Phase phase() const { return phase_; }
    [[nodiscard]] ShotKind picked() const { return picked_; }
    [[nodiscard]] Vec3 ring() const { return ring_; }
    [[nodiscard]] float score() const { return score_; }
    [[nodiscard]] float yaw() const { return yaw_; }
    [[nodiscard]] float pitch() const { return pitch_; }
    [[nodiscard]] float kick() const { return kick_; }
    [[nodiscard]] std::uint32_t shots_left() const { return shots_left_; }
    [[nodiscard]] std::uint32_t bombs_left() const { return bombs_left_; }
    [[nodiscard]] std::uint32_t reload() const { return reload_; }
    [[nodiscard]] std::uint32_t cracked() const { return cracked_; }

private:
    [[nodiscard]] Vec3 muzzle() const;
    [[nodiscard]] float standing() const;
    void read_poses();
    void move_ring();
    void take_hits();
    void burn_fuses();
    void crack(Vec3 at, float radius);
    void make_sounds() const;

    std::vector<Part> parts_;
    std::vector<Pose> poses_;
    std::vector<Fuse> fuses_;
    Phase phase_;
    bool free_play_ = false;
    ShotKind picked_ = ShotKind::IronBall;
    std::uint32_t shots_left_ = 0;
    std::uint32_t bombs_left_ = 0;
    std::uint32_t reload_ = 0;
    std::uint32_t cracked_ = 0;
    float start_total_ = 0;
    float score_ = 0;
    float yaw_ = 0;
    float pitch_ = 0.06f;
    float kick_ = 0;
    Vec3 ring_;
};

// Places a level's parts. The rules never look at the level again once it is built.
void build_level(Game& game, Level level);
