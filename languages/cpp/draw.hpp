// Turns the game into draw calls. Nothing here changes the game.
#pragma once
#include "game.hpp"

class Renderer {
public:
    Renderer();
    void draw(const Game& game, float aspect);

    // Where the landing ring is on screen, from 0 to 1.
    float ring_x = 0;
    float ring_y = 0;

private:
    void put_cannon(const Game& game);
    void put_parts(const Game& game);

    std::vector<Instance> boxes_;
    std::vector<Instance> balls_;
    int sphere_verts_ = 0;
};
