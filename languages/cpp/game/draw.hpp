#pragma once
#include "game.hpp"

class DrawingList {
public:
    void draw(const Game& game, bool show_stress);

private:
    void put_cannon(const Game& game);

    std::vector<Thing> things_;
    std::vector<Stress> stress_;
};
