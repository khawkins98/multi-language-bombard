// Turns the game into draw calls. Nothing here changes the game.
#pragma once
#include "game.hpp"

class Renderer {
public:
    Renderer();
    void draw(const Game& game, float aspect);
    [[nodiscard]] float ring_x() const { return ring_x_; }
    [[nodiscard]] float ring_y() const { return ring_y_; }

private:
    struct Instance {
        Vec3 at;
        Quat turn;
        Vec3 half;
        float shade;
    };
    static_assert(sizeof(Instance) == 11 * sizeof(float));

    void put_cannon(const Game& game);
    void put_parts(const Game& game);

    std::vector<Instance> boxes_;
    std::vector<Instance> balls_;
    int sphere_verts_ = 0;
    float ring_x_ = 0;
    float ring_y_ = 0;
};
