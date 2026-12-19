import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function createDieFaceTexture(
  label: string,
  variant: 'number' | 'letter',
  anisotropy: number,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);

  if (variant === 'number') {
    const grad = ctx.createRadialGradient(220, 192, 36, 256, 256, 340);
    grad.addColorStop(0, '#fcf9f2');
    grad.addColorStop(0.75, '#ebe3d3');
    grad.addColorStop(1, '#d3c8b4');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(20, 40, 60, 0.16)';
    ctx.lineWidth = 10;
    roundRectPath(ctx, 36, 36, 440, 440, 48);
    ctx.stroke();

    ctx.fillStyle = '#c2410c';
    ctx.beginPath();
    ctx.arc(88, 88, 11, 0, Math.PI * 2);
    ctx.arc(424, 424, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f2738';
    ctx.font = '700 284px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 268);

    ctx.fillStyle = '#b45309';
    ctx.font = '600 42px "JetBrains Mono", monospace';
    ctx.fillText('X', 416, 102);
  } else {
    const grad = ctx.createRadialGradient(216, 184, 32, 256, 256, 350);
    grad.addColorStop(0, '#324e66');
    grad.addColorStop(0.72, '#1d3040');
    grad.addColorStop(1, '#12202c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(245, 185, 76, 0.58)';
    ctx.lineWidth = 10;
    roundRectPath(ctx, 36, 36, 440, 440, 48);
    ctx.stroke();

    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(88, 88, 10, 0, Math.PI * 2);
    ctx.arc(424, 424, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fdf4e3';
    ctx.font = '700 284px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 268);

    ctx.fillStyle = '#fbbf24';
    ctx.font = '600 42px "JetBrains Mono", monospace';
    ctx.fillText('Y', 416, 102);
  }

  return finalizeTexture(c, anisotropy, true);
}

export function createRailLabelTexture(
  label: string,
  axis: 'X' | 'Y',
  anisotropy: number,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#182b3a';
  ctx.fillRect(0, 0, 256, 256);

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#2a455a');
  grad.addColorStop(1, '#142430');
  ctx.fillStyle = grad;
  roundRectPath(ctx, 10, 10, 236, 236, 24);
  ctx.fill();

  ctx.strokeStyle = axis === 'X' ? 'rgba(239, 233, 220, 0.36)' : 'rgba(245, 158, 11, 0.48)';
  ctx.lineWidth = 6;
  roundRectPath(ctx, 18, 18, 220, 220, 20);
  ctx.stroke();

  ctx.fillStyle = axis === 'X' ? '#f8f5ef' : '#fcd34d';
  ctx.font = '700 144px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 136);

  return finalizeTexture(c, anisotropy, true);
}

export function createGridOverlayTexture(
  gridSize: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 1024;
  const [c, ctx] = makeCanvas(size, size);
  const step = size / gridSize;

  ctx.clearRect(0, 0, size, size);

  // Ultra-smooth subtle alternating cell tint
  for (let gx = 0; gx < gridSize; gx++) {
    for (let gy = 0; gy < gridSize; gy++) {
      ctx.fillStyle = (gx + gy) % 2 === 0 ? 'rgba(230, 250, 255, 0.085)' : 'rgba(230, 250, 255, 0.025)';
      ctx.fillRect(gx * step, gy * step, step, step);
    }
  }

  // Smooth anti-aliased grid lines (zero WebGL 1px line aliasing!)
  ctx.strokeStyle = 'rgba(223, 246, 255, 0.56)';
  ctx.lineWidth = 4;
  for (let i = 0; i <= gridSize; i++) {
    const pos = Math.round(i * step);
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }

  // Crisp subtle corner crosshair dots at intersections
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  for (let gx = 1; gx < gridSize; gx++) {
    for (let gy = 1; gy < gridSize; gy++) {
      ctx.beginPath();
      ctx.arc(gx * step, gy * step, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return finalizeTexture(c, anisotropy, true);
}

export function createDiceTrayMatTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 1024);
  const grad = ctx.createRadialGradient(512, 512, 60, 512, 512, 640);
  grad.addColorStop(0, '#1d4649');
  grad.addColorStop(1, '#122f32');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle woven baize grain
  ctx.fillStyle = 'rgba(255,255,255,0.018)';
  for (let i = 0; i < 3200; i++) {
    ctx.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2);
  }

  const cx = 512;
  const cy = 512;
  ctx.strokeStyle = 'rgba(230, 194, 122, 0.28)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, 340, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 312, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const outer = i % 2 === 0 ? 296 : 192;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * outer, cy + Math.sin(ang) * outer);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(230, 194, 122, 0.36)';
  ctx.lineWidth = 8;
  roundRectPath(ctx, 40, 40, 944, 944, 34);
  ctx.stroke();

  ctx.fillStyle = 'rgba(244, 224, 175, 0.7)';
  ctx.font = '700 62px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TARGETING DICE', cx, 912);

  return finalizeTexture(c, anisotropy, true);
}

export function createHazardPadTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 1024);
  const bg = ctx.createRadialGradient(512, 512, 80, 512, 512, 520);
  bg.addColorStop(0, '#454e56');
  bg.addColorStop(1, '#333a40');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 1024);

  for (let i = 0; i < 3600; i++) {
    const g = 54 + Math.floor(Math.random() * 38);
    ctx.fillStyle = `rgba(${g},${g + 2},${g + 4},0.16)`;
    ctx.fillRect(Math.random() * 1024, Math.random() * 1024, 3, 3);
  }

  ctx.save();
  ctx.strokeStyle = '#d99a1e';
  ctx.lineWidth = 52;
  ctx.setLineDash([56, 44]);
  ctx.beginPath();
  ctx.arc(512, 512, 424, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.24)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(512, 512, 304, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(512 + Math.cos(a) * 120, 512 + Math.sin(a) * 120);
    ctx.lineTo(512 + Math.cos(a) * 370, 512 + Math.sin(a) * 370);
    ctx.stroke();
  }

  return finalizeTexture(c, anisotropy, true);
}

export function createHelipadTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#33404c';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 20;
  ctx.beginPath();
  ctx.arc(256, 256, 184, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(164, 132, 40, 248);
  ctx.fillRect(308, 132, 40, 248);
  ctx.fillRect(164, 236, 184, 40);

  return finalizeTexture(c, anisotropy, true);
}

export function createRadialGlowTexture(
  innerColor: string,
  outerColor: string,
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 6, 128, 128, 124);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.45, outerColor);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createFoamRingTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const grad = ctx.createRadialGradient(256, 256, 108, 256, 256, 248);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.5, 'rgba(232,250,255,0.22)');
  grad.addColorStop(0.74, 'rgba(255,255,255,0.68)');
  grad.addColorStop(0.9, 'rgba(210,245,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(256, 256, 248, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createWaterNormalTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Silky smooth low-aliasing multi-octave swell height field
  const hAt = (x: number, y: number) => {
    const u = (x / size) * Math.PI * 2;
    const v = (y / size) * Math.PI * 2;
    return (
      Math.sin(u * 2 + v * 1) * 0.42 +
      Math.cos(u * 3 - v * 2) * 0.28 +
      Math.sin(u * 4 + v * 3) * 0.14 +
      Math.cos(v * 2 - u * 1) * 0.22
    );
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * 1.1;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * 1.1;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = finalizeTexture(c, anisotropy, false);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}
