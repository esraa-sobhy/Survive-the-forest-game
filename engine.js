'use strict';

// -----------------------------------------------------------------------------
// 01. Vector math
// -----------------------------------------------------------------------------
const V = {
    add: (a, b) => a.map((v, i) => v + b[i]),
    sub: (a, b) => a.map((v, i) => v - b[i]),
    mul: (a, s) => a.map(v => v * s),
    dot: (a, b) => a.reduce((s, v, i) => s + v * b[i], 0),
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    norm: a => {
        let d = Math.hypot(...a) || 1;
        return a.map(v => v / d);
    }
};

// -----------------------------------------------------------------------------
// 02. Model, view and projection matrices
// -----------------------------------------------------------------------------
const M = {
    identity: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    mul: (a, b) => {
        let c = new Float32Array(16);
        for (let i = 0; i < 4; i++)
            for (let j = 0; j < 4; j++)
                c[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3];
        return c;
    },
    trs: (p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) => {
        let [x, y, z] = r,
            cx = Math.cos(x),
            sx = Math.sin(x),
            cy = Math.cos(y),
            sy = Math.sin(y),
            cz = Math.cos(z),
            sz = Math.sin(z);
        return new Float32Array([(cy * cz + sy * sx * sz) * s[0], cx * sz * s[0], (-sy * cz + cy * sx * sz) * s[0], 0, (-cy * sz + sy * sx * cz) * s[1], cx * cz * s[1], (sy * sz + cy * sx * cz) * s[1], 0, sy * cx * s[2], -sx * s[2], cy * cx * s[2], 0, ...p, 1]);
    },
    perspective: (fov, a, n, f) => {
        let q = 1 / Math.tan(fov / 2);
        return new Float32Array([q / a, 0, 0, 0, 0, q, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
    },
    look: (eye, at) => {
        let z = V.norm(V.sub(eye, at)), x = V.norm(V.cross([0, 1, 0], z)), y = V.cross(z, x);
        return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, eye), -V.dot(y, eye), -V.dot(z, eye), 1]);
    },
    point: (m, p) => [0, 1, 2, 3].map(i => m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12])
};

// -----------------------------------------------------------------------------
// 03. Color conversion
// -----------------------------------------------------------------------------
const rgb = h => {
    if (Array.isArray(h))
        return h;
    h = h.replace('#', '');
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
};

// -----------------------------------------------------------------------------
// 04. WebGL rendering pipeline
// -----------------------------------------------------------------------------
class Renderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.gl = canvas.getContext('webgl', { alpha: false, antialias: true, preserveDrawingBuffer: false });
        if (!this.gl)
            throw Error('WebGL is unavailable. Enable hardware acceleration or try Chrome/Edge.');
        let g = this.gl;
        const vs = `
            attribute vec3 aPosition, aNormal;
            attribute vec2 aUV;
            uniform mat4 uModel, uVP;
            varying vec3 vWorld, vNormal;
            varying vec2 vUV;
            void main() {
                vec4 w = uModel * vec4(aPosition, 1.);
                vWorld = w.xyz;
                // Compensate for non-uniform scale on each of the three axes.
                mat3 m = mat3(uModel);
                vNormal = normalize(m * vec3(aNormal.x / dot(m[0], m[0]),
                                             aNormal.y / dot(m[1], m[1]),
                                             aNormal.z / dot(m[2], m[2])));
                vUV = aUV;
                gl_Position = uVP * w;
            }`;
        const fs = `
            precision mediump float;
            varying vec3 vWorld, vNormal;
            varying vec2 vUV;
            uniform vec3 uColor, uEye, uFirePos;
            uniform float uShine, uGlow, uRepeat, uFire;
            uniform sampler2D uTex;
            void main() {
                // Directional daylight and Blinn-Phong specular response.
                vec3 n = normalize(vNormal);
                vec3 l = normalize(vec3(-.55, .86, .38));
                vec3 v = normalize(uEye - vWorld);
                vec3 base = uColor * texture2D(uTex, vUV * uRepeat).rgb;
                float d = max(dot(n, l), 0.);
                float spec = pow(max(dot(n, normalize(l + v)), 0.), 32.) * uShine;
                vec3 c = base * (.54 + .50 * d) + vec3(1., .95, .83) * spec + base * uGlow;

                // A local point light, separate from the flame mesh's own glow.
                if (uFire > 0.) {
                    vec3 ray = uFirePos - vWorld;
                    float dist2 = dot(ray, ray);
                    float fade = max(1. - dist2 / 16., 0.);
                    vec3 lightDir = ray * inversesqrt(max(dist2, .001));
                    float facing = max(dot(n, lightDir), 0.);
                    float strength = uFire * fade * fade;
                    // Keep the warm tint visible even on bright white snow.
                    float warmth = strength * (.18 + .82 * facing);
                    c *= vec3(1., 1. - .28 * warmth, 1. - .75 * warmth);
                    c += (base + .18) * vec3(1.05, .30, .045) * warmth;
                }

                float fog = smoothstep(30., 90., distance(uEye, vWorld));
                c = mix(c, vec3(.66, .76, .84), fog * .75);
                gl_FragColor = vec4(c, 1.);
            }`;
        const compile = (t, s) => {
            let sh = g.createShader(t);
            g.shaderSource(sh, s);
            g.compileShader(sh);
            if (!g.getShaderParameter(sh, g.COMPILE_STATUS))
                throw Error(g.getShaderInfoLog(sh));
            return sh;
        };
        let pr = g.createProgram();
        g.attachShader(pr, compile(g.VERTEX_SHADER, vs));
        g.attachShader(pr, compile(g.FRAGMENT_SHADER, fs));
        g.linkProgram(pr);
        if (!g.getProgramParameter(pr, g.LINK_STATUS))
            throw Error(g.getProgramInfoLog(pr));
        g.useProgram(pr);
        this.pr = pr;
        this.a = {};
        this.u = {};
        ['aPosition', 'aNormal', 'aUV'].forEach(n => this.a[n] = g.getAttribLocation(pr, n));
        ['uModel', 'uVP', 'uColor', 'uEye', 'uShine', 'uGlow', 'uRepeat', 'uTex', 'uFirePos', 'uFire'].forEach(n => this.u[n] = g.getUniformLocation(pr, n));
        g.enable(g.DEPTH_TEST);
        g.depthFunc(g.LEQUAL);
        g.disable(g.CULL_FACE);
        g.uniform1i(this.u.uTex, 0);
        this.meshes = {};
        this.textures = {};
        this.makeMeshes();
        this.makeTextures();
    }

    mesh(name, arr) {
        let g = this.gl, b = g.createBuffer();
        g.bindBuffer(g.ARRAY_BUFFER, b);
        g.bufferData(g.ARRAY_BUFFER, new Float32Array(arr), g.STATIC_DRAW);
        this.meshes[name] = { b, count: arr.length / 8 };
    }

    makeMeshes() {
        let a = [];
        const tri = (p, n, uv) => {
            for (let i = 0; i < 3; i++)
                a.push(...p[i], ...n[i], ...uv[i]);
        };
        const quad = (p, n) => {
            tri([p[0], p[1], p[2]], [n, n, n], [[0, 0], [1, 0], [1, 1]]);
            tri([p[0], p[2], p[3]], [n, n, n], [[0, 0], [1, 1], [0, 1]]);
        };
        let b = .5;
        quad([[-b, -b, b], [b, -b, b], [b, b, b], [-b, b, b]], [0, 0, 1]);
        quad([[b, -b, -b], [-b, -b, -b], [-b, b, -b], [b, b, -b]], [0, 0, -1]);
        quad([[b, -b, b], [b, -b, -b], [b, b, -b], [b, b, b]], [1, 0, 0]);
        quad([[-b, -b, -b], [-b, -b, b], [-b, b, b], [-b, b, -b]], [-1, 0, 0]);
        quad([[-b, b, b], [b, b, b], [b, b, -b], [-b, b, -b]], [0, 1, 0]);
        quad([[-b, -b, -b], [b, -b, -b], [b, -b, b], [-b, -b, b]], [0, -1, 0]);
        this.mesh('cube', a);
        for (let [name, N, r1, r2] of [['cylinder', 24, .5, .5], ['rock', 9, .31, .5], ['cone', 16, .5, 0]]) {
            a = [];
            for (let i = 0; i < N; i++) {
                let t = i * 2 * Math.PI / N,
                    u = (i + 1) * 2 * Math.PI / N,
                    c = Math.cos(t),
                    s = Math.sin(t),
                    d = Math.cos(u),
                    e = Math.sin(u);
                let p = [r1 * c, -.5, r1 * s],
                    q = [r1 * d, -.5, r1 * e],
                    r = [r2 * d, .5, r2 * e],
                    v = [r2 * c, .5, r2 * s];
                let n = V.norm([Math.cos((t + u) / 2), r1 - r2, Math.sin((t + u) / 2)]);
                quad([p, q, r, v], n);
                tri([[0, -.5, 0], q, p], [[0, -1, 0], [0, -1, 0], [0, -1, 0]], [[.5, .5], [.5 + .5 * d, .5 + .5 * e], [.5 + .5 * c, .5 + .5 * s]]);
                if (r2 > 0)
                    tri([[0, .5, 0], v, r], [[0, 1, 0], [0, 1, 0], [0, 1, 0]], [[.5, .5], [.5 + .5 * c, .5 + .5 * s], [.5 + .5 * d, .5 + .5 * e]]);
            }
            this.mesh(name, a);
        }
        a = [];
        let sphere = (i, j) => {
            let t = i * Math.PI / 12, u = j * 2 * Math.PI / 20;
            return [Math.sin(t) * Math.cos(u), Math.cos(t), Math.sin(t) * Math.sin(u)];
        };
        for (let i = 0; i < 12; i++)
            for (let j = 0; j < 20; j++) {
                let n = [sphere(i, j), sphere(i + 1, j), sphere(i + 1, j + 1), sphere(i, j + 1)];
                for (let ix of [[0, 1, 2], [0, 2, 3]])
                    tri(ix.map(k => V.mul(n[k], .5)), ix.map(k => n[k]), [[0, 0], [1, 0], [1, 1]]);
            }
        this.mesh('sphere', a);
        a = [];
        let tor = (i, j) => {
            let t = i * 2 * Math.PI / 36, u = j * 2 * Math.PI / 10;
            let n = [Math.cos(t) * Math.cos(u), Math.sin(u), Math.sin(t) * Math.cos(u)];
            return [[(.40 + .10 * Math.cos(u)) * Math.cos(t), .10 * Math.sin(u), (.40 + .10 * Math.cos(u)) * Math.sin(t)], n];
        };
        for (let i = 0; i < 36; i++)
            for (let j = 0; j < 10; j++) {
                let p = [tor(i, j), tor(i + 1, j), tor(i + 1, j + 1), tor(i, j + 1)];
                for (let ix of [[0, 1, 2], [0, 2, 3]])
                    tri(ix.map(k => p[k][0]), ix.map(k => p[k][1]), [[0, 0], [1, 0], [1, 1]]);
            }
        this.mesh('torus', a);
    }

    makeTextures() {
        let g = this.gl;
        for (let name of ['plain', 'tiles', 'hazard', 'wood', 'snow', 'ice']) {
            let c = document.createElement('canvas');
            c.width = c.height = 128;
            let x = c.getContext('2d');
            x.fillStyle = '#fff';
            x.fillRect(0, 0, 128, 128);
            if (name === 'tiles') {
                x.fillStyle = '#e6eeeb';
                x.fillRect(0, 0, 128, 128);
                x.strokeStyle = '#aabfba';
                x.lineWidth = 3;
                x.strokeRect(1, 1, 126, 126);
                x.fillStyle = '#f9fffc';
                x.fillRect(4, 4, 120, 2);
                x.fillRect(4, 4, 2, 120);
                for (let i = 0; i < 40; i++) {
                    x.fillStyle = '#91a9a415';
                    x.fillRect((i * 37) % 122 + 3, (i * 61) % 122 + 3, 3, 3);
                }
            }
            if (name === 'hazard') {
                x.fillStyle = '#f4ce65';
                x.fillRect(0, 0, 128, 128);
                x.strokeStyle = '#344d55';
                x.lineWidth = 22;
                for (let i = -128; i < 256; i += 58) {
                    x.beginPath();
                    x.moveTo(i, 128);
                    x.lineTo(i + 128, 0);
                    x.stroke();
                }
            }
            if (name === 'wood') {
                x.fillStyle = '#f0d7af';
                x.fillRect(0, 0, 128, 128);
                x.strokeStyle = '#bb9d76';
                x.lineWidth = 2;
                for (let i = 0; i < 128; i += 19) {
                    x.beginPath();
                    x.moveTo(0, i);
                    x.lineTo(128, i);
                    x.stroke();
                }
            }
            if (name === 'snow') {
                x.fillStyle = '#f4f9fb';
                x.fillRect(0, 0, 128, 128);
                for (let i = 0; i < 150; i++) {
                    let px = (i * 73 + 17) % 128, py = (i * 31 + 19) % 128;
                    x.fillStyle = i % 4 ? '#d3e4eb30' : '#ffffffb0';
                    x.fillRect(px, py, 2 + (i % 3), 1 + (i % 2));
                }
            }
            if (name === 'ice') {
                x.fillStyle = '#c8e5f1';
                x.fillRect(0, 0, 128, 128);
                x.strokeStyle = '#e9f7ff';
                x.lineWidth = 1.5;
                for (let i = 0; i < 5; i++) {
                    x.beginPath();
                    x.moveTo(0, 18 + i * 22);
                    x.lineTo(38, 35 + i * 13);
                    x.lineTo(80, 18 + i * 20);
                    x.lineTo(128, 30 + i * 16);
                    x.stroke();
                }
            }
            let t = g.createTexture();
            g.bindTexture(g.TEXTURE_2D, t);
            g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, c);
            g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
            g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
            g.generateMipmap(g.TEXTURE_2D);
            this.textures[name] = t;
        }
    }

    begin(eye, at, firePosition = null, intensity = 0) {
        let g = this.gl,
            c = this.canvas,
            dpr = Math.min(window.devicePixelRatio || 1, 1.5),
            w = Math.floor(c.clientWidth * dpr),
            h = Math.floor(c.clientHeight * dpr);
        if (c.width !== w || c.height !== h) {
            c.width = w;
            c.height = h;
        }
        g.viewport(0, 0, w, h);
        g.clearColor(.66, .76, .84, 1);
        g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
        this.vp = M.mul(M.perspective(Math.PI / 3.5, w / h, 1.0, 110), M.look(eye, at));
        g.uniformMatrix4fv(this.u.uVP, false, this.vp);
        g.uniform3fv(this.u.uEye, eye);
        // Set before any geometry, including the ground and the stone ring.
        g.uniform1f(this.u.uFire, firePosition ? intensity : 0);
        if (firePosition) g.uniform3fv(this.u.uFirePos, firePosition);
        this.lastMesh = null;
        this.lastTex = null;
    }

    draw(mesh, model, color, tex = 'plain', repeat = 1, shine = .12, glow = 0) {
        let g = this.gl, m = this.meshes[mesh], u = this.u;
        if (this.lastMesh !== m) {
            g.bindBuffer(g.ARRAY_BUFFER, m.b);
            for (let [n, size, offset] of [['aPosition', 3, 0], ['aNormal', 3, 12], ['aUV', 2, 24]]) {
                g.enableVertexAttribArray(this.a[n]);
                g.vertexAttribPointer(this.a[n], size, g.FLOAT, false, 32, offset);
            }
            this.lastMesh = m;
        }
        let t = this.textures[tex];
        if (this.lastTex !== t) {
            g.bindTexture(g.TEXTURE_2D, t);
            this.lastTex = t;
        }
        g.uniformMatrix4fv(u.uModel, false, model);
        g.uniform3fv(u.uColor, rgb(color));
        g.uniform1f(u.uShine, shine);
        g.uniform1f(u.uGlow, glow);
        g.uniform1f(u.uRepeat, repeat);
        g.drawArrays(g.TRIANGLES, 0, m.count);
    }

    project(p) {
        let v = M.point(this.vp, p);
        if (v[3] <= 0)
            return null;
        let x = v[0] / v[3], y = v[1] / v[3];
        if (Math.abs(x) > 1.1 || Math.abs(y) > 1.1)
            return null;
        return [(x + 1) * this.canvas.clientWidth / 2, (1 - y) * this.canvas.clientHeight / 2];
    }
}
