// Cartas coleccionables de Free Spirits.
// Todo se dibuja con canvas en una cuadrícula de 136 x 240 "píxeles" y se amplía
// sin suavizar, igual que el juego. No usa game.js ni librerías.
//
// Uso:
//   const card = FSCards.roll({ username: "fran", name: "Francisca" });
//   FSCards.render(canvas, card, { side: "front" });
//   FSCards.download(card); // PNG de 1080x1920 (formato historia)
//   FSCards.share(card); // menú de compartir del celular

(function (global) {
  "use strict";

  /* ---------------- Medidas ---------------- */
  const CW = 136,
    CH = 240; // carta (px lógicos)
  const AX = 8,
    AY = 28,
    AW = 120,
    AH = 120; // ventana del arte

  /* ---------------- Utilidades ---------------- */
  function mk(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  function hash32(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // ruido determinista por celda (para estampados)
  function cellRand(x, y, s) {
    return (hash32(x + "," + y + "," + s) % 1000) / 1000;
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;

  function hex(c) {
    if (c[0] !== "#") return null;
    const h =
      c.length === 4 ? c[1] + c[1] + c[2] + c[2] + c[3] + c[3] : c.slice(1);
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mixHex(a, b, k) {
    const A = hex(a),
      B = hex(b);
    return (
      "rgb(" +
      Math.round(lerp(A[0], B[0], k)) +
      "," +
      Math.round(lerp(A[1], B[1], k)) +
      "," +
      Math.round(lerp(A[2], B[2], k)) +
      ")"
    );
  }

  /* ---------------- "Pincel" de píxeles ---------------- */
  function Pen(ctx) {
    const g = {
      ctx,
      r(x, y, w, h, c) {
        ctx.fillStyle = c;
        ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
        return g;
      },
      p(x, y, c) {
        ctx.fillStyle = c;
        ctx.fillRect(x | 0, y | 0, 1, 1);
        return g;
      },
      // elipse rellena exacta a píxel
      e(cx, cy, rx, ry, c) {
        ctx.fillStyle = c;
        for (let y = Math.ceil(cy - ry); y <= Math.floor(cy + ry); y++) {
          const k = 1 - ((y - cy) / ry) * ((y - cy) / ry);
          if (k < 0) continue;
          const w = Math.sqrt(k) * rx;
          const x0 = Math.round(cx - w),
            x1 = Math.round(cx + w);
          ctx.fillRect(x0, y, Math.max(1, x1 - x0 + 1), 1);
        }
        return g;
      },
      // línea de Bresenham con grosor
      l(x0, y0, x1, y1, c, w = 1) {
        ctx.fillStyle = c;
        x0 |= 0;
        y0 |= 0;
        x1 |= 0;
        y1 |= 0;
        const dx = Math.abs(x1 - x0),
          dy = -Math.abs(y1 - y0);
        const sx = x0 < x1 ? 1 : -1,
          sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) {
          ctx.fillRect(x0 - ((w - 1) >> 1), y0 - ((w - 1) >> 1), w, w);
          if (x0 === x1 && y0 === y1) break;
          const e2 = 2 * err;
          if (e2 >= dy) {
            err += dy;
            x0 += sx;
          }
          if (e2 <= dx) {
            err += dx;
            y0 += sy;
          }
        }
        return g;
      },
      // polígono relleno (scanline)
      poly(pts, c) {
        ctx.fillStyle = c;
        let minY = 1e9,
          maxY = -1e9;
        pts.forEach((p) => {
          minY = Math.min(minY, p[1]);
          maxY = Math.max(maxY, p[1]);
        });
        for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
          const xs = [];
          for (let i = 0; i < pts.length; i++) {
            const a = pts[i],
              b = pts[(i + 1) % pts.length];
            if (
              (a[1] <= y + 0.5 && b[1] > y + 0.5) ||
              (b[1] <= y + 0.5 && a[1] > y + 0.5)
            ) {
              xs.push(
                a[0] + ((y + 0.5 - a[1]) / (b[1] - a[1])) * (b[0] - a[0]),
              );
            }
          }
          xs.sort((u, v) => u - v);
          for (let i = 0; i + 1 < xs.length; i += 2) {
            const x0 = Math.round(xs[i]),
              x1 = Math.round(xs[i + 1]);
            ctx.fillRect(x0, y, Math.max(1, x1 - x0), 1);
          }
        }
        return g;
      },
      // sprite a partir de filas de texto
      spr(rows, x, y, pal, flip) {
        for (let j = 0; j < rows.length; j++) {
          const row = rows[j];
          for (let i = 0; i < row.length; i++) {
            const ch = flip ? row[row.length - 1 - i] : row[i];
            const col = pal[ch];
            if (col) {
              ctx.fillStyle = col;
              ctx.fillRect(x + i, y + j, 1, 1);
            }
          }
        }
        return g;
      },
      // tramado de ajedrez (sombras / degradados pixel)
      chk(x, y, w, h, c, ph = 0) {
        ctx.fillStyle = c;
        for (let j = 0; j < h; j++)
          for (let i = 0; i < w; i++)
            if (((i + j + ph) & 1) === 0) ctx.fillRect(x + i, y + j, 1, 1);
        return g;
      },
      // degradado vertical en bandas (tramado entre bandas)
      vgrad(x, y, w, h, stops, bands = 6) {
        for (let b = 0; b < bands; b++) {
          const k = bands === 1 ? 0 : b / (bands - 1);
          const seg = k * (stops.length - 1),
            i = Math.min(stops.length - 2, Math.floor(seg));
          ctx.fillStyle = mixHex(stops[i], stops[i + 1], seg - i);
          const y0 = y + Math.floor((h * b) / bands),
            y1 = y + Math.floor((h * (b + 1)) / bands);
          ctx.fillRect(x, y0, w, y1 - y0);
        }
        return g;
      },
      alpha(a) {
        ctx.globalAlpha = a;
        return g;
      },
    };
    return g;
  }

  /* ---------------- Fuente pixel 3x5 (con dígitos y tildes) ---------------- */
  const FONT_SRC = {
    A: ".#./#.#/###/#.#/#.#",
    B: "##./#.#/##./#.#/##.",
    C: ".##/#../#../#../.##",
    D: "##./#.#/#.#/#.#/##.",
    E: "###/#../##./#../###",
    F: "###/#../##./#../#..",
    G: ".##/#../#.#/#.#/.##",
    H: "#.#/#.#/###/#.#/#.#",
    I: "###/.#./.#./.#./###",
    J: "..#/..#/..#/#.#/.#.",
    K: "#.#/#.#/##./#.#/#.#",
    L: "#../#../#../#../###",
    M: "#.#/###/###/#.#/#.#",
    N: "##./#.#/#.#/#.#/#.#",
    O: ".#./#.#/#.#/#.#/.#.",
    P: "##./#.#/##./#../#..",
    Q: ".#./#.#/#.#/##./.##",
    R: "##./#.#/##./#.#/#.#",
    S: ".##/#../.#./..#/##.",
    T: "###/.#./.#./.#./.#.",
    U: "#.#/#.#/#.#/#.#/###",
    V: "#.#/#.#/#.#/#.#/.#.",
    W: "#.#/#.#/###/###/#.#",
    X: "#.#/#.#/.#./#.#/#.#",
    Y: "#.#/#.#/.#./.#./.#.",
    Z: "###/..#/.#./#../###",
    0: "###/#.#/#.#/#.#/###",
    1: ".#./##./.#./.#./###",
    2: "##./..#/.#./#../###",
    3: "##./..#/.#./..#/##.",
    4: "#.#/#.#/###/..#/..#",
    5: "###/#../##./..#/##.",
    6: ".##/#../###/#.#/###",
    7: "###/..#/.#./.#./.#.",
    8: "###/#.#/###/#.#/###",
    9: "###/#.#/###/..#/##.",
    ".": ".../.../.../.../.#.",
    ",": ".../.../.../.#./#..",
    "-": ".../.../###/.../...",
    "/": "..#/..#/.#./#../#..",
    "#": "#.#/###/#.#/###/#.#",
    "@": ".##/#.#/###/#../.##",
    ":": ".../.#./.../.#./...",
    "!": ".#./.#./.#./.../.#.",
    "·": ".../.../.#./.../...",
    "*": ".../#.#/.#./#.#/...",
    "+": ".../.#./###/.#./...",
    "°": ".#./#.#/.#./.../...",
    _: ".../.../.../.../###",
    "?": "##./..#/.#./.../.#.",
    "&": ".#./#.#/.##/#.#/.##",
    "%": "#.#/..#/.#./#../#.#",
    "¡": ".#./.../.#./.#./.#.",
    "(": ".#./#../#../#../.#.",
    ")": ".#./..#/..#/..#/.#.",
    "'": ".#./.#./.../.../...",
    " ": ".../.../.../.../...",
    "★": ".#./###/###/.#./...",
    "♥": ".../#.#/###/.#./...",
    "◆": ".#./###/###/.#./...",
  };
  const FONT = {};
  Object.keys(FONT_SRC).forEach((k) => {
    FONT[k] = FONT_SRC[k].split("/");
  });
  const ACCENT = { Á: "A", É: "E", Í: "I", Ó: "O", Ú: "U", Ñ: "N", Ü: "U" };

  function textWidth(str, scale = 1, sp = 1) {
    return Math.max(0, str.length * (3 + sp) - sp) * scale;
  }
  function drawText(g, str, x, y, color, o = {}) {
    const s = o.scale || 1,
      sp = o.spacing == null ? 1 : o.spacing;
    str = String(str).toUpperCase();
    const w = textWidth(str, s, sp);
    if (o.align === "center") x = Math.round(x - w / 2);
    else if (o.align === "right") x = Math.round(x - w);
    const paint = (dx, dy, col) => {
      let cx = x + dx;
      for (const chRaw of str) {
        const base = ACCENT[chRaw] || chRaw;
        const rows = FONT[base] || FONT["?"];
        for (let j = 0; j < 5; j++)
          for (let i = 0; i < 3; i++) {
            if (rows[j][i] === "#") g.r(cx + i * s, y + dy + j * s, s, s, col);
          }
        if (ACCENT[chRaw]) {
          if (chRaw === "Ñ") {
            g.r(cx, y + dy - 2 * s, s, s, col);
            g.r(cx + 2 * s, y + dy - 2 * s, s, s, col);
          } else g.r(cx + 2 * s, y + dy - 2 * s, s, s, col);
        }
        cx += (3 + sp) * s;
      }
    };
    if (o.shadow) paint(s, s, o.shadow);
    if (o.outline) {
      [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ].forEach((d) => paint(d[0] * s, d[1] * s, o.outline));
    }
    paint(0, 0, color);
    return w;
  }

  /* ---------------- Paleta del universo Free Spirits ---------------- */
  const C = {
    ink: "#241b2e",
    navy: "#1b2547",
    navyDk: "#0f1630",
    wine: "#8e1f2b",
    red: "#d6322c",
    gold: "#e8b93c",
    goldDk: "#a97a19",
    goldLt: "#ffe58a",
    cream: "#f4ead2",
    creamDk: "#d8c9a3",
    bone: "#fbf7ec",
    skin: "#f0c8a0",
    skinSh: "#d6a47c",
    skinDk: "#b9855f",
    pHair: "#f3e6a6",
    pHairHi: "#fffbe0",
    pHairSh: "#c9b46e", // Paco: platino
    cHair: "#1c1b21",
    cHairHi: "#46434f",
    cHairSh: "#0c0b10", // Ca7riel: oscuro
    white: "#ffffff",
    off: "#eeeef0",
    gray: "#b7bcc7",
    grayDk: "#6d7384",
    teal: "#2c9c8f",
    blue: "#3c6fd1",
    sky: "#8fbfe0",
  };

  global.__FS = {
    CW,
    CH,
    AX,
    AY,
    AW,
    AH,
    mk,
    hash32,
    rng,
    cellRand,
    clamp,
    lerp,
    hex,
    mixHex,
    Pen,
    drawText,
    textWidth,
    C,
  };
})(window);
/* ---------------- Figuras chibi (cabezones tiernos, como en el juego) ----------------
   Coordenadas locales: x = 0 al centro, y = 0 en los pies, hacia arriba es negativo.
   Quién es quién
     Paco Amoroso → pelo platino peinado hacia atrás + lentes
     Ca7riel      → pelo oscuro, rizado, tipo mullet (sombrero de pescador en el look de entrada) */
(function () {
  "use strict";
  const { C, cellRand, hex } = __FS;

  const HAIR = {
    paco: { h: "#f3e6a6", hi: "#fffbe0", sh: "#c9b46e" },
    ca: { h: "#1c1b21", hi: "#4a4756", sh: "#0c0b10" },
  };
  const SK = "#f0c8a0",
    SKS = "#d9a67c";

  /* ---------- Estampados ---------- */
  const PRINTS = {
    baroque: ["#1c2a6e", "#e8b93c", "#c4302b", "#10173f", "#f3e6a6"],
    shorts: ["#c4302b", "#e8742a", "#1c2a6e", "#2c9c8f", "#f2c23a", "#20243a"],
    tiger: ["#d98a2b", "#f3d078", "#3b2318", "#9a4b1f", "#e9c46a", "#6b3a2a"],
    leopard: ["#f1e2b6", "#c9a35a", "#2b1d14", "#e6cf93"],
    violet: ["#5b3fb5", "#c4302b", "#e8b93c", "#2a1a5e", "#d9322b"],
    book: [
      "#c4302b",
      "#2c5aa0",
      "#e8b93c",
      "#2c9c8f",
      "#6b3a2a",
      "#f4ead2",
      "#3d3a52",
    ],
  };
  function printColor(x, y, pal, seed, cell) {
    const cx = Math.floor(x / cell),
      cy = Math.floor(y / cell);
    const r = cellRand(cx, cy, seed);
    let idx = Math.floor(r * pal.length);
    const lx = x - cx * cell,
      ly = y - cy * cell;
    if (r > 0.5 && (lx + ly) % cell === 0) idx = (idx + 2) % pal.length;
    if (r < 0.22 && lx === 1 && ly === 1) idx = (idx + 1) % pal.length;
    return pal[idx];
  }
  // rellena un rectángulo con estampado (coordenadas absolutas del lienzo = ya transformadas por ctx)
  function pr(g, x, y, w, h, name, seed, cell) {
    const pal = PRINTS[name] || name;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const wx = x + i,
          wy = y + j; // coordenadas locales: el estampado no "nada" al animar
        g.p(wx, wy, printColor(wx + 500, wy + 500, pal, seed || 1, cell || 3));
      }
  }
  function gloss(g, x, y, w, h, base, seed, hi) {
    base = base || "#2d1812";
    hi = hi || "#8a5642";
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const X = x + i,
          Y = y + j,
          lx = X + 500,
          ly = Y + 500;
        const n = cellRand(Math.floor(lx / 2), Math.floor(ly / 2), seed || 3);
        let c = base;
        if ((lx * 2 + ly) % 9 < 2 && n > 0.3) c = hi;
        else if (n > 0.85) c = "#5a3426";
        else if (n < 0.1) c = "#1c0e0a";
        g.p(X, Y, c);
      }
  }
  function tattoo(g, x, y, w, h, seed, col, dens) {
    col = col || "#4a4a6a";
    dens = dens || 0.35;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        if (cellRand(x + i, y + j, seed) < dens && (i + j) % 2 === 0)
          g.p(x + i, y + j, col);
  }

  /* ---------- Cabezas chibi ---------- */
  function eyes(g, o, y, side) {
    if (o.blind && side) {
      // antifaz visto de perfil: banda negra que cruza los ojos y rodea la cabeza
      g.r(-8, y + 6, 14, 4, "#16161b");
      g.r(-1, y + 5, 7, 1, "#16161b");
      g.r(0, y + 6, 4, 1, "#4a4a58"); // brillo de la tela
      return;
    }
    if (o.blind) {
      g.r(-7, y + 6, 15, 4, "#16161b");
      g.p(-8, y + 7, "#16161b");
      g.p(8, y + 7, "#16161b");
      g.r(-5, y + 6, 3, 1, "#3a3a46");
      return;
    }
    const ink = "#2d2430";
    const ex = side ? [1] : [-4, 3];
    ex.forEach((x) => {
      if (o.eyes === "happy") {
        g.p(x, y + 8, ink);
        g.p(x + 1, y + 7, ink);
        g.p(x + 2, y + 8, ink);
      } else if (o.eyes === "closed") {
        g.r(x, y + 8, 3, 1, ink);
      } else {
        g.r(x, y + 7, 2, 3, ink);
        g.p(x, y + 7, "#ffffff");
      }
    });
  }
  function mouth(g, o, y, side) {
    const m = o.mouth || "line",
      x0 = side ? 2 : -1;
    if (m === "laugh") {
      g.r(x0 - 1, y + 10, 5, 3, "#6a1a26");
      g.r(x0 - 1, y + 10, 5, 1, "#ffffff");
      g.p(x0 + 1, y + 12, "#e46a7a");
    } else if (m === "open") {
      g.r(x0, y + 10, 3, 2, "#6a1a26");
      g.p(x0 + 1, y + 11, "#e46a7a");
    } else if (m === "grit") {
      g.r(x0 - 2, y + 10, 7, 2, "#ffffff");
      g.r(x0 - 2, y + 11, 7, 1, "#aaa0a6");
      g.p(x0 + 1, y + 10, "#5a1a22");
      g.p(x0 + 1, y + 11, "#5a1a22");
    } else if (m === "sad") {
      g.r(x0, y + 11, 3, 1, "#8a3b3b");
      g.p(x0 - 1, y + 12, "#8a3b3b");
      g.p(x0 + 3, y + 12, "#8a3b3b");
    } else if (m === "smile") {
      g.r(x0, y + 11, 3, 1, "#8a3b3b");
      g.p(x0 - 1, y + 10, "#8a3b3b");
      g.p(x0 + 3, y + 10, "#8a3b3b");
    } else g.r(x0, y + 11, 3, 1, "#8a3b3b");
  }
  function hairFront(g, o, w, y) {
    if (o.turban) return turban(g, y, w, o);
    if (o.hood) return hood(g, o, y);
    if (o.who === "paco") {
      g.r(-6, y - 1, 13, 1, w.h);
      g.r(-7, y, 15, 4, w.h);
      g.r(-7, y + 4, 2, 5, w.h);
      g.r(6, y + 4, 2, 5, w.h);
      g.r(-3, y, 5, 1, w.hi);
      g.p(1, y - 1, w.hi);
      g.p(-4, y + 2, w.sh);
      g.p(3, y + 2, w.sh);
      g.p(0, y + 3, w.sh);
      g.p(-2, y + 3, w.sh);
    } else if (o.who === "ca") {
      g.r(-5, y - 2, 11, 2, w.h);
      g.r(-7, y, 15, 3, w.h);
      g.r(-8, y + 3, 17, 2, w.h);
      g.r(-8, y + 5, 3, 8, w.h);
      g.r(6, y + 5, 3, 8, w.h);
      g.p(-3, y + 5, w.h);
      g.p(0, y + 5, w.h);
      g.p(3, y + 5, w.h);
      g.p(-1, y + 4, w.h);
      g.p(-9, y + 3, w.h);
      g.p(9, y + 4, w.h);
      g.p(-9, y + 9, w.h);
      g.p(9, y + 10, w.h);
      g.p(-6, y - 2, w.h);
      g.p(5, y - 3, w.h);
      g.p(-3, y - 1, w.hi);
      g.p(1, y, w.hi);
      g.p(-6, y + 2, w.hi);
      g.p(6, y + 8, w.hi);
      g.p(-7, y + 9, w.hi);
      g.p(4, y + 1, w.hi);
    } else {
      const hc = o.hc || "#6a4a30",
        hh = o.hh || "#8c6a48";
      g.r(-7, y, 15, 5, hc);
      g.r(-6, y - 1, 13, 1, hc);
      g.r(-7, y + 5, 2, 5, hc);
      g.r(6, y + 5, 2, 5, hc);
      g.r(-3, y + 1, 5, 1, hh);
    }
  }
  function hairBehind(g, o, w, y) {
    if (o.who === "ca" && !o.hood && !o.turban) g.r(-9, y + 5, 19, 10, w.h);
    if (o.who === "other" && o.pony) {
      g.r(-1, y + 13, 3, 14, o.hc || "#6a4a30");
    }
  }
  function headFront(g, o) {
    const w = HAIR[o.who] || HAIR.paco,
      sk = o.red ? "#c8372d" : o.skin || SK,
      y = -37;
    hairBehind(g, o, w, y);
    g.r(-6, y + 3, 13, 10, sk);
    g.r(-5, y + 13, 11, 1, sk);
    if (o.red) {
      g.r(-5, y + 4, 3, 1, "#e5584c");
      g.r(3, y + 11, 3, 1, "#e5584c");
      g.p(-5, y + 11, "#8a1f1c");
      g.p(2, y + 4, "#8a1f1c");
      g.p(5, y + 8, "#8a1f1c");
    } else if (!o.blind && o.cheeks !== false) {
      g.r(-6, y + 10, 2, 1, "#f3a0a6");
      g.r(5, y + 10, 2, 1, "#f3a0a6");
    }
    if (o.glasses) {
      g.r(-6, y + 6, 5, 4, "#e6f0f4");
      g.r(2, y + 6, 5, 4, "#e6f0f4");
      g.r(-1, y + 7, 3, 1, "#e6f0f4");
      g.p(-6, y + 6, "#ffffff");
      g.p(2, y + 6, "#ffffff");
      g.r(-4, y + 8, 2, 1, "#2d2430");
      g.r(4, y + 8, 2, 1, "#2d2430");
      g.p(-3, y + 7, "#2d2430");
      g.p(4, y + 7, "#2d2430");
    } else eyes(g, o, y, false);
    mouth(g, o, y, false);
    if (o.tear) {
      g.r(-5, y + 10, 1, 2, "#7ac4d8");
      g.p(-5, y + 12, "#bfe6f5");
      g.r(5, y + 10, 1, 2, "#7ac4d8");
    }
    hairFront(g, o, w, y);
    if (o.hat) hat(g, y, o.hat);
  }
  function headBack(g, o) {
    const w = HAIR[o.who] || HAIR.paco,
      y = -37,
      sk = o.skin || SK;
    if (o.who === "ca") {
      g.r(-5, y + 14, 11, 2, sk);
      g.r(-6, y - 2, 13, 2, w.h);
      g.r(-8, y, 17, 12, w.h);
      g.r(-7, y + 12, 15, 4, w.h);
      g.p(-8, y + 16, w.h);
      g.p(-4, y + 17, w.h);
      g.p(0, y + 17, w.h);
      g.p(4, y + 17, w.h);
      g.p(7, y + 16, w.h);
      g.p(-6, y + 17, w.h);
      g.p(-9, y + 3, w.h);
      g.p(9, y + 4, w.h);
      g.p(-9, y + 9, w.h);
      g.p(9, y + 11, w.h);
      for (let i = 0; i < 10; i++)
        g.p(
          -7 + Math.floor(cellRand(i, 5, 2) * 14),
          y + Math.floor(cellRand(i, 6, 2) * 14),
          w.hi,
        );
    } else if (o.who === "paco") {
      g.r(-6, y - 1, 13, 14, w.h);
      g.r(-5, y - 2, 11, 1, w.h);
      g.r(-4, y + 13, 9, 2, w.h);
      g.r(-2, y + 14, 5, 2, sk);
      for (let i = 0; i < 6; i++) g.r(-5 + i * 2, y + 1 + (i % 2), 1, 9, w.sh);
      g.r(-3, y, 5, 1, w.hi);
      g.p(2, y + 3, w.hi);
      g.p(-7, y + 7, sk);
      g.p(7, y + 7, sk);
    } else {
      g.r(-7, y - 1, 15, 14, o.hc || "#6a4a30");
      g.r(-1, y + 12, 3, 16, o.hc || "#6a4a30");
      g.r(0, y + 14, 1, 12, o.hh || "#8c6a48");
    }
  }
  function headSide(g, o) {
    const w = HAIR[o.who] || HAIR.paco,
      y = -37,
      sk = o.skin || SK;
    if (o.who === "ca") g.r(-9, y + 3, 9, 13, w.h);
    g.r(-5, y + 3, 11, 10, sk);
    g.r(-4, y + 13, 9, 1, sk);
    g.r(6, y + 8, 1, 2, sk); // naricita chiquita y redonda
    g.r(-6, y + 9, 2, 1, "#f3a0a6");
    g.p(-2, y + 8, SKS);
    g.p(-2, y + 9, SKS);
    eyes(g, o, y, true);
    mouth(g, o, y, true);
    if (o.tear) {
      g.r(2, y + 10, 1, 2, "#7ac4d8");
      g.p(2, y + 12, "#bfe6f5");
    }
    if (o.who === "ca") {
      g.r(-6, y - 2, 13, 3, w.h);
      g.r(-8, y + 1, 15, 4, w.h);
      g.r(3, y + 3, 4, 1, w.h);
      g.r(-9, y + 5, 5, 11, w.h);
      g.r(-7, y + 16, 4, 2, w.h);
      g.p(-10, y + 4, w.h);
      g.p(-10, y + 11, w.h);
      g.p(-3, y - 1, w.hi);
      g.p(1, y, w.hi);
      g.p(-6, y + 8, w.hi);
      g.p(-7, y + 13, w.hi);
    } else if (o.who === "paco") {
      g.r(-5, y - 1, 11, 4, w.h);
      g.r(-7, y + 2, 5, 9, w.h);
      g.r(-4, y + 10, 2, 3, w.h);
      g.r(-1, y - 1, 5, 1, w.hi);
      g.p(-5, y + 4, w.sh);
      g.p(-4, y + 8, w.sh);
    } else {
      g.r(-7, y, 14, 5, o.hc || "#6a4a30");
      g.r(-8, y + 5, 4, 8, o.hc || "#6a4a30");
    }
    if (o.hat) hat(g, y, o.hat);
  }
  function hat(g, y, col) {
    const c = col === true ? "#6fa8c8" : col,
      d = "#4a86a8";
    g.r(-7, y - 3, 15, 5, c);
    g.r(-6, y - 4, 13, 1, c);
    g.r(-9, y + 2, 19, 2, d);
    g.r(-8, y + 4, 17, 1, "#3a6a85");
    g.r(-7, y, 15, 1, "#ffffff");
    g.p(-3, y - 3, "#a9d3e8");
    g.p(-2, y - 3, "#a9d3e8");
    g.p(3, y - 2, "#a9d3e8");
  }
  function turban(g, y, w, o) {
    g.r(-7, y - 2, 15, 6, "#f4f4f4");
    g.r(-6, y - 5, 12, 3, "#ffffff");
    g.r(-4, y - 7, 8, 2, "#ffffff");
    g.r(4, y - 6, 4, 3, "#ffffff");
    g.r(-7, y + 3, 15, 1, "#d3d6de");
    g.r(-3, y - 3, 6, 1, "#d3d6de");
    g.p(2, y - 5, "#d3d6de");
    g.r(-8, y + 4, 2, 4, "#f4f4f4");
    if (o.who === "ca") {
      g.p(-8, y + 8, w.h);
      g.p(8, y + 7, w.h);
      g.p(-8, y + 6, w.h);
    } else {
      g.p(-8, y + 8, w.hi);
      g.p(8, y + 7, w.hi);
    }
  }
  function hood(g, o, y) {
    const c = o.hood === true ? "#a9b0bd" : o.hood,
      d = o.hoodDk || "#8a92a2",
      w = HAIR[o.who] || HAIR.paco;
    g.r(-7, y - 1, 15, 5, c);
    g.r(-6, y - 2, 13, 1, c);
    g.r(-8, y + 4, 3, 10, c);
    g.r(6, y + 4, 3, 10, c);
    g.r(-7, y + 14, 15, 2, d);
    g.r(-5, y + 3, 11, 1, d);
    if (o.hoodHair !== false) {
      g.r(-5, y + 4, 11, 2, w.h);
      g.p(-5, y + 6, w.h);
      g.p(5, y + 6, w.h);
    }
  }

  /* ---------- Cuerpos ---------- */
  const ARMS = {
    down: { L: [-9, -11], R: [9, -11] },
    up: { L: [-12, -31], R: [12, -31] },
    out: { L: [-9, -11], R: [19, -19] },
    outL: { L: [-19, -19], R: [9, -11] },
    hold: { L: [-4, -14], R: [4, -14] },
    clap: { L: [-2, -17], R: [2, -17] },
    ear: { L: [-10, -31], R: [9, -11] },
    behind: { L: [-3, -12], R: [3, -12] },
    cheeks: { L: [-9, -26], R: [9, -26] },
    wave: { L: [-9, -11], R: [13, -29] },
  };
  function armsDraw(g, pose, sleeve, hand, o) {
    const P = typeof pose === "string" ? ARMS[pose] : pose;
    if (!P) return;
    const dark = o && o.sleeveDk;
    [
      ["L", -6],
      ["R", 6],
    ].forEach((s) => {
      const t = P[s[0]];
      if (pose === "behind") {
        g.r(t[0] - 1, t[1], 3, 2, hand);
        return;
      }
      g.l(s[1], -20, t[0], t[1], sleeve, 3);
      if (dark)
        g.l(
          s[1] + (s[0] === "L" ? -1 : 1),
          -19,
          t[0] + (s[0] === "L" ? -1 : 1),
          t[1] - 1,
          dark,
          1,
        );
      if (!(o && o.mitt)) g.r(t[0] - 1, t[1] - 1, 3, 3, hand);
      else g.r(t[0] - 1, t[1] - 1, 3, 3, o.mitt);
    });
  }
  function legs(g, o, a) {
    // a: { col, skin, tat, socks, shoes, sandal, bare }
    const sk = a.skin || SK;
    if (a.bare) {
      g.r(-5, -10 + (a.short || 0), 4, 10 - (a.short || 0), sk);
      g.r(2, -10 + (a.short || 0), 4, 10 - (a.short || 0), sk);
      if (a.tat) {
        tattoo(g, -5, -8, 4, 6, 31);
        tattoo(g, 2, -8, 4, 6, 32);
      }
    }
    if (a.col) {
      g.r(-5, -10, 4, a.len || 10, a.col);
      g.r(2, -10, 4, a.len || 10, a.col);
      if (a.col2) {
        g.r(-5, -10, 1, a.len || 10, a.col2);
        g.r(2, -10, 1, a.len || 10, a.col2);
      }
    }
    if (a.socks) {
      g.r(-5, -5, 4, 5, a.socks);
      g.r(2, -5, 4, 5, a.socks);
    }
    const sc = a.shoes || "#17171c";
    g.r(-6, -2, 6, 2, sc);
    g.r(2, -2, 6, 2, sc);
    if (a.sandal) {
      g.r(-6, -2, 6, 1, "#4a4a56");
      g.r(2, -2, 6, 1, "#4a4a56");
    }
  }
  function torso(g, col, sh, hi, w, x0) {
    w = w || 13;
    x0 = x0 == null ? -6 : x0;
    g.r(x0 + 1, -23, w - 2, 1, col);
    g.r(x0, -22, w, 12, col);
    if (sh) g.r(x0 + w - 2, -22, 2, 12, sh);
    if (hi) g.r(x0 + 1, -22, 1, 10, hi);
  }

  /* Outfits: cada uno dibuja el cuerpo (sin cabeza). dir = 'front' | 'back' | 'side' */
  const OUTFITS = {
    // Paco · look de entrada: chaqueta de plástico marrón, remera barroca, short, calcetas largas
    jacket(g, o, dir) {
      legs(g, o, {
        bare: true,
        tat: true,
        short: 5,
        socks: "#23232c",
        shoes: "#101014",
      });
      g.r(-5, -5, 4, 1, "#d6d6de");
      g.r(2, -5, 4, 1, "#d6d6de"); // borde claro de las calcetas largas
      pr(g, -6, -13, 13, 6, "shorts", 4, 3);
      g.r(-6, -7, 13, 1, "#20243a");
      gloss(g, -6, -23, 13, 11, "#432519", 3, "#a8765c");
      if (dir !== "back") {
        pr(g, -3, -23, 7, 11, "baroque", 5, 2);
        pr(g, -1, -23, 3, 4, "shorts", 2, 2); // pañuelo estampado al cuello
        g.r(-6, -18, 1, 1, "#ffd34d");
        g.r(6, -18, 1, 1, "#ffd34d");
        g.r(-6, -14, 1, 1, "#ffd34d");
        g.r(6, -14, 1, 1, "#ffd34d"); // botones dorados
      }
      armsDraw(g, o.arms || "down", "#432519", SK, { sleeveDk: "#a8765c" });
    },
    // Ca7riel · look de entrada: blazer blanco, cuello leopardo, pantalón barroco ancho, sandalias
    blazer(g, o, dir) {
      pr(g, -7, -12, 15, 12, "baroque", 8, 3);
      g.r(0, -12, 1, 12, "#0f1535");
      g.r(-7, -3, 7, 3, "#17171c");
      g.r(1, -3, 7, 3, "#17171c");
      torso(g, "#f4f1ea", "#dcd8ce", null);
      if (dir !== "back") {
        pr(g, -4, -23, 9, 3, "leopard", 2, 2);
        g.r(-1, -20, 2, 9, "#d0ccc2");
        g.r(-3, -17, 1, 1, "#8a8a92");
        g.r(3, -17, 1, 1, "#8a8a92");
        g.r(-3, -13, 1, 1, "#8a8a92");
        g.r(3, -13, 1, 1, "#8a8a92");
        g.r(-3, -20, 1, 6, "#16161b");
        g.r(-4, -17, 4, 5, "#1a1a20");
        g.p(-3, -16, "#9a9aa8");
      } else pr(g, -5, -23, 11, 2, "leopard", 2, 2);
      armsDraw(g, o.arms || "down", "#f4f1ea", "#d9a47a", {
        sleeveDk: "#dcd8ce",
      });
    },
    // camisa tigre + short (Paco en el kit de bienvenida)
    tiger(g, o, dir) {
      legs(g, o, { bare: true, tat: true, short: 4, shoes: "#2a2a30" });
      pr(g, -6, -12, 13, 5, "tiger", 9, 3);
      pr(g, -6, -23, 13, 12, "tiger", 4, 3);
      g.r(5, -22, 2, 11, "#6b3a2a");
      armsDraw(g, o.arms || "down", "#d98a2b", SK, { sleeveDk: "#9a4b1f" });
    },
    // chaqueta violeta barroca + pantalón violeta (Ca7riel en el kit)
    violet(g, o, dir) {
      pr(g, -6, -12, 13, 12, "violet", 10, 3);
      g.r(0, -12, 1, 12, "#2a1a5e");
      g.r(-6, -3, 6, 3, "#17171c");
      g.r(1, -3, 7, 3, "#17171c");
      pr(g, -6, -23, 13, 12, "violet", 6, 3);
      pr(g, -4, -23, 9, 3, "leopard", 3, 2);
      g.r(0, -20, 1, 9, "#2a1a5e");
      armsDraw(g, o.arms || "down", "#5b3fb5", "#d9a47a", {
        sleeveDk: "#2a1a5e",
      });
    },
    // bata de toalla blanca + pantalón blanco
    robe(g, o, dir) {
      legs(g, o, { col: "#f2f2f4", col2: "#e0e1e6", shoes: "#ffffff" });
      torso(g, "#f6f6f8", "#dcdee4", "#ffffff");
      g.r(-6, -13, 13, 2, "#d8dae2");
      g.r(-1, -22, 2, 10, "#dcdee4");
      armsDraw(g, o.arms || "down", "#f6f6f8", SK, { sleeveDk: "#dcdee4" });
    },
    // jersey blanco + cinturón + pantalón blanco (Paco en arteterapia)
    white(g, o, dir) {
      legs(g, o, { col: "#f4f4f6", col2: "#e0e1e6", shoes: "#ffffff" });
      torso(g, "#f6f6f8", "#dcdee4", "#ffffff");
      g.r(-6, -13, 13, 2, "#6b5a44");
      g.r(-1, -13, 3, 2, "#a8946a");
      g.r(-3, -23, 7, 2, "#ffffff");
      armsDraw(g, o.arms || "down", "#f6f6f8", SK, { sleeveDk: "#dcdee4" });
    },
    // bata oscura larga + pantalón gris (Ca7riel en arteterapia)
    darkrobe(g, o, dir) {
      legs(g, o, { col: "#8a8a90", col2: "#6d6d74", shoes: "#1a1a22" });
      torso(g, "#4a3f3b", "#3a312e", "#6a5a55");
      g.r(-7, -12, 15, 5, "#4a3f3b");
      g.r(5, -12, 3, 5, "#3a312e");
      g.r(-3, -23, 7, 2, "#8a8f98");
      armsDraw(g, o.arms || "down", "#4a3f3b", SK, {
        sleeveDk: "#3a312e",
        mitt: o.mitt,
      });
    },
    // mono de bebé (onesie) con capucha
    onesie(g, o, dir) {
      const c = o.col || "#a9b0bd",
        d = o.colDk || "#8a92a2";
      g.r(-5, -10, 4, 10, c);
      g.r(2, -10, 4, 10, c);
      g.r(-6, -3, 6, 3, d);
      g.r(1, -3, 7, 3, d);
      torso(g, c, d, "#c4cad6");
      g.r(-1, -22, 2, 11, d);
      armsDraw(g, o.arms || "down", c, SK, { sleeveDk: d, mitt: c });
    },
    // todo negro (Paco / Ca7riel en la terapia del dolor)
    black(g, o, dir) {
      legs(g, o, { col: "#1d1d24", shoes: "#0e0e13" });
      g.r(-7, -12, 15, 3, "#2a2a33");
      g.r(-6, -9, 13, 2, "#15151a");
      torso(g, "#17171c", "#0e0e13", "#2a2a33");
      g.r(-3, -23, 7, 2, "#17171c");
      armsDraw(g, o.arms || "down", "#17171c", SK, {
        sleeveDk: "#0e0e13",
        mitt: o.mitt,
      });
    },
    // torso desnudo + short azul + malla (Ca7riel en la terapia del dolor)
    bare(g, o, dir) {
      legs(g, o, { col: "#25252c", shoes: "#0e0e13", len: 10 });
      g.r(-7, -12, 15, 7, "#7a9cc4");
      g.r(-7, -12, 15, 2, "#9aa5a6");
      g.r(-7, -10, 15, 1, "#17171c");
      g.r(0, -9, 1, 4, "#d6e2f0");
      g.r(-6, -22, 13, 10, "#e0b08c");
      g.r(-5, -23, 11, 1, "#e0b08c");
      g.r(-6, -22, 1, 10, "#c99872");
      g.r(6, -22, 1, 10, "#c99872");
      g.r(-6, -16, 13, 2, "#17171c"); // top deportivo
      if (dir === "back") {
        // guadaña tatuada
        g.l(-2, -22, 0, -12, "#2a2a3a", 1);
        g.l(-5, -22, 0, -18, "#2a2a3a", 1);
        g.l(-4, -21, 3, -19, "#2a2a3a", 1);
        g.p(-5, -21, "#2a2a3a");
      } else {
        g.p(-3, -20, "#c99872");
        g.p(3, -20, "#c99872");
      }
      armsDraw(g, o.arms || "down", "#e0b08c", "#e0b08c", {
        sleeveDk: "#c99872",
      });
      if (o.arms === "down" || !o.arms)
        tattoo(g, -9, -19, 3, 6, 41, "#2a2a3a", 0.5);
    },
    // torso al aire con tatuajes (baño de hielo)
    shirtless(g, o, dir) {
      legs(g, o, { bare: true, shoes: "#17171c" });
      g.r(-6, -10, 13, 10, "#17171c");
      g.r(-6, -22, 13, 12, "#e0b08c");
      g.r(-5, -23, 11, 1, "#e0b08c");
      g.r(-6, -22, 1, 12, "#c99872");
      g.r(6, -22, 1, 12, "#c99872");
      tattoo(g, -6, -22, 13, 11, o.tat || 51, "#2a2a3a", 0.28);
      g.p(-2, -19, "#b98860");
      g.p(2, -19, "#b98860");
      armsDraw(g, o.arms || "down", "#e0b08c", "#e0b08c", {
        sleeveDk: "#c99872",
      });
    },
    // suéter peludo (gris o blanco) + short
    sweater(g, o, dir) {
      const c = o.col || "#c9cbd1",
        d = o.colDk || "#a9acb4";
      legs(g, o, { bare: true, short: 3, shoes: "#ffffff" });
      g.r(-6, -10, 13, 5, o.shorts || "#4a4f5e");
      torso(g, c, d, "#e6e7ea");
      g.r(-4, -23, 9, 2, c);
      for (let i = 0; i < 26; i++)
        g.p(
          -6 + ((i * 5) % 13),
          -22 + ((i * 7) % 12),
          cellRand(i, 3, 7) > 0.5 ? "#e8e9ec" : d,
        );
      armsDraw(g, o.arms || "down", c, SK, { sleeveDk: d, mitt: c });
    },
    // uniforme blanco (enfermeras, recepción)
    nurse(g, o, dir) {
      legs(g, o, { col: "#fafafa", col2: "#e0e2e8", shoes: "#ffffff" });
      torso(g, "#f6f7f8", "#dfe2e6", "#ffffff");
      g.r(-3, -23, 7, 2, "#e8eaee");
      armsDraw(g, o.arms || "down", "#f6f7f8", o.hand || "#e8b894", {
        sleeveDk: "#dfe2e6",
      });
    },
  };

  /* actor(g, x, y, o) → dibuja un personaje chibi completo.  o.flip espeja (mira a la izquierda) */
  function actor(g, x, y, o) {
    o = o || {};
    const ctx = g.ctx;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y + (o.dy || 0)));
    if (o.rot) ctx.rotate(o.rot);
    if (o.flip) ctx.scale(-1, 1);
    if (o.scale) ctx.scale(o.scale, o.scale); // escala entera: primer plano (perspectiva)
    const dir = o.dir || "front";
    if (!o.noShadow && !o.rot) {
      ctx.globalAlpha = 0.2;
      g.e(0, -1, 9, 2, "#000000");
      ctx.globalAlpha = 1;
    }
    (OUTFITS[o.outfit] || OUTFITS.robe)(g, o, dir);
    // cuello
    g.r(-2, -24, 5, 3, dir === "back" ? "#d6a47c" : o.skin || SKS);
    if (dir === "back") headBack(g, o);
    else if (dir === "side") headSide(g, o);
    else headFront(g, o);
    ctx.restore();
  }

  __FS.fig = {
    actor,
    HAIR,
    PRINTS,
    pr,
    gloss,
    tattoo,
    printColor,
    ARMS,
    OUTFITS,
    headFront,
  };

  /* contorno de 1 px alrededor de lo dibujado (look del juego) */
  __FS.outline = function (ctx, w, h, color) {
    const img = ctx.getImageData(0, 0, w, h),
      d = img.data;
    const col = hex(color);
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (d[i + 3] > 120) continue;
        const nb = (xx, yy) =>
          xx >= 0 &&
          yy >= 0 &&
          xx < w &&
          yy < h &&
          d[(yy * w + xx) * 4 + 3] > 120;
        if (nb(x - 1, y) || nb(x + 1, y) || nb(x, y - 1) || nb(x, y + 1))
          out[y * w + x] = 1;
      }
    for (let k = 0; k < out.length; k++)
      if (out[k]) {
        const i = k * 4;
        d[i] = col[0];
        d[i + 1] = col[1];
        d[i + 2] = col[2];
        d[i + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
  };
})();
/* ---------------- Escenas 1-6 (120 x 120 px, personajes chibi) ---------------- */
(function () {
  "use strict";
  const { cellRand, fig } = __FS;
  const A = fig.actor,
    pr = fig.pr;
  const SC = (__FS.scenes = __FS.scenes || []);
  const tick = (t, speed, ph) => Math.floor(t * speed + (ph || 0));
  const bob = (t, a, ph) => (a ? tick(t, 2, ph) % 2 : 0);

  /* ---------- común: lobby con ventanales ---------- */
  function lobbyBg(g, mode) {
    g.r(0, 0, 120, 120, "#e3d5b8");
    const door = (x, w) => {
      g.r(x, 0, w, 62, "#6b4a2e");
      g.r(x + 2, 2, w - 4, 58, "#d6e4da");
      g.vgrad(x + 2, 2, w - 4, 22, ["#8fb07a", "#b9cdb0"], 4);
      g.r(x + 2, 24, w - 4, 36, "#c9d3c8");
      g.r(x + 2, 38, w - 4, 6, "#d9d6c8");
      g.r(x + Math.floor(w / 2) - 1, 0, 2, 62, "#6b4a2e");
      g.r(x + 2, 26, w - 4, 2, "#6b4a2e");
      g.r(x + w - 5, 32, 2, 8, "#d8c38a");
    };
    if (mode === "wide") {
      door(2, 38);
      door(42, 38);
      door(82, 36);
    } else {
      door(62, 28);
      door(92, 26);
    }
    g.r(0, 60, 120, 4, "#b99a6a");
    g.r(0, 64, 120, 56, "#cdbd98");
    for (let y = 64; y < 120; y++)
      for (let x = 0; x < 120; x++) {
        const n = cellRand(x >> 1, y >> 1, 9);
        if (n > 0.78) g.p(x, y, "#c0af88");
        else if (n < 0.14) g.p(x, y, "#d8cba8");
      }
    const beam = (x0, w, col) => {
      for (let y = 64; y < 120; y++) {
        const sh = Math.floor((y - 64) * 0.9);
        g.chk(x0 - sh, y, w + Math.floor((y - 64) * 0.35), 1, col, y);
      }
    };
    beam(24, 12, "#eadfc4");
    beam(66, 14, "#eadfc4");
    beam(100, 10, "#e4d8bb");
  }
  const SOFT = { who: "other", outfit: "nurse", hc: "#f1e6c8", hh: "#fffbe6" }; // Sting (recepción)

  /* ===== 1 · EL BOLSO ===== */
  SC.push({
    id: "bolso",
    title: "LA BOLSITA",
    sub: "CHECK-IN · RECEPCIÓN",
    who: ["paco"],
    accent: "#e8b93c",
    bg(g) {
      g.vgrad(0, 0, 120, 78, ["#e9dfc9", "#ddd0b4"], 5);
      for (let y = 4; y < 70; y += 4)
        for (let x = y % 8 ? 2 : 0; x < 120; x += 4) g.p(x, y, "#e0d4ba");
      // ventana
      g.r(6, 10, 30, 38, "#8a6a44");
      g.r(8, 12, 26, 34, "#cfe6f0");
      g.r(8, 12, 26, 12, "#e4f2f6");
      g.r(20, 12, 2, 34, "#8a6a44");
      g.r(8, 28, 26, 2, "#8a6a44");
      g.e(15, 36, 4, 2, "#fff");
      g.e(26, 20, 3, 2, "#fff");
      // cuadro dorado
      g.r(84, 12, 28, 26, "#c79a3a");
      g.r(86, 14, 24, 22, "#a05a3a");
      g.e(98, 25, 6, 6, "#e8b93c");
      g.e(98, 25, 3, 3, "#c4302b");
      g.r(88, 30, 20, 4, "#7a3a28");
      // piso
      g.r(0, 104, 120, 16, "#b8a98a");
      g.chk(0, 104, 120, 16, "#c4b698");
    },
    fg(g, t, a) {
      const k = bob(t, a);
      A(g, 44, 98, {
        ...SOFT,
        who: "other",
        arms: { L: [-9, -11], R: [18, -24 + k] },
        mouth: "smile",
        dy: 0,
      });
      // mostrador
      g.r(0, 80, 120, 4, "#f0e4c8");
      g.r(0, 80, 120, 1, "#fff6dc");
      g.r(0, 84, 120, 22, "#cdb78a");
      g.r(0, 84, 120, 2, "#a98f5c");
      for (let x = 6; x < 120; x += 20) {
        g.r(x, 88, 14, 14, "#c0a97a");
        g.r(x, 88, 14, 1, "#d9c597");
        g.r(x, 101, 14, 1, "#a98f5c");
      }
      g.r(0, 106, 120, 2, "#8a734a");
      // lapiceras azules y campanita
      g.r(6, 77, 12, 2, "#2a4fd0");
      g.r(8, 75, 12, 2, "#3a63e0");
      g.r(100, 77, 12, 2, "#2a4fd0");
      g.e(24, 77, 3, 2, "#e8b93c");
      g.p(24, 74, "#fff2b0");
      // bolso negro charol con medalla dorada
      g.r(62, 68, 15, 11, "#0d0d12");
      g.r(63, 66, 13, 3, "#0d0d12");
      g.r(63, 68, 13, 1, "#4a4a58");
      g.r(63, 72, 13, 1, "#2a2a34");
      g.e(69, 73, 3, 3, "#e8b93c");
      g.p(68, 72, "#fff2b0");
      g.p(70, 74, "#a97a19");
      // asa: arco centrado, sujeto a las dos esquinas de arriba del bolso
      {
        let py = 66;
        for (let i = 0; i <= 11; i++) {
          const hx = 64 + i,
            hy = 66 - Math.round(Math.sin((i / 11) * Math.PI) * 7);
          for (let yy = Math.min(py, hy); yy <= Math.max(py, hy); yy++) {
            g.p(hx, yy, "#e8b93c");
            g.p(hx, yy + 1, "#c99a22");
          }
          py = hy;
        }
        g.p(64, 66, "#a97a19");
        g.p(75, 66, "#a97a19");
      }
      // Paco de perfil (mira a la izquierda), recibiendo el bolso
      A(g, 84, 112, {
        who: "paco",
        outfit: "jacket",
        dir: "side",
        flip: true,
        glasses: false,
        mouth: "sad",
        tear: true,
        eyes: "open",
        arms: { L: [-9, -11], R: [19, -34 + k] },
        dy: bob(t, a, 1),
      });
    },
    ov(g, t, a) {
      if (a) {
        const s = [
          [69, 72],
          [72, 70],
          [67, 75],
          [70, 68],
        ][tick(t, 3) % 4];
        g.p(s[0], s[1], "#ffffff");
        g.p(s[0] - 1, s[1], "#fff2b0");
        g.p(s[0] + 1, s[1], "#fff2b0");
        g.p(s[0], s[1] - 1, "#fff2b0");
        g.p(s[0], s[1] + 1, "#fff2b0");
      }
    },
  });

  /* ===== 2 · PRIMER DÍA ===== */
  SC.push({
    id: "lobby",
    title: "PRIMER DÍA",
    sub: "LOBBY · BIENVENIDOS",
    who: ["paco", "ca"],
    accent: "#6fa8c8",
    bg(g) {
      lobbyBg(g, "wide");
    },
    fg(g, t, a) {
      const pb = bob(t, a);
      A(g, 38, 104, {
        who: "paco",
        outfit: "jacket",
        glasses: true,
        mouth: "smile",
        arms: "down",
        dy: pb,
      });
      // lleva el bolso negro con medalla dorada colgando de la manito
      g.l(46, 95 + pb, 46, 99 + pb, "#e8b93c", 1);
      g.l(51, 95 + pb, 51, 99 + pb, "#e8b93c", 1);
      g.r(46, 94 + pb, 6, 1, "#e8b93c");
      g.r(45, 92 + pb, 8, 4, "#f0c4b0");
      g.r(45, 95 + pb, 8, 1, "#c48f78"); // manito agarrando el asa
      g.r(42, 100 + pb, 14, 9, "#0d0d12");
      g.r(43, 99 + pb, 12, 2, "#0d0d12");
      g.r(43, 102 + pb, 12, 1, "#4a4a58");
      g.e(49, 105 + pb, 2, 2, "#e8b93c");
      g.p(48, 104 + pb, "#fff2b0");
      A(g, 84, 104, {
        who: "ca",
        outfit: "blazer",
        hat: true,
        mouth: "smile",
        arms: "down",
        skin: "#e2b088",
        dy: bob(t, a, 1),
      });
      // cabecita de Sting en primer plano
      g.e(12, 124, 12, 12, "#f1e6c8");
      g.e(9, 118, 6, 3, "#fffbe6");
      for (let i = 0; i < 7; i++)
        g.p(4 + i * 3, 114 + ((i * 3) % 4), "#d8c9a0");
    },
  });

  /* ===== 3 · KIT DE BIENVENIDA ===== */
  SC.push({
    id: "toallas",
    title: "KIT DE BIENVENIDA",
    sub: "BATAS · FORMULARIOS · LOBBY",
    who: ["paco", "ca"],
    accent: "#e8742a",
    bg(g) {
      lobbyBg(g, "right");
      g.r(0, 0, 60, 62, "#e8dcc2");
      // banco con un señor sentado
      g.r(6, 30, 52, 3, "#b8874f");
      g.r(6, 30, 52, 1, "#d1a56a");
      g.r(8, 33, 3, 14, "#5a3c22");
      g.r(52, 33, 3, 14, "#5a3c22");
      g.r(8, 14, 48, 10, "#b8874f");
      g.r(8, 14, 48, 2, "#d1a56a");
      g.r(8, 22, 48, 2, "#7a5530");
      g.r(26, 12, 14, 14, "#2a2a32");
      g.r(28, 6, 10, 9, "#f0c8a0");
      g.r(28, 4, 10, 3, "#c4c4ca");
      g.r(30, 9, 2, 2, "#2d2430");
      g.r(35, 9, 2, 2, "#2d2430");
      g.r(26, 26, 14, 6, "#2a2a32");
      g.r(26, 32, 6, 3, "#f4f4f8");
      g.r(34, 32, 6, 3, "#f4f4f8");
      g.r(38, 16, 9, 7, "#f6f6f6");
    },
    fg(g, t, a) {
      const towel = (x, y) => {
        g.r(x, y, 14, 9, "#fbfbfb");
        g.r(x, y + 6, 14, 3, "#dfe1e8");
        g.r(x + 1, y - 2, 9, 3, "#fbfbfb");
        g.r(x + 8, y - 4, 7, 4, "#f0ece0");
        g.r(x + 9, y - 3, 5, 1, "#c4302b");
        g.r(x + 9, y - 1, 5, 1, "#2c5aa0");
      };
      A(g, 40, 108, {
        who: "paco",
        outfit: "tiger",
        dir: "side",
        glasses: false,
        mouth: "smile",
        arms: { L: [6, -15], R: [10, -14] },
        dy: bob(t, a),
      });
      towel(48, 90 + bob(t, a));
      A(g, 86, 108, {
        who: "ca",
        outfit: "violet",
        dir: "side",
        mouth: "smile",
        skin: "#e2b088",
        arms: { L: [6, -15], R: [10, -14] },
        dy: bob(t, a, 1),
      });
      towel(94, 90 + bob(t, a, 1));
      g.e(10, 122, 12, 12, "#f1e6c8");
      g.e(7, 116, 6, 3, "#fffbe6");
      for (let i = 0; i < 7; i++)
        g.p(2 + i * 3, 112 + ((i * 3) % 4), "#d8c9a0");
    },
  });

  /* ===== 4 · RITUAL DE SONIDO (vista cenital) ===== */
  SC.push({
    id: "estudio",
    title: "RITUAL DE SONIDO",
    sub: "SALA CIRCULAR",
    who: ["paco", "ca"],
    accent: "#d6cfc4",
    bg(g) {
      g.r(0, 0, 120, 120, "#1d1512");
      for (let y = 0; y < 120; y += 4)
        for (let x = ((y / 4) % 2) * 3; x < 120; x += 6)
          g.r(x, y, 5, 1, "#271c18");
      g.e(60, 62, 57, 55, "#2a1f1a");
      g.e(60, 62, 54, 52, "#b9b1a5");
      g.e(60, 62, 52, 50, "#d6cfc4");
      for (let i = 0; i < 700; i++) {
        const x = 8 + Math.floor(cellRand(i, 1, 4) * 104),
          y = 14 + Math.floor(cellRand(i, 2, 4) * 96);
        if (((x - 60) / 52) ** 2 + ((y - 62) / 50) ** 2 < 0.94)
          g.p(x, y, cellRand(i, 3, 4) > 0.5 ? "#c9c2b6" : "#e3ddd2");
      }
      const cab = (pts) => {
        for (let i = 0; i < pts.length - 1; i++)
          g.l(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], "#17151a", 1);
      };
      cab([
        [30, 38],
        [36, 46],
        [48, 42],
        [58, 50],
        [52, 58],
        [62, 64],
        [72, 56],
        [80, 62],
      ]);
      cab([
        [84, 26],
        [70, 34],
        [64, 44],
        [56, 52],
        [48, 60],
        [44, 72],
        [34, 86],
      ]);
      cab([
        [96, 44],
        [86, 50],
        [76, 58],
        [66, 68],
        [60, 78],
        [54, 90],
        [46, 100],
      ]);
      cab([
        [20, 54],
        [28, 62],
        [40, 66],
        [50, 62],
      ]);
      cab([
        [10, 10],
        [3, 24],
        [6, 30],
      ]);
      cab([
        [96, 6],
        [108, 14],
        [116, 6],
      ]);
    },
    fg(g, t, a) {
      const spk = (x, y, w, h) => {
        g.r(x, y, w, h, "#121216");
        g.r(x, y, w, 1, "#2a2a32");
        g.e(x + w / 2, y + h / 2 + 1, w / 3, w / 3, "#26262e");
        g.e(x + w / 2, y + h / 2 + 1, w / 6, w / 6, "#0a0a0e");
      };
      spk(46, 14, 18, 16);
      spk(78, 14, 20, 17);
      g.r(86, 8, 8, 3, "#f0f0f0");
      g.r(52, 8, 4, 6, "#cfc2a0");
      g.r(92, 40, 14, 11, "#2a2a30");
      g.r(92, 40, 14, 2, "#46464e");
      g.r(96, 44, 6, 2, "#8a8a92");
      g.r(58, 46, 18, 5, "#121216");
      for (let i = 0; i < 8; i++) g.p(60 + i * 2, 48, "#46c46a");
      g.r(42, 76, 20, 7, "#dfe3e6");
      g.r(43, 77, 18, 1, "#aab0b6");
      for (let i = 0; i < 6; i++) g.p(45 + i * 3, 80, "#ee7a3a");
      g.r(52, 54, 5, 4, "#2a2a30");
      g.r(64, 60, 6, 4, "#121216");
      // guitarra eléctrica (abajo-izq) y bajo (derecha)
      g.l(24, 100, 52, 86, "#1a1a20", 8);
      g.l(18, 104, 28, 98, "#1a1a20", 9);
      g.r(30, 94, 8, 4, "#e8e8ee");
      g.l(34, 93, 58, 82, "#9b6a3a", 3);
      g.l(58, 82, 68, 76, "#2a1d12", 3);
      for (let i = 0; i < 5; i++) g.p(36 + i * 5, 92 - i * 2, "#d8c8a0");
      g.l(96, 64, 78, 80, "#17171c", 9);
      g.l(74, 84, 82, 76, "#17171c", 8);
      g.r(80, 70, 8, 6, "#e8e8ee");
      g.l(94, 62, 108, 44, "#9b6a3a", 2);
      g.l(108, 44, 112, 40, "#2a1d12", 3);
      // Paco arrodillado sobre la alfombra, mirando a cámara con las manos en las orejas
      const k = bob(t, a);
      A(g, 28, 68, {
        who: "paco",
        outfit: "robe",
        mouth: "open",
        eyes: "open",
        arms: { L: [-10, -30 - k], R: [10, -30 - k] },
        dy: 0,
      });
      g.e(28, 63, 9, 5, "#f6f6f8");
      g.e(28, 64, 9, 2, "#e0e1e6"); // la bata se abre en el suelo
      // Ca7riel acostado con bata blanca (cabeza oscura rizada, zapatillas blancas)
      A(g, 70, 70, {
        who: "ca",
        outfit: "robe",
        rot: Math.PI / 2 + 0.25,
        dir: "front",
        mouth: "line",
        eyes: "closed",
        arms: { L: [-9, -11], R: [9, -26] },
      });
    },
    ov(g, t, a) {
      if (!a) return;
      const ph = (t * 1.4) % 1;
      [
        [55, 22],
        [88, 22],
      ].forEach((s, i) => {
        const r = 6 + ph * 14;
        for (let k = 0; k < 14; k++) {
          const ang = -0.6 + k * 0.13 + i * 0.4;
          g.p(
            s[0] + Math.cos(ang) * r,
            s[1] + Math.sin(ang) * r + 8,
            ph < 0.8 ? "#fff6d8" : "#d6cfc4",
          );
        }
      });
    },
  });

  /* ===== 5 · SKIN CHANGE ARTOTHERAPY ===== */
  function easel(g, x, y, w, h, paint) {
    g.l(x, y + h + 4, x + 3, y - 3, "#d8b078", 2);
    g.l(x + w, y + h + 6, x + w - 3, y - 3, "#d8b078", 2);
    g.l(x + w / 2, y + h + 8, x + w / 2, y + 4, "#c89a5c", 2);
    g.r(x - 2, y + h - 2, w + 4, 2, "#c89a5c");
    g.r(x, y, w, h, "#fafafa");
    g.r(x, y + h - 1, w, 1, "#d6d6dc");
    g.r(x + w - 1, y, 1, h, "#e2e2e8");
    for (let i = 0; i < (paint || 0); i++) {
      const px = x + 1 + ((i * 7) % (w - 3)),
        py = y + 2 + ((i * 11) % (h - 5));
      g.r(px, py, 3, 2, "#c8372d");
      g.p(px + 1, py + 2, "#8a1f1c");
    }
  }
  SC.push({
    id: "skin",
    title: "SKIN CHANGE ARTOTHERAPY",
    sub: "NADIE INVENTA NADA NUEVO",
    who: ["ca", "paco"],
    accent: "#c8372d",
    bg(g) {
      g.vgrad(0, 0, 120, 50, ["#eceeee", "#dcdfe0"], 5);
      g.e(60, 6, 40, 16, "#f7f8f8");
      g.e(60, 6, 34, 12, "#ffffff");
      g.e(60, 22, 70, 22, "#e4e7e7");
      g.chk(0, 30, 120, 10, "#e0e3e3");
      g.r(0, 40, 120, 7, "#9b7a58");
      g.r(0, 40, 120, 1, "#c29a6c");
      g.r(0, 46, 120, 1, "#6d5238");
      for (let x = 4; x < 120; x += 22) g.r(x, 47, 2, 6, "#6d5238");
      g.r(0, 53, 120, 6, "#222642");
      g.r(0, 53, 120, 1, "#3a3f66");
      for (let y = 59; y < 120; y++)
        g.r(0, y, 120, 1, y < 66 ? "#9dabc4" : "#a9b6cc");
      for (let r = 50; r < 130; r += 22)
        for (let x = 0; x < 120; x++) {
          const yy =
            59 +
            Math.round(
              Math.sqrt(Math.max(0, 1 - ((x - 60) / r) ** 2)) * r * 0.35,
            );
          if (yy < 120) g.p(x, yy, "#b6c2d6");
        }
    },
    fg(g, t, a) {
      const k = a ? tick(t, 3) % 2 : 0;
      easel(g, 46, 62, 18, 24, 0);
      A(g, 28, 106, {
        who: "ca",
        outfit: "darkrobe",
        red: true,
        mouth: "line",
        arms: "hold",
        mitt: "#c8372d",
        dy: bob(t, a),
      });
      easel(g, 74, 62, 18, 24, 5);
      A(g, 100, 106, {
        who: "paco",
        outfit: "white",
        red: true,
        mouth: "line",
        arms: { L: [-9, -11], R: [-19 + k * 2, -22] },
        mitt: "#c8372d",
        dy: bob(t, a, 1),
      });
      g.e(60, 114, 6, 3, "#d8d8de");
      g.e(60, 112, 5, 2, "#c8372d");
      g.e(58, 112, 2, 1, "#e5584c"); // paleta con pintura roja
      g.e(12, 116, 5, 2, "#c8372d");
      g.p(10, 115, "#e5584c");
    },
    ov(g, t, a) {
      if (a) {
        const d = tick(t, 4) % 6;
        g.p(104, 112 + d, "#c8372d");
        g.p(97, 106 + (d % 4), "#a82a22");
      }
    },
  });

  /* ===== 6 · CRYO CEREBRAL REBIRTH ===== */
  SC.push({
    id: "cryo",
    title: "GOO GOO GA GA",
    sub: "VOLVER A NACER, PARA NUNCA MORIR",
    who: ["ca", "paco"],
    accent: "#8fbfe0",
    bg(g) {
      g.vgrad(0, 0, 120, 34, ["#7f8589", "#9aa0a2"], 5);
      for (let i = 0; i < 260; i++)
        g.p(
          Math.floor(cellRand(i, 1, 8) * 120),
          Math.floor(cellRand(i, 2, 8) * 34),
          cellRand(i, 3, 8) > 0.5 ? "#aab0b2" : "#70767a",
        );
      g.e(38, 14, 24, 6, "#f6f9f8");
      g.e(38, 14, 20, 4, "#ffffff");
      g.e(94, 24, 14, 3, "#f0f4f3");
      g.r(0, 34, 120, 56, "#b9beb8");
      g.r(0, 34, 120, 2, "#a3a8a3");
      g.r(48, 38, 18, 36, "#e8f4f0");
      g.r(50, 40, 14, 32, "#f6fbf8");
      g.r(4, 62, 112, 18, "#7e9886");
      g.r(4, 62, 112, 3, "#9db5a5");
      g.r(6, 80, 108, 8, "#8fa898");
      g.r(6, 86, 108, 2, "#667d6e");
      g.r(0, 90, 120, 30, "#8d908f");
      for (let i = 0; i < 160; i++)
        g.p(
          Math.floor(cellRand(i, 4, 8) * 120),
          90 + Math.floor(cellRand(i, 5, 8) * 30),
          cellRand(i, 6, 8) > 0.5 ? "#9b9e9d" : "#7f8281",
        );
    },
    fg(g, t, a) {
      const bl = a && tick(t, 1) % 4 === 3;
      const pat = (x, y, who, col, dk, mouth, ph) =>
        A(g, x, y, {
          who,
          outfit: "onesie",
          hood: col,
          hoodDk: dk,
          col,
          colDk: dk,
          mouth,
          eyes: bl ? "closed" : "open",
          arms: "down",
          dy: bob(t, a, ph),
        });
      const nurse = (x, y, hc, hh, ph) =>
        A(g, x, y, {
          who: "other",
          outfit: "nurse",
          dir: "side",
          flip: true,
          pony: true,
          hc,
          hh,
          arms: { L: [-12, -28], R: [-12, -25] },
          mouth: "smile",
          dy: bob(t, a, ph),
        });
      pat(22, 100, "paco", "#a9b0bd", "#8a92a2", "line", 0);
      nurse(40, 106, "#cdb08c", "#e8d4b4", 1);
      pat(66, 96, "ca", "#3a6fb0", "#2a5590", "smile", 1);
      nurse(84, 102, "#6a2f24", "#8c4636", 0);
      pat(110, 104, "ca", "#a9b0bd", "#8a92a2", "line", 0);
      // osito de peluche con moño turquesa
      const b = bob(t, a);
      g.e(56, 104 + b, 8, 9, "#8a5532");
      g.e(53, 102 + b, 3, 4, "#a0683e");
      g.e(51, 92 + b, 3, 3, "#8a5532");
      g.e(61, 92 + b, 3, 3, "#8a5532");
      g.e(56, 94 + b, 6, 5, "#8a5532");
      g.e(56, 96 + b, 3, 2, "#d8b48a");
      g.p(56, 95 + b, "#2a1810");
      g.p(53, 93 + b, "#2a1810");
      g.p(59, 93 + b, "#2a1810");
      g.r(53, 99 + b, 6, 2, "#2c9c8f");
      g.p(56, 99 + b, "#7fd6cb");
      g.l(49, 100 + b, 46, 108 + b, "#8a5532", 4);
      g.l(63, 100 + b, 66, 108 + b, "#8a5532", 4);
      g.e(51, 113 + b, 4, 3, "#8a5532");
      g.e(61, 113 + b, 4, 3, "#8a5532");
    },
    ov(g, t, a) {
      if (a) {
        const f = 0.5 + 0.5 * Math.sin(t * 2);
        g.ctx.globalAlpha = 0.2 * f;
        g.e(38, 14, 24, 6, "#ffffff");
        g.ctx.globalAlpha = 1;
      }
    },
  });
})();
/* ---------------- Escenas 7-12 (120 x 120 px, personajes chibi) ---------------- */
(function () {
  "use strict";
  const { cellRand, fig } = __FS;
  const A = fig.actor;
  const SC = (__FS.scenes = __FS.scenes || []);
  const tick = (t, speed, ph) => Math.floor(t * speed + (ph || 0));
  const bob = (t, a, ph) => (a ? tick(t, 2, ph) % 2 : 0);

  /* ===== 7 · REGRESIÓN HIPNÓTICA ===== */
  SC.push({
    id: "regresion",
    title: "REGRESIÓN HIPNÓTICA",
    sub: "SALA CRYO · SOFÁ VERDE",
    who: ["ca"],
    accent: "#90ac98",
    bg(g) {
      // pared celeste-grisácea con grandes planos angulares, como en la foto
      g.r(0, 0, 120, 120, "#b4c4c6");
      g.poly(
        [
          [0, 0],
          [70, 0],
          [48, 34],
          [0, 46],
        ],
        "#cbd9da",
      ); // plano claro, arriba a la izquierda
      g.poly(
        [
          [70, 0],
          [120, 0],
          [120, 28],
          [88, 36],
          [48, 34],
        ],
        "#a6b8bb",
      ); // plano oscuro, arriba a la derecha
      g.poly(
        [
          [0, 46],
          [48, 34],
          [88, 36],
          [120, 28],
          [120, 62],
          [0, 70],
        ],
        "#b9c9cb",
      );
      g.poly(
        [
          [84, 36],
          [120, 28],
          [120, 50],
          [96, 58],
        ],
        "#9fb1b4",
      ); // esquina saliente
      g.l(48, 34, 70, 0, "#e3eeee", 1);
      g.l(48, 34, 88, 36, "#9aadb0", 1);
      g.l(88, 36, 120, 28, "#8fa3a6", 1);
      g.l(0, 46, 48, 34, "#a7babc", 1);
      for (let i = 0; i < 240; i++)
        g.p(
          Math.floor(cellRand(i, 1, 6) * 120),
          Math.floor(cellRand(i, 2, 6) * 66),
          cellRand(i, 3, 6) > 0.5 ? "#c3d1d2" : "#a9bbbd",
        );
      // sofá verde grisáceo visto en diagonal (cámara de 3/4, más cerca de la escena)
      g.poly([[0, 64], [120, 40], [120, 92], [0, 108]], "#8fa996"); // respaldo
      g.l(0, 64, 120, 40, "#b0c7b5", 2); // borde superior claro
      g.l(0, 108, 120, 92, "#6f8976", 2);
      g.l(38, 60, 38, 104, "#7a9582", 1); // costuras del respaldo
      g.l(39, 60, 39, 104, "#a3bba8", 1);
      g.l(84, 46, 84, 98, "#7a9582", 1);
      g.l(85, 46, 85, 98, "#a3bba8", 1);
      g.poly([[100, 44], [120, 40], [120, 64], [104, 68]], "#85a08d"); // módulo del fondo
      g.poly([[0, 104], [120, 88], [120, 120], [0, 120]], "#7f9b88"); // asiento
      g.l(0, 104, 120, 88, "#a9c1ae", 2);
      g.poly([[0, 116], [120, 108], [120, 120], [0, 120]], "#617b6a"); // frente del asiento
      g.e(8, 96, 14, 22, "#6e8a79"); // apoyabrazos izquierdo
      g.e(8, 90, 11, 15, "#86a18f");
      for (let i = 0; i < 120; i++)
        g.p(
          Math.floor(cellRand(i, 4, 8) * 120),
          96 + Math.floor(cellRand(i, 5, 8) * 24),
          cellRand(i, 6, 8) > 0.5 ? "#89a592" : "#76917f",
        );
    },
    fg(g, t, a) {
      // Versión "tierna" (cuerpo chibi como los demás personajes de las cartas):
      // cabeza grande con capucha gris y forro blanco, cuerpito redondo, piernas cortas
      // cruzadas, y un pie de pijama en la boca (los labios quedan por encima del pie),
      // sujeto con las dos manitas.
      const b = bob(t, a),
        G = "#a9b0bd",
        GD = "#8a92a2",
        GDD = "#6c7485",
        GL = "#cfd5e0",
        WH = "#f6f4ee",
        K = "#1c1b21",
        SKN = "#f2cfa8",
        SKD = "#dca486",
        SOLE = "#dfe3ea",
        LIP = "#d9808c",
        LIPD = "#b85a68";
      // tubo redondeado con contorno oscuro (así los miembros no se funden con el cuerpo)
      const tube = (x1, y1, x2, y2, w, c) => {
        g.l(x1, y1, x2, y2, GD, w + 2);
        g.l(x1, y1, x2, y2, c || G, w);
      };
      // ---- base de las piernas (une todo y no deja huecos) ----
      g.e(62, 94, 31, 8, GD);
      g.e(62, 93, 30, 7, G);
      // ---- pierna izquierda: rodilla a la izquierda, la espinilla cruza hacia el centro ----
      tube(34, 92, 66, 98, 7);
      g.e(33, 92, 8, 6, GD);
      g.e(33, 91, 7, 5, G);
      g.e(31, 89, 4, 2, GL);
      g.l(37, 91, 60, 95, GL, 1);
      // pie de esa pierna, con la suela hacia la cámara
      g.e(72, 99, 10, 6, GD);
      g.e(72, 98, 9, 5, G);
      g.e(73, 100, 6, 3, SOLE);
      g.p(71, 100, GD);
      g.p(74, 100, GD);
      g.r(63, 94, 2, 8, GD); // puño del tobillo
      // ---- pierna derecha: el muslo queda sobre el asiento ----
      tube(64, 94, 88, 92, 7);
      // ---- cuerpito redondo con cierre ----
      g.e(62, 74, 19, 17, GD);
      g.e(62, 73, 18, 16, G);
      g.e(55, 66, 7, 5, GL); // luz del pecho
      g.l(63, 60, 63, 88, GD, 1); // cierre
      for (let y = 64; y < 88; y += 4) g.p(62, y, GL);
      g.e(62, 88, 18, 3, GD);
      // ---- cabeza grande: capucha + forro blanco + carita ----
      const hy = 41 + b;
      g.e(62, hy, 24, 21, GD);
      g.e(62, hy - 1, 23, 20, G);
      g.e(83, hy + 12, 5, 8, G); // capucha que cuelga atrás
      g.e(84, hy + 14, 3, 6, GD);
      g.e(50, hy - 12, 10, 4, GL); // luz de la capucha
      g.e(62, hy + 3, 17, 16, WH); // forro blanco
      g.e(62, hy + 4, 15, 14, "#e2ded2");
      g.e(62, hy + 4, 14, 13, WH);
      g.r(49, hy + 2, 27, 15, SKN); // carita
      g.r(51, hy + 17, 23, 1, SKN);
      g.r(48, hy + 6, 1, 8, SKN);
      g.r(76, hy + 6, 1, 8, SKN);
      // flequillo oscuro (pelo de Ca7riel)
      g.r(49, hy - 3, 27, 6, K);
      g.r(47, hy - 1, 3, 8, K);
      g.r(75, hy - 1, 3, 8, K);
      g.p(53, hy + 3, K);
      g.p(58, hy + 3, K);
      g.p(66, hy + 3, K);
      g.p(71, hy + 3, K);
      g.r(52, hy - 2, 4, 1, "#46434f");
      g.r(64, hy - 2, 3, 1, "#46434f");
      const bl = a && tick(t, 1) % 4 === 3;
      if (bl) {
        g.r(53, hy + 8, 5, 1, "#2d2430");
        g.r(67, hy + 8, 5, 1, "#2d2430");
      } else {
        g.r(53, hy + 6, 5, 5, "#2d2430");
        g.r(67, hy + 6, 5, 5, "#2d2430");
        g.r(54, hy + 7, 2, 2, "#ffffff");
        g.r(68, hy + 7, 2, 2, "#ffffff");
      }
      g.r(50, hy + 11, 3, 2, "#f3a0a6"); // mejillas
      g.r(72, hy + 11, 3, 2, "#f3a0a6");
      // ---- pierna levantada: sube desde la rodilla, por delante del cuerpo, hasta el pie ----
      tube(88, 90, 71, 75 + b, 7);
      g.l(86, 86, 73, 73 + b, GL, 1); // luz en el borde de arriba
      g.e(89, 91, 8, 6, GD); // rodilla (tapa el arranque del tubo: la pierna sale de ahí)
      g.e(88, 90, 7, 5, G);
      g.e(90, 88, 4, 2, GL);
      // ---- pie: planta clara con forma de huella, talón redondo ----
      g.e(62, 62 + b, 9, 8, GDD); // contorno
      g.r(57, 62 + b, 11, 9, GDD);
      g.e(62, 71 + b, 6, 5, GDD);
      g.e(62, 62 + b, 8, 7, G);
      g.r(58, 62 + b, 9, 8, G);
      g.e(62, 71 + b, 5, 4, G);
      g.e(62, 62 + b, 6, 5, SOLE); // planta: parte ancha
      g.r(59, 64 + b, 7, 5, SOLE); // arco
      g.e(62, 71 + b, 3, 3, SOLE); // talón
      g.r(63, 66 + b, 3, 1, G);
      g.r(59, 67 + b, 3, 1, G); // curva del arco
      for (const [x, y] of [[60, 60], [64, 60], [62, 63], [60, 66], [64, 66], [62, 70]]) g.p(x, y + b, "#a9b0bd"); // dibujo antideslizante
      g.l(71, 81 + b, 77, 74 + b, GDD, 2); // puño del tobillo (cruza el tubo de la pierna)
      // ---- boca: un solo labio, finito, POR ENCIMA del pie (la punta queda escondida) ----
      g.r(57, hy + 13, 11, 1, SKN); // tapa la puntita del pie: queda escondida tras el labio
      g.r(57, hy + 14, 11, 1, LIPD); // borde del labio
      g.r(57, hy + 15, 11, 1, LIP); // labio
      g.p(56, hy + 14, "#6a1a26");
      g.p(56, hy + 15, "#6a1a26");
      g.p(68, hy + 14, "#6a1a26");
      g.p(68, hy + 15, "#6a1a26"); // comisuras de la boca alrededor del pie
      g.p(59, hy + 15, "#f0b0b8"); // brillito
      // ---- bracitos y manitas que sujetan el pie ----
      g.l(46, 78, 54, 67 + b, GD, 6);
      g.l(46, 78, 54, 67 + b, G, 4);
      g.l(78, 78, 70, 67 + b, GD, 6);
      g.l(78, 78, 70, 67 + b, G, 4);
      g.e(54, 67 + b, 4, 4, SKD);
      g.e(54, 66 + b, 3, 3, SKN);
      g.e(70, 67 + b, 4, 4, SKD);
      g.e(70, 66 + b, 3, 3, SKN);
      g.p(53, 65 + b, "#fff0e0");
      g.p(69, 65 + b, "#fff0e0");
    },
    ov(g, t, a) {
      if (a) {
        const p = tick(t, 2) % 4;
        g.p(36 + p * 2, 26 - p * 3, "#e6f2ee");
        g.p(96 - p, 28 - p * 2, "#e6f2ee");
      }
    },
  });

  /* ===== 8/9 · PAIN ENDURENCE MENTHORING ===== */
  function slapRoom(g) {
    g.r(0, 0, 120, 50, "#dad7c7");
    for (let y = 4; y < 50; y += 6) {
      g.r(0, y, 120, 1, "#c8c5b4");
      for (let x = ((y / 6) % 2) * 10; x < 120; x += 20)
        g.r(x, y - 6 + 1, 1, 6, "#c8c5b4");
    }
    g.r(0, 50, 120, 4, "#17171c");
    g.vgrad(0, 54, 120, 66, ["#7fa8c4", "#6f9bbb"], 5);
    for (let i = 0; i < 260; i++)
      g.p(
        Math.floor(cellRand(i, 1, 2) * 120),
        54 + Math.floor(cellRand(i, 2, 2) * 66),
        cellRand(i, 3, 2) > 0.5 ? "#86b0cc" : "#6a96b6",
      );
  }
  function plaf(g, x, y) {
    // estrellita de impacto
    g.r(x - 1, y - 4, 2, 9, "#fff2b0");
    g.r(x - 4, y - 1, 9, 2, "#fff2b0");
    g.l(x - 3, y - 3, x + 3, y + 3, "#ffd34d", 1);
    g.l(x + 3, y - 3, x - 3, y + 3, "#ffd34d", 1);
  }
  // Bofetada: el que pega mira a cámara (con antifaz y la boca gritando) y estira el brazo
  // hasta la cabeza del otro, que se ve DE ESPALDAS y se tambalea con el golpe.
  // Animada: prepara el golpe / golpea.
  function plafS(g, x, y) {
    // estrellita de impacto chica (no tapa la mano ni la cabeza)
    g.r(x - 1, y - 3, 2, 7, "#fff2b0");
    g.r(x - 3, y - 1, 7, 2, "#fff2b0");
    g.p(x - 2, y - 2, "#ffd34d");
    g.p(x + 2, y - 2, "#ffd34d");
    g.p(x - 2, y + 2, "#ffd34d");
    g.p(x + 2, y + 2, "#ffd34d");
  }
  function slapHit(t, a) {
    return a ? tick(t, 1.5) % 2 === 1 : true;
  }
  // Perspectiva (como en la foto): casi superpuestos. El golpeado está en primer plano, de
  // espaldas; el que pega está detrás, de frente, con antifaz y la boca abierta, y le pega
  // CRUZANDO el brazo por delante del pecho: Ca7riel con la derecha, Paco con la izquierda.
  // Los dos con el mismo tamaño de píxel.
  const FYV = 108, // pies del golpeado (cerca de la cámara, queda cortado por abajo)
    FYS = 96; // pies del que pega (un poco más lejos)
  function slapX(c, hit) {
    const vx = c.vx + (hit ? 2 * c.f : 0); // f: 1 = el que pega está a la izquierda, -1 = a la derecha
    return { vx, hx: vx - c.f * 9, hy: FYV - 31 };
  }
  function slap(g, t, a, c) {
    const hit = slapHit(t, a),
      f = c.f,
      { vx, hx, hy } = slapX(c, hit),
      ax = hx - c.sx,
      ay = hy - FYS;
    // f = 1 → pega Ca7riel con la DERECHA (brazo del lado izquierdo de la imagen) cruzando el pecho
    // f = -1 → pega Paco con la IZQUIERDA (brazo del lado derecho de la imagen) cruzando el pecho
    A(g, c.sx, FYS, {
      who: c.slapper,
      outfit: c.sOutfit,
      blind: true,
      mouth: hit ? "laugh" : "open",
      arms: hit
        ? f === 1
          ? { L: [ax, ay], R: [9, -11] }
          : { L: [-9, -11], R: [ax, ay] }
        : f === 1
          ? { L: [-11, -37], R: [9, -11] }
          : { L: [-9, -11], R: [11, -37] },
      dy: bob(t, a, 1),
    });
    A(g, vx, FYV, {
      who: c.victim,
      outfit: c.vOutfit,
      dir: "back",
      arms: c.vArms,
      dy: bob(t, a),
    });
    if (hit) {
      // el brazo que pega, con contorno, por delante del pecho y hasta la cara del otro
      const px = c.sx + (f === 1 ? -6 : 6),
        py = FYS - 21 + bob(t, a, 1),
        col = c.sOutfit === "bare" ? "#d9a67c" : "#3a3a46";
      g.l(px, py, hx, hy, "#241b2e", 4);
      g.l(px, py, hx, hy, col, 2);
      g.e(hx, hy, 4, 4, "#241b2e");
      g.e(hx, hy, 3, 3, "#dca486");
      g.e(hx, hy - 1, 2, 2, "#f2cfa8");
      for (const [dx, dy] of [[12, -36], [15, -31], [11, -27]]) g.p(vx + f * dx, FYV + dy, "#bfe6f5");
    }
  }
  const SLAP1 = { f: 1, sx: 48, vx: 62, slapper: "ca", sOutfit: "bare", victim: "paco", vOutfit: "black", vArms: "down" },
    SLAP2 = { f: -1, sx: 72, vx: 58, slapper: "paco", sOutfit: "black", victim: "ca", vOutfit: "bare", vArms: "behind" };
  SC.push({
    id: "dolor1",
    title: "PAIN ENDURENCE MENTHORING I",
    sub: "RONDA CONFRONTACIÓN",
    who: ["ca", "paco"],
    accent: "#7fa8c4",
    bg: slapRoom,
    fg(g, t, a) {
      slap(g, t, a, SLAP1);
    },
    ov(g, t, a) {
      const hit = slapHit(t, a);
      if (hit) plafS(g, slapX(SLAP1, hit).hx + 3, 67);
    },
  });
  SC.push({
    id: "dolor2",
    title: "PAIN ENDURENCE MENTHORING II",
    sub: "RONDA CONFRONTACIÓN",
    who: ["ca", "paco"],
    accent: "#7fa8c4",
    bg: slapRoom,
    fg(g, t, a) {
      slap(g, t, a, SLAP2);
    },
    ov(g, t, a) {
      const hit = slapHit(t, a);
      if (hit) plafS(g, slapX(SLAP2, hit).hx - 3, 67);
    },
  });

  /* ===== 10 · BAÑO DE HIELO ===== */
  SC.push({
    id: "hielo",
    title: "AY AY AY",
    sub: "BAÑO DE HIELO",
    who: ["ca", "paco"],
    accent: "#aab8c8",
    bg(g) {
      g.r(0, 0, 120, 56, "#8b8d93");
      for (let x = 0; x < 120; x += 4) {
        g.r(x, 0, 2, 56, "#7b7d83");
        g.r(x + 2, 0, 1, 56, "#9a9ca2");
      }
      for (let i = 0; i < 120; i++)
        g.p(
          Math.floor(cellRand(i, 1, 3) * 120),
          Math.floor(cellRand(i, 2, 3) * 56),
          "#6d6f75",
        );
      g.r(0, 56, 120, 64, "#8a877e");
      g.r(0, 56, 120, 2, "#6f6c64");
      for (let i = 0; i < 260; i++)
        g.p(
          Math.floor(cellRand(i, 4, 3) * 120),
          58 + Math.floor(cellRand(i, 5, 3) * 62),
          cellRand(i, 6, 3) > 0.5 ? "#98958b" : "#78756c",
        );
      // sábanas y toallas en el piso
      g.e(22, 112, 16, 5, "#dfe1e8");
      g.e(66, 114, 18, 5, "#eef0f4");
      g.e(104, 110, 12, 4, "#cfd3dc");
      g.e(46, 108, 8, 3, "#b9bec9");
    },
    fg(g, t, a) {
      const tub = (cx, topY) => {
        g.e(cx, topY + 24, 18, 6, "#6e757e");
        g.r(cx - 18, topY, 36, 24, "#9aa1aa");
        g.r(cx - 18, topY, 36, 2, "#bcc3cc");
        for (let x = cx - 16; x < cx + 17; x += 4)
          g.r(x, topY + 2, 1, 22, "#7e858e");
        g.r(cx - 18, topY + 20, 36, 4, "#868d96");
        g.e(cx, topY + 24, 18, 5, "#868d96");
      };
      const water = (cx, topY) => {
        g.e(cx, topY, 17, 5, "#e4edf4");
        g.e(cx, topY - 1, 14, 3, "#f4f9fc");
        g.p(cx - 8, topY, "#bfd2e0");
        g.p(cx + 7, topY + 1, "#bfd2e0");
        g.r(cx - 3, topY + 1, 3, 2, "#ffffff");
      };
      // personas (el torso asoma sobre el borde)
      A(g, 22, 80 + bob(t, a), {
        who: "ca",
        outfit: "shirtless",
        tat: 61,
        mouth: "line",
        eyes: "closed",
        arms: { L: [-11, -10], R: [11, -10] },
        noShadow: true,
      });
      A(g, 61, 72 + bob(t, a, 1), {
        who: "other",
        outfit: "shirtless",
        tat: 62,
        hc: "#1c1b21",
        hh: "#4a4756",
        mouth: "laugh",
        eyes: "happy",
        arms: { L: [-12, -9], R: [12, -9] },
        noShadow: true,
      });
      A(g, 100, 80 + bob(t, a), {
        who: "paco",
        outfit: "shirtless",
        tat: 63,
        mouth: "laugh",
        eyes: "happy",
        arms: { L: [-11, -10], R: [11, -10] },
        noShadow: true,
      });
      tub(22, 70);
      water(22, 70);
      tub(61, 62);
      water(61, 62);
      tub(100, 70);
      water(100, 70);
      // manos sobre el borde
      g.r(9, 69, 3, 3, "#e0b08c");
      g.r(33, 69, 3, 3, "#e0b08c");
      g.r(87, 69, 3, 3, "#f0c8a0");
      g.r(111, 69, 3, 3, "#f0c8a0");
      // enfermera con monitor (arriba a la izquierda)
      g.r(0, 14, 9, 40, "#f4f4f6");
      g.r(5, 14, 4, 40, "#dcdfe4");
      g.r(0, 44, 9, 6, "#e8eaee");
      g.r(0, 54, 7, 4, "#e8b894");
    },
    ov(g, t, a) {
      if (a) {
        const p = tick(t, 2) % 4;
        [
          [22, 60],
          [61, 52],
          [100, 60],
        ].forEach((s, i) =>
          g.p(
            s[0] + 6 - ((p + i) % 4) * 3,
            s[1] - ((p + i) % 4) * 3,
            "#e6f4ff",
          ),
        );
      }
    },
  });

  /* ===== 11 · LUZ ROJA ===== */
  SC.push({
    id: "luzroja",
    title: "LO QUIERO YA !",
    sub: "TERAPIA DE LUZ ROJA",
    who: ["paco", "ca"],
    accent: "#ff5a50",
    tint: "#ff6655",
    bg(g) {
      g.vgrad(0, 0, 120, 120, ["#2a1216", "#140608", "#0c0304"], 6);
      g.e(60, 100, 56, 10, "#1a0608");
    },
    fg(g, t, a) {
      // camilla de luces LED
      g.poly(
        [
          [2, 78],
          [118, 70],
          [118, 96],
          [2, 104],
        ],
        "#5a1018",
      );
      g.poly(
        [
          [2, 78],
          [118, 70],
          [118, 74],
          [2, 82],
        ],
        "#8a1c24",
      );
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 20; i++) {
          const x = 8 + i * 5.4,
            y = 83 + j * 5 - Math.round(i * 0.35);
          g.p(
            x,
            y,
            (i * 3 + j * 5 + (a ? tick(t, 4) : 0)) % 7 === 0
              ? "#ffffff"
              : "#ff8a80",
          );
        }
      // dos acostados: Paco (cabeza a la izquierda) y Ca7riel (a la derecha)
      A(g, 56, 88, {
        who: "paco",
        outfit: "robe",
        rot: -Math.PI / 2,
        mouth: "line",
        eyes: "closed",
        arms: { L: [-9, -11], R: [9, -11] },
        noShadow: true,
        dy: bob(t, a),
      });
      A(g, 66, 92, {
        who: "ca",
        outfit: "robe",
        rot: Math.PI / 2,
        mouth: "line",
        eyes: "closed",
        arms: { L: [-9, -11], R: [9, -11] },
        noShadow: true,
        dy: bob(t, a, 1),
      });
      // Sting de pie detrás, con las manos extendidas
      A(g, 60, 60, {
        who: "other",
        outfit: "nurse",
        hc: "#f1e6c8",
        hh: "#fffbe6",
        mouth: "open",
        arms: { L: [-14, -22], R: [14, -22 - (a ? (tick(t, 2) % 2) * 2 : 0)] },
        noShadow: true,
      });
    },
  });

  /* ===== 12 · TURBANTES ===== */
  SC.push({
    id: "turbantes",
    title: "TURBANTES",
    sub: "BIBLIOTECA ZEN · CIERRE",
    who: ["ca", "paco"],
    accent: "#c4302b",
    bg(g) {
      g.r(0, 0, 120, 120, "#3a2a22");
      for (let s = 0; s < 4; s++) {
        const y0 = 2 + s * 20;
        let x = 0;
        while (x < 120) {
          const w = 3 + Math.floor(cellRand(x, s, 11) * 3),
            h = 12 + Math.floor(cellRand(x, s, 12) * 6);
          const cols = fig.PRINTS.book;
          g.r(
            x,
            y0 + 17 - h,
            w,
            h,
            cols[Math.floor(cellRand(x, s, 13) * cols.length)],
          );
          g.r(x, y0 + 17 - h, 1, h, "rgba(255,255,255,.18)");
          x += w + (cellRand(x, s, 14) > 0.9 ? 2 : 0);
        }
        g.r(0, y0 + 17, 120, 3, "#5a3a28");
        g.r(0, y0 + 17, 120, 1, "#7a5238");
      }
      g.r(0, 82, 120, 38, "#20150f");
    },
    fg(g, t, a) {
      const k = a ? tick(t, 3) % 2 : 0;
      A(g, 36, 100, {
        who: "ca",
        outfit: "sweater",
        col: "#c9cbd1",
        colDk: "#a9acb4",
        shorts: "#4a4f5e",
        turban: true,
        mouth: "smile",
        eyes: "happy",
        arms: k ? "hold" : { L: [-6, -16], R: [6, -16] },
        dy: bob(t, a),
        skin: "#e2b088",
      });
      A(g, 86, 100, {
        who: "paco",
        outfit: "sweater",
        col: "#f4f4f6",
        colDk: "#dcdee4",
        shorts: "#4a4f5e",
        turban: true,
        mouth: "smile",
        eyes: "happy",
        arms: k ? "hold" : { L: [-6, -16], R: [6, -16] },
        dy: bob(t, a, 1),
      });
      // tatuaje de diamante en la rodilla de Paco
      g.p(93, 98, "#2a2a3a");
      g.p(92, 99, "#2a2a3a");
      g.p(94, 99, "#2a2a3a");
      g.p(93, 100, "#2a2a3a");
      g.p(93, 99, "#7ac4d8");
      // mesa redonda oscura y tazones
      g.e(14, 112, 26, 8, "#2a1b16");
      g.e(14, 110, 24, 6, "#3a2a22");
      g.e(14, 110, 14, 3, "#150d0a");
      g.e(108, 110, 8, 4, "#f2f2f4");
      g.e(108, 108, 6, 2, "#d3d6de");
      g.e(70, 114, 7, 3, "#f2f2f4");
      g.e(70, 113, 5, 2, "#d3d6de");
    },
  });
})();
/* ---------------- Render del arte (fondo + figuras con contorno + overlay) ---------------- */
(function () {
  "use strict";
  const { mk, Pen, outline } = { ...__FS };
  const cache = {};
  __FS.renderArt = function (scene, t, animated) {
    let e = cache[scene.id];
    if (!e) {
      const bgc = mk(120, 120);
      scene.bg(Pen(bgc.getContext("2d")));
      e = cache[scene.id] = {
        bg: bgc,
        layer: mk(120, 120),
        out: mk(120, 120),
        statics: null,
      };
    }
    const out = e.out,
      o = out.getContext("2d");
    o.imageSmoothingEnabled = false;
    o.clearRect(0, 0, 120, 120);
    o.drawImage(e.bg, 0, 0);
    let fgc;
    if (!animated && e.statics) fgc = e.statics;
    else {
      const lc = e.layer.getContext("2d");
      lc.clearRect(0, 0, 120, 120);
      lc.globalAlpha = 1;
      const g = Pen(lc);
      scene.fg(g, t || 0, !!animated);
      outline(lc, 120, 120, "#241b2e");
      fgc = e.layer;
      if (!animated) {
        e.statics = mk(120, 120);
        e.statics.getContext("2d").drawImage(e.layer, 0, 0);
        fgc = e.statics;
      }
    }
    o.drawImage(fgc, 0, 0);
    if (scene.tint) {
      o.globalCompositeOperation = "multiply";
      o.fillStyle = scene.tint;
      o.fillRect(0, 0, 120, 120);
      o.globalCompositeOperation = "source-over";
    }
    if (scene.ov) {
      o.globalAlpha = 1;
      scene.ov(Pen(o), t || 0, !!animated);
      o.globalAlpha = 1;
    }
    return out;
  };
})();
/* ---------------- La carta · estilo "ficha clínica" del Centro Free Spirits ----------------
   Paleta y tono tomados de las fotos: paredes blancas/grises, verdes y azules apagados,
   uniformes blancos, un solo acento rojo (pintura / luz roja) y subtítulos tipo película. */
(function () {
  "use strict";
  const FS = __FS;
  const {
    CW,
    CH,
    AX,
    AY,
    AW,
    AH,
    mk,
    Pen,
    drawText,
    textWidth,
    hash32,
    rng,
    clamp,
    hex,
    cellRand,
  } = FS;

  const P = {
    paper: "#eef0ec",
    paper2: "#e3e7e1",
    line: "#bcc5bb",
    ink: "#2a2f3a",
    mute: "#7d8883",
    sage: "#93a99a",
    sageDk: "#5f7a69",
    blue: "#a3b4cd",
    blueDk: "#5d7096",
    red: "#c8372d",
    redDk: "#8a211c",
    white: "#ffffff",
  };
  const PASTEL = [
    "#ffc4e1",
    "#ffd9a8",
    "#fff4b0",
    "#c4f5d6",
    "#b8e6ff",
    "#d2c9ff",
  ];

  const RARITIES = {
    normal: { id: "normal", label: "NORMAL", stars: 1, weight: 60, bonus: 0 },
    shiny: { id: "shiny", label: "SHINY", stars: 2, weight: 25, bonus: 6 },
    holo: { id: "holo", label: "HOLO", stars: 3, weight: 11, bonus: 12 },
    animated: {
      id: "animated",
      label: "ANIMADA",
      stars: 4,
      weight: 4,
      bonus: 18,
    },
  };
  const WHO_NAME = { paco: "PACO AMOROSO", ca: "CA7RIEL" };
  const MONTHS = [
    "ENE",
    "FEB",
    "MAR",
    "ABR",
    "MAY",
    "JUN",
    "JUL",
    "AGO",
    "SEP",
    "OCT",
    "NOV",
    "DIC",
  ];
  function fmtDate(iso) {
    const d = new Date(iso || Date.now());
    return (
      String(d.getDate()).padStart(2, "0") +
      " " +
      MONTHS[d.getMonth()] +
      " " +
      d.getFullYear()
    );
  }
  function clean(str, n) {
    return String(str || "")
      .toUpperCase()
      .replace(/[^A-Z0-9ÁÉÍÓÚÑÜ ._\-]/g, "")
      .slice(0, n);
  }
  function sceneIndex(card) {
    return FS.scenes.findIndex((s) => s.id === card.sceneId);
  }
  const T = (g, s, x, y, c, o) =>
    drawText(g, s, x, y, c, Object.assign({ spacing: 1 }, o || {}));

  /* ---------- bordes con esquinas biseladas ---------- */
  function bev(g, x, y, w, h, c, r) {
    g.r(x + r, y, w - 2 * r, h, c);
    g.r(x, y + r, w, h - 2 * r, c);
    for (let i = 1; i < r; i++) {
      g.r(x + r - i, y + i, i, h - 2 * i, c);
      g.r(x + w - r, y + i, i, h - 2 * i, c);
    }
  }
  function frame(g, rar, t, tilt) {
    bev(g, 0, 0, CW, CH, P.ink, 4);
    let edge = P.paper2;
    if (rar === "shiny") edge = "#e9dcb4";
    if (rar === "holo")
      edge = PASTEL[((Math.floor((tilt + 0.5) * 6 + t * 0.5) % 6) + 6) % 6];
    if (rar === "animated") edge = PASTEL[Math.floor(t * 3) % 6];
    bev(g, 1, 1, CW - 2, CH - 2, edge, 4);
    bev(g, 3, 3, CW - 6, CH - 6, P.paper, 3);
  }
  function paperTexture(g, x, y, w, h, seed) {
    g.r(x, y, w, h, P.paper);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const n = cellRand(i, j, seed);
        if (n > 0.965) g.p(x + i, y + j, P.paper2);
        else if (n < 0.012) g.p(x + i, y + j, "#f7f8f5");
      }
  }
  function dots(g, filled, total, x, y, col, off) {
    for (let i = 0; i < total; i++) {
      g.r(x + i * 6, y, 4, 4, i < filled ? col : off);
      if (i >= filled) g.r(x + i * 6 + 1, y + 1, 2, 2, P.paper);
    }
  }

  /* ---------- Revelado de película para el arte (apagado, frío, con viñeta) ---------- */
  const gradeCv = mk(AW, AH);
  function grade(art, animated, t) {
    const x = gradeCv.getContext("2d");
    x.drawImage(art, 0, 0);
    const img = x.getImageData(0, 0, AW, AH),
      d = img.data;
    for (let j = 0; j < AH; j++)
      for (let i = 0; i < AW; i++) {
        const k = (j * AW + i) * 4;
        const lum = 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2];
        const dx = (i - AW / 2) / (AW / 2),
          dy = (j - AH / 2) / (AH / 2),
          v = 1 - 0.16 * Math.max(0, dx * dx + dy * dy - 0.35);
        d[k] = (d[k] * 0.8 + lum * 0.2) * v * 0.99;
        d[k + 1] = (d[k + 1] * 0.8 + lum * 0.2) * v;
        d[k + 2] = (d[k + 2] * 0.8 + lum * 0.2) * v * 1.03 + 3;
      }
    x.putImageData(img, 0, 0);
    return gradeCv;
  }

  /* ===== FRENTE ===== */
  function drawFront(g, card, t, art, tilt) {
    const rar = card.rarity,
      sc = FS.scenes[sceneIndex(card)] || FS.scenes[0];
    frame(g, rar, t, tilt);
    paperTexture(g, 4, 4, CW - 8, CH - 8, 7);
    // cabecera
    T(g, "FREE SPIRITS", 9, 8, P.ink, { spacing: 2 });
    T(
      g,
      "N°" + String(sceneIndex(card) + 1).padStart(2, "0"),
      CW - 9,
      8,
      P.red,
      { align: "right", spacing: 2 },
    );
    g.r(9, 15, CW - 18, 1, P.ink);
    T(g, "WELLNESS CENTER · FICHA CLÍNICA", 9, 18, P.mute);
    // arte como fotograma de película
    g.r(AX - 1, AY - 1, AW + 2, AH + 2, P.ink);
    g.ctx.drawImage(grade(art, card.rarity === "animated", t), AX, AY);
    g.ctx.save();
    g.ctx.globalAlpha = 0.62;
    g.r(AX, AY + AH - 12, AW, 12, "#12161c");
    g.ctx.restore();
    T(g, sc.sub, CW / 2, AY + AH - 8, "#ffffff", { align: "center" });
    // rareza como sello en la esquina del fotograma
    const lab = RARITIES[rar].label,
      lw = textWidth(lab, 1, 1) + 6;
    g.ctx.save();
    g.ctx.globalAlpha = 0.7;
    g.r(AX + 3, AY + 3, lw, 9, "#12161c");
    g.ctx.restore();
    T(g, lab, AX + 6, AY + 5, "#ffffff");
    // ficha
    const y0 = 152;
    g.r(9, y0, 4, 4, P.red);
    T(g, sc.title, 16, y0, P.ink);
    g.r(9, y0 + 8, CW - 18, 1, P.line);
    T(g, "PACIENTES", 9, y0 + 12, P.mute);
    T(g, (sc.who || []).map((w) => WHO_NAME[w]).join(" & "), 9, y0 + 19, P.ink);
    g.r(9, y0 + 27, CW - 18, 1, P.line);
    const stats = [
      ["ESPÍRITU", card.stats.spirit, P.sageDk],
      ["CALMA", card.stats.calm, P.blueDk],
      ["CAOS", card.stats.chaos, P.red],
    ];
    stats.forEach((s, i) => {
      const y = y0 + 32 + i * 8;
      T(g, s[0], 9, y, P.ink);
      g.r(48, y, 62, 5, P.line);
      g.r(49, y + 1, 60, 3, P.paper);
      g.r(49, y + 1, Math.round((60 * s[1]) / 99), 3, s[2]);
      T(g, String(s[1]).padStart(2, "0"), CW - 9, y, P.ink, { align: "right" });
    });
    g.r(9, y0 + 58, CW - 18, 1, P.line);
    dots(g, RARITIES[rar].stars, 4, 9, y0 + 63, P.ink, P.line);
    T(g, card.serial, CW - 9, y0 + 62, P.mute, { align: "right" });
    {
      // el usuario completo (hasta 30 letras, como Instagram): si es largo se
      // juntan un poco las letras para que quepa sin cortarse
      const u = "@" + clean(card.username, 30);
      T(g, u, 9, y0 + 72, P.blueDk, { spacing: u.length > 29 ? 0 : 1 });
    }
  }

  /* ===== REVERSO ===== */
  function stamp(g, cx, cy) {
    const R = P.red,
      pp = P.paper;
    g.e(cx, cy, 25, 25, R);
    g.e(cx, cy, 23, 23, pp);
    g.e(cx, cy, 22, 22, R);
    g.e(cx, cy, 20, 20, pp);
    S_LOGO.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++)
        if (row[rx] === "#") g.r(cx - 10 + rx, cy - 15 + ry, 1, 1, R);
    });
    g.r(cx - 23, cy + 0, 46, 11, R);
    g.r(cx - 23, cy + 0, 46, 1, "#e5584c");
    g.r(cx - 23, cy + 10, 46, 1, P.redDk);
    T(g, "CERTIFICADO", cx, cy + 3, pp, { align: "center", spacing: 1 });
    g.spr(["..#..", ".###.", "#.#.#", ".###.", "..#.."], cx - 2, cy + 14, {
      "#": R,
    });
  }
  function barcode(g, x, y, w, h, seedStr, c) {
    const r = rng(hash32(seedStr));
    let cx = x;
    while (cx < x + w) {
      const bw = 1 + Math.floor(r() * 2),
        gap = 1 + Math.floor(r() * 2);
      if (cx + bw > x + w) break;
      g.r(cx, y, bw, h, c);
      cx += bw + gap;
    }
  }
  // Logo Free Spirits Center: dos "S" entrelazadas
  const S_LOGO = [
    "....######...#######.",
    "..####.....####......",
    "..###......###.......",
    ".###......###........",
    ".###......###........",
    ".....#####.......###.",
    "...#######.......###.",
    "..###...........###..",
    "..##...........####..",
    ".###......#######....",
  ];
  function logo(g, x, y, c) {
    g.spr(S_LOGO, x, y, { "#": c });
  }
  const US_DATE = (iso) => {
    const d = new Date(iso || Date.now());
    return (
      String(d.getDate()).padStart(2, "0") +
      "/" +
      String(d.getMonth() + 1).padStart(2, "0") +
      "/" +
      d.getFullYear()
    );
  };
  function drawBack(g, card, t, tilt) {
    const rar = card.rarity,
      K = "#1b1b1d",
      BG = "#ececec",
      ML = 9,
      MR = CW - 9,
      W = MR - ML;
    frame(g, rar, t, tilt);
    g.r(4, 4, CW - 8, CH - 8, BG);
    for (let j = 0; j < CH - 8; j++)
      for (let i = 0; i < CW - 8; i++) {
        const n = cellRand(i, j, 13);
        if (n > 0.97) g.p(4 + i, 4 + j, "#e2e2e2");
      }
    // cabecera: logo + nombre del centro / fecha de visita
    logo(g, ML, 10, K);
    T(g, "FREE SPIRITS", 33, 10, K, { spacing: 1 });
    T(g, "CENTER", 33, 17, K, { spacing: 1 });
    g.e(33 + 6 * 4 + 4, 19, 2, 2, K);
    g.e(33 + 6 * 4 + 4, 19, 1, 1, BG);
    g.p(33 + 6 * 4 + 4, 19, K); // ©
    T(g, "VISITA", MR, 9, P.mute, { align: "right" });
    T(g, US_DATE(card.date), MR, 16, K, { align: "right" });
    // título
    T(g, "CERTIFICADO DE", ML, 34, K, { scale: 2, spacing: 1 });
    T(g, "ALTA", ML, 46, K, { scale: 2, spacing: 1 });
    // tabla: tus datos
    const box = (x, y, w, h) => {
      g.r(x, y, w, 1, K);
      g.r(x, y + h - 1, w, 1, K);
      g.r(x, y, 1, h, K);
      g.r(x + w - 1, y, 1, h, K);
    };
    const head = (x, y, w, txt) => {
      g.r(x, y, w, 9, K);
      T(g, txt, x + 3, y + 2, "#f4f4f4");
    };
    let y = 62;
    head(ML, y, W, "TU FICHA");
    y += 9;
    const rows = [
      ["USUARIO", "@" + clean(card.username, 30)],
      ["NOMBRE", clean(card.name, 21)],
      [
        "TIPO",
        rar === "normal"
          ? "NORMAL"
          : RARITIES[rar].label +
            " · " +
            { shiny: "ESPECIAL", holo: "RARO", animated: "SÚPER RARO" }[rar],
      ],
      ["ESTADO", "ESPÍRITU LIBRE"],
    ];
    const LW = 31,
      RH = 11;
    // Si el usuario no cabe en una línea, se parte en dos y la fila crece
    const MAXC = 20,
      uLines =
        rows[0][1].length > MAXC
          ? [rows[0][1].slice(0, MAXC), rows[0][1].slice(MAXC)]
          : [rows[0][1]],
      extra = uLines.length > 1 ? 7 : 0;
    let ry = y;
    rows.forEach((r, k) => {
      const h = RH + (k === 0 ? extra : 0);
      box(ML, ry, W, h + 1);
      g.r(ML + LW, ry, 1, h + 1, K);
      T(g, r[0], ML + 3, ry + 3, P.mute);
      if (k === 0) uLines.forEach((ln, i) => T(g, ln, ML + LW + 4, ry + 3 + i * 7, K));
      else T(g, r[1], ML + LW + 4, ry + 3, K);
      ry += h;
    });
    y = ry + 5;
    // caja: certificado con sello + reglas
    const SW = 54;
    g.r(ML, y, SW, 9, K);
    T(g, "CERTIFICADO", ML + 3, y + 2, "#f4f4f4");
    g.r(ML + SW, y, W - SW, 9, "#d4d4d4");
    box(ML + SW, y, W - SW, 9);
    T(g, "REGLAS", ML + SW + 3, y + 2, P.mute);
    const by = y + 9,
      bh = 66 - extra; // la caja de reglas cede el espacio que gana el usuario
    box(ML, by, SW, bh);
    box(ML + SW, by, W - SW, bh);
    stamp(g, ML + SW / 2, by + 33);
    [
      "1. SE LIBRE.",
      "",
      "2. COMPARTE",
      "",
      "3. COLECCIONA",
      "",
    ].forEach((ln, k) => T(g, ln, ML + SW + 4, by + 5 + k * 7, K));
    // pie: página + código
    const fy = by + bh + 6;
    T(g, "COLECCIÓN", ML, fy, P.mute);
    const idx = sceneIndex(card) + 1,
      tot = FS.scenes.length;
    T(g, String(idx) + " DE " + tot, ML, fy + 7, K, { scale: 2 });
    barcode(g, 66, fy, MR - 66, 12, card.serial + card.username, K);
    T(g, card.serial, MR, fy + 15, P.mute, { align: "right" });
    dots(g, RARITIES[rar].stars, 4, ML, fy + 19, K, P.line);
    // crédito del creador, chiquito al pie del reverso
    T(g, "POR @PANCHAGATOFLOREADO", CW / 2, fy + 28, P.mute, {
      align: "center",
    });
  }

  /* ===== Efectos de rareza (suaves, sobre papel claro) ===== */
  const fx = { cv: null, ctx: null, data: null };
  function layer() {
    if (!fx.cv) {
      fx.cv = mk(CW, CH);
      fx.ctx = fx.cv.getContext("2d");
      fx.data = fx.ctx.createImageData(CW, CH);
    }
    return fx;
  }
  function applyFoil(ctx, rar, t, tilt) {
    const L = layer(),
      d = L.data.data,
      phase = t * (rar === "animated" ? 0.8 : 0.2) + tilt * 3;
    for (let y = 0; y < CH; y++)
      for (let x = 0; x < CW; x++) {
        const i = (y * CW + x) * 4,
          k = (x * 0.8 + y * 1.3) / 22 + phase,
          idx = ((Math.floor(k) % 6) + 6) % 6,
          rgb = hex(PASTEL[idx]);
        d[i] = rgb[0];
        d[i + 1] = rgb[1];
        d[i + 2] = rgb[2];
        d[i + 3] = (x + y) & 1 ? 120 : 70;
      }
    L.ctx.putImageData(L.data, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(L.cv, 0, 0);
    ctx.restore();
  }
  function star(g, cx, cy, c, big) {
    g.p(cx, cy, c);
    g.p(cx - 1, cy, c);
    g.p(cx + 1, cy, c);
    g.p(cx, cy - 1, c);
    g.p(cx, cy + 1, c);
    if (big) {
      g.p(cx - 2, cy, c);
      g.p(cx + 2, cy, c);
      g.p(cx, cy - 2, c);
      g.p(cx, cy + 2, c);
    }
  }
  function applyGleam(ctx, rar, t, tilt, card) {
    const pos = ((((t * 0.3 + tilt) % 1.7) + 1.7) % 1.7) - 0.35,
      c = pos * (CW + CH),
      g = Pen(ctx);
    ctx.save();
    for (let y = 0; y < CH; y++) {
      const x0 = Math.round(c - y);
      for (let k = -5; k <= 5; k++) {
        const x = x0 + k;
        if (x < 0 || x >= CW) continue;
        const a = Math.abs(k) <= 2 ? 0.4 : (x + y) & 1 ? 0.2 : 0;
        if (a) {
          ctx.globalAlpha = a;
          ctx.fillStyle = rar === "shiny" ? "#fff3c4" : "#ffffff";
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    ctx.restore();
    const r = rng(hash32(card.serial));
    for (let i = 0; i < 6; i++) {
      const x = 10 + Math.floor(r() * (CW - 20)),
        y = 12 + Math.floor(r() * (CH - 24)),
        ph = (Math.sin(t * 3 + i * 1.7) + 1) / 2;
      if (ph > 0.55) {
        star(g, x, y, rar === "shiny" ? "#d9a93a" : P.blueDk, ph > 0.85);
        g.p(x, y, "#ffffff");
      }
    }
  }
  function applyScan(ctx, t) {
    // línea de monitor clínico que recorre la carta
    const y = Math.floor(((t * 0.22) % 1) * CH);
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(4, y, CW - 8, 1);
    ctx.globalAlpha = 0.18;
    ctx.fillRect(4, y + 1, CW - 8, 2);
    ctx.restore();
  }

  /* ===== Ensamblado ===== */
  const cardCanvas = mk(CW, CH);
  function renderLogical(card, side, t, tilt) {
    t = t || 0;
    tilt = tilt || 0;
    const ctx = cardCanvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, CW, CH);
    const g = Pen(ctx),
      sc = FS.scenes[sceneIndex(card)] || FS.scenes[0],
      animated = card.rarity === "animated";
    if (side === "back") drawBack(g, card, t, tilt);
    else drawFront(g, card, t, FS.renderArt(sc, t, animated), tilt);
    if (card.rarity === "holo" || card.rarity === "animated")
      applyFoil(ctx, card.rarity, t, tilt);
    if (card.rarity !== "normal") applyGleam(ctx, card.rarity, t, tilt, card);
    if (animated) applyScan(ctx, t);
    return cardCanvas;
  }

  FS.card = {
    RARITIES,
    RAINBOW: PASTEL,
    WHO_NAME,
    P,
    renderLogical,
    sceneIndex,
    clean,
    fmtDate,
  };
})();
/* ---------------- API pública: FSCards ---------------- */
(function (global) {
  "use strict";
  const { CW, CH, mk, Pen, hash32, rng, clamp, drawText, C } = __FS;
  const { RARITIES, RAINBOW, renderLogical, clean } = __FS.card;
  const SCENES = __FS.scenes;
  const STORE = "fs-cartas";

  /* ===== Sorteo (el "algoritmo") =====
     roll({ username, name, seed?, scene?, rarity?, luck?, pity?, owned? })
       luck  0..1  → sube la probabilidad de rarezas altas (p. ej. ganar sin perder vidas)
       pity  n     → cartas seguidas sin sacar nada mejor que "normal" (a las 6 asegura shiny o más)
       owned [{sceneId}] → prefiere escenas que aún no tienes
       scene / rarity → fuerzan el resultado (p. ej. la carta de la terapia que acabas de ganar) */
  function roll(o) {
    o = o || {};
    const seed = hash32(
      String(
        o.seed != null
          ? o.seed
          : (o.username || "anon") + "|" + Date.now() + "|" + Math.random(),
      ),
    );
    const r = rng(seed);
    const luck = clamp(o.luck || 0, 0, 1);
    // rareza
    let rarity = o.rarity;
    if (!rarity || !RARITIES[rarity]) {
      const w = {
        normal: 60 * (1 - 0.5 * luck),
        shiny: 25 * (1 + luck),
        holo: 11 * (1 + 2 * luck),
        animated: 4 * (1 + 4 * luck),
      };
      if ((o.pity || 0) >= 6) w.normal = 0;
      const tot = w.normal + w.shiny + w.holo + w.animated;
      let x = r() * tot;
      rarity = "animated";
      for (const k of ["normal", "shiny", "holo", "animated"]) {
        if ((x -= w[k]) < 0) {
          rarity = k;
          break;
        }
      }
    }
    // escena
    let sceneId = o.scene;
    if (!sceneId || !SCENES.some((s) => s.id === sceneId)) {
      const have = {};
      (o.owned || []).forEach((c) => {
        have[c.sceneId] = (have[c.sceneId] || 0) + 1;
      });
      const ws = SCENES.map((s) => 1 / (1 + 2 * (have[s.id] || 0)));
      let x = r() * ws.reduce((a, b) => a + b, 0),
        i = 0;
      for (; i < ws.length - 1; i++) {
        if ((x -= ws[i]) < 0) break;
      }
      sceneId = SCENES[i].id;
    }
    const b = RARITIES[rarity].bonus;
    const st = () => clamp(Math.round(38 + r() * 42 + b + luck * 8), 1, 99);
    const code = (seed >>> 0)
      .toString(36)
      .toUpperCase()
      .padStart(6, "0")
      .slice(-6);
    return {
      v: 1,
      sceneId,
      rarity,
      seed,
      username: clean(o.username || "ANON", 30),
      name: clean(o.name || o.username || "ESPÍRITU", 22),
      date: new Date().toISOString(),
      serial: "FS-" + code,
      stats: { spirit: st(), calm: st(), chaos: st() },
    };
  }

  /* ===== Dibujar ===== */
  // Dibuja la carta en un canvas existente (escala entera, sin suavizado)
  function render(canvas, card, o) {
    o = o || {};
    const sc = o.scale || 4;
    const src = renderLogical(card, o.side || "front", o.t || 0, o.tilt || 0);
    canvas.width = CW * sc;
    canvas.height = CH * sc;
    const x = canvas.getContext("2d");
    x.imageSmoothingEnabled = false;
    x.clearRect(0, 0, canvas.width, canvas.height);
    x.drawImage(src, 0, 0, CW * sc, CH * sc);
    return canvas;
  }

  // Instante con brillo visible para las imágenes fijas (en t=0 el destello
  // queda fuera de la carta y las rarezas se verían como una normal)
  const STILL_T = 2.5;
  function stillT(card, o) {
    if (o && o.t != null) return o.t;
    return card.rarity === "normal" ? 0 : STILL_T;
  }

  /* ----- Imagen para historias de Instagram: 1080 x 1920 con fondo decorado ----- */
  const SW = 180,
    SH = 320,
    SS = 6;
  let baseCache = { key: null, cv: null };
  // Todo menos la carta (se dibuja una vez; la carta cambia en cada cuadro del video)
  function storyBase(card, SS) {
    SS = SS || 6;
    const key = card.serial + "@" + SS;
    if (baseCache.key === key && baseCache.cv) return baseCache.cv;
    const c = mk(SW * SS, SH * SS),
      x = c.getContext("2d");
    x.imageSmoothingEnabled = false;
    const g = Pen(x);
    x.scale(SS, SS);
    const rar = RARITIES[card.rarity];
    g.vgrad(0, 0, SW, SH, ["#d9dfd9", "#c5cec8", "#b8c2cf"], 12);
    for (let y = 4; y < SH; y += 12)
      for (let xx = ((y / 12) % 2) * 6 + 4; xx < SW; xx += 12) {
        g.p(xx, y, "#b3beb7");
        g.p(xx - 1, y, "#b3beb7");
        g.p(xx + 1, y, "#b3beb7");
        g.p(xx, y - 1, "#b3beb7");
        g.p(xx, y + 1, "#b3beb7");
      }
    const r = rng(hash32(card.serial));
    for (let i = 0; i < 22; i++) {
      const sx = Math.floor(r() * SW),
        sy = Math.floor(r() * SH);
      const col = card.rarity === "normal" ? "#ffffff" : RAINBOW[i % 6];
      g.p(sx, sy, col);
      if (i % 3 === 0) {
        g.p(sx - 1, sy, col);
        g.p(sx + 1, sy, col);
        g.p(sx, sy - 1, col);
        g.p(sx, sy + 1, col);
      }
    }
    drawText(g, "FREE SPIRITS", SW / 2, 18, "#2a2f3a", {
      align: "center",
      scale: 2,
      spacing: 2,
    });
    drawText(g, "WELLNESS CENTER · ESPÍRITU LIBRE", SW / 2, 31, "#5f7a69", {
      align: "center",
    });
    drawText(g, rar.label + " · " + card.serial, SW / 2, 288, "#2a2f3a", {
      align: "center",
    });
    drawText(g, "@" + clean(card.username, 30), SW / 2, 298, "#c8372d", {
      align: "center",
    });
    drawText(g, "CREADO POR @PANCHAGATOFLOREADO", SW / 2, 311, "#5f7a69", {
      align: "center",
    });
    baseCache = { key, cv: c };
    return c;
  }
  // Pinta un cuadro de la historia (fondo + sombra + carta) en el contexto dado
  function storyDraw(x, card, o, SS) {
    SS = SS || 6;
    x.imageSmoothingEnabled = false;
    x.globalAlpha = 1;
    x.drawImage(storyBase(card, SS), 0, 0);
    x.globalAlpha = 0.18;
    x.fillStyle = "#1c2a3a";
    x.fillRect(26 * SS, 46 * SS, CW * SS, CH * SS);
    x.globalAlpha = 1;
    x.drawImage(
      renderLogical(card, o.side || "front", o.t || 0, o.tilt || 0),
      22 * SS,
      40 * SS,
      CW * SS,
      CH * SS,
    );
  }
  function storyCanvas(card, o) {
    o = o || {};
    const c = mk(SW * SS, SH * SS);
    storyDraw(c.getContext("2d"), card, {
      side: o.side,
      t: stillT(card, o),
      tilt: o.tilt,
    });
    return c;
  }

  // Solo la carta, sin fondo (para guardarla)
  function cleanCanvas(card, o) {
    const sc = o.scale || 8,
      c = mk(CW * sc, CH * sc),
      x = c.getContext("2d");
    x.imageSmoothingEnabled = false;
    if (o.bg) {
      x.fillStyle = o.bg;
      x.fillRect(0, 0, c.width, c.height);
    }
    x.drawImage(
      renderLogical(card, o.side || "front", stillT(card, o), o.tilt || 0),
      0,
      0,
      c.width,
      c.height,
    );
    return c;
  }

  // format: "png" (por defecto) o "jpeg". story:false = solo la carta.
  function toBlob(card, o) {
    o = o || {};
    const jpeg = o.format === "jpeg" || o.format === "jpg";
    const c =
      o.story === false
        ? cleanCanvas(card, { ...o, bg: jpeg ? "#d9dfd9" : null })
        : storyCanvas(card, o);
    return new Promise((res) =>
      c.toBlob(
        (b) => res(b),
        jpeg ? "image/jpeg" : "image/png",
        jpeg ? 0.94 : undefined,
      ),
    );
  }
  function extOf(blob) {
    const t = (blob && blob.type) || "";
    if (/jpeg/.test(t)) return "jpg";
    if (/gif/.test(t)) return "gif";
    if (/mp4/.test(t)) return "mp4";
    if (/webm/.test(t)) return "webm";
    return "png";
  }
  // Nombre del archivo: free-spirits-<serie>-frente|reverso.<ext>
  function fileName(card, o) {
    const side = (o && o.side) === "back" ? "reverso" : "frente";
    const ext = (o && o.blob && extOf(o.blob)) || (o && o.ext) || "png";
    return "free-spirits-" + card.serial.toLowerCase() + "-" + side + "." + ext;
  }
  function saveBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 60000);
  }
  // Descarga el PNG (1080x1920 por defecto; { story:false } = solo la carta)
  async function download(card, o) {
    const b = await toBlob(card, o);
    saveBlob(b, fileName(card, { ...o, blob: b }));
    return b;
  }
  // Abre la hoja de compartir del celular (Instagram, WhatsApp...). Si no existe, descarga.
  async function share(card, o) {
    o = o || {};
    const blob = o.blob || (await toBlob(card, o));
    const name = fileName(card, { ...o, blob });
    const file = new File([blob], name, { type: blob.type });
    const data = {
      files: [file],
      title: "Mi carta Free Spirits",
      text: "¡Soy espíritu libre! " + card.serial,
    };
    if (navigator.canShare && navigator.canShare(data)) {
      try {
        await navigator.share(data);
        return "shared";
      } catch (e) {
        if (e && e.name === "AbortError") return "cancelled";
      }
    }
    saveBlob(blob, name);
    return "downloaded";
  }

  /* ----- GIF animado (para conservar los efectos de las cartas especiales) ----- */
  const tick = () => new Promise((r) => setTimeout(r, 0));

  // Paleta de 255 colores (+1 transparente) con "median cut" sobre un histograma
  function buildPalette(hist) {
    const bins = [];
    hist.forEach((v, k) =>
      bins.push({ k, n: v[0], r: v[1] / v[0], g: v[2] / v[0], b: v[3] / v[0] }),
    );
    let boxes = [bins];
    while (boxes.length < 255) {
      let bi = -1,
        best = 0,
        ch = "r";
      boxes.forEach((bx, i) => {
        if (bx.length < 2) return;
        ["r", "g", "b"].forEach((c) => {
          let lo = 255,
            hi = 0;
          bx.forEach((e) => {
            if (e[c] < lo) lo = e[c];
            if (e[c] > hi) hi = e[c];
          });
          if (hi - lo > best) {
            best = hi - lo;
            bi = i;
            ch = c;
          }
        });
      });
      if (bi < 0) break;
      const bx = boxes[bi].sort((a, b) => a[ch] - b[ch]);
      let tot = 0;
      bx.forEach((e) => (tot += e.n));
      let acc = 0,
        cut = 1;
      for (let i = 0; i < bx.length - 1; i++) {
        acc += bx[i].n;
        cut = i + 1;
        if (acc >= tot / 2) break;
      }
      boxes.splice(bi, 1, bx.slice(0, cut), bx.slice(cut));
    }
    const pal = new Uint8Array(256 * 3),
      lut = new Uint8Array(32768);
    boxes.forEach((bx, i) => {
      let n = 0,
        r = 0,
        g = 0,
        b = 0;
      bx.forEach((e) => {
        n += e.n;
        r += e.r * e.n;
        g += e.g * e.n;
        b += e.b * e.n;
        lut[e.k] = i;
      });
      pal[i * 3] = Math.round(r / n);
      pal[i * 3 + 1] = Math.round(g / n);
      pal[i * 3 + 2] = Math.round(b / n);
    });
    return { pal, lut };
  }

  // Compresión LZW del formato GIF
  function lzw(px) {
    const MIN = 8,
      CLEAR = 256,
      EOI = 257,
      out = [],
      dictCode = new Uint16Array(1 << 20),
      dictGen = new Uint32Array(1 << 20);
    let gen = 1,
      cur = 0,
      shift = 0,
      size = MIN + 1,
      next = EOI + 1;
    function emit(code) {
      cur |= code << shift;
      shift += size;
      while (shift >= 8) {
        out.push(cur & 255);
        cur >>>= 8;
        shift -= 8;
      }
    }
    emit(CLEAR);
    let ib = px[0];
    for (let i = 1; i < px.length; i++) {
      const k = px[i],
        key = (ib << 8) | k;
      if (dictGen[key] === gen) {
        ib = dictCode[key];
        continue;
      }
      emit(ib);
      if (next === 4096) {
        emit(CLEAR);
        gen++;
        size = MIN + 1;
        next = EOI + 1;
      } else {
        if (next >= 1 << size) size++;
        dictGen[key] = gen;
        dictCode[key] = next++;
      }
      ib = k;
    }
    emit(ib);
    emit(EOI);
    if (shift > 0) out.push(cur & 255);
    return out;
  }

  // Graba la carta moviéndose y la devuelve como Blob GIF (con esquinas transparentes)
  async function toGif(card, o) {
    o = o || {};
    const side = o.side || "front",
      sc = o.scale || 4,
      fps = o.fps || 10,
      n = Math.round(fps * (o.seconds || 3.5)),
      TR = 255;
    const frames = [],
      hist = new Map();
    for (let i = 0; i < n; i++) {
      const t = i / fps,
        tilt = Math.sin((i / n) * Math.PI * 2) * 0.2;
      const d = renderLogical(card, side, t, tilt)
        .getContext("2d")
        .getImageData(0, 0, CW, CH).data;
      frames.push(d);
      for (let p = 0; p < d.length; p += 4) {
        if (d[p + 3] < 128) continue;
        const k = ((d[p] >> 3) << 10) | ((d[p + 1] >> 3) << 5) | (d[p + 2] >> 3);
        let e = hist.get(k);
        if (!e) hist.set(k, (e = [0, 0, 0, 0]));
        e[0]++;
        e[1] += d[p];
        e[2] += d[p + 1];
        e[3] += d[p + 2];
      }
      if (i % 2) {
        if (o.onProgress) o.onProgress((i / n) * 0.4);
        await tick();
      }
    }
    const { pal, lut } = buildPalette(hist);
    const w = CW * sc,
      h = CH * sc,
      parts = [];
    const u16 = (v) => [v & 255, (v >> 8) & 255];
    const head = [71, 73, 70, 56, 57, 97, ...u16(w), ...u16(h), 0xf7, 0, 0];
    parts.push(new Uint8Array(head), pal);
    parts.push(
      new Uint8Array([
        0x21, 0xff, 0x0b, 78, 69, 84, 83, 67, 65, 80, 69, 50, 46, 48, 3, 1, 0,
        0, 0,
      ]),
    );
    const delay = Math.round(100 / fps),
      row = new Uint8Array(w),
      idx = new Uint8Array(w * h),
      logical = new Uint8Array(CW * CH);
    for (let i = 0; i < n; i++) {
      const d = frames[i];
      for (let p = 0, q = 0; p < d.length; p += 4, q++)
        logical[q] =
          d[p + 3] < 128
            ? TR
            : lut[((d[p] >> 3) << 10) | ((d[p + 1] >> 3) << 5) | (d[p + 2] >> 3)];
      for (let y = 0; y < CH; y++) {
        for (let x = 0; x < w; x++) row[x] = logical[y * CW + ((x / sc) | 0)];
        for (let k = 0; k < sc; k++) idx.set(row, (y * sc + k) * w);
      }
      parts.push(
        new Uint8Array([
          0x21, 0xf9, 4, (2 << 2) | 1, ...u16(delay), TR, 0,
          0x2c, 0, 0, 0, 0, ...u16(w), ...u16(h), 0, 8,
        ]),
      );
      const data = lzw(idx),
        blk = [];
      for (let p = 0; p < data.length; p += 255) {
        const part = data.slice(p, p + 255);
        blk.push(part.length, ...part);
      }
      blk.push(0);
      parts.push(new Uint8Array(blk));
      if (o.onProgress) o.onProgress(0.4 + ((i + 1) / n) * 0.6);
      await tick();
    }
    parts.push(new Uint8Array([0x3b]));
    return new Blob(parts, { type: "image/gif" });
  }

  /* ----- Video para historias (mp4 o webm según el navegador) ----- */
  function videoMime() {
    if (!global.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
    return (
      [
        "video/mp4;codecs=avc1.42E01E",
        "video/mp4",
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
      ].find((m) => MediaRecorder.isTypeSupported(m)) || ""
    );
  }
  // Plan B: graba en tiempo real (tarda lo mismo que dura el video)
  function recordVideoLive(card, o) {
    o = o || {};
    return new Promise((resolve, reject) => {
      const mime = videoMime();
      if (!mime || !HTMLCanvasElement.prototype.captureStream)
        return reject(new Error("Este navegador no puede grabar video"));
      const c = mk(SW * SS, SH * SS),
        x = c.getContext("2d"),
        secs = o.seconds || 15; // una historia dura unos 15 s
      storyDraw(x, card, { side: o.side, t: 0, tilt: 0 });
      const rec = new MediaRecorder(c.captureStream(30), {
          mimeType: mime,
          videoBitsPerSecond: 4000000,
        }),
        chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onerror = (e) => reject(e.error || new Error("Error de grabación"));
      rec.onstop = () =>
        resolve(new Blob(chunks, { type: mime.split(";")[0] }));
      rec.start(250);
      const t0 = performance.now();
      (function loop() {
        const t = (performance.now() - t0) / 1000;
        storyDraw(x, card, { side: o.side, t, tilt: Math.sin(t * 1.6) * 0.25 });
        if (o.onProgress) o.onProgress(Math.min(1, t / secs));
        if (t < secs) requestAnimationFrame(loop);
        else rec.stop();
      })();
    });
  }


  /* ----- Video rápido: se codifica sin esperar el tiempo real ----- */
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const u16b = (n) => [(n >> 8) & 255, n & 255];
  const str4 = (s) => [...s].map((c) => c.charCodeAt(0));
  function box(type, ...parts) {
    let len = 8;
    parts = parts.map((p) => (p instanceof Uint8Array ? p : new Uint8Array(p)));
    parts.forEach((p) => (len += p.length));
    const out = new Uint8Array(len);
    out.set([...u32(len), ...str4(type)], 0);
    let o = 8;
    parts.forEach((p) => {
      out.set(p, o);
      o += p.length;
    });
    return out;
  }
  // Empaqueta los cuadros H.264 en un archivo .mp4
  function muxMp4(samples, desc, W, H, fps) {
    const TS = fps * 100, // unidades por segundo
      DUR = 100; // duración de cada cuadro
    const n = samples.length,
      ms = Math.round((n / fps) * 1000);
    const matrix = [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x40, 0, 0];
    const zero = (k) => new Array(k).fill(0);
    const ftyp = box("ftyp", str4("isom"), u32(512), str4("isom"), str4("iso2"), str4("avc1"), str4("mp41"));
    function moov(offset) {
      const mvhd = box("mvhd", u32(0), u32(0), u32(0), u32(1000), u32(ms), u32(0x10000), u16b(0x100), zero(10), matrix, zero(24), u32(2));
      const tkhd = box("tkhd", u32(3), u32(0), u32(0), u32(1), u32(0), u32(ms), zero(8), u16b(0), u16b(0), u16b(0), u16b(0), matrix, u32(W << 16), u32(H << 16));
      const mdhd = box("mdhd", u32(0), u32(0), u32(0), u32(TS), u32(n * DUR), u16b(0x55c4), u16b(0));
      const hdlr = box("hdlr", u32(0), u32(0), str4("vide"), zero(12), [86, 0]);
      const vmhd = box("vmhd", u32(1), zero(8));
      const dinf = box("dinf", box("dref", u32(0), u32(1), box("url ", u32(1))));
      const avc1 = box("avc1", zero(6), u16b(1), zero(16), u16b(W), u16b(H), u32(0x480000), u32(0x480000), u32(0), u16b(1), zero(32), u16b(0x18), u16b(0xffff), box("avcC", new Uint8Array(desc)));
      const stsd = box("stsd", u32(0), u32(1), avc1);
      const stts = box("stts", u32(0), u32(1), u32(n), u32(DUR));
      const keys = [];
      samples.forEach((s, i) => s.key && keys.push(...u32(i + 1)));
      const stss = box("stss", u32(0), u32(keys.length / 4), keys);
      const stsc = box("stsc", u32(0), u32(1), u32(1), u32(n), u32(1));
      const sizes = [];
      samples.forEach((s) => sizes.push(...u32(s.data.length)));
      const stsz = box("stsz", u32(0), u32(0), u32(n), sizes);
      const stco = box("stco", u32(0), u32(1), u32(offset));
      const stbl = box("stbl", stsd, stts, stss, stsc, stsz, stco);
      const minf = box("minf", vmhd, dinf, stbl);
      const mdia = box("mdia", mdhd, hdlr, minf);
      return box("moov", mvhd, box("trak", tkhd, mdia));
    }
    const moovLen = moov(0).length;
    const mdatLen = 8 + samples.reduce((a, s) => a + s.data.length, 0);
    const head = moov(ftyp.length + moovLen + 8);
    const mdat = new Uint8Array(mdatLen);
    mdat.set([...u32(mdatLen), ...str4("mdat")], 0);
    let o = 8;
    samples.forEach((s) => {
      mdat.set(s.data, o);
      o += s.data.length;
    });
    return new Blob([ftyp, head, mdat], { type: "video/mp4" });
  }

  async function recordVideoFast(card, o) {
    if (!global.VideoEncoder || !global.VideoFrame)
      throw new Error("Sin WebCodecs");
    const W = SW * 4,
      H = SH * 4, // 720 x 1280: el pixel art queda nítido al escalar x4
      fps = 24,
      secs = o.seconds || 15,
      n = Math.round(fps * secs);
    const cfg = {
      codec: "avc1.42001f",
      width: W,
      height: H,
      bitrate: 3000000,
      framerate: fps,
      avc: { format: "avc" },
    };
    const sup = await VideoEncoder.isConfigSupported(cfg);
    if (!sup || !sup.supported) throw new Error("Codec no disponible");
    const samples = [];
    let desc = null,
      failure = null;
    const enc = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta && meta.decoderConfig && meta.decoderConfig.description && !desc)
          desc = new Uint8Array(meta.decoderConfig.description).slice();
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        samples.push({ data, key: chunk.type === "key" });
      },
      error: (e) => (failure = e),
    });
    enc.configure(cfg);
    const c = mk(W, H),
      x = c.getContext("2d");
    for (let i = 0; i < n; i++) {
      if (failure) throw failure;
      const t = i / fps;
      storyDraw(x, card, { side: o.side, t, tilt: Math.sin(t * 1.6) * 0.25 }, 4);
      const frame = new VideoFrame(c, {
        timestamp: Math.round((i * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      enc.encode(frame, { keyFrame: i % 48 === 0 });
      frame.close();
      while (enc.encodeQueueSize > 6) await tick();
      if (i % 6 === 5) {
        if (o.onProgress) o.onProgress(i / n);
        await tick();
      }
    }
    await enc.flush();
    enc.close();
    if (failure || !desc || samples.length < n / 2)
      throw failure || new Error("Video incompleto");
    return muxMp4(samples, desc, W, H, fps);
  }

  function videoSupported() {
    return !!(global.VideoEncoder && global.VideoFrame) || !!videoMime();
  }

  // Intenta el modo rápido; si el celular no puede, graba en tiempo real
  async function recordVideo(card, o) {
    o = o || {};
    try {
      return await recordVideoFast(card, o);
    } catch (e) {
      if (o.onProgress) o.onProgress(0);
      return recordVideoLive(card, o);
    }
  }

  /* ===== Colección guardada en el navegador ===== */
  function loadAll() {
    try {
      return JSON.parse(localStorage.getItem(STORE) || "[]");
    } catch (e) {
      return [];
    }
  }
  function save(card) {
    try {
      const all = loadAll();
      all.push(card);
      localStorage.setItem(STORE, JSON.stringify(all));
    } catch (e) {}
    return card;
  }
  function pity() {
    const all = loadAll();
    let n = 0;
    for (let i = all.length - 1; i >= 0 && all[i].rarity === "normal"; i--) n++;
    return n;
  }

  /* ===== Carta interactiva: inclinar con el mouse/dedo y girar con un toque ===== */
  function mount(el, card, o) {
    o = o || {};
    const sc = o.scale || 3;
    const canvas = document.createElement("canvas");
    canvas.style.cssText =
      "image-rendering:pixelated;touch-action:none;cursor:pointer;max-width:100%;height:auto;";
    canvas.width = CW * sc;
    canvas.height = CH * sc;
    el.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    let tilt = 0,
      side = o.side || "front",
      flip = 1,
      flipping = 0,
      dead = false;
    const t0 = performance.now();
    canvas.addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      tilt = (e.clientX - r.left) / r.width - 0.5;
    });
    canvas.addEventListener("pointerleave", () => {
      tilt = 0;
    });
    canvas.addEventListener("click", () => {
      if (!flipping) flipping = 1;
    });
    (function loop() {
      if (dead) return;
      const t = (performance.now() - t0) / 1000;
      if (flipping) {
        flip -= 0.12 * flipping;
        if (flip <= 0.02) {
          flipping = -1;
          side = side === "front" ? "back" : "front";
          flip = 0.02;
        }
        if (flipping === -1 && flip >= 1) {
          flip = 1;
          flipping = 0;
        }
        if (flipping === -1) flip += 0.24;
      }
      const src = renderLogical(card, side, t, tilt);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const w = Math.max(2, Math.round(CW * sc * Math.abs(flip))),
        h = CH * sc;
      ctx.drawImage(
        src,
        Math.round((CW * sc - w) / 2),
        Math.round(-tilt * 0),
        w,
        h,
      );
      requestAnimationFrame(loop);
    })();
    return {
      canvas,
      destroy() {
        dead = true;
        canvas.remove();
      },
      get side() {
        return side;
      },
    };
  }

  global.FSCards = {
    SCENES,
    RARITIES,
    roll,
    render,
    storyCanvas,
    toBlob,
    download,
    share,
    toGif,
    recordVideo,
    videoMime,
    videoSupported,
    fileName,
    mount,
    save,
    loadAll,
    pity,
    VERSION: 1,
  };
  delete global.__FS;
})(window);
