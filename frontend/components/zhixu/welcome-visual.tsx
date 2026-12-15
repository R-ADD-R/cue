"use client";

import { useEffect, useRef, useState } from "react";
import { RiPauseLine, RiPlayLine } from "@remixicon/react";

const TURN = Math.PI * 2;
const STEPS = 168;
const FILAMENTS = 19;

function makeFilaments() {
  return Array.from({ length: FILAMENTS }, (_, lane) => {
    const tilt = lane / (FILAMENTS - 1) * 2 - 1;
    return Array.from({ length: STEPS + 1 }, (_, step) => {
      const angle = step / STEPS * TURN;
      const offset = tilt * (0.08 + 0.04 * Math.cos(angle * 3));
      const radius = 0.7 + 0.32 * Math.cos(3 * angle) + offset * Math.cos(6 * angle);
      return {
        x: radius * Math.cos(2 * angle),
        y: radius * Math.sin(2 * angle),
        z: 0.32 * Math.sin(3 * angle) + offset * Math.sin(6 * angle),
      };
    });
  });
}

const filaments = makeFilaments();
const stars = Array.from({ length: 88 }, (_, i) => ({
  x: (((i * 173 + i * i * 3) % 997) + 0.5) / 997,
  y: (((i * 433 + i * i * 7) % 991) + 0.5) / 991,
  phase: i * 1.97,
}));

function paint(canvas: HTMLCanvasElement, box: HTMLElement) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let width = 0, height = 0, time = 0, previous = 0, frame = 0;
  let inView = true, paused = false;
  let hoverX = 0, hoverY = 0, orbitX = 0, orbitY = 0;

  function draw(ctx: CanvasRenderingContext2D) {
    if (!width || !height) return;
    const compact = width < 650;
    const centerX = width * (compact ? 0.61 : 0.72);
    const centerY = height * (compact ? 0.36 : 0.47);
    const scale = Math.min(width * (compact ? 0.35 : 0.27), height * (compact ? 0.38 : 0.44));
    for (const star of stars) {
      const alpha = 0.11 + (1 + Math.sin(star.phase + time * 0.9)) * 0.12;
      ctx.fillStyle = "rgba(180,209,255," + alpha + ")";
      const size = star.phase % 5 < 1 ? 1.6 : 0.8;
      ctx.fillRect(star.x * width, star.y * height, size, size);
    }
    const pitch = 0.88 + Math.sin(time * 0.24) * 0.22 + orbitY * 0.31;
    const yaw = -0.49 + Math.sin(time * 0.18) * 0.32 + orbitX * 0.44;
    const roll = -0.36 + time * 0.065;
    const cx = Math.cos(pitch), sx = Math.sin(pitch);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    function project({ x, y, z }: (typeof filaments)[number][number]) {
      const fy = y * cx - z * sx;
      const fz = y * sx + z * cx;
      const px = x * cy + fz * sy;
      const pz = -x * sy + fz * cy;
      const zoom = 3.8 / (3.8 - pz) * scale;
      return [centerX + (px * cr - fy * sr) * zoom, centerY + (px * sr + fy * cr) * zoom];
    }
    const colors = ctx.createLinearGradient(centerX - scale, centerY + scale / 2, centerX + scale, centerY - scale / 2);
    colors.addColorStop(0, "#3f63fa");
    colors.addColorStop(0.38, "#69afff");
    colors.addColorStop(0.72, "#9eeeff");
    colors.addColorStop(1, "#b4a2ff");
    ctx.strokeStyle = colors;
    ctx.lineJoin = "round";
    for (const [index, filament] of filaments.entries()) {
      ctx.beginPath();
      for (const [step, point] of filament.entries()) {
        const [x, y] = project(point);
        if (step === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.globalAlpha = index % 6 === 0 ? 0.75 : 0.28 + 0.1 * Math.sin(index + time);
      ctx.lineWidth = index % 6 === 0 ? 1.4 : 0.6;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 78; i++) {
      const step = Math.floor((i * 31 + time * (i % 2 ? 12 : 16)) % STEPS);
      const [x, y] = project(filaments[(i * 7) % FILAMENTS][step]);
      const highlight = i % 11 === 0;
      if (highlight) {
        const light = ctx.createRadialGradient(x, y, 0, x, y, 11);
        light.addColorStop(0, "#8ae9ffbe");
        light.addColorStop(1, "#88caff00");
        ctx.fillStyle = light;
        ctx.fillRect(x - 11, y - 11, 22, 22);
      }
      ctx.fillStyle = highlight ? "#effeff" : "rgba(162,211,255,0.63)";
      ctx.beginPath();
      ctx.arc(x, y, highlight ? 1.65 : 0.8, 0, TURN);
      ctx.fill();
    }
  }

  function render() {
    if (!context) return;
    context.clearRect(0, 0, width, height);
    draw(context);
  }

  function resize() {
    if (!context) return;
    const dimensions = box.getBoundingClientRect();
    width = dimensions.width;
    height = dimensions.height;
    const density = Math.min(window.devicePixelRatio || 1, 1.75);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    context.setTransform(density, 0, 0, density, 0, 0);
    render();
  }

  function tick(now: number) {
    if (!previous || now - previous > 16) {
      time += previous ? Math.min((now - previous) / 1000, 0.04) : 0;
      previous = now;
      orbitX += (hoverX - orbitX) * 0.045;
      orbitY += (hoverY - orbitY) * 0.045;
      render();
    }
    frame = requestAnimationFrame(tick);
  }

  function updatePlayback() {
    if (frame) cancelAnimationFrame(frame);
    previous = 0;
    frame = !paused && !reducedMotion.matches && inView && !document.hidden ? requestAnimationFrame(tick) : 0;
  }

  function move(event: PointerEvent) {
    if (event.pointerType === "touch" || paused || reducedMotion.matches) return;
    const bounds = box.getBoundingClientRect();
    hoverX = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    hoverY = (event.clientY - bounds.top) / bounds.height * 2 - 1;
  }
  function resetPointer() { hoverX = 0; hoverY = 0; }

  const sizing = new ResizeObserver(resize);
  sizing.observe(box);
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  });
  visibility.observe(box);
  reducedMotion.addEventListener("change", updatePlayback);
  document.addEventListener("visibilitychange", updatePlayback);
  box.addEventListener("pointermove", move);
  box.addEventListener("pointerleave", resetPointer);
  resize();
  updatePlayback();
  return {
    setPaused(next: boolean) {
      paused = next;
      updatePlayback();
    },
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      sizing.disconnect();
      visibility.disconnect();
      reducedMotion.removeEventListener("change", updatePlayback);
      document.removeEventListener("visibilitychange", updatePlayback);
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerleave", resetPointer);
    },
  };
}

export function WelcomeVisual() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playback = useRef<ReturnType<typeof paint>>(undefined);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const element = canvas.current;
    const box = element?.closest<HTMLElement>(".zx-welcome-art");
    if (!element || !box) return;
    playback.current = paint(element, box);
    return () => playback.current?.destroy();
  }, []);

  const Icon = paused ? RiPlayLine : RiPauseLine;
  const action = paused ? "播放欢迎页动效" : "暂停欢迎页动效";
  return <>
    <canvas ref={canvas} className="zx-welcome-canvas" aria-hidden="true" />
    <button type="button" className="zx-welcome-playback" aria-label={action} title={action} onClick={() => {
      playback.current?.setPaused(!paused);
      setPaused(!paused);
    }}>
      <Icon size={16} aria-hidden />
    </button>
  </>;
}
