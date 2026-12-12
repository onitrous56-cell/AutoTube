import type {
  CaptionStyle,
  SubscribeOutroRenderConfig,
  VideoScene,
  VisualMotif,
} from '../types';
import {
  getBackgroundPreset,
  matchBestMotifForText,
  VALID_MOTIF_SET,
  type BackgroundPreset,
} from './backgroundCatalog';
import { getChannelInitials, getOutroTimingWindow } from './subscribeOutro';

export interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
}

export function createParticles(count = 130): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < count; i++) {
    list.push({
      x: Math.random(),
      y: Math.random(),
      z: Math.random() * 0.9 + 0.1,
      vx: (Math.random() - 0.5) * 0.035,
      vy: (Math.random() - 0.5) * 0.035,
      size: Math.random() * 2.2 + 0.7,
      phase: Math.random() * Math.PI * 2,
    });
  }
  return list;
}

export function getTotalScenesDuration(scenes: VideoScene[]): number {
  return scenes.reduce((acc, s) => acc + Math.max(1.5, s.durationSeconds || 5), 0) || 1;
}

export function getSceneAtTimestamp(scenes: VideoScene[], t: number) {
  let elapsed = 0;
  for (let i = 0; i < scenes.length; i++) {
    const dur = Math.max(1.5, scenes[i].durationSeconds || 5);
    if (t < elapsed + dur || i === scenes.length - 1) {
      const localTime = Math.max(0, t - elapsed);
      return {
        scene: scenes[i],
        index: i,
        sceneStart: elapsed,
        localTime,
        localProgress: Math.min(1, localTime / dur),
      };
    }
    elapsed += dur;
  }
  return null;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(96, 165, 250, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

const customBgImageCache = new Map<string, HTMLImageElement>();

function getOrLoadCustomBgImage(url: string): HTMLImageElement | null {
  if (typeof Image === 'undefined' || !url) return null;
  let img = customBgImageCache.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    customBgImageCache.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function resolveEffectiveMotif(scene: VideoScene): VisualMotif {
  if (scene.motif && VALID_MOTIF_SET.has(scene.motif)) {
    return scene.motif;
  }
  const raw = `${scene.visualPrompt || ''} ${scene.narration || ''} ${scene.captionText || ''}`;
  return matchBestMotifForText(raw);
}

function extractTopicTokens(scene: VideoScene): string[] {
  const stop = new Set([
    'with',
    'that',
    'this',
    'from',
    'into',
    'across',
    'about',
    'every',
    'their',
    'which',
    'these',
    'those',
    'where',
    'while',
    'under',
    'after',
    'before',
    'showing',
    'glowing',
    'animated',
  ]);
  const words = `${scene.captionText} ${scene.visualPrompt}`
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !stop.has(w.toLowerCase()));
  const unique = Array.from(new Set(words.map((w) => w.toLowerCase())));
  return unique.length >= 4
    ? unique.slice(0, 8)
    : ['engine', 'runtime', 'matrix', 'pipeline', 'module', 'stream'];
}

function drawCodeArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  scene: VideoScene,
  seed: number,
  preset: BackgroundPreset,
) {
  const tokens = extractTopicTokens(scene);
  const t0 = tokens[0] || 'engine';
  const t1 = tokens[1] || 'pipeline';
  const t2 = tokens[2] || 'processor';
  const t3 = tokens[3] || 'runtime';
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  ctx.fillStyle = hexToRgba(accent, 0.08);
  const step = Math.round(Math.min(w, h) * 0.045);
  for (let gx = step; gx < w; gx += step) {
    for (let gy = step; gy < h * 0.78; gy += step) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  const winX = w * 0.07;
  const winY = h * 0.11;
  const winW = w * 0.86;
  const winH = h * 0.56;

  ctx.save();
  ctx.fillStyle = 'rgba(10, 16, 28, 0.86)';
  roundRectPath(ctx, winX, winY, winW, winH, 12);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.34);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
  roundRectPath(ctx, winX, winY, winW, 34, 12);
  ctx.fill();
  ['#ef4444', '#f59e0b', '#10b981'].forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(winX + 20 + i * 16, winY + 17, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });

  const ext =
    preset.variant === 1
      ? 'sh — root@cluster'
      : preset.variant === 2
        ? 'diag — trace monitor'
        : preset.variant === 3
          ? 'rack — fiber telemetry'
          : 'ts — live build';

  ctx.font = `500 ${Math.max(11, Math.round(w * 0.017))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.fillText(`${t0}_${t1}.${ext}`, winX + 76, winY + 21);

  ctx.beginPath();
  ctx.rect(winX + 6, winY + 38, winW - 12, winH - 46);
  ctx.clip();

  const codeLines: Array<Array<{ txt: string; color: string }>> = [
    [
      { txt: preset.variant === 1 ? '$ ./' : 'import ', color: secondary },
      { txt: `{ ${t0}Core, run${t1[0].toUpperCase()}${t1.slice(1)} } `, color: '#e2e8f0' },
      { txt: 'from ', color: secondary },
      { txt: `'./${t2}';`, color: accent },
    ],
    [
      { txt: 'export interface ', color: accent },
      { txt: `${t0[0].toUpperCase()}${t0.slice(1)}Spec `, color: '#fbbf24' },
      { txt: '{ throughput: number; active: boolean; }', color: '#94a3b8' },
    ],
    [
      { txt: 'export async function ', color: secondary },
      { txt: `execute${t1[0].toUpperCase()}${t1.slice(1)}`, color: accent },
      { txt: `(input: ${t3}Stream) {`, color: '#e2e8f0' },
    ],
    [
      { txt: '  const ', color: secondary },
      { txt: 'pipeline = ', color: '#e2e8f0' },
      { txt: `await ${t0}Core.boot({`, color: accent },
    ],
    [
      { txt: '    node: ', color: '#94a3b8' },
      { txt: `'${preset.id}'`, color: '#34d399' },
      { txt: ', gain: ', color: '#94a3b8' },
      { txt: '0.9984,', color: '#f472b6' },
    ],
    [
      { txt: '    lanes: ', color: '#94a3b8' },
      { txt: `${8 + (seed % 24)}`, color: '#f472b6' },
      { txt: ', verify: true', color: '#94a3b8' },
    ],
    [{ txt: '  });', color: '#e2e8f0' }],
    [
      { txt: '  for await ', color: secondary },
      { txt: `(const pkt of pipeline.stream(input)) {`, color: '#e2e8f0' },
    ],
    [
      { txt: '    if ', color: secondary },
      { txt: '(pkt.score > 0.94) ', color: '#e2e8f0' },
      { txt: 'commitSignal(pkt.id);', color: accent },
    ],
    [{ txt: '  }', color: '#e2e8f0' }],
    [
      { txt: '  return ', color: secondary },
      { txt: `{ status: `, color: '#e2e8f0' },
      { txt: `'LOCKED'`, color: '#34d399' },
      { txt: `, ${t3}: pipeline.metrics() };`, color: '#e2e8f0' },
    ],
    [{ txt: '}', color: '#e2e8f0' }],
  ];

  const fontSize = Math.max(12, Math.round(w * 0.019));
  const lineH = fontSize * 1.65;
  ctx.font = `400 ${fontSize}px "JetBrains Mono", monospace`;
  const scrollPx = (t * 28) % (codeLines.length * lineH);

  for (let rep = 0; rep < 2; rep++) {
    codeLines.forEach((segments, idx) => {
      const y = winY + 58 + idx * lineH + rep * codeLines.length * lineH - scrollPx;
      if (y < winY + 30 || y > winY + winH) return;

      const isActiveLine = Math.floor(t * 2.2) % codeLines.length === idx;
      if (isActiveLine) {
        ctx.fillStyle = hexToRgba(accent, 0.14);
        ctx.fillRect(winX + 10, y - fontSize * 0.9, winW - 20, lineH * 0.92);
      }

      ctx.fillStyle = 'rgba(100, 116, 139, 0.65)';
      ctx.fillText(String(idx + 1).padStart(2, '0'), winX + 20, y);

      let x = winX + 54;
      for (const seg of segments) {
        ctx.fillStyle = seg.color;
        ctx.fillText(seg.txt, x, y);
        x += ctx.measureText(seg.txt).width;
      }

      if (isActiveLine && Math.sin(t * 8) > 0) {
        ctx.fillStyle = accent;
        ctx.fillRect(x + 4, y - fontSize * 0.78, 7, fontSize * 0.95);
      }
    });
  }
  ctx.restore();
}

function drawProcessorArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  seed: number,
  preset: BackgroundPreset,
) {
  const cx = w * 0.5;
  const cy = h * 0.39;
  const dieSize = Math.min(w, h) * 0.34;
  const half = dieSize / 2;
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  const bloom = ctx.createRadialGradient(cx, cy, dieSize * 0.1, cx, cy, dieSize * 1.6);
  bloom.addColorStop(0, hexToRgba(accent, 0.3));
  bloom.addColorStop(0.45, hexToRgba(secondary, 0.14));
  bloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, w, h);

  const tracesPerSide = preset.variant === 1 ? 9 : 7;
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < tracesPerSide; i++) {
      const offsetRatio = (i - (tracesPerSide - 1) / 2) / tracesPerSide;
      const spread = offsetRatio * dieSize * 0.78;
      const bend = offsetRatio * Math.min(w, h) * 0.24;

      let sx = cx;
      let sy = cy;
      let mx = cx;
      let my = cy;
      let ex = cx;
      let ey = cy;

      if (side === 0) {
        sx = cx + spread;
        sy = cy - half;
        mx = sx;
        my = sy - 50;
        ex = cx + spread + bend;
        ey = 0;
      } else if (side === 1) {
        sx = cx + half;
        sy = cy + spread;
        mx = sx + 55;
        my = sy;
        ex = w;
        ey = cy + spread + bend;
      } else if (side === 2) {
        sx = cx + spread;
        sy = cy + half;
        mx = sx;
        my = sy + 50;
        ex = cx + spread + bend;
        ey = h * 0.85;
      } else {
        sx = cx - half;
        sy = cy + spread;
        mx = sx - 55;
        my = sy;
        ex = 0;
        ey = cy + spread + bend;
      }

      ctx.strokeStyle = i % 2 === 0 ? hexToRgba(accent, 0.35) : hexToRgba(secondary, 0.28);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(mx, my);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      const phase = ((t * 0.65 + (i * 0.17 + side * 0.25 + (seed % 7) * 0.11)) % 1 + 1) % 1;
      const px = phase < 0.35 ? sx + (mx - sx) * (phase / 0.35) : mx + (ex - mx) * ((phase - 0.35) / 0.65);
      const py = phase < 0.35 ? sy + (my - sy) * (phase / 0.35) : my + (ey - my) * ((phase - 0.35) / 0.65);

      ctx.fillStyle = i % 2 === 0 ? accent : secondary;
      ctx.beginPath();
      ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = 'rgba(9, 19, 34, 0.9)';
  roundRectPath(ctx, cx - half - 14, cy - half - 14, dieSize + 28, dieSize + 28, 14);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(secondary, 0.65);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = 'rgba(12, 27, 51, 0.92)';
  roundRectPath(ctx, cx - half, cy - half, dieSize, dieSize, 8);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.72);
  ctx.lineWidth = 2;
  ctx.stroke();

  const grid = preset.variant === 1 ? 6 : preset.variant === 3 ? 3 : 4;
  const pad = dieSize * 0.07;
  const cell = (dieSize - pad * (grid + 1)) / grid;
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const tx = cx - half + pad + c * (cell + pad);
      const ty = cy - half + pad + r * (cell + pad);
      const pulse = 0.35 + 0.65 * Math.max(0, Math.sin(t * 3.4 + r * 1.1 + c * 0.8 + seed));
      ctx.fillStyle = hexToRgba(accent, 0.14 + pulse * 0.34);
      roundRectPath(ctx, tx, ty, cell, cell, 3);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(secondary, 0.25 + pulse * 0.4);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}

function drawNeuralArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  preset: BackgroundPreset,
) {
  const layers =
    preset.variant === 1
      ? [2, 4, 6, 4, 2]
      : preset.variant === 2
        ? [4, 4, 4]
        : [3, 5, 5, 3];
  const nodePositions: Array<Array<{ x: number; y: number }>> = [];
  const startX = w * 0.14;
  const spanX = w * 0.72;
  const centerY = h * 0.38;
  const maxSpanY = h * 0.38;
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  layers.forEach((count, li) => {
    const x = startX + (spanX / (layers.length - 1)) * li;
    const pts: Array<{ x: number; y: number }> = [];
    for (let ni = 0; ni < count; ni++) {
      const ratio = count === 1 ? 0 : ni / (count - 1) - 0.5;
      const y = centerY + ratio * maxSpanY + Math.sin(t * 1.2 + li + ni) * 7;
      pts.push({ x, y });
    }
    nodePositions.push(pts);
  });

  for (let li = 0; li < nodePositions.length - 1; li++) {
    const fromLayer = nodePositions[li];
    const toLayer = nodePositions[li + 1];
    fromLayer.forEach((a, ai) => {
      toLayer.forEach((b, bi) => {
        const activePulse = 0.5 + 0.5 * Math.sin(t * 2.8 - li * 0.9 + ai + bi * 0.6);
        ctx.strokeStyle = hexToRgba(secondary, 0.12 + activePulse * 0.28);
        ctx.lineWidth = 1.2 + activePulse * 1.1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.bezierCurveTo((a.x + b.x) / 2, a.y, (a.x + b.x) / 2, b.y, b.x, b.y);
        ctx.stroke();

        if ((ai + bi + li) % 2 === 0) {
          const p = (t * 0.75 + ai * 0.2 + bi * 0.15) % 1;
          const inv = 1 - p;
          const cx1 = (a.x + b.x) / 2;
          const px =
            inv * inv * inv * a.x +
            3 * inv * inv * p * cx1 +
            3 * inv * p * p * cx1 +
            p * p * p * b.x;
          const py =
            inv * inv * inv * a.y +
            3 * inv * inv * p * a.y +
            3 * inv * p * p * b.y +
            p * p * p * b.y;
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(px, py, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    });
  }

  nodePositions.forEach((layer, li) => {
    layer.forEach((pt, ni) => {
      const glow = 0.5 + 0.5 * Math.sin(t * 3 + li + ni);
      ctx.fillStyle = hexToRgba(accent, 0.22 + glow * 0.3);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 13 + glow * 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = secondary;
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  });
}

function drawGridWaveArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  preset: BackgroundPreset,
) {
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;
  const horizonY = h * 0.46;

  if (preset.variant === 0) {
    // Optional retro glowing horizon disc
    const sunGrad = ctx.createLinearGradient(0, horizonY - 120, 0, horizonY);
    sunGrad.addColorStop(0, hexToRgba(secondary, 0.42));
    sunGrad.addColorStop(1, hexToRgba(accent, 0.08));
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(w * 0.5, horizonY - 25, Math.min(w, h) * 0.16, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = hexToRgba(accent, 0.24);
  ctx.lineWidth = 1.1;
  for (let i = -8; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + i * 18, horizonY);
    ctx.lineTo(w * 0.5 + i * 145, h);
    ctx.stroke();
  }
  const scroll = (t * 0.75) % 1;
  for (let row = 0; row < 10; row++) {
    const p = Math.pow((row + scroll) / 10, 2);
    const y = horizonY + p * (h - horizonY);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const waveCount = preset.variant === 3 ? 3 : 2;
  for (let wIdx = 0; wIdx < waveCount; wIdx++) {
    ctx.strokeStyle = wIdx === 0 ? hexToRgba(accent, 0.9) : hexToRgba(secondary, 0.65);
    ctx.lineWidth = wIdx === 0 ? 2.6 : 1.8;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y =
        h * (0.31 + wIdx * 0.05) +
        Math.sin(x * (0.017 + wIdx * 0.006) + t * (3.8 - wIdx * 0.9) + wIdx) * (30 - wIdx * 6) +
        Math.cos(x * 0.04 - t * 2.3) * 12;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

function drawOrbitalArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  localProgress: number,
  preset: BackgroundPreset,
) {
  const cx = w * 0.5;
  const cy = h * 0.39;
  const radius = Math.min(w, h) * (0.17 + 0.022 * Math.sin(t * 0.8));
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  const glow = ctx.createRadialGradient(cx, cy, radius * 0.4, cx, cy, radius * 2.5);
  glow.addColorStop(0, hexToRgba(accent, 0.42));
  glow.addColorStop(0.5, hexToRgba(secondary, 0.16));
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(cx, cy);
  const ringCount = preset.variant === 1 ? 4 : 3;
  ctx.rotate(t * (preset.variant === 3 ? 0.08 : 0.2));
  for (let r = 0; r < ringCount; r++) {
    ctx.strokeStyle = r % 2 === 0 ? hexToRgba(accent, 0.36 - r * 0.05) : hexToRgba(secondary, 0.3);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(
      0,
      0,
      radius * (1.42 + r * 0.4),
      radius * (preset.variant === 3 ? 1.42 + r * 0.4 : 0.42 + r * 0.16),
      r * 0.45,
      0,
      Math.PI * 2,
    );
    ctx.stroke();

    // Orbiting satellite / electron dot
    const orbAng = t * (1.1 + r * 0.45) + r * 2.1;
    const rx = radius * (1.42 + r * 0.4);
    const ry = radius * (preset.variant === 3 ? 1.42 + r * 0.4 : 0.42 + r * 0.16);
    const rot = r * 0.45;
    const ox = Math.cos(orbAng) * rx;
    const oy = Math.sin(orbAng) * ry;
    const px = ox * Math.cos(rot) - oy * Math.sin(rot);
    const py = ox * Math.sin(rot) + oy * Math.cos(rot);
    ctx.fillStyle = r % 2 === 0 ? accent : secondary;
    ctx.beginPath();
    ctx.arc(px, py, 3.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = preset.colors.bgEdge;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * (0.9 + localProgress * 0.06), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.72);
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

function drawMarketArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  seed: number,
  preset: BackgroundPreset,
) {
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  ctx.strokeStyle = hexToRgba(accent, 0.14);
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    const y = h * (0.1 + i * 0.1);
    ctx.beginPath();
    ctx.moveTo(w * 0.06, y);
    ctx.lineTo(w * 0.94, y);
    ctx.stroke();
  }

  const count = 18;
  const chartLeft = w * 0.08;
  const chartW = w * 0.84;
  const barStep = chartW / count;
  const baseLine = h * 0.56;
  const splinePts: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < count; i++) {
    const x = chartLeft + i * barStep + barStep * 0.5;
    const wave =
      Math.sin(i * 0.55 + (seed % 5) + t * 0.9) * 0.25 +
      Math.cos(i * 0.9 - t * 0.5) * 0.15 +
      (i / count) * 0.35;
    const priceY = baseLine - wave * h * 0.3;
    const bodyH = 16 + Math.abs(Math.sin(i * 1.7 + seed)) * 34;
    const bullish = Math.sin(i * 1.4 + seed) >= -0.15;
    splinePts.push({ x, y: priceY });

    if (preset.variant === 2 || preset.variant === 3) {
      // Smooth area cohort histogram bars
      const barTop = Math.min(baseLine, priceY);
      const barHeight = Math.max(12, baseLine - barTop + 26);
      ctx.fillStyle = hexToRgba(bullish ? accent : secondary, 0.65);
      roundRectPath(ctx, x - barStep * 0.28, barTop, barStep * 0.56, barHeight, 4);
      ctx.fill();
    } else {
      ctx.strokeStyle = bullish ? hexToRgba(accent, 0.75) : hexToRgba('#fb7185', 0.75);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, priceY - bodyH * 0.85);
      ctx.lineTo(x, priceY + bodyH * 0.85);
      ctx.stroke();

      ctx.fillStyle = bullish ? hexToRgba(accent, 0.85) : hexToRgba('#f43f5e', 0.85);
      roundRectPath(ctx, x - barStep * 0.26, priceY - bodyH / 2, barStep * 0.52, bodyH, 3);
      ctx.fill();
    }
  }

  ctx.strokeStyle = secondary;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  splinePts.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x, pt.y - 22);
    else ctx.lineTo(pt.x, pt.y - 22);
  });
  ctx.stroke();
}

function drawHelixArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  preset: BackgroundPreset,
) {
  const cx = w * 0.5;
  const topY = h * 0.12;
  const botY = h * 0.62;
  const rungs = preset.variant === 1 ? 20 : 16;
  const amp = Math.min(w, h) * (preset.variant === 2 ? 0.22 : 0.18);
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  for (let i = 0; i < rungs; i++) {
    const ratio = i / (rungs - 1);
    const y = topY + ratio * (botY - topY);
    const angle = ratio * Math.PI * 3.2 + t * 1.5;
    const x1 = cx + Math.sin(angle) * amp;
    const x2 = cx - Math.sin(angle) * amp;
    const depth = Math.cos(angle);

    ctx.strokeStyle = hexToRgba(accent, 0.24 + Math.abs(depth) * 0.3);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();

    ctx.fillStyle = depth >= 0 ? accent : secondary;
    ctx.beginPath();
    ctx.arc(x1, y, 5 + (depth + 1) * 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = depth >= 0 ? secondary : accent;
    ctx.beginPath();
    ctx.arc(x2, y, 5 + (1 - depth) * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawArenaArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  preset: BackgroundPreset,
) {
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  for (let i = 0; i < 4; i++) {
    const originX = w * (0.15 + i * 0.23);
    const sweep = Math.sin(t * 0.9 + i * 1.3) * w * 0.14;
    const grad = ctx.createLinearGradient(originX, 0, originX + sweep, h * 0.72);
    grad.addColorStop(0, hexToRgba(accent, 0.26));
    grad.addColorStop(0.6, hexToRgba(secondary, 0.1));
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(originX - 18, 0);
    ctx.lineTo(originX + 18, 0);
    ctx.lineTo(originX + sweep + w * 0.16, h * 0.75);
    ctx.lineTo(originX + sweep - w * 0.16, h * 0.75);
    ctx.closePath();
    ctx.fill();
  }

  if (preset.variant === 1) {
    // Parabolic flight trajectory arc
    ctx.strokeStyle = hexToRgba(accent, 0.75);
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.15, h * 0.56);
    ctx.quadraticCurveTo(w * 0.5, h * 0.12, w * 0.85, h * 0.42);
    ctx.stroke();
    ctx.setLineDash([]);
    const p = (t * 0.55) % 1;
    const bx = (1 - p) * (1 - p) * w * 0.15 + 2 * (1 - p) * p * w * 0.5 + p * p * w * 0.85;
    const by = (1 - p) * (1 - p) * h * 0.56 + 2 * (1 - p) * p * h * 0.12 + p * p * h * 0.42;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(bx, by, 7, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = hexToRgba(secondary, 0.5);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.44, Math.min(w, h) * 0.18, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let s = 0; s < 5; s++) {
    const y = h * (0.24 + s * 0.075);
    const offset = ((t * 360 + s * 140) % (w + 200)) - 200;
    ctx.strokeStyle = hexToRgba(accent, 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(offset, y);
    ctx.lineTo(offset + 140, y);
    ctx.stroke();
  }
}

function drawSpectrumArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  preset: BackgroundPreset,
) {
  const cy = h * 0.36;
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  const flare = ctx.createLinearGradient(0, cy, w, cy);
  flare.addColorStop(0, 'rgba(0,0,0,0)');
  flare.addColorStop(0.5, hexToRgba(accent, 0.4));
  flare.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = flare;
  ctx.fillRect(0, cy - 3, w, 6);

  if (preset.variant === 2 || preset.variant === 3) {
    // Harmonic standing wave / Seismic / ECG trace
    for (let wave = 0; wave < 2; wave++) {
      ctx.strokeStyle = wave === 0 ? accent : secondary;
      ctx.lineWidth = wave === 0 ? 3 : 2;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 6) {
        const normX = x / w;
        const env = Math.sin(normX * Math.PI);
        const y =
          cy +
          env *
            Math.sin(x * (0.04 + wave * 0.025) + t * (5.2 - wave * 1.4)) *
            (h * 0.12) *
            Math.cos(t * 1.9 + wave);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    return;
  }

  const bars = 28;
  const totalW = w * 0.8;
  const barW = totalW / bars;
  const startX = w * 0.1;

  for (let i = 0; i < bars; i++) {
    const mag = 0.2 + 0.8 * Math.abs(Math.sin(t * 4.5 + i * 0.45) * Math.cos(t * 2.1 - i * 0.2));
    const barH = mag * h * 0.24;
    const x = startX + i * barW;
    ctx.fillStyle = hexToRgba(i % 2 === 0 ? accent : secondary, 0.4 + mag * 0.45);
    roundRectPath(ctx, x + 2, cy - barH / 2, Math.max(4, barW - 4), barH, 3);
    ctx.fill();
  }
}

function drawChronicleArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  preset: BackgroundPreset,
) {
  const cx = w * 0.5;
  const cy = h * 0.38;
  const r = Math.min(w, h) * 0.25;
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * (i % 2 === 0 ? 0.16 : -0.11) + i * 0.8);
    ctx.strokeStyle = hexToRgba(i % 2 === 0 ? accent : secondary, 0.45 - i * 0.06);
    ctx.lineWidth = i === 0 ? 2.5 : 1.8;
    ctx.setLineDash(i % 2 === 0 ? [12, 8] : [26, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, r * (0.45 + i * 0.21), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Precision radial ticks
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-t * 0.08);
  const ticks = 24;
  ctx.strokeStyle = hexToRgba(accent, 0.45);
  ctx.lineWidth = 1.5;
  for (let k = 0; k < ticks; k++) {
    const ang = (k / ticks) * Math.PI * 2;
    const inner = r * (k % 3 === 0 ? 0.92 : 0.98);
    const outer = r * 1.08;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
    ctx.lineTo(Math.cos(ang) * outer, Math.sin(ang) * outer);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFluidArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  preset: BackgroundPreset,
) {
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;
  const bands = 5;

  for (let band = 0; band < bands; band++) {
    ctx.strokeStyle = hexToRgba(band % 2 === 0 ? accent : secondary, 0.36 - band * 0.05);
    ctx.lineWidth = 3.2 - band * 0.3;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 10) {
      const y =
        h * (0.22 + band * 0.085) +
        Math.sin(x * 0.012 + t * (1.2 + band * 0.28) + band * 1.1) * 26 +
        Math.cos(x * 0.024 - t * 0.9) * 10;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

function drawRadarArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  seed: number,
  preset: BackgroundPreset,
) {
  const cx = w * 0.5;
  const cy = h * 0.38;
  const maxR = Math.min(w, h) * 0.31;
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  for (let i = 1; i <= 4; i++) {
    ctx.strokeStyle = hexToRgba(accent, 0.25);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, (maxR / 4) * i, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = hexToRgba(accent, 0.2);
  ctx.beginPath();
  ctx.moveTo(cx - maxR, cy);
  ctx.lineTo(cx + maxR, cy);
  ctx.moveTo(cx, cy - maxR);
  ctx.lineTo(cx, cy + maxR);
  ctx.stroke();

  // Rotating sweep beam
  const sweepAng = t * 1.65;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(sweepAng);
  const coneGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, maxR);
  coneGrad.addColorStop(0, hexToRgba(accent, 0.38));
  coneGrad.addColorStop(1, hexToRgba(accent, 0.04));
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, maxR, -0.5, 0);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(maxR, 0);
  ctx.stroke();
  ctx.restore();

  // Detected target blips
  for (let b = 0; b < 5; b++) {
    const ang = ((seed * (b + 1)) % 360) * (Math.PI / 180);
    const dist = maxR * (0.28 + ((b * 0.17) % 0.65));
    const bx = cx + Math.cos(ang) * dist;
    const by = cy + Math.sin(ang) * dist;
    const ping = 0.4 + 0.6 * Math.abs(Math.sin(t * 2.5 + b));
    ctx.fillStyle = hexToRgba(b % 2 === 0 ? accent : secondary, ping);
    ctx.beginPath();
    ctx.arc(bx, by, 4 + ping * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBlueprintArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  preset: BackgroundPreset,
) {
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  // Fine engineering grid
  const step = Math.round(Math.min(w, h) * 0.06);
  ctx.strokeStyle = hexToRgba(accent, 0.12);
  ctx.lineWidth = 1;
  for (let gx = step; gx < w; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h * 0.78);
    ctx.stroke();
  }
  for (let gy = step; gy < h * 0.78; gy += step) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Isometric / Wireframe CAD structure
  const cx = w * 0.5;
  const cy = h * 0.38;
  const boxW = Math.min(w, h) * 0.34;
  const levels = 5;
  for (let l = 0; l < levels; l++) {
    const shrink = 1 - l * 0.14;
    const bw = boxW * shrink;
    const bh = boxW * 0.55 * shrink;
    const offset = Math.sin(t * 1.1 + l * 0.4) * 8;
    const y = cy + (levels / 2 - l) * 28 - bh / 2;
    ctx.strokeStyle = l === levels - 1 ? secondary : hexToRgba(accent, 0.55);
    ctx.lineWidth = 1.8;
    roundRectPath(ctx, cx - bw / 2 + offset, y, bw, bh, 4);
    ctx.stroke();
  }
}

function drawPrismArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  preset: BackgroundPreset,
) {
  const cx = w * 0.5;
  const cy = h * 0.38;
  const size = Math.min(w, h) * 0.25;
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  // Refracted spectral beams
  const beamColors = [accent, secondary, '#38bdf8', '#f472b6'];
  beamColors.forEach((col, idx) => {
    ctx.strokeStyle = hexToRgba(col, 0.32);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, cy + (idx - 1.5) * 10);
    ctx.lineTo(cx, cy);
    ctx.lineTo(w, cy + Math.sin(t * 0.9 + idx * 0.5) * 90 + (idx - 1.5) * 45);
    ctx.stroke();
  });

  // Rotating nested polygons
  const sides = preset.variant === 2 ? 3 : preset.variant === 1 ? 6 : 4;
  for (let ring = 0; ring < 3; ring++) {
    const r = size * (0.55 + ring * 0.3);
    const rot = t * (ring % 2 === 0 ? 0.35 : -0.25) + ring * 0.4;
    ctx.strokeStyle = ring % 2 === 0 ? accent : secondary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let s = 0; s <= sides; s++) {
      const ang = rot + (s / sides) * Math.PI * 2;
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }
}

function drawLatticeArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  seed: number,
  preset: BackgroundPreset,
) {
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;
  const cols = 4;
  const rows = 4;
  const pts: Array<{ x: number; y: number }> = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const rx = w * (0.16 + (c / (cols - 1)) * 0.68);
      const ry = h * (0.15 + (r / (rows - 1)) * 0.42);
      const dx = Math.sin(t * 1.3 + r * 1.4 + c + seed) * 14;
      const dy = Math.cos(t * 1.1 + c * 1.7 + r + seed) * 12;
      pts.push({ x: rx + dx, y: ry + dy });
    }
  }

  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dist = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
      if (dist < Math.min(w, h) * 0.34) {
        ctx.strokeStyle = hexToRgba(accent, 0.28 * (1 - dist / (Math.min(w, h) * 0.34)));
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[j].x, pts[j].y);
        ctx.stroke();
      }
    }
  }

  pts.forEach((pt, idx) => {
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.5 + idx);
    ctx.fillStyle = idx % 3 === 0 ? secondary : accent;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4 + pulse * 2.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawEditorialArchetype(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  scene: VideoScene,
  preset: BackgroundPreset,
) {
  const accent = preset.colors.accent;
  const secondary = preset.colors.secondary;

  ctx.strokeStyle = hexToRgba(secondary, 0.22);
  ctx.lineWidth = 1.5;
  for (let i = 1; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (h / 6) * i);
    ctx.lineTo(w, (h / 6) * i);
    ctx.stroke();
  }

  const cardW = w * 0.78;
  const cardH = h * 0.25;
  const cardY = h * 0.25 + Math.sin(t * 0.9) * 5;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.52)';
  roundRectPath(ctx, (w - cardW) / 2, cardY, cardW, cardH, 12);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.45);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const label = (scene.captionText || preset.label).slice(0, 38);
  ctx.font = `600 ${Math.max(14, Math.round(w * 0.026))}px Outfit, system-ui, sans-serif`;
  ctx.fillStyle = hexToRgba(accent, 0.85);
  ctx.textAlign = 'center';
  ctx.fillText(preset.hudLabel, w * 0.5, cardY + cardH * 0.36);

  ctx.font = `500 ${Math.max(12, Math.round(w * 0.022))}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(241, 245, 249, 0.86)';
  ctx.fillText(label, w * 0.5, cardY + cardH * 0.64);
  ctx.textAlign = 'left';
}

function drawSubscribeOutroOverlay(params: {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  currentTime: number;
  totalDuration: number;
  outro: SubscribeOutroRenderConfig;
  accentHex: string;
}) {
  const { ctx, w, h, currentTime, totalDuration, outro, accentHex } = params;
  const { outroStart, outroDuration } = getOutroTimingWindow(totalDuration);
  if (currentTime < outroStart) return;

  const elapsed = Math.max(0, currentTime - outroStart);
  const rawEnter = Math.min(1, elapsed / Math.min(0.45, outroDuration * 0.25));
  // Smooth easeOutBack for crisp spring card entrance
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const spring = 1 + c3 * Math.pow(rawEnter - 1, 3) + c1 * Math.pow(rawEnter - 1, 2);
  const alpha = Math.min(1, elapsed / 0.24);
  const isVertical = h > w;

  ctx.save();

  // Gentle focused backdrop dim behind outro card so it stands out over any scene background
  const dim = ctx.createRadialGradient(
    w * 0.5,
    isVertical ? h * 0.37 : h * 0.39,
    w * 0.05,
    w * 0.5,
    isVertical ? h * 0.37 : h * 0.39,
    Math.max(w, h) * 0.68,
  );
  dim.addColorStop(0, `rgba(4, 7, 16, ${0.74 * alpha})`);
  dim.addColorStop(1, `rgba(4, 7, 16, ${0.28 * alpha})`);
  ctx.fillStyle = dim;
  ctx.fillRect(0, 0, w, h);

  const cardW = isVertical ? w * 0.84 : w * 0.6;
  const cardH = isVertical ? h * 0.43 : h * 0.52;
  const cardX = (w - cardW) / 2;
  const cardY = (isVertical ? h * 0.16 : h * 0.11) + (1 - Math.min(1.06, spring)) * 32;
  const centerX = w * 0.5;
  const centerY = cardY + cardH * 0.5;

  ctx.globalAlpha = alpha;
  ctx.translate(centerX, centerY);
  const sc = 0.88 + spring * 0.12;
  ctx.scale(sc, sc);
  ctx.translate(-centerX, -centerY);

  // Soft crimson + studio accent halo behind card
  const halo = ctx.createRadialGradient(
    centerX,
    centerY,
    cardW * 0.12,
    centerX,
    centerY,
    cardW * 0.78,
  );
  halo.addColorStop(0, 'rgba(239, 68, 68, 0.22)');
  halo.addColorStop(0.55, hexToRgba(accentHex, 0.14));
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(cardX - 60, cardY - 60, cardW + 120, cardH + 120);

  // Dark glass card surface
  ctx.fillStyle = 'rgba(10, 15, 29, 0.92)';
  roundRectPath(ctx, cardX, cardY, cardW, cardH, 22);
  ctx.fill();

  // Gradient rim border
  const borderGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
  borderGrad.addColorStop(0, 'rgba(239, 68, 68, 0.88)');
  borderGrad.addColorStop(0.5, 'rgba(249, 115, 22, 0.65)');
  borderGrad.addColorStop(1, hexToRgba(accentHex, 0.85));
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Subtle top highlight sheen inside card
  const sheen = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH * 0.45);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  roundRectPath(ctx, cardX + 2, cardY + 2, cardW - 4, cardH * 0.45, 20);
  ctx.fill();

  // Eyebrow kicker
  const eyebrowY = cardY + cardH * 0.11;
  ctx.font = `600 ${Math.max(11, Math.round(cardW * 0.025))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(248, 113, 113, 0.95)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('THANKS FOR WATCHING', centerX, eyebrowY);

  // Circular Channel Monogram Avatar Badge
  const avatarR = Math.round(Math.min(cardW, cardH) * 0.135);
  const avatarY = cardY + cardH * 0.3;
  const ringGrad = ctx.createLinearGradient(
    centerX - avatarR,
    avatarY - avatarR,
    centerX + avatarR,
    avatarY + avatarR,
  );
  ringGrad.addColorStop(0, '#ef4444');
  ringGrad.addColorStop(0.55, '#f97316');
  ringGrad.addColorStop(1, accentHex);

  // Outer pulse ring
  const pulsePhase = (elapsed * 1.4) % 1;
  ctx.strokeStyle = `rgba(239, 68, 68, ${0.42 * (1 - pulsePhase)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(centerX, avatarY, avatarR + 5 + pulsePhase * 12, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(centerX, avatarY, avatarR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  const initials = getChannelInitials(outro.channelName);
  ctx.font = `700 ${Math.round(avatarR * 0.78)}px Outfit, system-ui, sans-serif`;
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(initials, centerX, avatarY + 1);

  // Headline: "Subscribe to [Channel Name]" (responsive auto-fit wrapping up to 2 lines)
  const headlineText = `Subscribe to ${outro.channelName || 'Our Channel'}`;
  const maxHeadlineW = cardW * 0.86;
  let headFontSize = Math.round(cardW * 0.068);
  while (headFontSize > 18) {
    ctx.font = `700 ${headFontSize}px Outfit, system-ui, sans-serif`;
    if (ctx.measureText(headlineText).width <= maxHeadlineW * 1.85) break;
    headFontSize -= 2;
  }
  ctx.font = `700 ${headFontSize}px Outfit, system-ui, sans-serif`;
  const hWords = headlineText.split(/\s+/);
  const hLines: string[] = [];
  let curLine = '';
  for (const word of hWords) {
    const test = curLine ? `${curLine} ${word}` : word;
    if (ctx.measureText(test).width > maxHeadlineW && curLine) {
      hLines.push(curLine);
      curLine = word;
    } else {
      curLine = test;
    }
  }
  if (curLine) hLines.push(curLine);
  const displayLines = hLines.slice(0, 2);

  const headlineTopY = cardY + cardH * (displayLines.length > 1 ? 0.48 : 0.51);
  const hLineStep = headFontSize * 1.18;
  ctx.fillStyle = '#ffffff';
  displayLines.forEach((ln, idx) => {
    ctx.fillText(ln, centerX, headlineTopY + idx * hLineStep);
  });

  // Conditional Subscriber / Callout Subline
  const subText = outro.subscriberCountLabel
    ? `${outro.subscriberCountLabel} · Tap to join`
    : 'Hit Subscribe for new Shorts';
  const subY = cardY + cardH * (displayLines.length > 1 ? 0.655 : 0.625);
  ctx.font = `500 ${Math.max(12, Math.round(cardW * 0.031))}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(203, 213, 225, 0.86)';
  ctx.fillText(subText, centerX, subY);

  // Interactive-style Subscribe Pill CTA + Animated Ringing Bell
  const ctaH = Math.round(cardH * 0.165);
  const ctaW = Math.round(cardW * 0.56);
  const bellSize = ctaH;
  const totalCtaRowW = ctaW + 14 + bellSize;
  const ctaX = centerX - totalCtaRowW / 2;
  const ctaY = cardY + cardH * 0.74;
  const clickBeat = elapsed > 0.6 ? Math.max(0, Math.sin((elapsed - 0.6) * 5.2)) * 0.04 : 0;
  const ctaScale = 1 - clickBeat;

  ctx.save();
  ctx.translate(ctaX + ctaW / 2, ctaY + ctaH / 2);
  ctx.scale(ctaScale, ctaScale);
  ctx.translate(-(ctaX + ctaW / 2), -(ctaY + ctaH / 2));

  // Button gradient
  const btnGrad = ctx.createLinearGradient(ctaX, ctaY, ctaX + ctaW, ctaY + ctaH);
  btnGrad.addColorStop(0, '#dc2626');
  btnGrad.addColorStop(1, '#ef4444');
  ctx.fillStyle = btnGrad;
  roundRectPath(ctx, ctaX, ctaY, ctaW, ctaH, ctaH / 2);
  ctx.fill();

  // Animated shimmer sweep clipped to button
  ctx.save();
  roundRectPath(ctx, ctaX, ctaY, ctaW, ctaH, ctaH / 2);
  ctx.clip();
  const sweepX = ctaX - ctaW * 0.3 + ((elapsed * 0.75) % 1.4) * ctaW * 1.2;
  const sweepGrad = ctx.createLinearGradient(sweepX, ctaY, sweepX + 70, ctaY + ctaH);
  sweepGrad.addColorStop(0, 'rgba(255,255,255,0)');
  sweepGrad.addColorStop(0.5, 'rgba(255,255,255,0.28)');
  sweepGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sweepGrad;
  ctx.fillRect(ctaX, ctaY, ctaW, ctaH);
  ctx.restore();

  // Play Triangle inside rounded white square
  const playBox = Math.round(ctaH * 0.44);
  const playX = ctaX + ctaW * 0.16;
  const playY = ctaY + ctaH * 0.5;
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  roundRectPath(ctx, playX - playBox * 0.62, playY - playBox * 0.46, playBox * 1.24, playBox * 0.92, 6);
  ctx.fill();
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.moveTo(playX - playBox * 0.14, playY - playBox * 0.24);
  ctx.lineTo(playX + playBox * 0.28, playY);
  ctx.lineTo(playX - playBox * 0.14, playY + playBox * 0.24);
  ctx.closePath();
  ctx.fill();

  // CTA Label
  ctx.font = `700 ${Math.max(14, Math.round(ctaH * 0.38))}px Outfit, system-ui, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText('SUBSCRIBE', ctaX + ctaW * 0.61, ctaY + ctaH * 0.52);
  ctx.restore();

  // Animated Bell Circle beside Subscribe CTA
  const bellCx = ctaX + ctaW + 14 + bellSize / 2;
  const bellCy = ctaY + ctaH / 2;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.beginPath();
  ctx.arc(bellCx, bellCy, bellSize / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const bellSwing = elapsed > 0.45 ? Math.sin(elapsed * 14) * 0.18 : 0;
  ctx.save();
  ctx.translate(bellCx, bellCy);
  ctx.rotate(bellSwing);
  const br = bellSize * 0.22;
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.moveTo(-br, br * 0.55);
  ctx.lineTo(br, br * 0.55);
  ctx.lineTo(br * 0.72, -br * 0.2);
  ctx.arc(0, -br * 0.2, br * 0.72, 0, Math.PI, true);
  ctx.lineTo(-br, br * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, br * 0.8, br * 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

export function renderProceduralVideoFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  scenes: VideoScene[];
  particles: Particle[];
  currentTime: number;
  captionStyle: CaptionStyle;
  captionFontScale: number;
  webSpeechActiveWordIndex?: number;
  subscribeOutro?: SubscribeOutroRenderConfig;
}) {
  const {
    ctx,
    width: w,
    height: h,
    scenes,
    particles,
    currentTime,
    captionStyle,
    captionFontScale,
    subscribeOutro,
  } = params;

  const info = getSceneAtTimestamp(scenes, currentTime);
  if (!info) return;

  const { scene, index, localTime, localProgress } = info;
  const motif = resolveEffectiveMotif(scene);
  const preset = getBackgroundPreset(motif);
  const seed = hashString(`${scene.id}:${preset.id}:${scene.visualPrompt}:${scene.captionText}`);

  // Personalized Radial Background tailored to the active preset palette
  const bg = ctx.createRadialGradient(
    w * 0.5,
    h * 0.4,
    w * 0.04,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.88,
  );
  bg.addColorStop(0, preset.colors.bgCenter);
  bg.addColorStop(0.55, preset.colors.bgMid);
  bg.addColorStop(1, preset.colors.bgEdge);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Smooth subtle camera scale/drift per scene
  ctx.save();
  const zoom = 1 + localProgress * 0.035;
  ctx.translate(w / 2, h / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-w / 2, -h / 2);

  const customImg = scene.customBackgroundUrl
    ? getOrLoadCustomBgImage(scene.customBackgroundUrl)
    : null;

  if (customImg) {
    const scale = Math.max(w / customImg.naturalWidth, h / customImg.naturalHeight);
    const dw = customImg.naturalWidth * scale;
    const dh = customImg.naturalHeight * scale;
    ctx.drawImage(customImg, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.fillStyle = 'rgba(5, 8, 15, 0.42)';
    ctx.fillRect(0, 0, w, h);
  } else {
    switch (preset.archetype) {
      case 'code':
        drawCodeArchetype(ctx, w, h, currentTime, scene, seed, preset);
        break;
      case 'processor':
        drawProcessorArchetype(ctx, w, h, currentTime, seed, preset);
        break;
      case 'neural':
        drawNeuralArchetype(ctx, w, h, currentTime, preset);
        break;
      case 'grid-wave':
        drawGridWaveArchetype(ctx, w, h, currentTime, preset);
        break;
      case 'orbital':
        drawOrbitalArchetype(ctx, w, h, currentTime, localProgress, preset);
        break;
      case 'market':
        drawMarketArchetype(ctx, w, h, currentTime, seed, preset);
        break;
      case 'helix':
        drawHelixArchetype(ctx, w, h, currentTime, preset);
        break;
      case 'arena':
        drawArenaArchetype(ctx, w, h, currentTime, preset);
        break;
      case 'spectrum':
        drawSpectrumArchetype(ctx, w, h, currentTime, preset);
        break;
      case 'chronicle':
        drawChronicleArchetype(ctx, w, h, currentTime, preset);
        break;
      case 'fluid':
        drawFluidArchetype(ctx, w, h, currentTime, preset);
        break;
      case 'radar':
        drawRadarArchetype(ctx, w, h, currentTime, seed, preset);
        break;
      case 'blueprint':
        drawBlueprintArchetype(ctx, w, h, currentTime, preset);
        break;
      case 'prism':
        drawPrismArchetype(ctx, w, h, currentTime, preset);
        break;
      case 'lattice':
        drawLatticeArchetype(ctx, w, h, currentTime, seed, preset);
        break;
      default:
        drawEditorialArchetype(ctx, w, h, currentTime, scene, preset);
        break;
    }
  }
  ctx.restore();

  // Optional per-scene custom accent tint glow
  if (scene.accentColor && /^#[0-9a-fA-F]{6}$/.test(scene.accentColor)) {
    const tint = ctx.createRadialGradient(w * 0.5, h * 0.35, 10, w * 0.5, h * 0.45, Math.max(w, h) * 0.7);
    tint.addColorStop(0, hexToRgba(scene.accentColor, 0.28));
    tint.addColorStop(1, hexToRgba(scene.accentColor, 0));
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, w, h);
  }

  // Ambient depth particles matching theme color
  for (const p of particles) {
    const px = (((p.x + currentTime * p.vx * p.z) % 1) + 1) % 1;
    const py = (((p.y + currentTime * p.vy * p.z) % 1) + 1) % 1;
    const alpha = 0.18 + 0.44 * (0.5 + 0.5 * Math.sin(currentTime * 2.2 + p.phase));
    ctx.fillStyle = hexToRgba(preset.colors.particle, alpha);
    ctx.beginPath();
    ctx.arc(px * w, py * h, p.size * p.z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scrim for caption readability (>= 4.5:1 contrast)
  const scrim = ctx.createLinearGradient(0, h * 0.52, 0, h);
  scrim.addColorStop(0, 'rgba(0, 0, 0, 0)');
  scrim.addColorStop(0.55, 'rgba(5, 8, 15, 0.72)');
  scrim.addColorStop(1, 'rgba(5, 8, 15, 0.94)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, h * 0.52, w, h * 0.48);

  // Subtle scene transition dip on first 0.22s
  if (localTime < 0.22) {
    ctx.fillStyle = `rgba(5, 8, 15, ${0.42 * (1 - localTime / 0.22)})`;
    ctx.fillRect(0, 0, w, h);
  }

  // Top-left Scene & Personalized Theme HUD Marker
  ctx.save();
  ctx.font = `500 ${Math.max(12, Math.round(w * 0.018))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(203, 213, 225, 0.8)';
  ctx.fillText(
    `SCENE ${String(index + 1).padStart(2, '0')} · ${preset.hudLabel}`,
    Math.round(w * 0.055),
    Math.round(h * 0.055),
  );
  ctx.restore();

  // End-of-video adaptive "Subscribe to [Channel Name]" outro prompt
  if (subscribeOutro?.enabled) {
    const totalDuration = getTotalScenesDuration(scenes);
    drawSubscribeOutroOverlay({
      ctx,
      w,
      h,
      currentTime,
      totalDuration,
      outro: subscribeOutro,
      accentHex: scene.accentColor || preset.colors.accent,
    });
  }

  if (captionStyle === 'off') return;

  // Synchronized Subtitles locked to exact AudioBuffer WordCues
  const cues = scene.wordCues;
  const words =
    cues && cues.length > 0
      ? cues.map((c) => c.word)
      : (scene.narration || scene.captionText || '').trim().split(/\s+/).filter(Boolean);

  if (words.length === 0) return;

  let activeWordIdx = 0;
  if (params.webSpeechActiveWordIndex !== undefined && params.webSpeechActiveWordIndex >= 0) {
    activeWordIdx = Math.min(words.length - 1, params.webSpeechActiveWordIndex);
  } else if (cues && cues.length > 0) {
    const found = cues.findIndex((c) => localTime >= c.startOffset && localTime <= c.endOffset);
    if (found >= 0) {
      activeWordIdx = found;
    } else if (localTime > cues[cues.length - 1].endOffset) {
      activeWordIdx = cues.length - 1;
    }
  } else {
    activeWordIdx = Math.min(words.length - 1, Math.floor(localProgress * words.length));
  }

  const windowSize = 6;
  const windowIndex = Math.floor(activeWordIdx / windowSize);
  const visibleStart = windowIndex * windowSize;
  const visibleWords = words.slice(visibleStart, visibleStart + windowSize);
  const localActiveIdx = activeWordIdx - visibleStart;

  const baseFont = w < h ? w * 0.056 : h * 0.062;
  const fontSize = Math.round(baseFont * captionFontScale);
  ctx.font = `700 ${fontSize}px Outfit, system-ui, sans-serif`;
  ctx.textBaseline = 'middle';

  const maxLineWidth = w * 0.84;
  const lines: string[][] = [];
  let lineBuf: string[] = [];
  for (const word of visibleWords) {
    const test = [...lineBuf, word].join(' ');
    if (ctx.measureText(test).width > maxLineWidth && lineBuf.length > 0) {
      lines.push(lineBuf);
      lineBuf = [word];
    } else {
      lineBuf.push(word);
    }
  }
  if (lineBuf.length > 0) lines.push(lineBuf);

  const lineHeight = fontSize * 1.35;
  const centerY = captionStyle === 'lower-third' ? h * 0.84 : h * 0.77;
  const baseY = centerY - ((lines.length - 1) * lineHeight) / 2;

  if (captionStyle === 'lower-third') {
    const boxH = lines.length * lineHeight + 28;
    ctx.fillStyle = 'rgba(11, 15, 23, 0.84)';
    roundRectPath(ctx, w * 0.06, baseY - lineHeight * 0.65 - 10, w * 0.88, boxH, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  let runningIdx = 0;
  lines.forEach((lineWords, li) => {
    const lineText = lineWords.join(' ');
    const totalW = ctx.measureText(lineText).width;
    let cursorX = (w - totalW) / 2;
    const y = baseY + li * lineHeight;

    lineWords.forEach((word) => {
      const isHighlighted = runningIdx === localActiveIdx;
      const isPast = runningIdx < localActiveIdx;
      const wordW = ctx.measureText(word).width;
      const spaceW = ctx.measureText(' ').width;

      if (captionStyle === 'kinetic' && isHighlighted) {
        ctx.fillStyle = 'rgba(59, 130, 246, 0.94)';
        const padX = 9;
        const padY = 5;
        roundRectPath(
          ctx,
          cursorX - padX,
          y - fontSize * 0.52 - padY,
          wordW + padX * 2,
          fontSize + padY * 2,
          7,
        );
        ctx.fill();
      }

      ctx.fillStyle =
        captionStyle === 'minimal'
          ? '#f8fafc'
          : isHighlighted
            ? '#ffffff'
            : isPast
              ? '#e2e8f0'
              : 'rgba(226, 232, 240, 0.62)';

      ctx.fillText(word, cursorX, y);
      cursorX += wordW + spaceW;
      runningIdx += 1;
    });
  });
}
