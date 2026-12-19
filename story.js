/* Optional opening scene. It uses the same WebGL meshes and lighting as play. */
'use strict';

let storyTime = 0;
let truckParts = [];

function startStory() {
    if (mode !== 'menu') return;
    $('hud').classList.add('hidden');
    reset();
    storyTime = 0;
    mode = 'story';
    $('overlay').classList.add('hidden');
    $('labels').classList.add('hidden');
    $('storyCaptions').classList.remove('hidden');
}

function finishStory() {
    if (mode !== 'story') return;
    $('storyCaptions').classList.add('hidden');
    $('labels').classList.remove('hidden');
    // Start a fresh run so the opening takes no time or warmth from the player.
    start();
}

// Smooth camera motion with zero speed at both ends of each shot.
function storyEase(x) {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
}

function renderStory(seconds, subtitles = true) {
    const crawl = storyEase(seconds / 4.7);
    const stuck = seconds > 4.7 && seconds < 6.7;
    const shake = stuck ? .035 * Math.sin(seconds * 26) : 0;
    const vanX = 9 - 9 * (1 - crawl) + shake;
    const walk = storyEase((seconds - 7) / 6.5);
    const close = storyEase((seconds - 4.7) / 2.3);
    const truckTransform = L([vanX - 9, 0, 0]);
    let eye, look;
    if (seconds < 7) {
        look = [vanX, 1.05, -8];
        eye = [vanX + 5.8 - 3.6 * crawl, 3.1 - .6 * crawl, -1.2 - close * 1.35];
    } else {
        player.x = 8.3 - 10.3 * walk;
        player.z = -6 + 12 * walk;
        player.moving = seconds < 13.5;
        player.walk = walk * 38;
        player.angle = Math.atan2(10.3, -12);
        look = [player.x, 1.12, player.z];
        eye = [player.x - 1.6 + 3.4 * walk, 2.35 + 3.3 * walk, player.z + 4.4 + 3.4 * walk];
    }
    R.begin(eye, look);
    // Keep the road clear for the truck in the opening tracking shot.
    for (const q of scene) {
        if (seconds < 7 && q.m[12] > 3 && q.m[12] < 6 && q.m[14] <= -7) continue;
        R.draw(q.mesh, q.m, q.c, q.tex, q.rep, q.shine, q.glow);
    }
    for (const q of truckParts) {
        R.draw(q.mesh, M.mul(truckTransform, q.m), q.c, q.tex, q.rep, q.shine, q.glow);
    }
    for (const r of resources) {
        if (seconds < 7 && r.x < 8 && r.z < -4) continue;
        drawParts(r.parts);
    }
    drawCamp();
    if (seconds >= 7) drawPlayer();
    drawSnow();
    if (subtitles) drawStoryCaption(seconds);
}

function drawStoryCaption(seconds) {
    const c = $('storyCaptions');
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
    }
    const g = c.getContext('2d');
    const sentence = seconds < 4.7 ? 'A snowstorm cuts off the road to the ranger station.' :
        seconds < 8.5 ? 'His truck is stuck. He has to leave it behind.' :
        seconds < 12 ? 'The cabin is damaged, and the radio has no power.' :
        'He needs a fire before he can make repairs.';
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#102638';
    g.fillRect(0, 0, w, h * .07);
    g.fillRect(0, h * .85, w, h * .15);
    g.fillStyle = '#b7dbe9';
    g.textAlign = 'right';
    g.font = 'bold ' + Math.min(w * .016, h * .022) + 'px Inter, Arial, sans-serif';
    g.fillText('ESC    SKIP', w - 24, h * .043);
    g.fillStyle = '#f1fbff';
    g.textAlign = 'center';
    g.font = 'bold ' + Math.min(w * .027, h * .036) + 'px Inter, Arial, sans-serif';
    g.fillText(sentence, w / 2, h * .935, w * .95);
}
