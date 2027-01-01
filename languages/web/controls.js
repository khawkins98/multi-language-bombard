// Inputs are sampled at the game's fixed tick rate. Only the resulting game
// actions go into the replay, including the decision to toggle flight.
export function movement(stage, ready, flying, player, fire) {
    const keys = new Set();
    const stick = document.getElementById("stick");
    const jump = document.getElementById("jump");
    const down = document.getElementById("descend");
    const locked = () => document.pointerLockElement === stage;
    let lastJump = -Infinity, drag = null, thumb = null, rise = null, sink = null;
    let x = 0, z = 0, yaw = 0, pitch = 0;

    function resetStick() {
        x = z = 0;
        thumb = null;
        stick.firstElementChild.style.removeProperty("translate");
    }
    function clear() {
        keys.clear();
        resetStick();
        drag = rise = sink = null;
        yaw = pitch = 0;
        lastJump = -Infinity;
    }
    function leap(now) {
        // A slow frame can delay handling a press. Measure the input itself.
        const toggle = now >= lastJump && now - lastJump <= 300;
        lastJump = toggle ? -Infinity : now;
        player("jump", toggle);
    }
    function look() {
        if (yaw || pitch) player("turn", yaw, pitch);
        yaw = pitch = 0;
    }
    function step() {
        look();
        if (!keys.size && thumb === null && rise === null && sink === null) return;
        const forward = z + Number(keys.has("w")) - Number(keys.has("s"));
        const right = x + Number(keys.has("d")) - Number(keys.has("a"));
        const air = flying();
        const up = air ? Number(keys.has(" ") || rise !== null) - Number(keys.has("shift") || sink !== null) : 0;
        if (forward || right || up) {
            const speed = (air ? 1 : 0.5) / Math.max(1, Math.hypot(forward, right));
            player("move", forward * speed, right * speed, up);
        }
    }

    addEventListener("keydown", (e) => {
        if (locked() && (e.key === "Escape" || e.key === "Tab")) document.exitPointerLock();
        if (!ready() || e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input:not([type="checkbox"]), select, textarea')) return;
        const k = e.key.toLowerCase();
        if (["w", "a", "s", "d", "shift"].includes(k)) {
            if (k !== "shift" && e.target.matches("button, input")) document.getElementById("view").focus();
            keys.add(k);
            if (k !== "shift") e.preventDefault();
            return;
        }
        if (e.target.matches("button, input")) return;
        const turn = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.015], ArrowDown: [0, -0.015] }[e.key];
        if (turn) player("turn", ...turn);
        else if (k === " ") {
            if (!e.repeat && !keys.has(k)) {
                keys.add(k);
                leap(e.timeStamp);
            }
        } else if (k === "f") {
            if (!e.repeat) fire();
        } else return;
        e.preventDefault();
    });
    addEventListener("keyup", e => keys.delete(e.key.toLowerCase()));
    addEventListener("blur", clear);
    document.addEventListener("pointerlockchange", () => {
        if (!locked()) clear();
        document.body.classList.toggle("locked", locked());
    });
    document.addEventListener("mousemove", e => {
        if (!locked() || !ready()) return;
        yaw += e.movementX * 0.0025;
        pitch -= e.movementY * 0.0025;
    });
    stage.addEventListener("pointerdown", e => {
        if (e.target.closest(".pane-hud") || !ready()) return;
        if (e.button === 2 || (locked() && e.button === 0)) {
            e.preventDefault();
            fire();
        } else if (e.button === 0 && !drag) {
            drag = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0 };
            stage.setPointerCapture(e.pointerId);
        }
    });
    stage.addEventListener("pointermove", e => {
        if (drag?.id !== e.pointerId || !ready()) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        const k = (e.pointerType === "touch" ? 2.4 : 1.5) / Math.min(innerWidth, innerHeight);
        yaw += dx * k;
        pitch -= dy * k;
        drag.travel += Math.hypot(dx, dy);
        drag.x = e.clientX;
        drag.y = e.clientY;
    });
    stage.addEventListener("pointerup", e => {
        if (drag?.id !== e.pointerId) return;
        const click = e.pointerType === "mouse" && drag.travel < 4;
        drag = null;
        // A click opts into mouse look. Dragging still works where lock is unavailable.
        if (click && ready()) {
            document.getElementById("view").focus();
            stage.requestPointerLock?.()?.catch(() => {});
        }
    });
    stage.addEventListener("lostpointercapture", e => {
        if (drag?.id === e.pointerId) drag = null;
    });

    function steer(e) {
        if (e.pointerId !== thumb) return;
        const box = stick.getBoundingClientRect();
        const dx = e.clientX - box.left - box.width / 2, dy = e.clientY - box.top - box.height / 2;
        const reach = box.width * 0.32;
        const distance = Math.max(reach, Math.hypot(dx, dy));
        x = dx / distance;
        z = -dy / distance;
        stick.firstElementChild.style.translate = `${x * reach}px ${-z * reach}px`;
    }
    stick.addEventListener("pointerdown", e => {
        if (!ready() || thumb !== null) return;
        thumb = e.pointerId;
        stick.setPointerCapture(thumb);
        steer(e);
    });
    stick.addEventListener("pointermove", steer);
    stick.addEventListener("lostpointercapture", e => { if (e.pointerId === thumb) resetStick(); });
    for (const button of [jump, down]) {
        button.addEventListener("pointerdown", e => {
            if (!ready()) return;
            e.preventDefault();
            button.setPointerCapture(e.pointerId);
            if (button === jump) {
                rise = e.pointerId;
                leap(e.timeStamp);
            } else sink = e.pointerId;
        });
        button.addEventListener("lostpointercapture", e => {
            if (e.pointerId === rise) rise = null;
            if (e.pointerId === sink) sink = null;
        });
    }
    jump.addEventListener("click", e => { if (!e.detail && ready()) leap(e.timeStamp); });
    down.addEventListener("click", e => { if (!e.detail && ready()) player("move", 0, 0, -1); });
    return { clear, step, look };
}
