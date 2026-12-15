"use client";

import { forceCollide, forceLink, forceManyBody, forceSimulation, type SimulationNodeDatum } from "d3-force";
import { select } from "d3-selection";
import { zoom, zoomIdentity } from "d3-zoom";
import { useEffect, useRef } from "react";
import { Button } from "@/components/base/buttons/button";
import type { Material, MaterialRelation } from "@/components/zhixu/backend-api";

type Node = SimulationNodeDatum & { id: string; label: string };
type Edge = { source: Node; target: Node };

export function MaterialGraph({ files, links, selected, onSelect }: {
  files: Material[];
  links: MaterialRelation[];
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const selection = useRef({ selected, onSelect });
  const positions = useRef(new Map<string, Node>());
  const camera = useRef<typeof zoomIdentity | null>(null);
  const controls = useRef<{ scale: (factor: number) => void; fit: () => void; draw: () => void }>(null);

  useEffect(() => {
    selection.current = { selected, onSelect };
    controls.current?.draw();
  }, [selected, onSelect]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !files.length) return;
    const nodes: Node[] = files.map(({ id, name }) => ({
      ...positions.current.get(id), id, label: name.replace(/\.[^.]+$/, ""),
    }));
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const edges = links.flatMap(({ source, target }) => {
      const from = byId.get(source);
      const to = byId.get(target);
      return from && to ? [{ source: from, target: to }] : [];
    });
    const simulation = forceSimulation(nodes)
      .force("links", forceLink<Node, Edge>(edges).distance(115).strength(0.28))
      .force("repel", forceManyBody().strength(-165))
      .force("avoid", forceCollide(28))
      .stop();
    simulation.tick(nodes.length > 300 ? 60 : 115);
    positions.current = byId;
    // The simulation needs no anchor. Newly imported files can extend in any direction.
    let width = 0;
    let height = 0;
    let ratio = 1;
    let transform = camera.current ?? zoomIdentity;
    const surface = select(canvas);
    const behavior = zoom<HTMLCanvasElement, unknown>()
      .extent(() => [[0, 0], [width, height]])
      .scaleExtent([0.00001, 8])
      .clickDistance(5)
      .on("zoom.materials", (event) => {
        transform = event.transform;
        camera.current = transform;
        canvas.dataset.zoom = transform.k.toFixed(5);
        draw();
      });

    function draw() {
      if (!ctx || !canvas) return;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const style = getComputedStyle(canvas);
      const ink = style.color;
      const accent = style.getPropertyValue("--cue-graph-accent").trim() || "#4b65d4";
      const active = selection.current.selected;
      const highlighted = new Set(active ? [active] : []);
      for (const { source, target } of edges) {
        const focused = source.id === active || target.id === active;
        if (focused) { highlighted.add(source.id); highlighted.add(target.id); }
        ctx.beginPath();
        ctx.moveTo(transform.applyX(source.x!), transform.applyY(source.y!));
        ctx.lineTo(transform.applyX(target.x!), transform.applyY(target.y!));
        ctx.strokeStyle = accent;
        ctx.globalAlpha = focused ? .82 : .22;
        ctx.lineWidth = focused ? 1.7 : 1;
        ctx.stroke();
      }
      ctx.font = "500 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      const occupied = new Set<string>();
      const ordered = [...nodes].sort((a, b) => Number(highlighted.has(b.id)) - Number(highlighted.has(a.id)));
      for (const node of ordered) {
        const x = transform.applyX(node.x!);
        const y = transform.applyY(node.y!);
        if (x < -12 || y < -12 || x > width + 12 || y > height + 12) continue;
        const isSelected = node.id === active;
        ctx.fillStyle = accent;
        ctx.globalAlpha = isSelected ? 1 : .65;
        ctx.beginPath();
        ctx.arc(x, y, isSelected ? 7 : Math.max(3, Math.min(5, transform.k * 5)), 0, 2 * Math.PI);
        ctx.fill();
        if (isSelected) {
          ctx.strokeStyle = accent;
          ctx.globalAlpha = .32;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, y, 11, 0, 2 * Math.PI);
          ctx.stroke();
        }
        if (transform.k < .22 && !highlighted.has(node.id)) continue;
        const maxLabelWidth = Math.min(152, width / 3);
        const label = node.label.length > 22 ? node.label.slice(0, 21) + "…" : node.label;
        const labelWidth = Math.min(ctx.measureText(label).width, maxLabelWidth);
        const labelX = Math.max(labelWidth / 2 + 4, Math.min(width - labelWidth / 2 - 4, x));
        const row = Math.floor((y + 16) / 17);
        const cells = [];
        for (let col = Math.floor((labelX - labelWidth / 2 - 5) / 12); col <= Math.floor((labelX + labelWidth / 2 + 5) / 12); col++) cells.push(row + ":" + col);
        if (!isSelected && cells.some((cell) => occupied.has(cell))) continue;
        cells.forEach((cell) => occupied.add(cell));
        ctx.globalAlpha = 1;
        ctx.fillStyle = ink;
        ctx.fillText(label, labelX, y + 19, maxLabelWidth);
      }
      ctx.globalAlpha = 1;
    }

    function fit() {
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
      for (const { x, y } of nodes) {
        left = Math.min(left, x!); right = Math.max(right, x!);
        top = Math.min(top, y!); bottom = Math.max(bottom, y!);
      }
      const scale = Math.min(1.2, Math.max(0.00001, Math.min(
        width * .78 / Math.max(80, right - left), height * .72 / Math.max(80, bottom - top),
      )));
      surface.call(behavior.transform, zoomIdentity.translate(
        width / 2 - (left + right) / 2 * scale, height / 2 - (top + bottom) / 2 * scale,
      ).scale(scale));
    }

    function resize() {
      if (!canvas) return;
      ({ width, height } = canvas.getBoundingClientRect());
      ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      if (camera.current) surface.call(behavior.transform, camera.current);
      else if (width && height) fit();
    }
    function pick(event: MouseEvent) {
      const bounds = canvas!.getBoundingClientRect();
      const [x, y] = transform.invert([event.clientX - bounds.left, event.clientY - bounds.top]);
      const node = simulation.find(x, y, 14 / transform.k);
      if (node) selection.current.onSelect(node.id);
    }
    surface.call(behavior).on("dblclick.zoom", null);
    canvas.addEventListener("click", pick);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    controls.current = { scale: (factor) => { surface.call(behavior.scaleBy, factor); }, fit, draw };
    resize();
    return () => {
      observer.disconnect();
      theme.disconnect();
      surface.on(".zoom", null);
      canvas.removeEventListener("click", pick);
      controls.current = null;
    };
  }, [files, links]);

  return <>
    <div className="zx-connected-row">
      <p className="zx-connected-muted">{files.length} 份资料 · {links.length} 条关联</p>
      <div className="zx-connected-actions">
        <Button size="xs" variant="secondary" aria-label="缩小资料关系图" onClick={() => controls.current?.scale(1 / 1.35)}>−</Button>
        <Button size="xs" variant="secondary" aria-label="放大资料关系图" onClick={() => controls.current?.scale(1.35)}>+</Button>
        <Button size="xs" variant="secondary" onClick={() => controls.current?.fit()}>查看全图</Button>
      </div>
    </div>
    <canvas ref={canvasRef} className="zx-material-graph" aria-label="课程资料关系图" />
    <p className="zx-connected-muted">拖动平移，滚轮或双指缩放，点击节点查看资料和连线依据。</p>
  </>;
}
