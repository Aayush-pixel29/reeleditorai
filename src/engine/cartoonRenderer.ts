import {
  CartoonScene,
  CartoonStyle,
  CharacterAction,
  CharacterArchetype,
  CharacterMood,
  ColorGrade,
  StoryPart,
  SubtitleCue,
  SubtitleStyle,
  TextOverlay,
  WeatherEffect,
} from '../types/studio';

function buildFilterString(grade: ColorGrade): string {
  const sepia = grade.warmth > 0 ? Math.min(45, grade.warmth * 0.9) : 0;
  const hueRotate = grade.warmth < 0 ? grade.warmth * 0.65 : 0;
  return `brightness(${grade.brightness}%) contrast(${grade.contrast}%) saturate(${grade.saturation}%) sepia(${sepia}%) hue-rotate(${hueRotate}deg)`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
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

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: CartoonScene,
  t: number,
  style: CartoonStyle
) {
  const [sky, mid, accent] = scene.palette;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, sky);
  grad.addColorStop(0.58, mid);
  grad.addColorStop(1, '#090C12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Moon or sunset orb
  const orbY = scene.backdrop === 'rooftop-sunset' ? h * 0.34 : h * 0.2;
  const orbX = w * 0.72 + Math.sin(t * 0.3) * 8;
  const orbGlow = ctx.createRadialGradient(orbX, orbY, 10, orbX, orbY, 130);
  orbGlow.addColorStop(0, `${accent}88`);
  orbGlow.addColorStop(0.45, `${accent}26`);
  orbGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = orbGlow;
  ctx.fillRect(0, 0, w, h * 0.65);

  ctx.fillStyle = scene.backdrop === 'rooftop-sunset' ? accent : '#F8FAFC';
  ctx.beginPath();
  ctx.arc(orbX, orbY, scene.backdrop === 'rooftop-sunset' ? 48 : 30, 0, Math.PI * 2);
  ctx.fill();

  // Backdrop architecture
  const isComic = style === 'retro-comic';
  const strokeCol = isComic ? '#05070B' : 'rgba(255,255,255,0.06)';
  ctx.lineWidth = isComic ? 3 : 1;

  if (
    scene.backdrop === 'tokyo-rain' ||
    scene.backdrop === 'neon-alley' ||
    scene.backdrop === 'rooftop-sunset'
  ) {
    // Layered skyline buildings
    const buildings = [
      { x: -10, bw: 95, bh: 440 },
      { x: 75, bw: 110, bh: 520 },
      { x: 175, bw: 90, bh: 410 },
      { x: 255, bw: 120, bh: 560 },
      { x: 365, bw: 100, bh: 460 },
      { x: 455, bw: 110, bh: 500 },
    ];
    buildings.forEach((b, idx) => {
      const bx = b.x + Math.sin(t * 0.15) * (idx % 2 === 0 ? 4 : -4);
      const by = h - b.bh;
      ctx.fillStyle = idx % 2 === 0 ? '#111827' : '#0F172A';
      ctx.fillRect(bx, by, b.bw, b.bh);
      if (isComic) {
        ctx.strokeStyle = strokeCol;
        ctx.strokeRect(bx, by, b.bw, b.bh);
      }

      // Glowing windows
      for (let wy = by + 26; wy < h - 220; wy += 34) {
        for (let wx = bx + 14; wx < bx + b.bw - 20; wx += 26) {
          const lit = ((wx * 13 + wy * 7 + idx * 5) % 11) > 4;
          if (lit) {
            ctx.fillStyle = (wx + wy) % 3 === 0 ? `${accent}CC` : 'rgba(248, 250, 252, 0.25)';
            ctx.fillRect(wx, wy, 13, 18);
          }
        }
      }
    });

    // Neon shop sign in alley/tokyo
    if (scene.backdrop !== 'rooftop-sunset') {
      const pulse = 0.78 + Math.sin(t * 4) * 0.22;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#0B0E14';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, 32, h * 0.36, 76, 155, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.font = '700 22px "Bebas Neue", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('24H', 70, h * 0.36 + 44);
      ctx.fillText('OPEN', 70, h * 0.36 + 78);
      ctx.fillText('NOODLE', 70, h * 0.36 + 114);
      ctx.restore();
    }
  } else if (scene.backdrop === 'forest-lanterns') {
    // Distant hills + pine tree silhouettes
    ctx.fillStyle = '#0D1F1D';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.62);
    ctx.quadraticCurveTo(w * 0.35, h * 0.5, w * 0.7, h * 0.6);
    ctx.quadraticCurveTo(w * 0.9, h * 0.65, w, h * 0.56);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    for (let i = 0; i < 8; i++) {
      const tx = i * 78 - 10;
      const th = 220 + (i % 3) * 65;
      ctx.fillStyle = i % 2 === 0 ? '#0A1917' : '#122A27';
      ctx.beginPath();
      ctx.moveTo(tx + 35, h * 0.74 - th);
      ctx.lineTo(tx + 82, h * 0.74);
      ctx.lineTo(tx - 12, h * 0.74);
      ctx.closePath();
      ctx.fill();
    }

    // Hanging lanterns
    for (let i = 0; i < 4; i++) {
      const lx = 78 + i * 126;
      const ly = 210 + Math.sin(t * 2 + i) * 7 + (i % 2) * 35;
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, ly);
      ctx.stroke();

      const lg = ctx.createRadialGradient(lx, ly + 16, 4, lx, ly + 16, 46);
      lg.addColorStop(0, `${accent}AA`);
      lg.addColorStop(1, 'transparent');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx, ly + 16, 46, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = accent;
      drawRoundedRect(ctx, lx - 12, ly, 24, 32, 8);
      ctx.fill();
    }
  } else if (scene.backdrop === 'metro-station') {
    // Arched underground platform + passing train
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, h * 0.25, w, h * 0.75);
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    for (let x = 20; x < w; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, h * 0.25);
      ctx.lineTo(x, h * 0.74);
      ctx.stroke();
    }

    // Animated metro train streak in background
    const trainX = ((t * 140) % (w + 420)) - 220;
    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, trainX, h * 0.44, 240, 96, 12);
    ctx.fill();
    ctx.fillStyle = `${accent}BB`;
    for (let wx = 18; wx < 210; wx += 48) {
      ctx.fillRect(trainX + wx, h * 0.47, 32, 36);
    }

    // Platform safety yellow line
    ctx.fillStyle = accent;
    ctx.fillRect(0, h * 0.73, w, 6);
  } else if (scene.backdrop === 'midnight-cafe' || scene.backdrop === 'cozy-bedroom') {
    // Interior wall + large window showing night sky
    ctx.fillStyle = '#141925';
    ctx.fillRect(0, 0, w, h);

    // Big window frame
    ctx.fillStyle = sky;
    drawRoundedRect(ctx, 52, 130, w - 104, 310, 14);
    ctx.fill();
    ctx.strokeStyle = '#2B354A';
    ctx.lineWidth = 8;
    ctx.stroke();

    // Window mullions
    ctx.beginPath();
    ctx.moveTo(w / 2, 130);
    ctx.lineTo(w / 2, 440);
    ctx.moveTo(52, 285);
    ctx.lineTo(w - 52, 285);
    ctx.stroke();

    // Warm pendant lamp
    const lampX = w * 0.26;
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lampX, 0);
    ctx.lineTo(lampX, 118);
    ctx.stroke();

    const cone = ctx.createRadialGradient(lampX, 140, 8, lampX, 240, 190);
    cone.addColorStop(0, `${accent}66`);
    cone.addColorStop(1, 'transparent');
    ctx.fillStyle = cone;
    ctx.fillRect(0, 80, w, 340);

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(lampX - 28, 132);
    ctx.lineTo(lampX + 28, 132);
    ctx.lineTo(lampX + 14, 108);
    ctx.lineTo(lampX - 14, 108);
    ctx.closePath();
    ctx.fill();

    // Wooden counter/desk
    ctx.fillStyle = '#1E1A22';
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
    ctx.fillStyle = '#3B2F2F';
    ctx.fillRect(0, h * 0.72, w, 14);
  } else if (scene.backdrop === 'space-nebula') {
    for (let i = 0; i < 45; i++) {
      const sx = (i * 137) % w;
      const sy = (i * 89) % (h * 0.8);
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.2 + i));
      ctx.fillStyle = `rgba(255,255,255,${twinkle})`;
      ctx.beginPath();
      ctx.arc(sx, sy, (i % 3) + 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    const neb = ctx.createRadialGradient(w * 0.65, h * 0.32, 10, w * 0.65, h * 0.32, 220);
    neb.addColorStop(0, `${accent}55`);
    neb.addColorStop(1, 'transparent');
    ctx.fillStyle = neb;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = mid;
    ctx.beginPath();
    ctx.arc(w * 0.28, h * 0.24, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `${accent}AA`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(w * 0.28, h * 0.24, 78, 16, -0.25, 0, Math.PI * 2);
    ctx.stroke();
  } else if (scene.backdrop === 'snowy-temple') {
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.74);
    ctx.lineTo(w * 0.25, h * 0.42);
    ctx.lineTo(w * 0.52, h * 0.74);
    ctx.lineTo(w * 0.78, h * 0.38);
    ctx.lineTo(w, h * 0.74);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#DC2626';
    ctx.fillRect(w * 0.28, h * 0.48, 18, h * 0.28);
    ctx.fillRect(w * 0.68, h * 0.48, 18, h * 0.28);
    ctx.fillRect(w * 0.2, h * 0.45, w * 0.6, 16);
    ctx.fillRect(w * 0.24, h * 0.52, w * 0.52, 10);

    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(0, h * 0.74, w, h * 0.26);
  } else if (scene.backdrop === 'ocean-sunset') {
    const sunGrad = ctx.createRadialGradient(w * 0.5, h * 0.52, 10, w * 0.5, h * 0.52, 140);
    sunGrad.addColorStop(0, '#FDE047');
    sunGrad.addColorStop(0.5, `${accent}88`);
    sunGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#FDBA74';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.54, 62, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, h * 0.58, w, h * 0.42);
    ctx.strokeStyle = `${accent}88`;
    ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const wy = h * 0.63 + i * 32;
      const offset = Math.sin(t * 2 + i) * 14;
      ctx.beginPath();
      ctx.moveTo(w * 0.2 + offset, wy);
      ctx.lineTo(w * 0.8 + offset, wy);
      ctx.stroke();
    }
  } else {
    // Desert highway
    ctx.fillStyle = '#1B1626';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.62);
    ctx.lineTo(w * 0.25, h * 0.52);
    ctx.lineTo(w * 0.5, h * 0.6);
    ctx.lineTo(w * 0.78, h * 0.5);
    ctx.lineTo(w, h * 0.6);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Perspective highway road
    ctx.fillStyle = '#0F111A';
    ctx.beginPath();
    ctx.moveTo(w * 0.44, h * 0.62);
    ctx.lineTo(w * 0.56, h * 0.62);
    ctx.lineTo(w * 0.92, h);
    ctx.lineTo(w * 0.08, h);
    ctx.closePath();
    ctx.fill();

    // Moving dashed center line
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.setLineDash([20, 18]);
    ctx.lineDashOffset = -t * 95;
    ctx.beginPath();
    ctx.moveTo(w / 2, h * 0.64);
    ctx.lineTo(w / 2, h);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Ground reflection plane
  const groundGrad = ctx.createLinearGradient(0, h * 0.74, 0, h);
  groundGrad.addColorStop(0, 'rgba(9, 12, 18, 0.5)');
  groundGrad.addColorStop(1, 'rgba(6, 8, 13, 0.95)');
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, h * 0.74, w, h * 0.26);
}

function drawCharacter(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  archetype: CharacterArchetype,
  mood: CharacterMood,
  accent: string,
  t: number,
  isSpeaking: boolean,
  style: CartoonStyle,
  action: CharacterAction = 'idle'
) {
  ctx.save();
  let bob = Math.sin(t * 3.1) * 5;
  let offsetX = 0;
  let tilt = 0;
  let scaleX = scale;
  let scaleY = scale;

  if (action === 'walk') {
    offsetX = Math.sin(t * 1.4) * 42;
    bob = Math.abs(Math.sin(t * 6.5)) * -10;
    tilt = Math.sin(t * 6.5) * 0.04;
  } else if (action === 'run') {
    offsetX = Math.sin(t * 2.4) * 62;
    bob = Math.abs(Math.sin(t * 11)) * -15;
    tilt = 0.12;
  } else if (action === 'jump') {
    const jumpCycle = Math.abs(Math.sin(t * 3.2));
    bob = -jumpCycle * 46;
    scaleY = scale * (jumpCycle < 0.15 ? 0.92 : 1.04);
    scaleX = scale * (jumpCycle < 0.15 ? 1.08 : 0.97);
  } else if (action === 'float') {
    bob = Math.sin(t * 1.8) * 18 - 14;
    tilt = Math.sin(t * 1.3) * 0.09;
    offsetX = Math.cos(t * 1.1) * 16;
  } else if (action === 'think') {
    bob = Math.sin(t * 2) * 3;
    tilt = -0.06;
  } else if (action === 'celebrate') {
    bob = Math.abs(Math.sin(t * 7.5)) * -24;
    tilt = Math.sin(t * 7.5) * 0.08;
  }

  ctx.translate(cx + offsetX, cy + bob);
  ctx.rotate(tilt);
  ctx.scale(scaleX, scaleY);

  const ink = style === 'retro-comic' ? '#05070B' : '#0F172A';
  const strokeW = style === 'retro-comic' ? 5 : 3;

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 118 - bob * 0.5, 58, 14, 0, 0, Math.PI * 2);
  ctx.fill();

  if (style === 'paper-cutout') {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 6;
    ctx.shadowOffsetY = 8;
  }

  // Body / torso
  if (archetype === 'robot') {
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = ink;
    ctx.lineWidth = strokeW;
    drawRoundedRect(ctx, -44, 6, 88, 92, 18);
    ctx.fill();
    ctx.stroke();

    // Chest glow core
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, -20, 32, 40, 20, 6);
    ctx.fill();

    // Antenna
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -84);
    ctx.lineTo(0, -110);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, -114, 7 + Math.sin(t * 6) * 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Head box
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = ink;
    ctx.lineWidth = strokeW;
    drawRoundedRect(ctx, -54, -86, 108, 84, 22);
    ctx.fill();
    ctx.stroke();

    // Visor screen
    ctx.fillStyle = '#0B1120';
    drawRoundedRect(ctx, -40, -70, 80, 50, 12);
    ctx.fill();
  } else if (archetype === 'fox' || archetype === 'cat') {
    const fur = archetype === 'fox' ? '#EA580C' : '#64748B';
    const belly = archetype === 'fox' ? '#FFEDD5' : '#E2E8F0';

    // Tail
    ctx.save();
    ctx.rotate(Math.sin(t * 3.5) * 0.14);
    ctx.fillStyle = fur;
    ctx.strokeStyle = ink;
    ctx.lineWidth = strokeW;
    ctx.beginPath();
    ctx.ellipse(54, 76, 32, 16, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Cozy coat / body
    ctx.fillStyle = fur;
    ctx.strokeStyle = ink;
    ctx.lineWidth = strokeW;
    drawRoundedRect(ctx, -40, 6, 80, 92, 30);
    ctx.fill();
    ctx.stroke();

    // Scarf
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, -44, 4, 88, 22, 10);
    ctx.fill();

    // Ears
    ctx.fillStyle = fur;
    ctx.beginPath();
    ctx.moveTo(-46, -64);
    ctx.lineTo(-34, -112);
    ctx.lineTo(-8, -78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(46, -64);
    ctx.lineTo(34, -112);
    ctx.lineTo(8, -78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Head
    ctx.fillStyle = fur;
    ctx.beginPath();
    ctx.ellipse(0, -44, 52, 44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cheeks
    ctx.fillStyle = belly;
    ctx.beginPath();
    ctx.ellipse(0, -26, 36, 24, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (archetype === 'astronaut') {
    // Spacesuit torso
    ctx.fillStyle = '#E2E8F0';
    ctx.strokeStyle = ink;
    ctx.lineWidth = strokeW;
    drawRoundedRect(ctx, -46, 6, 92, 96, 26);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.fillRect(-46, 46, 92, 14);

    // Helmet
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(0, -44, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Gold/dark reflective visor
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.ellipse(0, -42, 40, 32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `${accent}44`;
    ctx.beginPath();
    ctx.ellipse(-12, -54, 14, 7, -0.35, 0, Math.PI * 2);
    ctx.fill();
  } else if (archetype === 'ninja') {
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = ink;
    ctx.lineWidth = strokeW;
    drawRoundedRect(ctx, -40, 8, 80, 92, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(28, 12);
    ctx.quadraticCurveTo(70, 2 + Math.sin(t * 6) * 14, 92, 18 + Math.cos(t * 5) * 12);
    ctx.lineTo(76, 34 + Math.cos(t * 5) * 10);
    ctx.lineTo(24, 24);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.arc(0, -44, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F3D5B5';
    drawRoundedRect(ctx, -30, -58, 60, 24, 8);
    ctx.fill();

    ctx.fillStyle = accent;
    ctx.fillRect(-45, -72, 90, 12);
  } else if (archetype === 'wizard') {
    ctx.fillStyle = '#312E81';
    ctx.strokeStyle = ink;
    ctx.lineWidth = strokeW;
    ctx.beginPath();
    ctx.moveTo(-48, 102);
    ctx.lineTo(-32, 6);
    ctx.lineTo(32, 6);
    ctx.lineTo(48, 102);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FDE68A';
    ctx.beginPath();
    ctx.arc(0, -42, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1E1B4B';
    ctx.beginPath();
    ctx.ellipse(0, -72, 62, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-36, -74);
    ctx.lineTo(8, -138);
    ctx.lineTo(36, -74);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.fillRect(-36, -82, 72, 8);
  } else if (archetype === 'chef') {
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = ink;
    ctx.lineWidth = strokeW;
    drawRoundedRect(ctx, -42, 8, 84, 94, 22);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, -28, 32, 56, 68, 8);
    ctx.fill();

    ctx.fillStyle = '#F3D5B5';
    ctx.beginPath();
    ctx.arc(0, -42, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, -34, -84, 68, 22, 6);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-16, -94, 20, 0, Math.PI * 2);
    ctx.arc(16, -94, 20, 0, Math.PI * 2);
    ctx.arc(0, -102, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Detective or Traveler coat
    const coatColor = archetype === 'detective' ? '#334155' : '#1E3A5F';
    ctx.fillStyle = coatColor;
    ctx.strokeStyle = ink;
    ctx.lineWidth = strokeW;
    ctx.beginPath();
    ctx.moveTo(-46, 102);
    ctx.lineTo(-34, 8);
    ctx.lineTo(34, 8);
    ctx.lineTo(46, 102);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Collar / Scarf
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, -38, 2, 76, 22, 8);
    ctx.fill();

    // Face
    ctx.fillStyle = '#F3D5B5';
    ctx.beginPath();
    ctx.arc(0, -44, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hat or hair
    if (archetype === 'detective') {
      ctx.fillStyle = '#1E293B';
      drawRoundedRect(ctx, -56, -78, 112, 14, 7);
      ctx.fill();
      ctx.stroke();
      drawRoundedRect(ctx, -36, -106, 72, 34, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.fillRect(-36, -82, 72, 7);
    } else {
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.arc(0, -54, 45, Math.PI, Math.PI * 2);
      ctx.fill();
    }
  }

  // Animated eyes + blinking
  const blinkPhase = t % 3.6;
  const isBlinking = blinkPhase > 3.46;
  const eyeColor = archetype === 'robot' || archetype === 'astronaut' ? accent : '#0F172A';
  const eyeY = -46;

  ctx.fillStyle = eyeColor;
  ctx.strokeStyle = eyeColor;
  ctx.lineWidth = 3.5;

  if (isBlinking) {
    ctx.beginPath();
    ctx.moveTo(-24, eyeY);
    ctx.lineTo(-10, eyeY);
    ctx.moveTo(10, eyeY);
    ctx.lineTo(24, eyeY);
    ctx.stroke();
  } else {
    const eyeR = mood === 'surprised' ? 8.5 : 6.5;
    ctx.beginPath();
    ctx.arc(-18, eyeY, eyeR, 0, Math.PI * 2);
    ctx.arc(18, eyeY, eyeR, 0, Math.PI * 2);
    ctx.fill();

    // Specular eye highlight
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-20, eyeY - 2, 2.2, 0, Math.PI * 2);
    ctx.arc(16, eyeY - 2, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mood eyebrows
  if (mood === 'determined' || mood === 'mysterious') {
    ctx.strokeStyle = eyeColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-28, eyeY - 14);
    ctx.lineTo(-10, eyeY - 9);
    ctx.moveTo(28, eyeY - 14);
    ctx.lineTo(10, eyeY - 9);
    ctx.stroke();
  }

  // Mouth (animated lip-sync when narration/subtitle active)
  const mouthY = -24;
  ctx.strokeStyle = eyeColor;
  ctx.fillStyle = eyeColor;
  ctx.lineWidth = 3;
  if (isSpeaking) {
    const openH = 3 + Math.abs(Math.sin(t * 14)) * 7;
    ctx.beginPath();
    ctx.ellipse(0, mouthY, 9, openH, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (mood === 'happy') {
    ctx.beginPath();
    ctx.arc(0, mouthY - 3, 10, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else if (mood === 'surprised') {
    ctx.beginPath();
    ctx.arc(0, mouthY, 5, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-8, mouthY);
    ctx.lineTo(8, mouthY);
    ctx.stroke();
  }

  if (action === 'think') {
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.beginPath();
    ctx.arc(54, -86, 5, 0, Math.PI * 2);
    ctx.arc(66, -102, 8, 0, Math.PI * 2);
    ctx.arc(82, -124, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('?', 82, -118);
  } else if (action === 'celebrate') {
    for (let s = 0; s < 5; s++) {
      const ang = t * 3 + (s * Math.PI * 2) / 5;
      const sx = Math.cos(ang) * 74;
      const sy = -50 + Math.sin(ang * 2) * 32;
      ctx.fillStyle = s % 2 === 0 ? accent : '#FDE047';
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawProp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  prop: CartoonScene['prop'],
  accent: string,
  t: number
) {
  if (prop === 'none') return;
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 4) * 5);

  // Subtle glow aura behind interactive prop
  const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 46);
  glow.addColorStop(0, `${accent}77`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 46, 0, Math.PI * 2);
  ctx.fill();

  if (prop === 'vinyl') {
    ctx.rotate(t * 1.4);
    ctx.fillStyle = '#0B0E14';
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop === 'ramen') {
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(0, 4, 24, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(-24, 0, 48, 6);
    // Steam wisps
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 2.5;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 10, -6);
      ctx.quadraticCurveTo(i * 10 + Math.sin(t * 4 + i) * 6, -20, i * 10, -32);
      ctx.stroke();
    }
  } else if (prop === 'key') {
    ctx.rotate(Math.sin(t * 2.5) * 0.2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(-14, 0, 10, 0, Math.PI * 2);
    ctx.moveTo(-4, 0);
    ctx.lineTo(24, 0);
    ctx.moveTo(14, 0);
    ctx.lineTo(14, 9);
    ctx.moveTo(22, 0);
    ctx.lineTo(22, 9);
    ctx.stroke();
  } else if (prop === 'letter') {
    ctx.fillStyle = '#FEF3C7';
    drawRoundedRect(ctx, -22, -15, 44, 30, 4);
    ctx.fill();
    ctx.strokeStyle = '#92400E';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-22, -14);
    ctx.lineTo(0, 2);
    ctx.lineTo(22, -14);
    ctx.stroke();
    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.arc(0, 2, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop === 'compass') {
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.rotate(Math.sin(t * 3) * 1.1);
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.lineTo(5, 0);
    ctx.lineTo(-5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.moveTo(0, 15);
    ctx.lineTo(5, 0);
    ctx.lineTo(-5, 0);
    ctx.closePath();
    ctx.fill();
  } else if (prop === 'umbrella') {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(0, -6, 28, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(0, 26);
    ctx.arc(-5, 26, 5, 0, Math.PI);
    ctx.stroke();
  } else {
    // Lantern
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, -13, -18, 26, 36, 9);
    ctx.fill();
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(-10, -22, 20, 6);
    ctx.fillRect(-10, 16, 20, 6);
  }

  ctx.restore();
}

function drawWeather(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  weather: WeatherEffect,
  accent: string,
  t: number
) {
  if (weather === 'none') return;

  ctx.save();
  if (weather === 'rain') {
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.38)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 42; i++) {
      const rx = ((i * 73 + t * 140) % (w + 60)) - 30;
      const ry = ((i * 119 + t * 620) % (h + 80)) - 40;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 7, ry + 26);
      ctx.stroke();
    }
  } else if (weather === 'fireflies' || weather === 'sparkles') {
    for (let i = 0; i < 24; i++) {
      const fx = ((i * 97) % w) + Math.sin(t * 1.4 + i) * 26;
      const fy = ((i * 131 + t * (weather === 'sparkles' ? -28 : 16)) % h + h) % h;
      const alpha = 0.35 + Math.abs(Math.sin(t * 3 + i)) * 0.65;
      ctx.fillStyle = weather === 'sparkles' ? `rgba(255,255,255,${alpha})` : accent;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(fx, fy, weather === 'sparkles' ? 2.5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (weather === 'snow') {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
    for (let i = 0; i < 36; i++) {
      const sx = ((i * 89 + Math.sin(t + i) * 28) % w + w) % w;
      const sy = ((i * 107 + t * 88) % h + h) % h;
      ctx.beginPath();
      ctx.arc(sx, sy, 2 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (weather === 'speedlines') {
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    const cx = w / 2;
    const cy = h / 2;
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2 + Math.sin(t * 5) * 0.04;
      const inner = 190 + ((i * 19 + t * 240) % 70);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      ctx.lineTo(cx + Math.cos(angle) * 520, cy + Math.sin(angle) * 520);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawStyleTexture(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  style: CartoonStyle,
  vignette: number
) {
  if (style === 'retro-comic') {
    // Subtle corner halftone accents + comic border
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.restore();
  }

  if (vignette > 0) {
    const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.28, w / 2, h / 2, h * 0.72);
    vig.addColorStop(0, 'transparent');
    vig.addColorStop(1, `rgba(0, 0, 0, ${Math.min(0.82, vignette / 115)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }
}

export function renderSubtitlesAndOverlays(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  currentTime: number,
  subtitles: SubtitleCue[],
  overlays: TextOverlay[],
  subStyle: SubtitleStyle
) {
  // Custom text overlays
  for (const ov of overlays) {
    if (currentTime < ov.start || currentTime > ov.end) continue;
    ctx.save();
    const label = ov.uppercase ? ov.text.toUpperCase() : ov.text;
    ctx.font = `700 ${ov.fontSize}px ${ov.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ox = (ov.x / 100) * w;
    const oy = (ov.y / 100) * h;

    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(6, 8, 14, 0.85)';
    ctx.strokeText(label, ox, oy);
    ctx.fillStyle = ov.color;
    ctx.fillText(label, ox, oy);
    ctx.restore();
  }

  // Active subtitle cue
  const activeCue = subtitles.find((c) => currentTime >= c.start && currentTime <= c.end);
  if (!activeCue || !activeCue.text.trim()) return;

  const cueDuration = Math.max(0.2, activeCue.end - activeCue.start);
  const cueProgress = Math.min(1, Math.max(0, (currentTime - activeCue.start) / cueDuration));

  ctx.save();
  const textRaw = subStyle.uppercase ? activeCue.text.toUpperCase() : activeCue.text;
  const displayText =
    subStyle.animation === 'typewriter'
      ? textRaw.slice(0, Math.max(1, Math.ceil(textRaw.length * Math.min(1, cueProgress * 1.35))))
      : textRaw;

  const fontSize = subStyle.fontSize;
  ctx.font = `800 ${fontSize}px ${subStyle.fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Wrap text to max 82% canvas width
  const maxWidth = w * 0.82;
  const words = displayText.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  const lineHeight = fontSize * 1.28;
  const totalH = lines.length * lineHeight;
  let baseY =
    subStyle.position === 'top'
      ? h * 0.22
      : subStyle.position === 'center'
        ? h * 0.5
        : h * 0.79;

  // Entrance animations
  const enterT = Math.min(1, (currentTime - activeCue.start) / 0.22);
  if (subStyle.animation === 'slide-up') {
    baseY += (1 - enterT) * 24;
    ctx.globalAlpha = enterT;
  } else if (subStyle.animation === 'fade') {
    ctx.globalAlpha = enterT;
  } else if (subStyle.animation === 'pop') {
    const scale = 0.84 + enterT * 0.16;
    ctx.translate(w / 2, baseY);
    ctx.scale(scale, scale);
    ctx.translate(-w / 2, -baseY);
  }

  // Solid caption box behind all lines
  if (subStyle.boxStyle === 'solid-box') {
    const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width), 120);
    ctx.fillStyle = 'rgba(9, 12, 20, 0.82)';
    drawRoundedRect(
      ctx,
      w / 2 - maxLineW / 2 - 20,
      baseY - totalH / 2 - 12,
      maxLineW + 40,
      totalH + 24,
      12
    );
    ctx.fill();
  }

  // Word-by-word karaoke highlight index
  const allWords = displayText.split(/\s+/);
  const activeWordIdx = Math.min(allWords.length - 1, Math.floor(cueProgress * allWords.length));
  let wordCounter = 0;

  lines.forEach((ln, idx) => {
    const ly = baseY - totalH / 2 + idx * lineHeight + lineHeight / 2;

    if (subStyle.boxStyle === 'highlight-word' || subStyle.animation === 'karaoke') {
      const lnWords = ln.split(/\s+/);
      const totalLineW = ctx.measureText(ln).width;
      let cursorX = w / 2 - totalLineW / 2;
      const spaceW = ctx.measureText(' ').width;

      lnWords.forEach((wText) => {
        const wWidth = ctx.measureText(wText).width;
        const isCurrent = wordCounter === activeWordIdx;

        if (isCurrent && subStyle.boxStyle === 'highlight-word') {
          ctx.fillStyle = subStyle.accentColor;
          drawRoundedRect(ctx, cursorX - 6, ly - fontSize * 0.56, wWidth + 12, fontSize * 1.12, 7);
          ctx.fill();
        }

        ctx.textAlign = 'left';
        ctx.lineJoin = 'round';
        ctx.lineWidth = subStyle.strokeWidth;
        ctx.strokeStyle = subStyle.strokeColor;
        if (subStyle.strokeWidth > 0 && !(isCurrent && subStyle.boxStyle === 'highlight-word')) {
          ctx.strokeText(wText, cursorX, ly);
        }

        ctx.fillStyle =
          isCurrent && subStyle.boxStyle === 'highlight-word'
            ? '#090D16'
            : isCurrent
              ? subStyle.accentColor
              : subStyle.color;
        ctx.fillText(wText, cursorX, ly);

        cursorX += wWidth + spaceW;
        wordCounter += 1;
      });
    } else {
      ctx.textAlign = 'center';
      if (subStyle.boxStyle === 'shadow') {
        ctx.shadowColor = 'rgba(0,0,0,0.9)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
      }
      ctx.lineJoin = 'round';
      ctx.lineWidth = subStyle.boxStyle === 'outline-bold' ? Math.max(7, subStyle.strokeWidth) : subStyle.strokeWidth;
      ctx.strokeStyle = subStyle.strokeColor;
      if (ctx.lineWidth > 0) {
        ctx.strokeText(ln, w / 2, ly);
      }
      ctx.fillStyle = subStyle.color;
      ctx.fillText(ln, w / 2, ly);
      ctx.shadowBlur = 0;
    }
  });

  ctx.restore();
}

export function getPartTotalDuration(part: StoryPart): number {
  return part.scenes.reduce((sum, s) => sum + s.duration, 0);
}

/**
 * Renders a single procedural cartoon frame for a StoryPart at `currentTime`.
 */
export function renderCartoonFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  part: StoryPart,
  style: CartoonStyle,
  currentTime: number,
  subStyle: SubtitleStyle,
  colorGrade: ColorGrade
) {
  const VW = 540;
  const VH = 960;
  ctx.save();
  ctx.scale(w / VW, h / VH);
  renderCartoonFrameVirtual(ctx, VW, VH, part, style, currentTime, subStyle, colorGrade);
  ctx.restore();
}

function renderCartoonFrameVirtual(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  part: StoryPart,
  style: CartoonStyle,
  currentTime: number,
  subStyle: SubtitleStyle,
  colorGrade: ColorGrade
) {
  let elapsed = 0;
  let activeScene = part.scenes[0];
  let localTime = 0;
  let sceneIdx = 0;

  for (let i = 0; i < part.scenes.length; i++) {
    const sc = part.scenes[i];
    if (currentTime <= elapsed + sc.duration || i === part.scenes.length - 1) {
      activeScene = sc;
      localTime = Math.max(0, currentTime - elapsed);
      sceneIdx = i;
      break;
    }
    elapsed += sc.duration;
  }

  if (!activeScene) return;
  const progress = Math.min(1, localTime / Math.max(0.1, activeScene.duration));

  // Camera motion transform
  let scale = colorGrade.zoom;
  let panX = 0;
  let panY = 0;
  if (activeScene.camera === 'zoom-in') {
    scale *= 1 + progress * 0.1;
  } else if (activeScene.camera === 'zoom-out') {
    scale *= 1.12 - progress * 0.1;
  } else if (activeScene.camera === 'dramatic-push') {
    scale *= 1 + Math.pow(progress, 1.5) * 0.18;
  } else if (activeScene.camera === 'pan-left') {
    scale *= 1.08;
    panX = 18 - progress * 36;
  } else if (activeScene.camera === 'pan-right') {
    scale *= 1.08;
    panX = -18 + progress * 36;
  } else {
    panY = Math.sin(currentTime * 1.8) * 6;
  }

  ctx.save();
  ctx.filter = buildFilterString(colorGrade);
  ctx.translate(w / 2 + panX, h / 2 + panY);
  ctx.scale(scale, scale);
  ctx.translate(-w / 2, -h / 2);

  drawBackdrop(ctx, w, h, activeScene, currentTime, style);

  const isSpeaking = part.subtitles.some((c) => currentTime >= c.start && currentTime <= c.end);

  // Secondary character if present
  if (activeScene.secondaryCharacter && activeScene.secondaryCharacter !== 'none') {
    drawCharacter(
      ctx,
      w * 0.72,
      h * 0.59,
      0.86,
      activeScene.secondaryCharacter,
      'calm',
      activeScene.palette[2],
      currentTime + 1.2,
      false,
      style
    );
  }

  // Primary character
  const mainX = activeScene.secondaryCharacter && activeScene.secondaryCharacter !== 'none' ? w * 0.34 : w * 0.5;
  drawCharacter(
    ctx,
    mainX,
    h * 0.58,
    1.15,
    activeScene.character,
    activeScene.mood,
    activeScene.palette[2],
    currentTime,
    isSpeaking,
    style,
    activeScene.action || 'idle'
  );

  // Floating/held prop
  drawProp(ctx, mainX + 82, h * 0.56, activeScene.prop, activeScene.palette[2], currentTime);

  // Weather & particles
  drawWeather(ctx, w, h, activeScene.weather, activeScene.palette[2], currentTime);

  ctx.restore();

  // Style border & vignette
  drawStyleTexture(ctx, w, h, style, colorGrade.vignette);

  // Subtle scene transition flash
  if (localTime < 0.25 && sceneIdx > 0) {
    ctx.fillStyle = `rgba(9, 12, 18, ${(1 - localTime / 0.25) * 0.55})`;
    ctx.fillRect(0, 0, w, h);
  }

  // Scene headline kicker (if present during first 2.5s of scene)
  if (activeScene.headline && localTime < 2.6) {
    ctx.save();
    const fade = Math.min(1, localTime / 0.3) * Math.min(1, (2.6 - localTime) / 0.4);
    ctx.globalAlpha = Math.max(0, fade);
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = activeScene.palette[2];
    ctx.fillText(activeScene.headline, w / 2, h * 0.08);
    ctx.restore();
  }

  // Subtitles & overlays (always crisp, un-filtered)
  renderSubtitlesAndOverlays(ctx, w, h, currentTime, part.subtitles, part.overlays, subStyle);
}

/**
 * Renders a live realistic-motion "Golden Hour Street" procedural sample raw clip
 * when the user tests Raw Video Editing before uploading a local file.
 */
export function renderSampleRawVideoFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  currentTime: number,
  subtitles: SubtitleCue[],
  overlays: TextOverlay[],
  subStyle: SubtitleStyle,
  colorGrade: ColorGrade
) {
  const VW = 540;
  const VH = 960;
  ctx.save();
  ctx.scale(w / VW, h / VH);
  renderSampleRawVideoFrameVirtual(ctx, VW, VH, currentTime, subtitles, overlays, subStyle, colorGrade);
  ctx.restore();
}

function renderSampleRawVideoFrameVirtual(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  currentTime: number,
  subtitles: SubtitleCue[],
  overlays: TextOverlay[],
  subStyle: SubtitleStyle,
  colorGrade: ColorGrade
) {
  ctx.save();
  ctx.filter = buildFilterString(colorGrade);

  const zoom = colorGrade.zoom;
  ctx.translate(w / 2, h / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-w / 2, -h / 2);

  // Golden hour sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
  sky.addColorStop(0, '#1E293B');
  sky.addColorStop(0.45, '#9A3412');
  sky.addColorStop(0.85, '#F59E0B');
  sky.addColorStop(1, '#FDE68A');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Sun glow
  const sunX = w * 0.5 + Math.sin(currentTime * 0.4) * 18;
  const sunY = h * 0.44;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 210);
  sunGlow.addColorStop(0, 'rgba(255,247,237,0.95)');
  sunGlow.addColorStop(0.35, 'rgba(251,146,60,0.45)');
  sunGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, w, h);

  // Moving city horizon silhouette (handheld walk feel)
  const walkBob = Math.sin(currentTime * 4.2) * 3.5;
  const pan = (currentTime * 22) % 240;
  ctx.fillStyle = '#111827';
  for (let i = -1; i < 8; i++) {
    const bx = i * 95 - pan;
    const bh = 180 + ((i * 53 + 120) % 190);
    ctx.fillRect(bx, h * 0.62 - bh + walkBob, 86, bh + 40);
  }

  // Wet street asphalt & bokeh headlights
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, h * 0.62 + walkBob, w, h * 0.42);

  // Perspective street lights bokeh
  for (let i = 0; i < 14; i++) {
    const bx = ((i * 79 - currentTime * 36) % (w + 80) + w + 80) % (w + 80) - 40;
    const by = h * 0.63 + ((i * 23) % 90) + walkBob;
    const br = 8 + (i % 4) * 6;
    const bg = ctx.createRadialGradient(bx, by, 1, bx, by, br);
    bg.addColorStop(0, i % 2 === 0 ? 'rgba(251,191,36,0.65)' : 'rgba(248,113,113,0.55)');
    bg.addColorStop(1, 'transparent');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle camera timecode indicator at top-left (like real raw camera footage)
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(`RAW SAMPLE · 30FPS · ${currentTime.toFixed(1)}s`, 22, 34);

  ctx.restore();

  ctx.save();
  ctx.scale(w / 540, h / 960);
  drawStyleTexture(ctx, 540, 960, 'lofi-anime', colorGrade.vignette);
  renderSubtitlesAndOverlays(ctx, 540, 960, currentTime, subtitles, overlays, subStyle);
  ctx.restore();
}

/**
 * Renders an uploaded user HTMLVideoElement onto the 9:16 vertical Canvas
 * with cover-fit framing, zoom, color grading, vignette, subtitles, and overlays.
 */
export function renderUploadedRawVideoFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  videoEl: HTMLVideoElement,
  currentTime: number,
  subtitles: SubtitleCue[],
  overlays: TextOverlay[],
  subStyle: SubtitleStyle,
  colorGrade: ColorGrade
) {
  ctx.fillStyle = '#07090E';
  ctx.fillRect(0, 0, w, h);

  if (videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
    ctx.save();
    ctx.filter = buildFilterString(colorGrade);

    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    const targetRatio = w / h;
    const videoRatio = vw / vh;

    let drawW = w;
    let drawH = h;
    if (videoRatio > targetRatio) {
      drawH = h;
      drawW = h * videoRatio;
    } else {
      drawW = w;
      drawH = w / videoRatio;
    }

    drawW *= colorGrade.zoom;
    drawH *= colorGrade.zoom;

    const dx = (w - drawW) / 2;
    const dy = (h - drawH) / 2;
    ctx.drawImage(videoEl, dx, dy, drawW, drawH);
    ctx.restore();
  }

  ctx.save();
  ctx.scale(w / 540, h / 960);
  drawStyleTexture(ctx, 540, 960, 'lofi-anime', colorGrade.vignette);
  renderSubtitlesAndOverlays(ctx, 540, 960, currentTime, subtitles, overlays, subStyle);
  ctx.restore();
}

/**
 * Draws a non-exported Instagram Reels / TikTok safe-zone guide on the preview canvas
 * so creators keep text overlays and captions clear of mobile UI buttons.
 */
export function drawReelsSafeZoneOverlay(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  ctx.scale(w / 540, h / 960);
  const VW = 540;
  const VH = 960;

  // Shaded danger zones: top status bar, right engagement icons, bottom caption/audio bar
  ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
  ctx.fillRect(0, 0, VW, 110); // top
  ctx.fillRect(VW - 86, 460, 86, 320); // right action buttons
  ctx.fillRect(0, VH - 175, VW, 175); // bottom caption/music bar

  // Safe zone dashed frame
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 5]);
  ctx.strokeRect(24, 110, VW - 110, VH - 285);
  ctx.setLineDash([]);

  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.textAlign = 'left';
  ctx.fillText('REELS SAFE ZONE', 32, 128);
  ctx.fillStyle = 'rgba(251, 113, 133, 0.85)';
  ctx.fillText('IG CAPTION / UI AREA', 24, VH - 154);

  ctx.restore();
}
