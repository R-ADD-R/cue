"use client";

import { ChartPlot } from "@/components/zhixu/viz/chart-plot";
import { FunctionPlot } from "@/components/zhixu/viz/function-plot";
import { GeometryBoard } from "@/components/zhixu/viz/geometry-board";
import { ImplicitPlot } from "@/components/zhixu/viz/implicit-plot";
import { PolarPlot } from "@/components/zhixu/viz/polar-plot";
import { SolidPlot } from "@/components/zhixu/viz/solid-plot";
import { WavePlot } from "@/components/zhixu/viz/wave-plot";
import type { VizSpec } from "@/components/zhixu/viz/spec";

/** 渲染器注册表：spec.type → 组件。加新图类型时只改这里和 spec.ts。 */
export function VizRenderer({ spec }: { spec: VizSpec }) {
  switch (spec.type) {
    case "wave":
      return <WavePlot spec={spec} />;
    case "chart":
      return <ChartPlot spec={spec} />;
    case "geometry":
      return <GeometryBoard spec={spec} />;
    case "solid3d":
      return <SolidPlot spec={spec} />;
    case "polar":
      return <PolarPlot spec={spec} />;
    case "implicit":
      return <ImplicitPlot spec={spec} />;
    case "function":
    default:
      return <FunctionPlot spec={spec} />;
  }
}
