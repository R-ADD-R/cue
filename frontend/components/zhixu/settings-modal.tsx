"use client";

import { useEffect, useState } from "react";
import { RiSettings3Line } from "@remixicon/react";

import { Button } from "@/components/base/buttons/button";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Select, SelectItem } from "@/components/base/select/select";
import { Slider } from "@/components/base/slider/slider";
import { Switch } from "@/components/base/switch/switch";
import { applyTheme } from "@/components/application/theme/theme-toggle";
import { buildUserMd, type UserProfile } from "@/components/zhixu/profile";

export interface TeachStyle {
  style: string;
  level: string;
}

interface SettingsModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  teach: TeachStyle;
  onTeachChange: (next: TeachStyle) => void;
  profile: UserProfile;
  onProfileChange: (next: UserProfile) => void;
  onRestartOnboarding: () => void;
  initialSection?: Section;
}

type Section = "general" | "teach" | "study" | "profile";

const PROFILE_FIELDS: { key: keyof UserProfile; label: string; placeholder: string }[] = [
  { key: "name", label: "称呼", placeholder: "例如 林同学" },
  { key: "education", label: "学历", placeholder: "例如 本科" },
  { key: "grade", label: "年级", placeholder: "例如 大二" },
  { key: "major", label: "专业 / 选科", placeholder: "例如 计算机" },
  { key: "preference", label: "讲解偏好", placeholder: "生活类比 / 严谨推导 / 先问我" },
  { key: "foundation", label: "知识功底", placeholder: "薄弱 / 一般 / 扎实" },
];

function Row({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-3.5">
      <div className="min-w-0">
        <p className="text-[13.5px] text-[var(--zx-ink)]">{label}</p>
        {description && <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--zx-ink-3)]">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-1 border-t border-[var(--zx-line)] first:mt-0 first:border-t-0">
      <p className="pt-4 text-[11px] font-medium tracking-wide text-[var(--zx-ink-3)]">{title}</p>
      <div className="divide-y divide-[var(--zx-line)]">{children}</div>
    </section>
  );
}

/** 设置窗口：通用 / 讲解 / 学习三组。原型阶段除主题和动效外只存在本地 state。 */
export function SettingsModal({
  isOpen,
  onOpenChange,
  teach,
  onTeachChange,
  profile,
  onProfileChange,
  onRestartOnboarding,
  initialSection = "general",
}: SettingsModalProps) {
  const [section, setSection] = useState<Section>(initialSection);

  useEffect(() => {
    if (isOpen) setSection(initialSection);
  }, [isOpen, initialSection]);

  const [dark, setDark] = useState(
    typeof document !== "undefined" && document.documentElement.classList.contains("dark"),
  );
  const [reduceMotion, setReduceMotion] = useState(false);
  const [density, setDensity] = useState("comfortable");
  const [dailyGoal, setDailyGoal] = useState(45);
  const [autoReview, setAutoReview] = useState(true);
  const [redoWrong, setRedoWrong] = useState(true);
  const [askFirst, setAskFirst] = useState(true);

  function toggleDark(next: boolean) {
    setDark(next);
    applyTheme(next ? "dark" : "light");
  }

  function toggleMotion(next: boolean) {
    setReduceMotion(next);
    document.documentElement.classList.toggle("zx-reduce-motion", next);
  }

  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} size="lg">
      <ModalHeader
        title="设置"
        icon={RiSettings3Line}
        description="这里的选择会影响讲解方式、出题难度和界面观感。"
      />

      <ModalBody className="px-4">
        <SegmentedControl
          aria-label="设置分组"
          selectedKeys={new Set([section])}
          onSelectionChange={(keys) => {
            const next = [...keys][0];
            if (next) setSection(next as Section);
          }}
          className="mb-2"
        >
          <SegmentedControlItem id="general">通用</SegmentedControlItem>
          <SegmentedControlItem id="teach">讲解</SegmentedControlItem>
          <SegmentedControlItem id="study">学习</SegmentedControlItem>
          <SegmentedControlItem id="profile">档案</SegmentedControlItem>
        </SegmentedControl>

        {section === "general" && (
          <Group title="外观与动效">
            <Row label="深色模式" description="按界面切换，不读取系统设置。">
              <Switch aria-label="深色模式" isSelected={dark} onChange={toggleDark} />
            </Row>
            <Row label="减少动效" description="关闭流式光标、滑块过渡和页面转场。">
              <Switch aria-label="减少动效" isSelected={reduceMotion} onChange={toggleMotion} />
            </Row>
            <Row label="界面密度" description="紧凑模式会缩小行距和卡片内边距。">
              <SegmentedControl
                aria-label="界面密度"
                selectedKeys={new Set([density])}
                onSelectionChange={(keys) => {
                  const next = [...keys][0];
                  if (next) setDensity(String(next));
                }}
                variant="solid"
              >
                <SegmentedControlItem id="comfortable">舒适</SegmentedControlItem>
                <SegmentedControlItem id="compact">紧凑</SegmentedControlItem>
              </SegmentedControl>
            </Row>
          </Group>
        )}

        {section === "teach" && (
          <Group title="讲解偏好">
            <Row label="讲解风格" description="会改变提问方式和推导的详细程度。">
              <SegmentedControl
                aria-label="讲解风格"
                selectedKeys={new Set([teach.style])}
                onSelectionChange={(keys) => {
                  const next = [...keys][0];
                  if (next) onTeachChange({ ...teach, style: String(next) });
                }}
              >
                <SegmentedControlItem id="socratic">苏格拉底</SegmentedControlItem>
                <SegmentedControlItem id="intuitive">直观类比</SegmentedControlItem>
                <SegmentedControlItem id="rigorous">严谨推导</SegmentedControlItem>
              </SegmentedControl>
            </Row>
            <Row label="出题难度" description="“自适应”会按最近 10 题的正确率浮动。">
              <Select
                aria-label="出题难度"
                selectedKey={teach.level}
                onSelectionChange={(key) => key != null && onTeachChange({ ...teach, level: String(key) })}
                className="w-36"
              >
                <SelectItem id="adaptive">自适应</SelectItem>
                <SelectItem id="basic">基础</SelectItem>
                <SelectItem id="medium">中等</SelectItem>
                <SelectItem id="hard">拔高</SelectItem>
              </Select>
            </Row>
            <Row label="先问再答" description="讲解前先抛一个引导问题，等学生回应再继续。">
              <Switch aria-label="先问再答" isSelected={askFirst} onChange={setAskFirst} />
            </Row>
          </Group>
        )}

        {section === "study" && (
          <Group title="学习节奏">
            <Row label="每日目标" description={`每天 ${dailyGoal} 分钟，约 ${Math.max(1, Math.round(dailyGoal / 15))} 个知识点。`}>
              <div className="w-40 pt-1.5">
                <Slider
                  aria-label="每日目标分钟数"
                  value={dailyGoal}
                  onChange={(v) => setDailyGoal(v as number)}
                  minValue={15}
                  maxValue={120}
                  step={15}
                  showTooltip={false}
                />
              </div>
            </Row>
            <Row label="自动安排复习" description="按遗忘曲线把到期知识点插进当日计划。">
              <Switch aria-label="自动安排复习" isSelected={autoReview} onChange={setAutoReview} />
            </Row>
            <Row label="错题自动重练" description="答错 24 小时后重新出同类型题。">
              <Switch aria-label="错题自动重练" isSelected={redoWrong} onChange={setRedoWrong} />
            </Row>
          </Group>
        )}

        {section === "profile" && (
          <div>
            <Group title="USER.md · 学习档案">
              {PROFILE_FIELDS.map((f) => (
                <Row key={f.key} label={f.label}>
                  <input
                    value={profile[f.key]}
                    placeholder={f.placeholder}
                    onChange={(e) => onProfileChange({ ...profile, [f.key]: e.target.value })}
                    className="w-48 rounded-lg border border-[var(--zx-line-strong)] bg-[var(--zx-panel)] px-2.5 py-1.5 text-[12.5px] text-[var(--zx-ink)] outline-none placeholder:text-[var(--zx-ink-3)] focus:border-[var(--zx-accent)]"
                  />
                </Row>
              ))}
            </Group>

            <div className="mt-4 rounded-xl border border-[var(--zx-line)] bg-[var(--zx-panel-2)] p-3">
              <p className="text-[11px] font-medium tracking-wide text-[var(--zx-ink-3)]">USER.md 预览</p>
              <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--zx-ink-2)]">
                {buildUserMd(profile)}
              </pre>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-[11.5px] leading-relaxed text-[var(--zx-ink-3)]">
                档案会在每次回答前作为上下文注入；也可以重新回答一遍建档问题。
              </p>
              <Button variant="secondary" size="small" onClick={onRestartOnboarding}>
                重新建档
              </Button>
            </div>
          </div>
        )}
      </ModalBody>

      <ModalFooter className="px-4">
        <Button variant="ghost" size="small" onClick={() => onOpenChange(false)}>
          取消
        </Button>
        <Button variant="primary" size="small" onClick={() => onOpenChange(false)}>
          保存
        </Button>
      </ModalFooter>
    </Modal>
  );
}
