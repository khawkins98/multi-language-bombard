//! The functions the page calls. The contract is in ../../CONTRACT.md.

mod draw;
mod levels;
mod page;
mod phys;
mod rules;
mod sound;

use draw::DrawingList;
use levels::Level;
use math::v3;
use rules::{Game, Phase, ShotKind};
use std::cell::RefCell;

struct App {
    game: Game,
    drawing: DrawingList,
}

thread_local! {
    static APPS: RefCell<Vec<App>> = const { RefCell::new(Vec::new()) };
}

/// Runs `f` on the game behind a handle, which is its place in the list.
fn with<R>(handle: u64, f: impl FnOnce(&mut App) -> R) -> R {
    APPS.with_borrow_mut(|apps| f(&mut apps[handle as usize]))
}

#[unsafe(no_mangle)]
extern "C" fn game_new() -> u64 {
    APPS.with_borrow_mut(|apps| {
        apps.push(App { game: Game::new(), drawing: DrawingList::default() });
        apps.len() as u64 - 1
    })
}

#[unsafe(no_mangle)]
extern "C" fn game_start(h: u64, level: i32, free_play: i32) {
    with(h, |app| app.game.start(Level::from_index(level), free_play != 0));
}

#[unsafe(no_mangle)]
extern "C" fn game_rules(h: u64) {
    with(h, |app| app.game.tick());
}

#[unsafe(no_mangle)]
extern "C" fn game_draw(h: u64, stress: i32) {
    with(h, |app| app.drawing.draw(&app.game, stress != 0));
}

#[unsafe(no_mangle)]
extern "C" fn game_turn(h: u64, dx: f32, dy: f32) {
    with(h, |app| app.game.turn(dx, dy));
}

#[unsafe(no_mangle)]
extern "C" fn game_jump(h: u64, toggle: i32) {
    with(h, |app| app.game.jump(toggle != 0));
}

#[unsafe(no_mangle)]
extern "C" fn game_move(h: u64, forward: f32, right: f32, up: f32) {
    with(h, |app| app.game.move_by(forward, right, up));
}

#[unsafe(no_mangle)]
extern "C" fn game_aim_at(h: u64, x: f32, y: f32, z: f32) {
    with(h, |app| app.game.aim_at(v3(x, y, z)));
}

#[unsafe(no_mangle)]
extern "C" fn game_pick(h: u64, shot: i32) {
    with(h, |app| app.game.pick(ShotKind::from_index(shot)));
}

#[unsafe(no_mangle)]
extern "C" fn game_fire(h: u64) -> i32 {
    with(h, |app| app.game.fire()).into()
}

#[unsafe(no_mangle)]
extern "C" fn game_read(h: u64, what: i32) -> f32 {
    with(h, |App { game, .. }| match what {
        0 => match game.phase {
            Phase::Settling(_) => 0.0,
            Phase::Playing => 1.0,
            Phase::Ending(_) => 2.0,
            Phase::Finished => 3.0,
        },
        1 => game.score,
        2 => game.stars() as f32,
        3 => game.shots_left as f32,
        4 => game.bombs_left as f32,
        5 => game.reload as f32,
        6 => game.live_parts() as f32,
        7 => phys::awake() as f32,
        8 => phys::broken() as f32,
        9 => game.cracked as f32,
        10 => game.ring.x,
        11 => game.ring.y,
        12 => game.ring.z,
        13 => game.dummies.len() as f32,
        14 => game.dummies_down() as f32,
        15 => game.eye.x,
        16 => game.eye.y,
        17 => game.eye.z,
        18 => game.yaw,
        19 => game.pitch,
        20 => u8::from(game.flying) as f32,
        _ => 0.0,
    })
}
