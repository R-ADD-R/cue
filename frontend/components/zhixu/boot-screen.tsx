"use client";

import { useEffect, useState } from "react";

import { Spinner } from "@/components/base/spinner/spinner";
import { cx } from "@/utils/cx";

/**
 * 启动遮罩：首次进入时盖一层高斯模糊，品牌标记淡入，等数据就绪后整体淡出。
 *
 * ## 性能约束（这里最容易翻车，所以写清楚）
 *
 * `backdrop-filter: blur()` 是很贵的合成器操作 —— 它要每帧重新采样并模糊
 * 背后那一整块内容。如果给整个应用树挂 filter，或者模糊半径给得很大，
 * 低端机上会直接掉帧。所以：
 *
 * 1. 模糊只作用在**遮罩这一层**，用 `backdrop-filter` 采样背后的内容，
 *    不给内容树本身加 filter（那会让整棵树每帧重新光栅化）；
 * 2. 半径固定 14px，不做动画 —— 模糊半径插值会逐帧重新计算模糊；
 * 3. 退场只动 `opacity`（合成器层，不触发 layout / paint）；
 * 4. 退场结束后**卸载整个节点**，不留一个 `backdrop-filter` 在 DOM 里；
 * 5. 最短显示 380ms：数据往往一瞬间就读完，没有最短时间的话遮罩会一闪而过，
 *    反而像闪屏。
 *
 * ## 为什么用 CSS 动画而不是 JS 驱动
 *
 * 退场是「加一个 class → opacity 从 1 到 0」，交给合成器跑，主线程零参与。
 *
 * ## 挡住误触（重要）
 *
 * 遮罩期间内容其实已经渲染好了，只是被模糊盖住 —— 如果不拦，用户会点到
 * 背后的按钮、滚走页面、甚至触发发送。两层防护：
 *
 * 1. 遮罩自己 `pointer-events: auto` 并吃掉 wheel / touchmove / contextmenu，
 *    点击和滚动都落不到下面；
 * 2. 主内容容器同时挂 `inert`（见 zhixu-app.tsx）—— 这是更根本的一层：
 *    它让背后整棵子树既不可点击、不可聚焦，也对屏幕阅读器隐藏。
 *    只靠遮罩拦截的话，键盘 Tab 仍然能穿过遮罩聚焦到下面的按钮。
 *
 * 退场动画期间仍然拦截，直到节点卸载 —— 淡出一半时突然能点会很怪。
 *
 * ## 无障碍
 *
 * `prefers-reduced-motion` 下直接不显示遮罩 —— 模糊和淡入都属于动效，
 * 系统要求减少动效时应该跳过，而不是把动画缩短。遮罩内容对屏幕阅读器
 * 隐藏（aria-hidden），因为它是纯装饰。
 */

/** 最短显示时长（毫秒）。太短会像闪屏。 */
const MIN_DURATION = 380;
/** 退场动画时长，必须和 CSS 里的 zx-boot-out 一致。 */
const EXIT_DURATION = 520;

export function BootScreen({
  ready,
  onGone,
}: {
  ready: boolean;
  /** 遮罩彻底卸载后触发。父组件用它解除主内容的 inert，保证两者同步。 */
  onGone?: () => void;
}) {
  // phase：mount（显示）→ leaving（淡出中）→ gone（已卸载）
  const [phase, setPhase] = useState<"mount" | "leaving" | "gone">("mount");
  const [visible, setVisible] = useState(false);

  // 挂载后下一帧再加 class，确保浏览器先画出初始状态再启动过渡
  useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  /**
   * 减少动效时遮罩被 CSS 隐藏（display: none），走不到退场计时器，
   * onGone 永远不触发 —— 主内容会永久 inert，整个应用点不动。
   * 所以这里单独判断：只要遮罩不会显示，就立刻通知父组件解除 inert。
   */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!reduced.matches) return;
    setPhase("gone");
    onGone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready || phase !== "mount") return;
    const started = performance.now();
    const remain = Math.max(0, MIN_DURATION - started);
    const timer = window.setTimeout(() => setPhase("leaving"), remain);
    return () => window.clearTimeout(timer);
  }, [ready, phase]);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => {
      setPhase("gone");
      onGone?.();
    }, EXIT_DURATION);
    return () => window.clearTimeout(timer);
    // onGone 是父组件的 setState 包装，不放进依赖避免重复触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // 卸载后什么都不渲染，DOM 里不留 backdrop-filter
  if (phase === "gone") return null;

  return (
    <div
      aria-hidden
      className={cx(
        "zx-boot fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5",
        phase === "leaving" && "zx-boot-leaving",
      )}
      // 拦截误触：模糊期间背后内容已经渲染好，不拦的话用户会点到下面的按钮、
      // 滚走页面。wheel / touchmove / contextmenu 都要吃掉 —— 单纯 pointer-events
      // 只能挡点击，滚动事件仍然会传到下面的滚动容器。
      onWheel={(event) => event.preventDefault()}
      onTouchMove={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        className={cx(
          "flex flex-col items-center gap-3 transition-[opacity,translate,scale] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
          visible ? "translate-y-0 scale-100 opacity-100" : "translate-y-2 scale-[0.96] opacity-0",
        )}
      >
        {/* 品牌标记：和侧边栏的图标块同一套语言 */}
        <span
          className="grid size-14 place-items-center rounded-[18px] bg-[var(--zx-accent-soft)] text-[var(--zx-accent)] shadow-[0_8px_24px_-12px_var(--zx-accent)]"
          aria-hidden
        >
          <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H12v15H5.5A1.5 1.5 0 0 1 4 17.5z" />
            <path d="M12 4h6.5A1.5 1.5 0 0 1 20 5.5v12a1.5 1.5 0 0 1-1.5 1.5H12" />
            <path d="M7.5 8.5h2M7.5 11.5h2" />
          </svg>
        </span>
        <span className="font-serif text-[22px] font-semibold tracking-wide text-[var(--zx-ink)]">CUE</span>
        {/* 官方 Spinner：三层弧线（锐利核心 + 紧凑辉光 + 宽泛泛光）绕轨旋转。
            animate-spin 走合成器，比自绘的呼吸点更省，也和全站其他加载态统一。 */}
        <Spinner size="md" aria-hidden className="mt-1 text-[var(--zx-accent)]" />
      </div>
    </div>
  );
}
