import React, { useEffect, useRef, useState, useCallback } from 'react';

/**
 * VAAK Cinematic Logo Reveal Animation
 * Smooth 60/120fps delta-independent C2-continuous choreography:
 *   1. Crisp World Map & Dotted Transformation (real geo-accurate continents + dot-matrix lattice)
 *   2. Global Language Network (curved meridian grid + glowing communication arcs)
 *   3. Magnetic Convergence (seamless quadratic-Bezier spiral streams)
 *   4. 3D VAAK Emblem & Wordmark Assembly (with orbital ring depth occlusion)
 *   5. Final Reveal & Living Ambient Sheen
 *
 * Palette:
 *   #090809 Onyx | #171019 Deep Aubergine | #211526 Dark Eggplant
 *   #302034 Smoked Plum | #49334D Muted Aubergine | #705675 Soft Plum
 *   #A28FA5 Muted Lilac | #E8E2E8 Warm White
 */

const PALETTE = {
  onyx: '#090809',
  blackAubergine: '#100B10',
  deepAubergine: '#171019',
  darkEggplant: '#211526',
  smokedPlum: '#302034',
  mutedAubergine: '#49334D',
  softPlum: '#705675',
  mutedLilac: '#A28FA5',
  warmWhite: '#E8E2E8',
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smootherstep = (t) => {
  const x = clamp01(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);

// Geo-accurate world continent polygons in [lon, lat] degrees
const WORLD_GEO_POLYS = [
  // North America
  [
    [-168, 65], [-162, 70], [-138, 69], [-122, 70], [-95, 69], [-80, 63],
    [-64, 60], [-56, 52], [-66, 44], [-75, 35], [-80, 25], [-82, 29],
    [-89, 30], [-97, 26], [-96, 19], [-88, 21], [-84, 11], [-78, 8],
    [-85, 10], [-95, 15], [-106, 22], [-111, 24], [-117, 32], [-124, 42],
    [-125, 49], [-136, 57], [-150, 60], [-162, 56], [-166, 60],
  ],
  // Greenland
  [
    [-52, 60], [-42, 60], [-34, 68], [-20, 76], [-28, 82], [-55, 81], [-68, 76], [-54, 68],
  ],
  // Caribbean
  [
    [-84, 22], [-75, 20], [-74, 21], [-82, 23],
  ],
  // South America
  [
    [-78, 9], [-72, 12], [-62, 10], [-50, 1], [-35, -6], [-38, -14],
    [-41, -22], [-53, -33], [-63, -41], [-68, -54], [-74, -53], [-73, -42],
    [-71, -30], [-70, -18], [-81, -5], [-79, 2],
  ],
  // Great Britain & Ireland
  [
    [-6, 50], [1, 51], [1, 53], [-2, 58], [-6, 57], [-5, 53],
  ],
  // Europe & Scandinavia
  [
    [-9, 37], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54],
    [8, 58], [5, 61], [14, 68], [28, 71], [32, 68], [28, 60],
    [22, 56], [19, 54], [14, 54], [18, 45], [12, 44], [16, 40],
    [12, 41], [7, 44], [3, 43], [-5, 36],
  ],
  // Africa
  [
    [-6, 35], [10, 37], [12, 33], [25, 31], [32, 31], [39, 20],
    [43, 12], [51, 12], [45, 2], [40, -6], [40, -15], [35, -24],
    [28, -33], [18, -34], [14, -22], [12, -12], [9, -2], [3, 6],
    [-8, 4], [-16, 12], [-17, 21], [-12, 28],
  ],
  // Madagascar
  [
    [49, -12], [50, -18], [47, -25], [44, -24], [44, -16],
  ],
  // Asia (Middle East, India, SE Asia, China, Siberia)
  [
    [27, 41], [36, 36], [35, 31], [39, 21], [44, 13], [59, 22],
    [56, 26], [50, 29], [61, 25], [68, 24], [73, 19], [77, 8],
    [80, 14], [87, 22], [92, 21], [98, 16], [100, 8], [104, 2],
    [104, 10], [109, 13], [108, 21], [118, 24], [122, 31], [120, 38],
    [126, 38], [129, 35], [129, 41], [136, 44], [141, 53], [144, 60],
    [162, 60], [170, 66], [178, 66], [145, 71], [115, 73], [95, 76],
    [72, 72], [60, 69], [42, 67], [32, 68], [28, 60], [30, 46],
    [38, 45], [41, 42], [30, 41],
  ],
  // Japan
  [
    [130, 32], [136, 34], [141, 38], [145, 44], [141, 45], [139, 39], [134, 35],
  ],
  // Indonesia (Sumatra/Java)
  [
    [96, 5], [105, -6], [114, -8], [114, -7], [104, -3], [95, 4],
  ],
  // Borneo
  [
    [109, 1], [118, 6], [117, -3], [110, -3],
  ],
  // Australia
  [
    [114, -22], [122, -17], [131, -12], [136, -12], [136, -15], [142, -11],
    [146, -18], [153, -27], [150, -37], [141, -38], [136, -35], [131, -32],
    [122, -34], [115, -34], [113, -26],
  ],
  // New Zealand
  [
    [173, -35], [178, -38], [172, -44], [167, -46], [171, -41],
  ],
];

// Gentle Robinson-inspired projection into normalized [-1..1] screen coords
function projectGeo(lon, lat) {
  const latScale = 1 - 0.16 * Math.pow(lat / 90, 2);
  const nx = (lon / 180) * latScale;
  const ny = -(lat - 14) / 76;
  return [nx, ny];
}

const PROJECTED_CONTINENTS = WORLD_GEO_POLYS.map((poly) =>
  poly.map(([lon, lat]) => projectGeo(lon, lat))
);

// Real city hubs in [lon, lat]
const GEO_HUBS = [
  [-122, 37],  // San Francisco
  [-74, 40],   // New York
  [-46, -23],  // Sao Paulo
  [0, 51],     // London
  [10, 48],    // Central Europe
  [3, 6],      // West Africa
  [28, -26],   // Johannesburg
  [55, 25],    // Dubai
  [77, 13],    // Bengaluru
  [104, 1],    // Singapore
  [121, 31],   // Shanghai
  [139, 35],   // Tokyo
  [151, -33],  // Sydney
].map(([lon, lat]) => {
  const [x, y] = projectGeo(lon, lat);
  return { x, y };
});

const COMM_LINKS = [
  [0, 1], [1, 3], [1, 2], [3, 4], [3, 5], [4, 7],
  [5, 6], [7, 8], [8, 9], [8, 10], [10, 11], [9, 12], [0, 11],
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function generateNormalizedLogoTargets() {
  const targets = [];

  const tilt = -0.34;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const rx = 154;
  const ry = 38;
  for (let i = 0; i < 320; i++) {
    const theta = (i / 320) * Math.PI * 2;
    const px = Math.cos(theta) * rx;
    const py = Math.sin(theta) * ry;
    targets.push({
      lx: px * cosT - py * sinT,
      ly: px * sinT + py * cosT + 14,
      order: i / 320,
    });
  }

  const addLine = (x1, y1, x2, y2, steps, orderBase) => {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      targets.push({
        lx: x1 + (x2 - x1) * t,
        ly: y1 + (y2 - y1) * t,
        order: orderBase + t * 0.25,
      });
    }
  };
  for (let i = 0; i <= 55; i++) {
    const t = i / 55;
    const inv = 1 - t;
    targets.push({
      lx: inv * inv * -90 + 2 * inv * t * -52 + t * t * -5,
      ly: inv * inv * -62 + 2 * inv * t * -42 + t * t * 52,
      order: 0.15 + t * 0.3,
    });
  }
  addLine(-40, -56, 4, 16, 36, 0.22);
  addLine(-90, -62, -40, -56, 20, 0.18);
  addLine(-5, 52, 84, -76, 65, 0.35);
  addLine(4, 16, 84, -76, 50, 0.40);
  addLine(-5, 52, 4, 16, 20, 0.45);

  const yTop = 94;
  const yBot = 132;
  addLine(-107, yTop, -90, yBot, 24, 0.55);
  addLine(-90, yBot, -73, yTop, 24, 0.58);
  addLine(-47, yBot, -30, yTop, 24, 0.62);
  addLine(-30, yTop, -13, yBot, 24, 0.65);
  addLine(13, yBot, 30, yTop, 24, 0.70);
  addLine(30, yTop, 47, yBot, 24, 0.73);
  addLine(75, yTop, 75, yBot, 24, 0.78);
  addLine(77, (yTop + yBot) * 0.5, 104, yTop, 20, 0.82);
  addLine(77, (yTop + yBot) * 0.5, 104, yBot, 20, 0.85);

  return targets;
}

function createGlowSprite(hexColor) {
  const size = 24;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  const half = size / 2;
  const grad = octx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.28, hexColor);
  grad.addColorStop(0.65, hexColor + '55');
  grad.addColorStop(1, hexColor + '00');
  octx.fillStyle = grad;
  octx.fillRect(0, 0, size, size);
  return off;
}

export function LogoReveal({ onComplete }) {
  const canvasRef = useRef(null);
  const [stageName, setStageName] = useState('Mapping the World');
  const [showCTA, setShowCTA] = useState(false);
  const [exiting, setExiting] = useState(false);
  const activeStageRef = useRef('Mapping the World');
  const ctaShownRef = useRef(false);
  const completedRef = useRef(false);

  const handleFinish = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setExiting(true);
    setTimeout(() => {
      if (onComplete) onComplete();
    }, 360);
  }, [onComplete]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = window.innerWidth;
    let height = window.innerHeight;
    let bgBuffer = null;

    const rebuildCanvasSizing = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      bgBuffer = document.createElement('canvas');
      bgBuffer.width = canvas.width;
      bgBuffer.height = canvas.height;
      const bctx = bgBuffer.getContext('2d');
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      bctx.fillStyle = PALETTE.onyx;
      bctx.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.46;
      const radGrad = bctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(width, height) * 0.65);
      radGrad.addColorStop(0, 'rgba(73, 51, 77, 0.34)');
      radGrad.addColorStop(0.38, 'rgba(33, 21, 38, 0.28)');
      radGrad.addColorStop(0.75, 'rgba(16, 11, 16, 0.12)');
      radGrad.addColorStop(1, 'rgba(9, 8, 9, 0)');
      bctx.fillStyle = radGrad;
      bctx.fillRect(0, 0, width, height);

      bctx.strokeStyle = 'rgba(162, 143, 165, 0.08)';
      bctx.lineWidth = 1.25;
      bctx.beginPath();
      bctx.arc(0, 0, Math.min(width, height) * 0.42, 0, Math.PI * 0.55);
      bctx.stroke();
      bctx.beginPath();
      bctx.arc(width, height, Math.min(width, height) * 0.46, Math.PI, Math.PI * 1.55);
      bctx.stroke();
    };

    rebuildCanvasSizing();

    const spritePalette = [
      PALETTE.warmWhite,
      PALETTE.mutedLilac,
      PALETTE.softPlum,
      PALETTE.mutedAubergine,
      '#FFFFFF',
    ];
    const sprites = spritePalette.map(createGlowSprite);

    const rand = mulberry32(42071);
    const logoTargets = generateNormalizedLogoTargets();
    const rawParticles = [];

    // 1. Sample crisp hexagonal dot-matrix inside projected continents
    const stepLon = 4.4;
    const stepLat = 3.8;
    let rowIdx = 0;
    for (let lat = -54; lat <= 80; lat += stepLat) {
      rowIdx++;
      const lonOffset = (rowIdx % 2) * (stepLon * 0.5);
      for (let lon = -176 + lonOffset; lon <= 178; lon += stepLon) {
        let insideAny = false;
        for (let c = 0; c < WORLD_GEO_POLYS.length; c++) {
          if (pointInPoly(lon, lat, WORLD_GEO_POLYS[c])) {
            insideAny = true;
            break;
          }
        }
        if (insideAny) {
          const [nx, ny] = projectGeo(lon, lat);
          const target = logoTargets[rawParticles.length % logoTargets.length];
          rawParticles.push({
            wnx: nx,
            wny: ny,
            tlx: target.lx,
            tly: target.ly,
            order: target.order,
            stagger: clamp01(Math.hypot(nx, ny) * 0.85),
            swirlDir: (rawParticles.length % 2 === 0 ? 1 : 0.72) * (rand() > 0.15 ? 1 : -1),
            phase: rand() * Math.PI * 2,
            shimmerFreq: 0.0022 + rand() * 0.0026,
            baseRadius: 2.7 + rand() * 1.7,
            spriteIdx: rand() > 0.65 ? 0 : rand() > 0.35 ? 1 : 2,
            seed: rand(),
            isCoast: false,
          });
        }
      }
    }

    // 2. Crisp coastline dots along polygon segments so shorelines pop vividly
    PROJECTED_CONTINENTS.forEach((poly) => {
      for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i];
        const [x2, y2] = poly[(i + 1) % poly.length];
        const dist = Math.hypot(x2 - x1, y2 - y1);
        const steps = Math.max(2, Math.round(dist * 38));
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          const nx = x1 + (x2 - x1) * t;
          const ny = y1 + (y2 - y1) * t;
          const target = logoTargets[rawParticles.length % logoTargets.length];
          rawParticles.push({
            wnx: nx,
            wny: ny,
            tlx: target.lx,
            tly: target.ly,
            order: target.order,
            stagger: clamp01(Math.hypot(nx, ny) * 0.85),
            swirlDir: (rawParticles.length % 2 === 0 ? 1 : 0.72) * (rand() > 0.15 ? 1 : -1),
            phase: rand() * Math.PI * 2,
            shimmerFreq: 0.0025 + rand() * 0.0025,
            baseRadius: 2.3 + rand() * 1.4,
            spriteIdx: rand() > 0.45 ? 0 : 1,
            seed: rand(),
            isCoast: true,
          });
        }
      }
    });

    const updateStageLabel = (next) => {
      if (activeStageRef.current !== next) {
        activeStageRef.current = next;
        setStageName(next);
      }
    };

    const drawVectorEmblem = (elapsed, cx, cy, scale) => {
      const ringT = smootherstep((elapsed - 4950) / 1700);
      const wingT = smootherstep((elapsed - 5450) / 1650);
      const textT = smootherstep((elapsed - 6050) / 1450);

      if (ringT <= 0 && wingT <= 0 && textT <= 0) return;

      ctx.save();
      ctx.translate(cx, cy);

      const drawRingHalf = (startAngle, endAngle, isFront) => {
        const arcSpan = endAngle - startAngle;
        const prog = clamp01(ringT);
        if (prog <= 0) return;
        const currEnd = startAngle + arcSpan * prog;

        ctx.save();
        ctx.translate(0, 14 * scale);
        ctx.rotate(-0.34);
        ctx.beginPath();
        ctx.ellipse(0, 0, 154 * scale, 38 * scale, 0, startAngle, currEnd);

        const ringGrad = ctx.createLinearGradient(-154 * scale, 0, 154 * scale, 0);
        if (isFront) {
          ringGrad.addColorStop(0, `rgba(73, 51, 77, ${0.75 * prog})`);
          ringGrad.addColorStop(0.35, `rgba(162, 143, 165, ${0.95 * prog})`);
          ringGrad.addColorStop(0.68, `rgba(232, 226, 232, ${0.85 * prog})`);
          ringGrad.addColorStop(1, `rgba(73, 51, 77, ${0.75 * prog})`);
        } else {
          ringGrad.addColorStop(0, `rgba(48, 32, 52, ${0.65 * prog})`);
          ringGrad.addColorStop(0.5, `rgba(112, 86, 117, ${0.8 * prog})`);
          ringGrad.addColorStop(1, `rgba(48, 32, 52, ${0.65 * prog})`);
        }
        ctx.strokeStyle = ringGrad;
        ctx.lineWidth = (isFront ? 5.8 : 4.2) * scale;
        ctx.lineCap = 'round';
        ctx.stroke();

        if (prog > 0.02 && prog < 0.98) {
          const hx = Math.cos(currEnd) * 154 * scale;
          const hy = Math.sin(currEnd) * 38 * scale;
          const glow = sprites[0];
          const r = 13 * scale;
          ctx.globalAlpha = (1 - prog * 0.4) * 0.9;
          ctx.drawImage(glow, hx - r, hy - r, r * 2, r * 2);
        }
        ctx.restore();
      };

      drawRingHalf(Math.PI, Math.PI * 2, false);

      if (wingT > 0) {
        ctx.save();
        ctx.globalAlpha = wingT;

        ctx.beginPath();
        const wipeRadius = 210 * scale * wingT;
        ctx.arc(0, 0, wipeRadius, 0, Math.PI * 2);
        ctx.clip();

        ctx.beginPath();
        ctx.moveTo(-92 * scale, -62 * scale);
        ctx.quadraticCurveTo(-56 * scale, -52 * scale, -40 * scale, -56 * scale);
        ctx.lineTo(4 * scale, 16 * scale);
        ctx.lineTo(-5 * scale, 52 * scale);
        ctx.quadraticCurveTo(-50 * scale, -22 * scale, -72 * scale, -54 * scale);
        ctx.quadraticCurveTo(-80 * scale, -62 * scale, -92 * scale, -62 * scale);
        ctx.closePath();

        const leftGrad = ctx.createLinearGradient(-90 * scale, -62 * scale, 4 * scale, 40 * scale);
        leftGrad.addColorStop(0, '#FFFFFF');
        leftGrad.addColorStop(0.28, PALETTE.warmWhite);
        leftGrad.addColorStop(0.62, PALETTE.mutedLilac);
        leftGrad.addColorStop(1, PALETTE.smokedPlum);
        ctx.fillStyle = leftGrad;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(-5 * scale, 52 * scale);
        ctx.lineTo(4 * scale, 16 * scale);
        ctx.lineTo(84 * scale, -76 * scale);
        ctx.lineTo(28 * scale, 8 * scale);
        ctx.closePath();

        const rightDarkGrad = ctx.createLinearGradient(0, 45 * scale, 84 * scale, -76 * scale);
        rightDarkGrad.addColorStop(0, PALETTE.darkEggplant);
        rightDarkGrad.addColorStop(0.5, PALETTE.mutedAubergine);
        rightDarkGrad.addColorStop(1, PALETTE.mutedLilac);
        ctx.fillStyle = rightDarkGrad;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(-5 * scale, 52 * scale);
        ctx.lineTo(28 * scale, 8 * scale);
        ctx.lineTo(84 * scale, -76 * scale);
        ctx.lineTo(24 * scale, 18 * scale);
        ctx.closePath();

        const rightLightGrad = ctx.createLinearGradient(-5 * scale, 52 * scale, 84 * scale, -76 * scale);
        rightLightGrad.addColorStop(0, PALETTE.mutedLilac);
        rightLightGrad.addColorStop(0.55, PALETTE.warmWhite);
        rightLightGrad.addColorStop(1, '#FFFFFF');
        ctx.fillStyle = rightLightGrad;
        ctx.fill();

        const sheenCycle = ((elapsed - 6700) % 4200) / 4200;
        if (elapsed > 6700 && sheenCycle >= 0 && sheenCycle < 0.45) {
          const st = sheenCycle / 0.45;
          const sx = (-120 + st * 240) * scale;
          const sheenGrad = ctx.createLinearGradient(sx - 35 * scale, -80 * scale, sx + 35 * scale, 60 * scale);
          sheenGrad.addColorStop(0, 'rgba(255,255,255,0)');
          sheenGrad.addColorStop(0.5, 'rgba(255,255,255,0.22)');
          sheenGrad.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = sheenGrad;
          ctx.fillRect(-100 * scale, -85 * scale, 200 * scale, 150 * scale);
        }

        ctx.restore();
      }

      drawRingHalf(0, Math.PI, true);

      if (textT > 0) {
        ctx.save();
        ctx.globalAlpha = textT;
        const yTop = 94 * scale;
        const yBot = 132 * scale;
        const yMid = (yTop + yBot) * 0.5;
        const spreadOffset = (1 - textT) * 8 * scale;

        const textGrad = ctx.createLinearGradient(-110 * scale, yTop, 110 * scale, yBot);
        textGrad.addColorStop(0, '#FFFFFF');
        textGrad.addColorStop(0.5, PALETTE.warmWhite);
        textGrad.addColorStop(1, PALETTE.mutedLilac);

        ctx.strokeStyle = textGrad;
        ctx.lineWidth = 4.6 * scale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.beginPath();
        ctx.moveTo(-107 * scale - spreadOffset, yTop);
        ctx.lineTo(-90 * scale - spreadOffset, yBot);
        ctx.lineTo(-73 * scale - spreadOffset, yTop);

        ctx.moveTo(-47 * scale - spreadOffset * 0.4, yBot);
        ctx.lineTo(-30 * scale - spreadOffset * 0.4, yTop);
        ctx.lineTo(-13 * scale - spreadOffset * 0.4, yBot);

        ctx.moveTo(13 * scale + spreadOffset * 0.4, yBot);
        ctx.lineTo(30 * scale + spreadOffset * 0.4, yTop);
        ctx.lineTo(47 * scale + spreadOffset * 0.4, yBot);

        ctx.moveTo(75 * scale + spreadOffset, yTop);
        ctx.lineTo(75 * scale + spreadOffset, yBot);
        ctx.moveTo(104 * scale + spreadOffset, yTop);
        ctx.lineTo(77 * scale + spreadOffset, yMid);
        ctx.lineTo(104 * scale + spreadOffset, yBot);
        ctx.stroke();

        ctx.restore();
      }

      ctx.restore();
    };

    const startTime = performance.now();
    let animationFrameId = 0;

    const renderFrame = (now) => {
      const elapsed = prefersReducedMotion ? 8800 : now - startTime;

      if (elapsed < 1900) {
        updateStageLabel('Mapping the World');
      } else if (elapsed < 3700) {
        updateStageLabel('Global Language Network');
      } else if (elapsed < 5400) {
        updateStageLabel('Converging Voices');
      } else if (elapsed < 7500) {
        updateStageLabel('Forming VAAK Emblem');
      } else {
        updateStageLabel('VAAK Ready');
        if (!ctaShownRef.current) {
          ctaShownRef.current = true;
          setShowCTA(true);
        }
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (bgBuffer) {
        ctx.drawImage(bgBuffer, 0, 0);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cx = width * 0.5;
      const cy = height * 0.44;
      const mapCenterY = height * 0.50;
      const mapScaleX = Math.min(width * 0.44, height * 0.86);
      const mapScaleY = mapScaleX * 0.50;
      const logoScale = Math.min(width * 0.9, height) * 0.00175;

      // Stage 1: Crisp World Map Silhouette + Graticule dissolving into Dotted Lattice
      if (elapsed < 4200) {
        const mapIn = smootherstep(elapsed / 800);
        const mapHoldToDots = 1 - smootherstep((elapsed - 1650) / 1700);
        const mapAlpha = mapIn * mapHoldToDots;

        if (mapAlpha > 0.003) {
          ctx.save();

          // Subtle globe latitude/longitude graticule frame
          ctx.strokeStyle = PALETTE.softPlum;
          ctx.globalAlpha = mapAlpha * 0.22;
          ctx.lineWidth = 0.9;
          for (let lat = -30; lat <= 60; lat += 30) {
            const [, ny] = projectGeo(0, lat);
            const [, nyEdge] = projectGeo(175, lat);
            const y0 = mapCenterY + ny * mapScaleY;
            const yE = mapCenterY + nyEdge * mapScaleY;
            const edgeX = Math.abs(projectGeo(175, lat)[0]) * mapScaleX;
            ctx.beginPath();
            ctx.moveTo(cx - edgeX, yE);
            ctx.quadraticCurveTo(cx, y0, cx + edgeX, yE);
            ctx.stroke();
          }
          for (let lon = -120; lon <= 120; lon += 60) {
            ctx.beginPath();
            for (let lat = -55; lat <= 75; lat += 10) {
              const [nx, ny] = projectGeo(lon, lat);
              const px = cx + nx * mapScaleX;
              const py = mapCenterY + ny * mapScaleY;
              if (lat === -55) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
          }

          // Continent land silhouette + crisp coastline rim
          ctx.fillStyle = PALETTE.darkEggplant;
          ctx.strokeStyle = PALETTE.mutedLilac;
          ctx.lineWidth = 1.15;
          PROJECTED_CONTINENTS.forEach((poly) => {
            ctx.beginPath();
            poly.forEach(([nx, ny], idx) => {
              const px = cx + nx * mapScaleX;
              const py = mapCenterY + ny * mapScaleY;
              if (idx === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            });
            ctx.closePath();
            ctx.globalAlpha = mapAlpha * 0.58;
            ctx.fill();
            ctx.globalAlpha = mapAlpha * 0.42;
            ctx.stroke();
          });

          ctx.restore();
        }
      }

      // Stage 2: Smooth Global Communication Arcs + Hub Nodes + Luminous Packets
      if (elapsed > 1400 && elapsed < 5400) {
        const linkIn = smootherstep((elapsed - 1400) / 900);
        const linkOut = 1 - smootherstep((elapsed - 3800) / 1400);
        const linkAlpha = linkIn * linkOut;

        if (linkAlpha > 0.005) {
          ctx.save();
          COMM_LINKS.forEach(([aIdx, bIdx], idx) => {
            const hubA = GEO_HUBS[aIdx];
            const hubB = GEO_HUBS[bIdx];
            const x1 = cx + hubA.x * mapScaleX;
            const y1 = mapCenterY + hubA.y * mapScaleY;
            const x2 = cx + hubB.x * mapScaleX;
            const y2 = mapCenterY + hubB.y * mapScaleY;
            const mx = (x1 + x2) * 0.5;
            const my = (y1 + y2) * 0.5 - Math.abs(x2 - x1) * 0.22;

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.quadraticCurveTo(mx, my, x2, y2);
            ctx.strokeStyle = PALETTE.mutedLilac;
            ctx.globalAlpha = linkAlpha * 0.34;
            ctx.lineWidth = 1.2;
            ctx.stroke();

            const t = ((elapsed * 0.00055 + idx * 0.17) % 1);
            const inv = 1 - t;
            const px = inv * inv * x1 + 2 * inv * t * mx + t * t * x2;
            const py = inv * inv * y1 + 2 * inv * t * my + t * t * y2;

            ctx.globalAlpha = linkAlpha * 0.95;
            ctx.drawImage(sprites[idx % 2], px - 6, py - 6, 12, 12);
          });

          // Glowing hub pins
          GEO_HUBS.forEach((hub, idx) => {
            const hx = cx + hub.x * mapScaleX;
            const hy = mapCenterY + hub.y * mapScaleY;
            const pulse = 5 + Math.sin(elapsed * 0.004 + idx) * 1.6;
            ctx.globalAlpha = linkAlpha * 0.85;
            ctx.drawImage(sprites[0], hx - pulse, hy - pulse, pulse * 2, pulse * 2);
          });

          ctx.restore();
        }
      }

      // Stage 1 -> 5: Dotted World Map lattice -> Spiral Convergence -> Logo & Ambient Halo
      const dotsIn = smootherstep((elapsed - 450) / 1100);
      const settle = smootherstep((elapsed - 7200) / 1700);
      const baseTime = elapsed * 0.001;

      for (let i = 0; i < rawParticles.length; i++) {
        const p = rawParticles[i];

        const originX = cx + p.wnx * mapScaleX;
        const originY = mapCenterY + p.wny * mapScaleY;
        const driftScale = smootherstep((elapsed - 1600) / 1400);
        const wx = originX + Math.sin(baseTime * 1.05 + p.phase) * (2.2 * driftScale);
        const wy = originY + Math.cos(baseTime * 0.9 + p.phase * 1.3) * (1.8 * driftScale);

        const tx = cx + p.tlx * logoScale;
        const ty = cy + p.tly * logoScale;

        const gatherStart = 3150 + p.stagger * 850 + p.order * 250;
        const g = smootherstep((elapsed - gatherStart) / 2600);

        let x, y;
        if (g <= 0) {
          x = wx;
          y = wy;
        } else if (g >= 1) {
          x = tx;
          y = ty;
        } else {
          const midX = (wx + tx) * 0.5;
          const midY = (wy + ty) * 0.5;
          const dx = midX - cx;
          const dy = midY - cy;
          const swirl = 0.45 * p.swirlDir;
          const ctrlX = cx + dx * 0.80 - dy * swirl;
          const ctrlY = cy + dy * 0.80 + dx * swirl;
          const inv = 1 - g;
          x = inv * inv * wx + 2 * inv * g * ctrlX + g * g * tx;
          y = inv * inv * wy + 2 * inv * g * ctrlY + g * g * ty;
        }

        if (settle > 0) {
          const orbitAngle = p.phase + elapsed * 0.00022;
          const driftMag = settle * (16 + p.seed * 48);
          x += Math.cos(orbitAngle) * driftMag * 0.42;
          y += Math.sin(orbitAngle) * driftMag * 0.34;
        }

        const wave = Math.sin(elapsed * p.shimmerFreq + p.phase);
        const radius = p.baseRadius * (1 + 0.18 * wave) * (1 - settle * 0.25);

        let alpha = (p.isCoast ? 0.86 : 0.72) + 0.16 * wave;
        const waveReveal = clamp01(dotsIn * 1.45 - (p.wnx + 1) * 0.22);
        alpha *= waveReveal;
        alpha *= 1 - settle * 0.78;

        if (alpha > 0.02) {
          ctx.globalAlpha = alpha;
          ctx.drawImage(sprites[p.spriteIdx], x - radius, y - radius, radius * 2, radius * 2);
        }
      }
      ctx.globalAlpha = 1;

      drawVectorEmblem(elapsed, cx, cy, logoScale);

      animationFrameId = requestAnimationFrame(renderFrame);
    };

    const handleResize = () => {
      rebuildCanvasSizing();
    };
    window.addEventListener('resize', handleResize);
    animationFrameId = requestAnimationFrame(renderFrame);

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <div
      style={{
        ...styles.overlay,
        opacity: exiting ? 0 : 1,
        transition: 'opacity 0.36s cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <canvas ref={canvasRef} style={styles.canvas} />

      <div
        style={{
          ...styles.stagePill,
          opacity: showCTA ? 0 : 1,
          transform: showCTA ? 'translate(-50%, -8px)' : 'translate(-50%, 0px)',
          pointerEvents: 'none',
        }}
      >
        <span style={styles.stageDot} />
        <span style={styles.stageText}>{stageName}</span>
      </div>

      <div
        style={{
          ...styles.skipWrap,
          opacity: showCTA ? 0 : 1,
          pointerEvents: showCTA ? 'none' : 'auto',
          transition: 'opacity 0.4s ease',
        }}
      >
        <button
          onClick={handleFinish}
          style={styles.skipBtn}
          aria-label="Skip introduction animation"
        >
          <span>Skip Intro</span>
          <span style={{ fontSize: '1.05rem' }}>&raquo;</span>
        </button>
      </div>

      <div
        style={{
          ...styles.ctaOverlay,
          opacity: showCTA ? 1 : 0,
          pointerEvents: showCTA ? 'auto' : 'none',
          transform: showCTA ? 'translateY(0px) scale(1)' : 'translateY(14px) scale(0.98)',
        }}
      >
        <div style={styles.taglineRow}>
          <span style={styles.taglineLine} />
          <p style={styles.tagline}>Multilingual Video Translation</p>
          <span style={styles.taglineLine} />
        </div>
        <button onClick={handleFinish} style={styles.enterBtn}>
          <span>Enter VAAK</span>
          <span style={{ fontSize: '1.15rem' }}>&rarr;</span>
        </button>
      </div>
    </div>
  );
}

const styles = {
  overlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 9999,
    backgroundColor: '#090809',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    userSelect: 'none',
    fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
  },
  canvas: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    display: 'block',
  },
  stagePill: {
    position: 'absolute',
    top: '28px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: 20,
    display: 'flex',
    alignItems: 'center',
    gap: '9px',
    padding: '7px 18px',
    borderRadius: '999px',
    backgroundColor: 'rgba(23, 16, 25, 0.82)',
    backdropFilter: 'blur(10px)',
    border: '1px solid rgba(162, 143, 165, 0.32)',
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.5)',
    fontSize: '0.75rem',
    fontWeight: 700,
    color: '#E8E2E8',
    textTransform: 'uppercase',
    letterSpacing: '0.09em',
    transition: 'opacity 0.5s cubic-bezier(0.22, 1, 0.36, 1), transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)',
  },
  stageDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    backgroundColor: '#A28FA5',
    boxShadow: '0 0 8px #A28FA5',
  },
  stageText: {
    transition: 'opacity 0.25s ease',
  },
  ctaOverlay: {
    position: 'absolute',
    bottom: '52px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '18px',
    zIndex: 25,
    transition: 'opacity 0.7s cubic-bezier(0.22, 1, 0.36, 1), transform 0.7s cubic-bezier(0.22, 1, 0.36, 1)',
  },
  taglineRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
  },
  taglineLine: {
    width: '44px',
    height: '1px',
    background: 'linear-gradient(90deg, transparent, rgba(162, 143, 165, 0.65), transparent)',
  },
  tagline: {
    color: '#E8E2E8',
    fontSize: '0.95rem',
    fontWeight: 500,
    letterSpacing: '0.12em',
    textTransform: 'uppercase',
    textShadow: '0 2px 10px rgba(0,0,0,0.85)',
  },
  enterBtn: {
    padding: '0.9rem 2.3rem',
    background: 'linear-gradient(135deg, #302034, #49334D)',
    color: '#E8E2E8',
    border: '1px solid rgba(162, 143, 165, 0.55)',
    borderRadius: '14px',
    fontWeight: 700,
    fontSize: '0.95rem',
    letterSpacing: '0.04em',
    cursor: 'pointer',
    boxShadow: '0 8px 25px rgba(0, 0, 0, 0.6), 0 0 18px rgba(162, 143, 165, 0.28)',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '10px',
    transition: 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease',
  },
  skipWrap: {
    position: 'absolute',
    bottom: '24px',
    right: '24px',
    zIndex: 30,
  },
  skipBtn: {
    padding: '8px 16px',
    backgroundColor: 'rgba(23, 16, 25, 0.75)',
    backdropFilter: 'blur(8px)',
    border: '1px solid rgba(162, 143, 165, 0.3)',
    borderRadius: '10px',
    color: '#A28FA5',
    fontSize: '0.8rem',
    fontWeight: 600,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    transition: 'all 0.2s ease',
  },
};
