// @version v2026.12.20-story-studio | @updated 2026-12-20 15:23+07
// Lõi đồ họa 3D Three.js và sóng âm thanh

function setVisualMode(mode, customText) {
  currentVisualMode = mode;
  const pal = VISUAL_PALETTES[mode] || VISUAL_PALETTES.idle;
  targetOrbRgb = { r: pal.r, g: pal.g, b: pal.b };
  orbSpeedMult = pal.speed;

  const statusText = document.getElementById('voiceStatusText');
  const headerDot = document.getElementById('statusDot');
  const awakeBadge = document.getElementById('awakeBadge');
  const micBtn = document.getElementById('btnMicToggle');

  if (awakeBadge) {
    if (manualMicMode) {
      awakeBadge.textContent = 'Mic bật';
      awakeBadge.className = 'px-1.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-[9px] leading-none';
    } else if (isConversationAwake) {
      awakeBadge.textContent = 'Đang trò chuyện';
      awakeBadge.className = 'px-1.5 py-0.5 rounded-full bg-teal-500/20 border border-teal-400/40 text-teal-200 text-[9px] leading-none';
    } else {
      awakeBadge.textContent = `Gọi "${state.aiName}"`;
      awakeBadge.className = 'px-1.5 py-0.5 rounded-full bg-slate-900/70 border border-cyan-500/20 text-cyan-300/75 text-[9px] leading-none';
    }
  }

  if (micBtn) {
    micBtn.className = manualMicMode
      ? 'p-2 rounded-full border border-cyan-400 bg-cyan-500/25 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.45)] transition shrink-0'
      : 'p-2 rounded-full border border-cyan-500/20 bg-slate-900/70 text-cyan-300/75 hover:text-cyan-200 hover:border-cyan-400/50 transition shrink-0';
  }

  if (!statusText) return;
  if (mode === 'speaking') {
    targetEnergy = 0.72;
    if (headerDot) headerDot.className = 'w-2.5 h-2.5 rounded-full bg-teal-300 shadow-[0_0_12px_#5eead4] shrink-0 transition-colors';
    statusText.textContent = customText || `${state.aiName} đang trả lời...`;
  } else if (mode === 'thinking') {
    targetEnergy = 0.42;
    if (headerDot) headerDot.className = 'w-2.5 h-2.5 rounded-full bg-purple-400 shadow-[0_0_12px_#c084fc] shrink-0 transition-colors';
    statusText.textContent = customText || `${state.aiName} đang suy nghĩ...`;
  } else if (mode === 'error') {
    targetEnergy = 0.14;
    if (headerDot) headerDot.className = 'w-2.5 h-2.5 rounded-full bg-rose-400 shadow-[0_0_10px_#f87171] shrink-0 transition-colors';
    statusText.textContent = customText || 'Có lỗi kết nối';
  } else if (mode === 'listening') {
    targetEnergy = (manualMicMode || isConversationAwake) ? 0.28 : 0.12;
    if (headerDot) headerDot.className = 'w-2.5 h-2.5 rounded-full bg-cyan-400 shadow-[0_0_10px_#22d3ee] shrink-0 transition-colors';
    statusText.textContent = customText || (manualMicMode ? `Đang nghe trực tiếp (không cần gọi "${state.aiName}")...` : (isConversationAwake ? `Đang nghe ${state.userName}...` : `Đang chờ tiếng gọi "${state.aiName}"...`));
  } else {
    targetEnergy = 0.08;
    if (headerDot) headerDot.className = 'w-2.5 h-2.5 rounded-full bg-slate-500 shrink-0 transition-colors';
    statusText.textContent = customText || `Chạm biểu tượng mic để nói trực tiếp`;
  }
}


function initSciFiVisuals() {
  const orbCanvas = document.getElementById('orbCanvas');
  const waveCanvas = document.getElementById('waveCanvas');
  if (!orbCanvas || !waveCanvas) return;
  const wCtx = waveCanvas.getContext('2d');

  let renderer = null;
  let scene = null;
  let camera = null;
  let coreGroup = null;
  let wireSphere = null;
  let innerCore = null;
  let ring1 = null;
  let ring2 = null;
  let particleCloud = null;
  let particleBasePos = null;
  let useThree = false;

  if (window.THREE) {
    try {
      renderer = new THREE.WebGLRenderer({ canvas: orbCanvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(orbCanvas.width, orbCanvas.height, false);

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(42, orbCanvas.width / orbCanvas.height, 0.1, 100);
      camera.position.z = 5.1;

      coreGroup = new THREE.Group();
      scene.add(coreGroup);

      // 1. Inner glowing core sphere
      const innerGeo = new THREE.IcosahedronGeometry(0.68, 2);
      const innerMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.28 });
      innerCore = new THREE.Mesh(innerGeo, innerMat);
      coreGroup.add(innerCore);

      // 2. Outer geodesic wireframe shell
      const wireGeo = new THREE.IcosahedronGeometry(1.18, 2);
      const wireMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.34 });
      wireSphere = new THREE.Mesh(wireGeo, wireMat);
      coreGroup.add(wireSphere);

      // 3. Dual tilted gyroscope orbital rings
      const ringGeo1 = new THREE.TorusGeometry(1.52, 0.014, 8, 96);
      const ringMat1 = new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.55 });
      ring1 = new THREE.Mesh(ringGeo1, ringMat1);
      ring1.rotation.x = Math.PI / 3;
      ring1.rotation.y = Math.PI / 6;
      coreGroup.add(ring1);

      const ringGeo2 = new THREE.TorusGeometry(1.74, 0.01, 8, 96);
      const ringMat2 = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.35 });
      ring2 = new THREE.Mesh(ringGeo2, ringMat2);
      ring2.rotation.x = -Math.PI / 2.8;
      ring2.rotation.z = Math.PI / 4;
      coreGroup.add(ring2);

      // 4. 320 Fibonacci 3D energy particles
      const P_COUNT = 320;
      const positions = new Float32Array(P_COUNT * 3);
      particleBasePos = new Float32Array(P_COUNT * 3);
      for (let i = 0; i < P_COUNT; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / P_COUNT);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i;
        const rad = 1.28 + (i % 5) * 0.06;
        const px = rad * Math.sin(phi) * Math.cos(theta);
        const py = rad * Math.cos(phi);
        const pz = rad * Math.sin(phi) * Math.sin(theta);
        positions[i * 3] = px;
        positions[i * 3 + 1] = py;
        positions[i * 3 + 2] = pz;
        particleBasePos[i * 3] = px;
        particleBasePos[i * 3 + 1] = py;
        particleBasePos[i * 3 + 2] = pz;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const pMat = new THREE.PointsMaterial({ color: 0x67e8f9, size: 0.055, transparent: true, opacity: 0.88 });
      particleCloud = new THREE.Points(pGeo, pMat);
      coreGroup.add(particleCloud);

      useThree = true;
    } catch (e) {
      useThree = false;
    }
  }

  // 2D fallback setup if WebGL is unavailable
  const oCtx = !useThree ? orbCanvas.getContext('2d') : null;
  const COUNT_2D = 150;
  const particles2D = [];
  if (!useThree) {
    for (let i = 0; i < COUNT_2D; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / COUNT_2D);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      particles2D.push({ phi, theta, phase: Math.random() * Math.PI * 2 });
    }
  }

  let t = 0;
  function draw() {
    t += 0.018 * orbSpeedMult;
    currentOrbRgb.r += (targetOrbRgb.r - currentOrbRgb.r) * 0.08;
    currentOrbRgb.g += (targetOrbRgb.g - currentOrbRgb.g) * 0.08;
    currentOrbRgb.b += (targetOrbRgb.b - currentOrbRgb.b) * 0.08;
    const cr = Math.round(currentOrbRgb.r);
    const cg = Math.round(currentOrbRgb.g);
    const cb = Math.round(currentOrbRgb.b);

    if (audioAnalyser && freqData && !isAiSpeaking && isMicActive && currentVisualMode === 'listening') {
      audioAnalyser.getByteFrequencyData(freqData);
      let sum = 0;
      for (let i = 0; i < 24; i++) sum += freqData[i];
      const micLvl = Math.min(1, sum / (24 * 120));
      targetEnergy = Math.max(0.16, micLvl);
    } else if (isAiSpeaking) {
      targetEnergy = 0.48 + Math.abs(Math.sin(t * 7.5)) * 0.42;
    } else if (currentVisualMode === 'thinking') {
      targetEnergy = 0.36 + Math.sin(t * 4) * 0.12;
    }
    voiceEnergy += (targetEnergy - voiceEnergy) * 0.14;

    if (useThree && renderer && scene && camera) {
      const threeColor = new THREE.Color(cr / 255, cg / 255, cb / 255);
      const brightColor = new THREE.Color(
        Math.min(255, cr + 45) / 255,
        Math.min(255, cg + 35) / 255,
        Math.min(255, cb + 30) / 255
      );

      innerCore.material.color.copy(threeColor);
      innerCore.material.opacity = 0.18 + voiceEnergy * 0.38;
      const coreScale = 0.88 + voiceEnergy * 0.45 + Math.sin(t * 2.5) * 0.04;
      innerCore.scale.set(coreScale, coreScale, coreScale);

      wireSphere.material.color.copy(threeColor);
      wireSphere.material.opacity = 0.24 + voiceEnergy * 0.35;
      const wireScale = 0.96 + voiceEnergy * 0.24;
      wireSphere.scale.set(wireScale, wireScale, wireScale);
      wireSphere.rotation.y = t * 0.55;
      wireSphere.rotation.x = Math.sin(t * 0.4) * 0.28;

      ring1.material.color.copy(brightColor);
      ring1.material.opacity = 0.35 + voiceEnergy * 0.45;
      ring1.rotation.z = t * 0.7;
      ring1.rotation.x = Math.PI / 3 + Math.sin(t * 0.6) * 0.18;

      ring2.material.color.copy(threeColor);
      ring2.material.opacity = 0.22 + voiceEnergy * 0.35;
      ring2.rotation.z = -t * 0.52;
      ring2.rotation.y = Math.cos(t * 0.5) * 0.22;

      particleCloud.material.color.copy(brightColor);
      particleCloud.material.size = 0.042 + voiceEnergy * 0.036;
      particleCloud.rotation.y = -t * 0.32;
      particleCloud.rotation.x = Math.sin(t * 0.25) * 0.15;

      const posAttr = particleCloud.geometry.attributes.position;
      const arr = posAttr.array;
      for (let i = 0; i < arr.length; i += 3) {
        const pulse = 1 + voiceEnergy * 0.28 + Math.sin(t * 3 + i * 0.07) * (0.03 + voiceEnergy * 0.08);
        arr[i] = particleBasePos[i] * pulse;
        arr[i + 1] = particleBasePos[i + 1] * pulse;
        arr[i + 2] = particleBasePos[i + 2] * pulse;
      }
      posAttr.needsUpdate = true;

      renderer.render(scene, camera);
    } else if (oCtx) {
      const ow = orbCanvas.width;
      const oh = orbCanvas.height;
      oCtx.clearRect(0, 0, ow, oh);
      const cx = ow / 2;
      const cy = oh / 2;
      const baseRadius = 122 + voiceEnergy * 36;
      const projected = [];
      for (let i = 0; i < COUNT_2D; i++) {
        const p = particles2D[i];
        const rotTheta = p.theta + t * 0.65;
        const r = baseRadius + Math.sin(t * 3 + p.phase) * (2.5 + voiceEnergy * 10);
        const x = r * Math.sin(p.phi) * Math.cos(rotTheta);
        const y = r * Math.cos(p.phi);
        const z = r * Math.sin(p.phi) * Math.sin(rotTheta);
        const scale = 360 / (360 - z);
        projected.push({ sx: cx + x * scale, sy: cy + y * scale, z, scale });
      }
      const front = projected.filter((p) => p.z > -30);
      oCtx.lineWidth = 0.7;
      for (let i = 0; i < front.length; i++) {
        const a = front[i];
        let links = 0;
        for (let j = i + 1; j < front.length && links < 3; j++) {
          const b = front[j];
          const dx = a.sx - b.sx;
          const dy = a.sy - b.sy;
          const dist = dx * dx + dy * dy;
          if (dist < 1700) {
            links++;
            oCtx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${0.24 * (1 - dist / 1700) + voiceEnergy * 0.16})`;
            oCtx.beginPath();
            oCtx.moveTo(a.sx, a.sy);
            oCtx.lineTo(b.sx, b.sy);
            oCtx.stroke();
          }
        }
      }
      for (let i = 0; i < COUNT_2D; i++) {
        const pt = projected[i];
        const alpha = Math.max(0.2, Math.min(1, (pt.z + 100) / 190));
        const dotSize = Math.max(0.65, pt.scale * (0.95 + voiceEnergy * 0.6));
        oCtx.fillStyle = `rgba(${Math.min(255, cr + 35)}, ${Math.min(255, cg + 25)}, ${Math.min(255, cb + 20)}, ${alpha})`;
        oCtx.beginPath();
        oCtx.arc(pt.sx, pt.sy, dotSize, 0, Math.PI * 2);
        oCtx.fill();
      }
    }

    const ww = waveCanvas.width;
    const wh = waveCanvas.height;
    wCtx.clearRect(0, 0, ww, wh);
    const midY = wh / 2;

    const isConversingWave = isAiSpeaking || currentVisualMode === 'thinking' || ((manualMicMode || isConversationAwake) && isMicActive);
    const targetWaveActivity = isConversingWave ? 1 : 0.28;
    waveActivity += (targetWaveActivity - waveActivity) * 0.1;

    for (let layer = 0; layer < 2; layer++) {
      wCtx.beginPath();
      wCtx.lineWidth = layer === 0 ? 2 : 1;
      wCtx.strokeStyle = layer === 0
        ? `rgba(${cr}, ${cg}, ${cb}, ${0.32 + waveActivity * 0.6})`
        : `rgba(${cr}, ${cg}, ${cb}, ${waveActivity * 0.38})`;
      for (let x = 0; x <= ww; x += 4) {
        const normX = (x / ww) * 2 - 1;
        const envelope = Math.exp(-normX * normX * 3.2);
        const freq = layer === 0 ? 0.045 : 0.075;
        const amp = waveActivity * (3 + voiceEnergy * 19) * envelope;
        const y = midY + Math.sin(x * freq + t * (layer === 0 ? 5.5 : -4.2)) * amp;
        if (x === 0) wCtx.moveTo(x, y);
        else wCtx.lineTo(x, y);
      }
      wCtx.stroke();
    }

    animFrameId = requestAnimationFrame(draw);
  }

  if (animFrameId) cancelAnimationFrame(animFrameId);
  draw();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (animFrameId) { cancelAnimationFrame(animFrameId); animFrameId = null; }
    } else if (!animFrameId) {
      draw();
    }
  });
}



// --- Animated Weather Effects Canvas Engine ---
let weatherFxRaf = null;

function stopWeatherFx() {
  if (weatherFxRaf) {
    cancelAnimationFrame(weatherFxRaf);
    weatherFxRaf = null;
  }
  const canvas = document.getElementById('weatherFxCanvas');
  if (canvas && canvas.getContext) {
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

function getWeatherEffectKind(weatherId, isDay, tempC = null) {
  const id = Number(weatherId) || 800;
  if (id >= 200 && id < 300) return 'storm';
  if (id >= 300 && id < 600) return 'rain';
  if (id >= 600 && id < 700) return 'snow';
  if (tempC !== null && tempC !== undefined && Number(tempC) <= 15 && id >= 700) return 'cold';
  if (id >= 700 && id < 800) return 'fog';
  if (id === 800) return isDay === false ? 'clear-night' : 'clear-day';
  return 'clouds';
}

function buildLightningBolt(startX, h) {
  const pts = [{ x: startX, y: 0 }];
  let x = startX;
  let y = 0;
  const segments = 7 + Math.floor(Math.random() * 4);
  const stepY = (h * 0.72) / segments;
  for (let i = 0; i < segments; i++) {
    x += (Math.random() - 0.5) * 44;
    y += stepY * (0.75 + Math.random() * 0.45);
    pts.push({ x, y });
  }
  const branches = [];
  if (pts.length > 4) {
    const bStart = pts[2 + Math.floor(Math.random() * 2)];
    let bx = bStart.x;
    let by = bStart.y;
    const bPts = [{ x: bx, y: by }];
    for (let i = 0; i < 3; i++) {
      bx += (Math.random() - 0.4) * 36;
      by += 18 + Math.random() * 20;
      bPts.push({ x: bx, y: by });
    }
    branches.push(bPts);
  }
  return { pts, branches };
}

function startWeatherFx(weatherId, isDay, tempC = null) {
  stopWeatherFx();
  const canvas = document.getElementById('weatherFxCanvas');
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const kind = getWeatherEffectKind(weatherId, isDay, tempC);
  const w = canvas.width || 440;
  const h = canvas.height || 420;

  const particles = [];
  const splashes = [];
  if (kind === 'rain' || kind === 'storm') {
    const count = kind === 'storm' ? 85 : 56;
    for (let i = 0; i < count; i++) {
      const depth = Math.random();
      particles.push({
        x: Math.random() * (w + 60),
        y: Math.random() * h,
        len: 10 + depth * 18,
        speed: (kind === 'storm' ? 9 : 6) + depth * 5.5,
        width: 0.9 + depth * 0.85,
        alpha: 0.22 + depth * 0.5
      });
    }
  } else if (kind === 'snow' || kind === 'cold') {
    const count = kind === 'snow' ? 46 : 34;
    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: (kind === 'cold' ? 1.2 : 1.6) + Math.random() * 2.4,
        speed: (kind === 'cold' ? 0.35 : 0.7) + Math.random() * 0.9,
        drift: (Math.random() - 0.5) * 0.65,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.28 + Math.random() * 0.5
      });
    }
  } else if (kind === 'clouds' || kind === 'fog') {
    const count = kind === 'fog' ? 7 : 5;
    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * w,
        y: (kind === 'fog' ? 0.25 : 0.1) * h + Math.random() * h * 0.55,
        r: 55 + Math.random() * 55,
        speed: 0.18 + Math.random() * 0.28,
        alpha: kind === 'fog' ? 0.22 : 0.16
      });
    }
  } else if (kind === 'clear-night') {
    for (let i = 0; i < 42; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h * 0.78,
        r: 0.8 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
        speed: 0.02 + Math.random() * 0.03
      });
    }
  } else {
    for (let i = 0; i < 24; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 1.4 + Math.random() * 2.2,
        speed: 0.28 + Math.random() * 0.42,
        alpha: 0.25 + Math.random() * 0.4
      });
    }
  }

  let flashAlpha = 0;
  let boltAlpha = 0;
  let activeBolt = null;
  let tick = 0;

  const drawPolyline = (pts) => {
    if (!pts || pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  };

  const render = () => {
    tick += 1;
    ctx.clearRect(0, 0, w, h);

    if (kind === 'clear-day') {
      const cx = w * 0.78;
      const cy = h * 0.18;
      const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 185);
      grad.addColorStop(0, 'rgba(253, 224, 71, 0.34)');
      grad.addColorStop(0.4, 'rgba(251, 191, 36, 0.14)');
      grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 185, 0, Math.PI * 2);
      ctx.fill();

      // Rotating warm sun rays
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tick * 0.003);
      for (let i = 0; i < 10; i++) {
        ctx.rotate((Math.PI * 2) / 10);
        const rayG = ctx.createLinearGradient(0, 18, 0, 130);
        rayG.addColorStop(0, 'rgba(253, 224, 71, 0.14)');
        rayG.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = rayG;
        ctx.beginPath();
        ctx.moveTo(-4, 18);
        ctx.lineTo(4, 18);
        ctx.lineTo(18, 130);
        ctx.lineTo(-18, 130);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      for (const p of particles) {
        p.y -= p.speed;
        if (p.y < -5) { p.y = h + 5; p.x = Math.random() * w; }
        ctx.fillStyle = `rgba(254, 240, 138, ${p.alpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'clear-night') {
      for (const s of particles) {
        s.phase += s.speed;
        const a = 0.2 + 0.6 * (0.5 + 0.5 * Math.sin(s.phase));
        ctx.fillStyle = `rgba(186, 230, 253, ${a})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'clouds' || kind === 'fog') {
      for (const c of particles) {
        c.x += c.speed;
        if (c.x - c.r > w) c.x = -c.r;
        const g = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, c.r);
        g.addColorStop(0, `rgba(148, 224, 255, ${c.alpha})`);
        g.addColorStop(1, 'rgba(148, 224, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'snow' || kind === 'cold') {
      // Subtle icy vignette when cold
      if (kind === 'cold') {
        const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.25, w * 0.5, h * 0.5, h * 0.72);
        vig.addColorStop(0, 'rgba(125, 211, 252, 0)');
        vig.addColorStop(1, 'rgba(186, 230, 253, 0.14)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
      }
      for (const f of particles) {
        f.y += f.speed;
        f.phase += 0.03;
        f.x += f.drift + Math.sin(f.phase + f.y * 0.018) * 0.35;
        if (f.y > h + 6) { f.y = -6; f.x = Math.random() * w; }
        const twinkle = kind === 'cold' ? (0.55 + 0.45 * Math.sin(f.phase * 1.6)) : 1;
        ctx.fillStyle = `rgba(224, 242, 254, ${f.alpha * twinkle})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Rain & Thunderstorm with real jagged lightning bolts + splash ripples
      if (kind === 'storm') {
        if (flashAlpha <= 0.01 && Math.random() < 0.016) {
          flashAlpha = 0.34;
          boltAlpha = 1;
          activeBolt = buildLightningBolt(w * (0.18 + Math.random() * 0.64), h);
        }
        if (flashAlpha > 0.01) {
          ctx.fillStyle = `rgba(224, 242, 254, ${flashAlpha})`;
          ctx.fillRect(0, 0, w, h);
          flashAlpha *= 0.85;
        }
        if (activeBolt && boltAlpha > 0.04) {
          ctx.save();
          ctx.shadowColor = 'rgba(125, 211, 252, 0.95)';
          ctx.shadowBlur = 16;
          ctx.strokeStyle = `rgba(240, 249, 255, ${boltAlpha})`;
          ctx.lineWidth = 2.6;
          drawPolyline(activeBolt.pts);
          ctx.lineWidth = 1.3;
          for (const b of activeBolt.branches) drawPolyline(b);
          ctx.restore();
          boltAlpha *= 0.82;
        }
      }
      for (const d of particles) {
        d.y += d.speed;
        d.x -= d.speed * 0.18;
        if (d.y > h - 6) {
          if (splashes.length < 18 && Math.random() < 0.35) {
            splashes.push({ x: d.x, y: h - 4 - Math.random() * 14, r: 1, alpha: 0.45 });
          }
          d.y = -18;
          d.x = Math.random() * (w + 60);
        }
        ctx.lineWidth = d.width;
        ctx.strokeStyle = `rgba(103, 232, 249, ${d.alpha})`;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.len * 0.18, d.y + d.len);
        ctx.stroke();
      }
      for (let i = splashes.length - 1; i >= 0; i--) {
        const sp = splashes[i];
        sp.r += 0.7;
        sp.alpha -= 0.04;
        if (sp.alpha <= 0) { splashes.splice(i, 1); continue; }
        ctx.strokeStyle = `rgba(165, 243, 252, ${sp.alpha})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, sp.r * 2.1, sp.r * 0.65, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    weatherFxRaf = requestAnimationFrame(render);
  };

  weatherFxRaf = requestAnimationFrame(render);
}
