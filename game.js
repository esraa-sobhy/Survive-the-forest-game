/* Frostbound: original small survival game. Keyboard, camera, resources and missions. */
'use strict';

// -----------------------------------------------------------------------------
// 01. Helpers and configuration
// -----------------------------------------------------------------------------
const $ = id => document.getElementById(id),
    clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
    TAU = Math.PI * 2;

const C = {
    snow: '#eef7fb',
    ice: '#9fdff3',
    darkIce: '#71a9c9',
    pine: '#486874',
    pine2: '#5f8691',
    wood: '#a17b5d',
    darkWood: '#5b4b3f',
    iron: '#6f8894',
    navy: '#29475b',
    orange: '#d9875a',
    coat: '#ca624f',
    skin: '#efc6a5',
    black: '#243542',
    yellow: '#ffd488'
};

const RECIPES = {
    fire: { title: 'FIRE PIT', req: { wood: 4, stone: 3 } },
    repair: { title: 'RANGER CABIN', req: { wood: 6, metal: 4 } },
    power: { title: 'GENERATOR', req: { fuel: 2, metal: 2 } },
    radio: { title: 'RADIO DESK', req: {} }
};

// -----------------------------------------------------------------------------
// 02. Renderer and game state
// -----------------------------------------------------------------------------
let R;
try {
    R = new Renderer($('world'));
}
catch (e) {
    $('error').textContent = e.message;
    $('start').disabled = true;
    $('story').disabled = true;
}

let scene = [],
    resources = [],
    obstacles = [],
    landmarks = [],
    state,
    player,
    mode = 'menu',
    t = 0,
    last = 0,
    keys = {},
    drag = null,
    cam = { yaw: .38, dist: 18, pitch: .83 },
    noticeUntil = 0,
    target = null,
    active = null,
    hudTime = 0;

const camp = { x: -4, z: 4 },
    cabin = { x: -5, z: -3 },
    generator = { x: 1, z: -4 },
    radio = { x: -5, z: -3 };

// The light stays above the pit as the camera moves.
const firePosition = [camp.x, 1.05, camp.z];

function fireIntensity(time) {
    return .95 + .12 * Math.sin(9 * time) + .06 * Math.sin(15 * time);
}

// One Space press launches a jump. The apex is about 1.75 world units.
const JUMP_SPEED = 6.2;
const GRAVITY = 11;
const RESOURCE_TOP = { rock: 1, scrap: 1.25, fuel: 1.25, tree: Infinity };
const CRATE_TOP = .805; // Snow cap center (.75) plus half its thickness (.11).
const VAULT_GAP = .45; // Space alone can clear a low object just beside the player.

// Frozen lake: the danger zone follows the outer ellipse of the 3D pond.
const FROZEN_LAKE = {
    x: 11,
    z: 6,
    radiusX: 5.05,
    radiusZ: 3.9,
    frostMultiplier: 3,
    healthMultiplier: 2
};

const kinds = {
    tree: { label: 'CHOP PINE', yield: 'wood', amount: 2, time: 1.25, reach: 2.05 },
    rock: { label: 'BREAK STONE', yield: 'stone', amount: 1, time: 1, reach: 1.95 },
    scrap: { label: 'BREAK FROZEN SCRAP', yield: 'metal', amount: 2, time: 1.35, reach: 2.0 },
    fuel: { label: 'RECOVER FUEL', yield: 'fuel', amount: 1, time: 1.1, reach: 1.95 }
};

// -----------------------------------------------------------------------------
// 03. 3D object construction helpers
// -----------------------------------------------------------------------------
const L = (p, r = [0, 0, 0]) => M.trs(p, [1, 1, 1], r);

function part(a, mesh, p, s, c, r = [0, 0, 0], tex = 'plain', rep = 1, shine = .08, glow = 0, parent = null) {
    let m = M.trs(p, s, r);
    if (parent)
        m = M.mul(parent, m);
    let q = { mesh, m, c, tex, rep, shine, glow };
    if (a)
        a.push(q);
    else
        R.draw(mesh, m, c, tex, rep, shine, glow);
    return q;
}

const B = (...a) => part(a[0], 'cube', ...a.slice(1)),
    Y = (...a) => part(a[0], 'cylinder', ...a.slice(1)),
    S = (...a) => part(a[0], 'sphere', ...a.slice(1)),
    K = (...a) => part(a[0], 'cone', ...a.slice(1)),
    X = (...a) => part(a[0], 'rock', ...a.slice(1)),
    O = (...a) => part(a[0], 'torus', ...a.slice(1));

function drawParts(a) {
    for (const p of a)
        R.draw(p.mesh, p.m, p.c, p.tex, p.rep, p.shine, p.glow);
}

function shade(a, x, z, rx, rz) {
    Y(a, [x, .028, z], [rx, .016, rz], '#b2cbd6');
}

function block(x, z, r, top = Infinity) {
    obstacles.push({ x, z, r, top });
}

function seeded(n) {
    let x = Math.sin(n * 127.1 + 19.7) * 43758.5453;
    return x - Math.floor(x);
}

// -----------------------------------------------------------------------------
// 04. Resource models
// -----------------------------------------------------------------------------
function pine(a, x, z, h = 3.8, cut = false) {
    shade(a, x, z, 1.6, 1.1);
    Y(a, [x, cut ? .22 : h * .27, z], [.35, cut ? .44 : h * .54, .35], C.wood, undefined, 'wood', 2);
    if (cut) {
        Y(a, [x, .45, z], [.36, .04, .36], '#d6b995');
        return;
    }
    for (let i = 0; i < 3; i++) {
        let y = h * (.40 + i * .23), w = h * (.67 - i * .17);
        K(a, [x, y, z], [w, h * .51, w], i % 2 ? C.pine2 : C.pine);
        K(a, [x, y + h * .15, z], [w * .84, h * .32, w * .84], C.snow);
    }
}

function ice(a, x, z, size = 1.3) {
    X(a, [x, .46, z], [size, .9, size * .8], C.ice, [.1, .7, .14], undefined, 1, .5);
    X(a, [x - .26, .59, z + .10], [size * .61, 1.16, size * .49], '#d4eff6', [.2, .3, .3], undefined, 1, .4);
}

function barrel(a, x, z) {
    Y(a, [x, .53, z], [.65, 1, .65], C.orange);
    for (let y of [.12, .9])
        Y(a, [x, y, z], [.7, .09, .7], C.black);
    Y(a, [x, 1.06, z], [.2, .10, .2], C.iron);
    B(a, [x, .55, z + .54], [.26, .18, .06], '#f6e1ae');
}

function makeResource(kind, x, z, i) {
    let r = { kind, x, z, i, dead: false, parts: [], after: [], radius: kind === 'tree' ? .60 : .57 };
    if (kind === 'tree') {
        pine(r.parts, x, z, 3.2 + seeded(i) * 1.35);
        pine(r.after, x, z, 2, true);
    }
    else if (kind === 'rock') {
        shade(r.parts, x, z, 1.75, 1.25);
        X(r.parts, [x, .46, z], [1.32, .95, 1.15], C.iron, [.1, i, .07]);
        X(r.parts, [x - .34, .35, z + .35], [.82, .70, .75], '#8799a2', [0, i + .7, 0]);
        X(r.parts, [x, .80, z - .1], [1.05, .23, .93], C.snow, [0, i, 0]);
    }
    else if (kind === 'scrap') {
        shade(r.parts, x, z, 1.8, 1.25);
        B(r.parts, [x, .23, z], [1.4, .45, .9], C.iron, [0, i, 0]);
        B(r.parts, [x + .2, .45, z], [.75, .20, .55], C.orange, [0, i + .4, .1]);
        ice(r.parts, x, z, 1.5);
    }
    else {
        barrel(r.parts, x, z);
        ice(r.parts, x + .25, z + .1, 1.1);
    }
    resources.push(r);
}

// -----------------------------------------------------------------------------
// 05. World layout and static obstacles
// -----------------------------------------------------------------------------
function makeWorld() {
    scene = [];
    resources = [];
    obstacles = [];
    // Continuous snow-covered terrain with icy patches, snowdrifts and a cleared path.
    B(scene, [0, -.51, 0], [39, 1, 36], C.snow, undefined, 'snow', 9);
    B(scene, [0, -.70, 0], [41, .4, 38], '#9ab7c5');
    for (let i = 0; i < 20; i++) {
        let x = (seeded(i + 51) - .5) * 36, z = (seeded(i + 72) - .5) * 32;
        if (Math.hypot(x + 4, z) < 8)
            continue;
        S(scene, [x, -.06, z], [2.4 + seeded(i) * 2, .20, 1.6 + seeded(i + 3)], '#dce9ee');
    }
    for (let i = 0; i < 8; i++) {
        let x = -3.4 + Math.sin(i * .36) * .9, z = 14 - i * 2.0;
        B(scene, [x, .016, z], [2.15, .022, 2.12], '#dce7eb', [0, .12 * Math.cos(i * .5), 0]);
    }
    // Far perimeter: mountains and dark spruce silhouette, distinct from harvestable trees.
    for (let i = 0; i < 18; i++) {
        let x = (i - 8.5) * 3.4, z = -20 - seeded(i + 112) * 7, h = 7 + seeded(i + 21) * 9;
        X(scene, [x, -1.1, z], [7, h, 7], '#829da9', [0, i, Math.PI]);
        K(scene, [x, h * .15, z], [7.4, h * .60, 6.8], '#b4cdd8');
    }
    for (let i = 0; i < 14; i++) {
        let x = i % 2 ? -21 : 21, z = -16 + Math.floor(i / 2) * 5;
        pine(scene, x, z, 4 + seeded(i + 9) * 2);
    }
    for (let i = 0; i < 9; i++)
        pine(scene, -17 + i * 4, -16.3, 3.8 + seeded(i + 83) * 2.0);
    // Ranger cabin, cutaway front and low side wall keeps the player visible.
    B(scene, [cabin.x, .15, cabin.z], [7.6, .30, 6.4], C.darkWood, undefined, 'wood', 5);
    B(scene, [cabin.x, .32, cabin.z], [7.2, .08, 6.0], '#e5cda6', undefined, 'wood', 5);
    B(scene, [cabin.x, 1.7, cabin.z - 3.05], [7.4, 3.0, .28], C.wood, undefined, 'wood', 5);
    B(scene, [cabin.x - 3.6, 1.70, cabin.z], [.28, 3.0, 6.1], C.wood, undefined, 'wood', 5);
    for (let i = 0; i < 4; i++)
        B(scene, [cabin.x, 1 + i * .63, cabin.z - 2.86], [7.2, .085, .09], C.darkWood);
    for (let x of [-8.45, -1.55])
        for (let z of [-5.95, -.1])
            B(scene, [x, 1.9, z], [.32, 3.5, .33], C.darkWood);
    for (let x of [-7.5, -2.5]) {
        B(scene, [x, 2.05, -5.84], [1.25, 1.30, .08], C.darkWood);
        B(scene, [x, 2.05, -5.78], [1.02, 1.07, .07], C.ice, undefined, undefined, undefined, .55);
        B(scene, [x, 2.05, -5.73], [.08, 1.1, .08], C.darkWood);
        B(scene, [x, 2.05, -5.73], [1.1, .08, .08], C.darkWood);
    }
    // Back half roof and snowy rafters.
    B(scene, [-5, 3.46, -5.17], [7.9, .22, 2.45], '#506a7c', [.28, 0, 0]);
    B(scene, [-5, 3.62, -5.17], [8, .13, 2.49], C.snow, [.28, 0, 0]);
    // Bed, cabinet, desk, battery radio.
    B(scene, [-7.15, .57, -3.7], [1.5, .44, 2.45], C.darkWood);
    B(scene, [-7.15, .88, -3.7], [1.42, .28, 2.28], '#668d9e');
    B(scene, [-7.15, 1.05, -4.43], [1.23, .24, .65], C.snow);
    B(scene, [-3.45, 1.12, -4.9], [2, .15, .8], C.wood, undefined, 'wood');
    for (let x of [-4.2, -2.7])
        B(scene, [x, .69, -4.9], [.18, .9, .65], C.darkWood);
    B(scene, [-3.45, 1.48, -4.9], [.88, .55, .42], C.navy);
    B(scene, [-3.45, 1.53, -4.66], [.54, .2, .045], '#748e94');
    B(scene, [-3.73, 1.96, -5.03], [.045, .78, .045], C.iron, [0, 0, -.2]);
    // Cabin details: chimney, lantern and sign for a stronger silhouette.
    B(scene, [-1.95, 2.25, -5.22], [.55, 2.1, .55], C.darkWood);
    B(scene, [-1.95, 3.45, -5.22], [.82, .26, .82], C.iron);
    for (let x of [-5.76, -4.24])
        B(scene, [x, 1.33, -.18], [.14, 2.05, .14], C.darkWood);
    B(scene, [-5, 2.39, -.18], [1.66, .14, .14], C.darkWood);
    B(scene, [-2.08, 2.38, -5.14], [.18, .18, .18], '#f2d0a0');
    S(scene, [-2.08, 2.38, -5.14], [.10, .10, .08], '#ffe7bb', undefined, undefined, undefined, .1, .45);
    B(scene, [-6.9, 2.62, -5.52], [1.45, .34, .09], C.navy);
    // Broken boards and snow inside cabin (removed by repair).
    // Generator on exterior concrete pad and small cable conduit.
    B(scene, [1, .09, -4], [2.6, .18, 2.2], '#a4b6c1');
    B(scene, [1, .71, -4], [1.65, 1.05, 1.05], C.iron);
    B(scene, [1, 1.23, -4], [1.76, .16, 1.14], C.orange);
    B(scene, [1, .76, -3.43], [1.28, .56, .09], C.navy);
    for (let k = 0; k < 4; k++)
        B(scene, [.55 + k * .28, .75, -3.36], [.10, .43, .07], C.iron);
    B(scene, [1.62, 1.4, -4], [.25, .24, .26], C.darkWood);
    B(scene, [-.6, .09, -4], [1.6, .13, .14], C.darkWood);
    // Fire pit near entrance, logs plus stone ring.
    for (let i = 0; i < 9; i++) {
        let a = i * TAU / 9;
        X(scene, [camp.x + Math.cos(a) * .68, .16, camp.z + Math.sin(a) * .68], [.46, .34, .48], C.iron, [0, i, .13]);
    }
    B(scene, [camp.x, .08, camp.z], [1.2, .06, 1.2], '#6f7d83');
    // Frozen vehicle wreck in east area; original design, no external assets.
    let vx = 9, vz = -8;
    shade(truckParts, vx, vz, 5, 3);
    B(truckParts, [vx, .80, vz], [4.2, .93, 2], C.orange);
    B(truckParts, [vx - .5, 1.52, vz], [2.1, .78, 1.85], C.iron);
    B(truckParts, [vx - .5, 1.98, vz], [2.18, .15, 1.9], C.snow);
    B(truckParts, [vx - .5, 1.55, vz + 1], [1.65, .54, .05], C.darkIce, undefined, undefined, undefined, .45);
    B(truckParts, [vx + 1.12, 1.31, vz], [1.6, .18, 2.05], C.snow);
    for (let x of [vx - 1.3, vx + 1.35])
        for (let z of [vz - 1.03, vz + 1.03]) {
            Y(truckParts, [x, .48, z], [.96, .35, .96], C.black, [Math.PI / 2, 0, 0]);
            Y(truckParts, [x, .48, z + (z > vz ? .2 : -.2)], [.45, .05, .45], C.iron, [Math.PI / 2, 0, 0]);
        }
    for (let z of [vz - .65, vz + .65])
        B(truckParts, [vx + 2.13, .86, z], [.09, .3, .43], '#eee0ae');
    block(vx, vz, 2.1);
    // Icy pond to the right of the camp; walkable but visually distinct.
    Y(scene, [FROZEN_LAKE.x, .04, FROZEN_LAKE.z], [FROZEN_LAKE.radiusX * 2, .035, FROZEN_LAKE.radiusZ * 2], '#9bc9df', undefined, undefined, undefined, .6);
    Y(scene, [11, .077, 6], [8.8, .02, 6.8], '#b7ddeb', undefined, 'ice', 2, .55);
    for (let i = 0; i < 7; i++)
        B(scene, [8 + seeded(i) * 6, .105, 4 + seeded(i + 70) * 4], [1.7, .015, .035], '#e9f7fc', [0, i * .9, 0]);
    // Supply crates and paths.
    for (let [x, z] of [[4, -8], [5, -9], [13, -9], [-10, -8], [-10, 10]]) {
        B(scene, [x, .36, z], [.76, .72, .76], C.wood, [0, .15, 0], 'wood', 2);
        B(scene, [x, .75, z], [.81, .11, .80], C.snow);
        block(x, z, .48, CRATE_TOP);
    }
    // Resource locations; adequate surplus for all missions.
    [[-11, 5], [-13, 1], [-13, -4], [-10, -6], [-14, 8], [-9, 11], [-15, -10], [-10, -12]].forEach(([x, z], i) => makeResource('tree', x, z, i));
    [[3, 7], [6, 10], [8, 2], [13, 10], [3, 12]].forEach(([x, z], i) => makeResource('rock', x, z, i + 12));
    [[5, -6], [12, -4], [13, -12], [6, -12], [15, 0]].forEach(([x, z], i) => makeResource('scrap', x, z, i + 25));
    [[11, -10], [6, -9], [13, -7]].forEach(([x, z], i) => makeResource('fuel', x, z, i + 40));
    // Obstacles are simple circles or wall rectangles; the front of the cabin stays open.
    obstacles.push({ rect: [-8.9, -8.3, -6.3, .15] }, { rect: [-8.8, -1.3, -6.3, -5.6] }, { rect: [-7.95, -6.35, -5.05, -2.35] }, { rect: [-4.55, -2.4, -5.45, -4.4] });
    block(generator.x, generator.z, .9);
}

// -----------------------------------------------------------------------------
// 06. Game lifecycle and menus
// -----------------------------------------------------------------------------
function reset() {
    resources.forEach(r => r.dead = false);
    player = { x: -2, z: 6, y: 0, vy: 0, angle: 0, walk: 0, moving: false, airborne: false, vault: null };
    state = {
        wood: 0,
        stone: 0,
        metal: 0,
        fuel: 0,
        warm: 100,
        health: 100,
        stage: 0,
        fire: false,
        repaired: false,
        power: false,
        rescue: false,
        work: null,
        elapsed: 0
    };
    cam = { yaw: .38, dist: 18, pitch: .83 };
    active = null;
    target = null;
    keys = {};
    noticeUntil = 0;
    $('notice').classList.add('hidden');
}

function start() {
    reset();
    mode = 'play';
    $('overlay').classList.add('hidden');
    $('overlay').classList.remove('center');
    $('hud').classList.remove('hidden');
    let seq = $('introSequence');
    if (seq)
        seq.classList.remove('hidden');
    let meta = $('menuMeta');
    if (meta)
        meta.classList.remove('hidden');
    target = wanted();
    active = nearestAction();
    $('world').focus();
    updateHUD();
}

function displayOverlay(title, subtitle, text, button) {
    $('overlay').classList.remove('hidden');
    $('overlay').classList.add('center');
    document.querySelector('.menu h1').textContent = title;
    document.querySelector('.menu h3').textContent = subtitle;
    $('menuText').textContent = text;
    $('start').innerHTML = button + ' <span>→</span>';
    let seq = $('introSequence');
    if (seq)
        seq.classList.add('hidden');
    let meta = $('menuMeta');
    if (meta)
        meta.classList.add('hidden');
    $('hud').classList.add('hidden');
}

function pause() {
    if (mode !== 'play')
        return;
    mode = 'paused';
    keys = {};
    state.work = null;
    displayOverlay('PAUSED', 'STAY WARM', 'Your expedition is on hold. Return to camp whenever you are ready.', 'RESUME');
}

function resume() {
    mode = 'play';
    $('overlay').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('world').focus();
    updateHUD();
}

function end(win) {
    mode = win ? 'won' : 'lost';
    keys = {};
    state.work = null;
    displayOverlay(win ? 'RESCUED' : 'FROZEN', win ? 'MISSION COMPLETE' : 'EXPEDITION FAILED', win ? 'Shelter restored. Generator online. Your rescue beacon is transmitting. You survived the storm!' : 'You ran out of warmth and health. Stay near your campfire to recover and try again.', 'PLAY AGAIN');
}

// -----------------------------------------------------------------------------
// 07. Missions, targets and interaction
// -----------------------------------------------------------------------------
function msg(s) {
    $('notice').textContent = s;
    $('notice').classList.remove('hidden');
    noticeUntil = t + 2.5;
}

function distance(o) {
    return Math.hypot(player.x - o.x, player.z - o.z);
}

function available() {
    return resources.filter(r => !r.dead).map(r => ({ ...r, ref: r, action: kinds[r.kind].label, time: kinds[r.kind].time, reach: 2.85 }));
}

function actionList() {
    let a = available();
    if (state.stage === 1 && state.wood >= 4 && state.stone >= 3)
        a.push({ ...camp, kind: 'fire', action: 'LIGHT CAMPFIRE', reach: 2.65, time: 1.5 });
    if (state.stage === 2 && state.wood >= 6 && state.metal >= 4)
        a.push({ x: -4.6, z: .65, kind: 'repair', action: 'REBUILD SHELTER', reach: 2.75, time: 2.2 });
    if (state.stage === 3 && state.fuel >= 2 && state.metal >= 2)
        a.push({ ...generator, kind: 'power', action: 'REPAIR GENERATOR', reach: 2.65, time: 2 });
    if (state.stage === 4)
        a.push({ x: -3.5, z: -3.75, kind: 'radio', action: 'SEND RESCUE SIGNAL', reach: 2.25, time: 2 });
    return a;
}

function wanted() {
    let type = state.stage === 0 ? 'tree' : state.stage === 1 ? (state.stone < 3 ? 'rock' : 'fire') : state.stage === 2 ? (state.wood < 6 ? 'tree' : state.metal < 4 ? 'scrap' : 'repair') : state.stage === 3 ? (state.fuel < 2 ? 'fuel' : state.metal < 2 ? 'scrap' : 'power') : 'radio';
    if (type === 'fire' && state.wood < 4)
        type = 'tree';
    return actionList().filter(a => a.kind === type).sort((a, b) => distance(a) - distance(b))[0] || null;
}

function same(a, b) {
    return a && b && a.kind === b.kind && a.x === b.x && a.z === b.z;
}

// Physical key codes support different keyboard layouts, including Arabic.
const movementKeys = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ']);

function inputKey(e) {
    return ({
        KeyW: 'w',
        KeyA: 'a',
        KeyS: 's',
        KeyD: 'd',
        KeyE: 'e',
        Space: ' ',
        ShiftLeft: 'shift',
        ShiftRight: 'shift',
        Escape: 'escape'
    })[e.code] || String(e.key || '').toLowerCase();
}

function nearestAction() {
    const nearby = actionList().filter(a => distance(a) <= a.reach);
    const goal = wanted();
    return nearby.find(a => same(a, goal)) || nearby.sort((a, b) => distance(a) - distance(b))[0] || null;
}

function blockedReason() {
    const sites = [{ ...camp, kind: 'fire', done: state.fire, stage: 1 }, { x: -4.6, z: .65, kind: 'repair', done: state.repaired, stage: 2 }, { ...generator, kind: 'power', done: state.power, stage: 3 }, { x: -3.5, z: -3.75, kind: 'radio', done: state.rescue, stage: 4 }];
    const site = sites.filter(a => distance(a) < 3.0).sort((a, b) => distance(a) - distance(b))[0];
    if (!site)
        return null;
    if (site.done)
        return site.kind === 'fire' ? 'Campfire is lit. Stay here to warm up.' : 'Already completed!';
    const req = RECIPES[site.kind].req;
    const missing = Object.entries(req).filter(([k, n]) => state[k] < n).map(([k, n]) => `${n - state[k]} more ${k === 'metal' ? 'scrap' : k}`);
    if (missing.length)
        return 'Need ' + missing.join(' + ') + '.';
    if (state.stage !== site.stage)
        return 'Complete the current objective first.';
    return null;
}

function requestWork() {
    if (mode !== 'play' || state.work)
        return;
    active = nearestAction();
    if (!active) {
        msg(blockedReason() || 'Move closer to the marked object, then press E.');
        updateHUD();
        return;
    }
    state.work = { a: active, progress: 0 };
    player.moving = false;
    player.angle = Math.atan2(player.x - active.x, player.z - active.z);
    updateHUD();
}

function cancelWork() {
    if (state.work) {
        state.work = null;
        msg('Work cancelled. Press E to try again.');
    }
}

// -----------------------------------------------------------------------------
// 08. Resource requirements and task completion
// -----------------------------------------------------------------------------
function needHTML(req) {
    let map = {
        wood: ['🪵', 'WOOD'],
        stone: ['🪨', 'STONE'],
        metal: ['🔩', 'SCRAP'],
        fuel: ['🛢', 'FUEL']
    };
    return Object.entries(req).map(([k, v]) => {
        let have = state ? state[k] : 0, done = have >= v;
        return `<span class="pill ${done ? 'done' : 'need'}">${map[k][0]} ${map[k][1]} ${Math.min(have, v)}/${v}</span>`;
    }).join('') || '<span class="pill done">Ready</span>';
}

function siteInfo(kind) {
    if (kind === 'fire')
        return state.fire ? { title: 'FIRE PIT', sub: 'Campfire lit · Warm zone' } : { title: 'FIRE PIT', sub: 'Need ' + Object.entries(RECIPES.fire.req).map(([k, v]) => `${v} ${k.toUpperCase()}`).join(' · ') };
    if (kind === 'repair')
        return state.repaired ? { title: 'RANGER CABIN', sub: 'Shelter restored' } : { title: 'RANGER CABIN', sub: 'Need ' + Object.entries(RECIPES.repair.req).map(([k, v]) => `${v} ${k === 'metal' ? 'SCRAP' : k.toUpperCase()}`).join(' · ') };
    if (kind === 'power')
        return state.power ? { title: 'GENERATOR', sub: 'Power online' } : { title: 'GENERATOR', sub: 'Need ' + Object.entries(RECIPES.power.req).map(([k, v]) => `${v} ${k === 'metal' ? 'SCRAP' : k.toUpperCase()}`).join(' · ') };
    if (kind === 'radio')
        return { title: 'RADIO DESK', sub: state.power ? 'Ready to send rescue signal' : 'Need generator power first' };
    return { title: '', sub: '' };
}

function finish(a) {
    if (a.ref) {
        if (a.ref.dead)
            return;
        a.ref.dead = true;
        let k = kinds[a.kind];
        state[k.yield] += k.amount;
        msg('+' + k.amount + ' ' + k.yield.toUpperCase());
        if (state.stage === 0 && state.wood >= 4) {
            state.stage = 1;
            msg('New objective: build a campfire');
        }
    }
    else if (a.kind === 'fire' && state.wood >= 4 && state.stone >= 3) {
        state.wood -= 4;
        state.stone -= 3;
        state.fire = true;
        state.warm = Math.max(70, state.warm);
        state.stage = 2;
        msg('Campfire lit! Return here to warm up.');
    }
    else if (a.kind === 'repair' && state.wood >= 6 && state.metal >= 4) {
        state.wood -= 6;
        state.metal -= 4;
        state.repaired = true;
        state.stage = 3;
        msg('Shelter restored!');
    }
    else if (a.kind === 'power' && state.fuel >= 2 && state.metal >= 2) {
        state.fuel -= 2;
        state.metal -= 2;
        state.power = true;
        state.stage = 4;
        msg('Generator online. Use the radio inside.');
    }
    else if (a.kind === 'radio' && state.power) {
        state.rescue = true;
        end(true);
    }
    state.work = null;
    updateHUD();
}

// -----------------------------------------------------------------------------
// 09. Collision detection, movement and survival
// -----------------------------------------------------------------------------
// Find the highest surface under the player's footprint. Infinity marks
// a solid barrier, including walls, trees, the truck and the generator.
function obstacleHeight(x, z) {
    if (state?.repaired && ((Math.abs(x + 1.52) < .39 && z > -6 && z < -.4) || (x > -8.5 && x < -6.3 && Math.abs(z + .10) < .4)))
        return Infinity;
    let top = 0;
    for (let o of obstacles) {
        if (o.rect) {
            let [l, r, b, f] = o.rect;
            if (x > l - .29 && x < r + .29 && z > b - .29 && z < f + .29)
                return Infinity;
        }
        else if (Math.hypot(x - o.x, z - o.z) < o.r + .3)
            top = Math.max(top, o.top);
    }
    for (const r of resources) {
        if (r.dead || Math.hypot(x - r.x, z - r.z) >= r.radius + .29)
            continue;
        top = Math.max(top, RESOURCE_TOP[r.kind]);
    }
    return top;
}

function blocked(x, z, feetY) {
    return feetY < obstacleHeight(x, z);
}

// With no movement key, aim just past the closest low object. Do not
// pull the player into another obstacle or past the edge of the map.
function nearbyLanding() {
    let best = null, closest = VAULT_GAP;
    function consider(o, radius, top) {
        if (!Number.isFinite(top)) return;
        const dx = o.x - player.x, dz = o.z - player.z;
        const distance = Math.hypot(dx, dz);
        const gap = distance - radius;
        if (gap < 0 || gap > closest) return;
        const x = o.x + dx / distance * (radius + .18);
        const z = o.z + dz / distance * (radius + .18);
        if (Math.abs(x) > 17.6 || z < -15 || z > 15.6 || blocked(x, z, 0)) return;
        closest = gap;
        best = { x, z, startX: player.x, startZ: player.z, top };
    }
    for (const o of obstacles)
        if (!o.rect) consider(o, o.r + .3, o.top);
    for (const r of resources)
        if (!r.dead) consider(r, r.radius + .29, RESOURCE_TOP[r.kind]);
    return best;
}

function advanceVault() {
    const target = player.vault;
    if (player.y < target.top && player.vy > 0) return;
    // Travel between the two points where the feet clear the obstacle.
    // At the apex vertical speed is zero, so the player is halfway across.
    const crossingSpeed = Math.sqrt(JUMP_SPEED ** 2 - 2 * GRAVITY * target.top);
    const u = clamp(.5 - player.vy / (2 * crossingSpeed), 0, 1);
    const progress = u * u * (3 - 2 * u);
    const dx = target.x - target.startX, dz = target.z - target.startZ;
    const x = target.startX + dx * progress, z = target.startZ + dz * progress;
    if (blocked(x, z, player.y)) {
        player.vault = null;
        return;
    }
    player.angle = Math.atan2(-dx, -dz);
    player.x = x;
    player.z = z;
    if (u === 1) player.vault = null;
}

function updateHeight(dt) {
    const top = obstacleHeight(player.x, player.z);
    const floor = Number.isFinite(top) ? top : 0;
    // Integrate constant acceleration, then land on the surface below.
    // Walking off an edge or harvesting the rock removes its support.
    player.y += player.vy * dt - .5 * GRAVITY * dt * dt;
    player.vy -= GRAVITY * dt;
    player.airborne = player.y > floor;
    if (!player.airborne) {
        player.y = floor;
        player.vy = 0;
        player.vault = null;
    }
}

// Check the player's world position against the lake's elliptical boundary.
function isOnFrozenLake(x, z) {
    const dx = (x - FROZEN_LAKE.x) / FROZEN_LAKE.radiusX;
    const dz = (z - FROZEN_LAKE.z) / FROZEN_LAKE.radiusZ;
    return dx * dx + dz * dz <= 1;
}

function updateSurvival(dt) {
    const inside = state.repaired && Math.abs(player.x - cabin.x) < 3.35 && Math.abs(player.z - cabin.z) < 2.7;
    const nearFire = state.fire && distance(camp) < 3.0;
    const onLake = isOnFrozenLake(player.x, player.z);
    const coldLoss = (keys.shift ? 3.9 : 3.2) + (state.stage >= 2 ? .5 : 0);
    const frostMultiplier = onLake ? FROZEN_LAKE.frostMultiplier : 1;
    const healthMultiplier = onLake ? FROZEN_LAKE.healthMultiplier : 1;

    // Recovery remains unchanged at the fire and inside the repaired shelter.
    if (nearFire) {
        state.warm = clamp(state.warm + dt * 22, 0, 100);
    } else if (inside) {
        state.warm = clamp(state.warm + dt * 11, 0, 100);
    } else {
        state.warm = clamp(state.warm - dt * coldLoss * frostMultiplier, 0, 100);
    }

    // Health is affected only when the survivor's Frost meter is critically low.
    if (state.warm <= 0) {
        state.health = Math.max(0, state.health - dt * 8.5 * healthMultiplier);
    } else if (state.warm < 22) {
        state.health = Math.max(0, state.health - dt * 2.2 * healthMultiplier);
    } else if (nearFire || inside) {
        state.health = Math.min(100, state.health + dt * 5.5);
    }
}

function update(dt) {
    if (mode !== 'play')
        return;
    state.elapsed += dt;
    let fw = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0),
        side = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0),
        v = [Math.cos(cam.yaw) * side - Math.sin(cam.yaw) * fw, -Math.sin(cam.yaw) * side - Math.cos(cam.yaw) * fw],
        m = state.work ? 0 : Math.hypot(...v);
    if (keys.jumpPressed && !state.work && player.vy === 0 &&
        player.y === obstacleHeight(player.x, player.z)) {
        player.vy = JUMP_SPEED;
        player.vault = !m && player.y === 0 ? nearbyLanding() : null;
    }
    keys.jumpPressed = false;
    // Manual steering always takes priority over the assisted crossing.
    if (m || state.work) player.vault = null;
    if (player.vault) advanceVault();
    player.moving = m > 0;
    if (m) {
        let speed = (keys.shift ? 5.4 : 3.8) * dt / m;
        let nx = clamp(player.x + v[0] * speed, -17.6, 17.6),
            nz = clamp(player.z + v[1] * speed, -15, 15.6);
        if (!blocked(nx, player.z, player.y))
            player.x = nx;
        if (!blocked(player.x, nz, player.y))
            player.z = nz;
        player.angle = Math.atan2(-v[0], -v[1]);
        player.walk += dt * (keys.shift ? 12 : 9);
    }
    updateHeight(dt);
    updateSurvival(dt);
    if (state.health === 0) {
        end(false);
        return;
    }
    active = nearestAction();
    target = wanted();
    if (state.work) {
        const job = state.work.a;
        if (distance(job) > job.reach || !actionList().some(a => same(a, job))) {
            cancelWork();
        }
        else {
            state.work.progress += dt;
            player.angle = Math.atan2(player.x - job.x, player.z - job.z);
            if (state.work.progress >= job.time) {
                finish(job);
                active = mode === 'play' ? nearestAction() : null;
                target = mode === 'play' ? wanted() : null;
            }
        }
    }
    if (t > noticeUntil)
        $('notice').classList.add('hidden');
    if (t - hudTime > .08) {
        updateHUD();
        hudTime = t;
    }
}

// -----------------------------------------------------------------------------
// 10. Character and environment animation
// -----------------------------------------------------------------------------
function drawPlayer() {
    let p = player,
        baseY = Math.abs(p.x - cabin.x) < 3.6 && Math.abs(p.z - cabin.z) < 3 ? .36 : 0,
        step = p.moving ? Math.sin(p.walk) * .65 : 0,
        bob = p.moving ? Math.abs(Math.sin(p.walk)) * .035 : 0,
        g = L([p.x, p.y + bob + baseY, p.z], [0, p.angle, 0]);
    // Spread the legs and counter-swing the arms near the top of a jump.
    const lift = p.airborne ? clamp(1 - (p.vy / JUMP_SPEED) ** 2, 0, 1) : 0;
    const stride = step * (1 - lift) + .68 * lift;
    shade(null, p.x, p.z, .9, .67);
    let b = (q, s, c, r) => B(null, q, s, c, r, undefined, undefined, .15, 0, g),
        s = (q, d, c) => S(null, q, d, c, undefined, undefined, undefined, .12, 0, g);
    s([0, 1.06, 0], [.78, .78, .54], C.coat);
    b([0, .91, 0], [.65, .28, .50], C.coat);
    b([0, .87, 0], [.67, .12, .54], C.black);
    b([0, 1.17, .31], [.60, .57, .24], C.navy);
    b([0, 1.21, .46], [.45, .22, .075], '#6d8b94');
    b([0, 1.14, -.285], [.045, .55, .04], '#edc6a0');
    s([0, 1.63, 0], [.75, .74, .68], C.coat);
    s([0, 1.61, -.23], [.52, .54, .26], '#dbc6b0');
    s([0, 1.61, -.34], [.41, .39, .17], C.skin);
    b([0, 1.0, .28], [.42, .5, .16], '#55717a');
    b([0, 1.31, -.12], [.56, .08, .16], '#e8d8b6');
    for (let i of [-1, 1]) {
        s([i * .10, 1.65, -.415], [.052, .066, .035], C.black);
        let leg = M.mul(g, L([i * .18, .76, 0], [i * stride, 0, 0]));
        B(null, [0, -.24, 0], [.25, .47, .30], C.navy, undefined, undefined, undefined, .1, 0, leg);
        B(null, [0, -.55, -.065], [.32, .22, .45], C.black, undefined, undefined, undefined, .1, 0, leg);
        let swing = state.work ? (i === 1 ? 1.7 + Math.sin(t * 13) * .85 : .75) : -i * stride;
        let arm = M.mul(g, L([i * .42, 1.29, 0], [swing, 0, i * .12]));
        S(null, [0, -.20, 0], [.27, .51, .28], C.coat, undefined, undefined, undefined, .1, 0, arm);
        S(null, [0, -.46, 0], [.25, .27, .24], C.black, undefined, undefined, undefined, .1, 0, arm);
        if (i === 1 && state.work) {
            let kind = state.work.a.kind;
            if (['tree', 'rock', 'scrap', 'fuel'].includes(kind)) {
                Y(null, [0, -.64, -.02], [.075, .60, .075], C.wood, undefined, undefined, undefined, .1, 0, arm);
                B(null, [0, -.91, -.02], [kind === 'tree' ? .36 : .42, .20, .13], C.iron, undefined, undefined, undefined, .45, 0, arm);
            }
            else {
                B(null, [0, -.62, -.04], [.11, .43, .11], C.iron, undefined, undefined, undefined, .4, 0, arm);
                B(null, [0, -.82, -.04], [.32, .14, .14], C.iron, undefined, undefined, undefined, .4, 0, arm);
            }
        }
    }
}

function drawCamp() {
    if (!state.repaired) {
        for (let i = 0; i < 3; i++)
            B(null, [-2.1 + i * .42, .24 + i * .11, -.35], [1.40, .17, .18], C.wood, [.25, i * .5, .2]);
        S(null, [-4.3, .37, -1.8], [1.8, .26, 1.05], C.snow);
    }
    else {
        for (let z of [-5.6, -4.8, -4, -3.2, -2.4, -1.6, -.8])
            B(null, [-1.52, .78, z], [.25, .91, .78], C.wood, undefined, 'wood');
        for (let i = 0; i < 2; i++)
            B(null, [-7.85 + i * .8, .75, -.10], [.76, .91, .24], C.wood, undefined, 'wood');
        S(null, [-3.45, 1.56, -4.66], [.1, .1, .06], '#97e8bb', undefined, undefined, undefined, .1, .4);
    }
    if (state.fire) {
        for (let i = 0; i < 4; i++)
            Y(null, [camp.x, .15 + i * .035, camp.z], [.20, .96, .20], C.darkWood, [Math.PI / 2, 0, i * 1.3]);
        for (let i = 0; i < 5; i++) {
            let h = .42 + .19 * Math.sin(t * 9 + i * 1.9);
            K(null, [camp.x + (i - 2) * .14, .34 + h / 2, camp.z + Math.sin(i) * .12], [.35, h, .35], i % 2 ? '#f5b450' : '#f17a35', [0, 0, Math.sin(t * 5 + i) * .12], undefined, 1, 0, .6);
            let q = (t * .8 + i * .2) % 1;
            S(null, [camp.x + q * .4 + Math.sin(i + t) * .13, .85 + q * 2.2, camp.z], [.08 + q * .19, .08 + q * .19, .08 + q * .19], '#d6dde1', undefined, undefined, undefined, 0, .05);
        }
    }
    S(null, [1.58, 1.39, -3.64], [.16, .16, .16], state.power ? '#8de9a8' : '#b95b50', undefined, undefined, undefined, .1, state.power ? .8 : .2);
    if (state.power) {
        for (let i = 0; i < 3; i++) {
            let q = (t * .85 + i * .3) % 1;
            S(null, [1.65 + q * .2, 1.7 + q * .6, -4], [.08 + q * .12, .08 + q * .12, .08 + q * .12], '#c8d5da');
        }
    }
    if (state.work) {
        let a = state.work.a;
        for (let i = 0; i < 4; i++) {
            let q = (t * 3 + i * .25) % 1;
            X(null, [a.x + Math.cos(i * 2) * q * .9, .65 + Math.sin(q * Math.PI) * .6, a.z + Math.sin(i * 2) * q * .9], [.11, .14, .10], a.kind === 'tree' ? C.wood : C.ice, [q * 5, i, q]);
        }
    }
}

// -----------------------------------------------------------------------------
// 11. Camera, rendering and world-space labels
// -----------------------------------------------------------------------------
function render() {
    if (!R)
        return;
    let look = mode === 'menu' ? [-1, 0, -1] : [player.x, .8, player.z];
    let eye = V.add(look, [Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist, Math.sin(cam.pitch) * cam.dist, Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist]);
    R.begin(eye, look, firePosition, state.fire ? fireIntensity(t) : 0);
    drawParts(scene);
    drawParts(truckParts);
    for (let r of resources)
        drawParts(r.dead ? r.after : r.parts);
    drawCamp();
    if (mode !== 'menu')
        drawPlayer();
    if (mode === 'play' && target) {
        let a = target;
        O(null, [a.x, .1, a.z], [2.15, 1, 2.15], C.yellow, undefined, undefined, 1, .1, .35);
        K(null, [a.x, 3.4 + Math.sin(t * 3) * .2, a.z], [.35, .56, .35], C.yellow, [Math.PI, 0, 0], undefined, 1, .1, .5);
    }
    renderLabels();
    drawSnow();
}

function renderLabels() {
    let out = $('labels');
    if (mode !== 'play') {
        out.innerHTML = '';
        return;
    }
    let list = [];
    let fire = siteInfo('fire');
    list.push({
        x: camp.x,
        z: camp.z,
        y: 1.95,
        html: `<div class="m-title">${fire.title}</div><div class="m-sub">${state.fire ? 'Warm zone active' : needHTML(RECIPES.fire.req)}</div>`
    });
    let cab = siteInfo('repair');
    list.push({
        x: cabin.x,
        z: cabin.z,
        y: 4.15,
        html: `<div class="m-title">${cab.title}</div><div class="m-sub">${state.repaired ? 'Shelter restored' : needHTML(RECIPES.repair.req)}</div>`
    });
    let gen = siteInfo('power');
    list.push({
        x: generator.x,
        z: generator.z,
        y: 2.3,
        html: `<div class="m-title">${gen.title}</div><div class="m-sub">${state.power ? 'Power online' : needHTML(RECIPES.power.req)}</div>`
    });
    list.push({
        x: -3.5,
        z: -3.75,
        y: 2.85,
        html: `<div class="m-title">RADIO DESK</div><div class="m-sub">${state.power ? 'Send rescue signal' : 'Need generator power first'}</div>`
    });
    list.push({
        x: 10,
        z: -8,
        y: 2.8,
        html: `<div class="m-title">FROZEN WRECK</div><div class="m-sub">Break ice for scrap & fuel</div>`
    });
    if (target) {
        list.push({
            ...target,
            y: target.kind === 'tree' ? 4.6 : target.kind === 'repair' ? 2.3 : target.kind === 'radio' ? 3.0 : 2.15,
            html: `<div class="m-title">◆ ${target.action}</div><div class="m-sub">${Math.ceil(distance(target))} m away</div>`,
            target: true
        });
    }
    out.innerHTML = list.map(o => {
        let p = R.project([o.x, o.y, o.z]);
        if (!p)
            return '';
        return `<div class="marker${o.target ? ' target' : ''}" style="left:${p[0]}px;top:${p[1]}px">${o.html}</div>`;
    }).join('');
}

// -----------------------------------------------------------------------------
// 12. Snow particle effect
// -----------------------------------------------------------------------------
const snowflakes = Array.from({ length: 110 }, (_, i) => ({
    x: seeded(i + 300),
    y: seeded(i + 500),
    s: 1 + seeded(i + 800) * 2.0,
    v: .015 + seeded(i + 900) * .04
}));

function drawSnow() {
    let c = $('snow'), w = c.clientWidth, h = c.clientHeight;
    if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
    }
    let g = c.getContext('2d');
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.72)';
    for (let f of snowflakes) {
        let x = ((f.x + t * f.v * .7) % 1) * w, y = ((f.y + t * f.v) % 1) * h;
        g.beginPath();
        g.arc(x, y, f.s, 0, TAU);
        g.fill();
    }
}

// -----------------------------------------------------------------------------
// 13. Mission progress and HUD
// -----------------------------------------------------------------------------
function mission() {
    let n = state.stage;
    let rows = [
        ['Gather firewood', 'Chop the marked pine trees and collect 4 wood.', state.wood, 4],
        ['Light a campfire', 'Collect 3 stone, then go back to the fire pit.', Math.min(3, state.stone), 3],
        ['Rebuild the ranger cabin', 'Bring 6 wood and 4 scrap to repair the shelter.', Math.min(state.wood, 6) + Math.min(state.metal, 4), 10],
        ['Restore power', 'Bring 2 fuel and 2 scrap to repair the generator.', Math.min(state.fuel, 2) + Math.min(state.metal, 2), 4],
        ['Call for rescue', 'Go inside the cabin and send the rescue signal.', 0, 1]
    ];
    return rows[n];
}

function updateHUD() {
    if (!state)
        return;
    let [g, d, c, max] = mission();
    $('stage').textContent = `CHAPTER 0${state.stage + 1} / 05`;
    $('goal').textContent = g;
    $('detail').textContent = d;
    $('questFill').style.width = clamp(c / max * 100, 0, 100) + '%';
    $('questCount').textContent = state.stage === 2 ? `Wood ${Math.min(state.wood, 6)}/6 · Scrap ${Math.min(state.metal, 4)}/4` : state.stage === 3 ? `Fuel ${Math.min(state.fuel, 2)}/2 · Scrap ${Math.min(state.metal, 2)}/2` : state.stage === 4 ? 'Generator fixed · Use radio' : `${Math.min(c, max)} / ${max}`;
    for (let k of ['wood', 'stone', 'metal', 'fuel'])
        $(k).textContent = state[k];
    for (let k of ['warm', 'health']) {
        $(k + 'Text').textContent = Math.round(state[k]) + '%';
        $(k + 'Fill').style.width = state[k] + '%';
    }
    const onLake = isOnFrozenLake(player.x, player.z);
    const tempHint = $('tempHint');
    $('warmFill').style.background = state.warm < 22 || onLake
        ? 'linear-gradient(90deg,#ff9f74,#ffd4ae)'
        : 'linear-gradient(90deg,#6ecff1,#cbf3ff)';
    $('weather').textContent = onLake ? 'Extreme cold / Frozen Lake' : '−24°C / Whiteout Risk';
    tempHint.classList.toggle('lake-warning', onLake);
    if (onLake) {
        tempHint.textContent = 'Extreme cold! Frost drains 3× faster. Leave the ice!';
    } else if (state.fire && distance(camp) < 3) {
        tempHint.textContent = 'Heating up beside the campfire';
    } else if (state.repaired && Math.abs(player.x - cabin.x) < 3.35 && Math.abs(player.z - cabin.z) < 2.7) {
        tempHint.textContent = 'Inside shelter · recovering';
    } else if (state.warm < 22) {
        tempHint.textContent = 'Frost is biting hard — return to fire or shelter!';
    } else {
        tempHint.textContent = 'Outside in the storm · frost dropping';
    }
    let needTitle = 'Current objective';
    let needReq = {};
    if (state.stage === 0) {
        needTitle = 'Gather firewood';
        needReq = { wood: 4 };
    }
    else if (state.stage === 1) {
        needTitle = 'Build the campfire';
        needReq = RECIPES.fire.req;
    }
    else if (state.stage === 2) {
        needTitle = 'Repair the ranger cabin';
        needReq = RECIPES.repair.req;
    }
    else if (state.stage === 3) {
        needTitle = 'Repair the generator';
        needReq = RECIPES.power.req;
    }
    else {
        needTitle = 'Use the radio';
        needReq = {};
    }
    $('needTitle').textContent = needTitle;
    $('needList').innerHTML = Object.keys(needReq).length ? Object.entries(needReq).map(([k, v]) => `<div class="need-row"><span class="label">${{ wood: '🪵 Wood', stone: '🪨 Stone', metal: '🔩 Scrap', fuel: '🛢 Fuel' }[k]}</span><span class="value">${Math.min(state[k], v)} / ${v}</span></div>`).join('') : '<div class="need-row"><span class="label">Objective</span><span class="value">Radio ready</span></div>';
    let prompt = $('prompt');
    let btn = $('workButton');
    btn.disabled = !!state.work;
    btn.innerHTML = state.work ? 'Working…' : active ? '<kbd>E</kbd> ' + active.action : '<kbd>E</kbd> Interact';
    if (state.work)
        active = state.work.a;
    if (active) {
        prompt.classList.remove('hidden');
        let needLine = '';
        if (active.kind === 'fire')
            needLine = needHTML(RECIPES.fire.req);
        else if (active.kind === 'repair')
            needLine = needHTML(RECIPES.repair.req);
        else if (active.kind === 'power')
            needLine = needHTML(RECIPES.power.req);
        else if (active.kind === 'radio')
            needLine = '<span class="pill done">Ready</span>';
        prompt.innerHTML = `<b>${state.work ? 'WORKING…' : 'PRESS E'}</b> &nbsp; ${active.action}${needLine ? `<div style="margin-top:6px">${needLine}</div>` : ''}` + (state.work ? `<div class="track"><div style="width:${clamp(state.work.progress / active.time * 100, 0, 100)}%"></div></div>` : '');
    }
    else if (target) {
        prompt.classList.remove('hidden');
        let extra = '';
        if (target.kind === 'repair')
            extra = needHTML(RECIPES.repair.req);
        else if (target.kind === 'power')
            extra = needHTML(RECIPES.power.req);
        else if (target.kind === 'fire')
            extra = needHTML(RECIPES.fire.req);
        prompt.innerHTML = `<b>◆ ${target.action}</b> &nbsp; ${Math.ceil(distance(target))} m · Move closer${extra ? `<div style="margin-top:6px">${extra}</div>` : ''}`;
    }
    else
        prompt.classList.add('hidden');
    drawMap();
}

// -----------------------------------------------------------------------------
// 14. Minimap
// -----------------------------------------------------------------------------
function drawMap() {
    let c = $('minimap'), g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#344e60';
    g.fillRect(0, 0, 180, 150);
    let p = (x, z) => [90 + x * 4.4, 75 + z * 4.3];
    g.fillStyle = '#668593';
    g.fillRect(10, 7, 160, 136);
    g.fillStyle = '#8cb7cc';
    g.beginPath();
    g.ellipse(...p(FROZEN_LAKE.x, FROZEN_LAKE.z), FROZEN_LAKE.radiusX * 4.4, FROZEN_LAKE.radiusZ * 4.3, 0, 0, TAU);
    g.fill();
    g.fillStyle = state.repaired ? '#d6c29c' : '#8f7966';
    g.fillRect(...p(-8.6, -6), 32, 26);
    for (let r of resources)
        if (!r.dead) {
            g.fillStyle = { tree: '#b3d2c3', rock: '#b2c0c9', scrap: '#aacede', fuel: '#db9166' }[r.kind];
            g.fillRect(...p(r.x, r.z), 3, 3);
        }
    g.fillStyle = state.fire ? '#f4af6a' : '#c1b7ab';
    g.beginPath();
    g.arc(...p(camp.x, camp.z), 4, 0, TAU);
    g.fill();
    if (target) {
        g.save();
        g.translate(...p(target.x, target.z));
        g.rotate(Math.PI / 4);
        g.fillStyle = '#f5c980';
        g.fillRect(-3, -3, 6, 6);
        g.restore();
    }
    g.save();
    g.translate(...p(player.x, player.z));
    g.rotate(-player.angle);
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(0, -5);
    g.lineTo(-3, 4);
    g.lineTo(3, 4);
    g.closePath();
    g.fill();
    g.restore();
}
// -----------------------------------------------------------------------------
// 15. Input events and main animation loop
// -----------------------------------------------------------------------------
if (R) {
    makeWorld();
    reset();
    $('story').onclick = startStory;
    $('start').onclick = () => mode === 'paused' ? resume() : start();
    $('pause').onclick = pause;
    $('workButton').onclick = () => {
        requestWork();
        $('world').focus();
    };
    window.addEventListener('keydown', e => {
        const k = inputKey(e);
        if (movementKeys.has(k) || k === 'e' || k === 'escape' || k === 'shift')
            e.preventDefault();
        if (k === 'escape' && !e.repeat) {
            if (mode === 'story')
                finishStory();
            else if (mode === 'play')
                pause();
            else if (mode === 'paused')
                resume();
            return;
        }
        if (mode !== 'play')
            return;
        if (k === 'e') {
            if (!e.repeat)
                requestWork();
            return;
        }
        if (movementKeys.has(k) && !e.repeat && state.work)
            cancelWork();
        // Remember even a short tap between two frames. Holding Space
        // cannot trigger a second jump on landing.
        if (k === ' ' && !e.repeat)
            keys.jumpPressed = true;
        keys[k] = true;
    });
    window.addEventListener('keyup', e => {
        keys[inputKey(e)] = false;
    });
    window.addEventListener('blur', () => {
        keys = {};
        drag = null;
        if (mode === 'play')
            pause();
    });
    let cv = $('world');
    cv.addEventListener('pointerdown', e => {
        if (mode !== 'play')
            return;
        drag = [e.clientX, e.clientY];
        cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', e => {
        if (!drag)
            return;
        cam.yaw -= (e.clientX - drag[0]) * .008;
        cam.pitch = clamp(cam.pitch + (e.clientY - drag[1]) * .004, .56, 1.17);
        drag = [e.clientX, e.clientY];
    });
    cv.addEventListener('pointerup', () => drag = null);
    cv.addEventListener('pointercancel', () => drag = null);
    cv.addEventListener('wheel', e => {
        e.preventDefault();
        cam.dist = clamp(cam.dist + e.deltaY * .016, 10, 29);
    }, { passive: false });
    function frame(now) {
        let dt = Math.min((now - last) / 1000 || .016, .05);
        last = now;
        t += dt;
        if (mode === 'story') {
            storyTime += dt;
            if (storyTime < 16) {
                renderStory(storyTime);
            } else {
                finishStory();
                render();
            }
        } else {
            update(dt);
            render();
        }
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}
// Read-only debug snapshot useful for testing and explaining the project.
window.frostboundStatus = () => ({
    mode,
    player: { ...player },
    state: state ? { ...state, work: state.work ? { kind: state.work.a.kind, progress: state.work.progress } : null } : null,
    target: target?.kind,
    webgl: !!R
});
