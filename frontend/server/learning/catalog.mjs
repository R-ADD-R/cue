const gradient = {
  id: "gradient-descent",
  title: "学习率与梯度下降",
  source: {
    title: "第三章 深度神经网络",
    page: 16,
    section: "BP 人工神经网络：更新权值和偏置",
    takeaway: "用学习率乘以当前位置的梯度，沿反方向更新参数。",
  },
  questions: {
    initial: { id: "gd-first", title: "预测第一步", x0: 2, rate: 0.1 },
    review: { id: "gd-review", title: "补练：算出梯度再更新", x0: 3, rate: 0.1 },
    variant: { id: "gd-variant", title: "变式：越过最低点", x0: 2, rate: 0.6 },
  },
  states: {
    initial: "待练习",
    review: "需巩固",
    variant: "待完成变式",
    passed: "已通过本节练习",
  },
  grade(question, { derivative, nextX }) {
    const expectedDerivative = 2 * question.x0;
    const expectedX = question.x0 - question.rate * expectedDerivative;
    if (!close(derivative, expectedDerivative)) {
      return {
        correct: false,
        step: "计算梯度",
        hint: close(derivative, question.x0)
          ? "求 x² 的导数时记得把指数 2 乘下来。先写出 f′(x)，再代入起始点。"
          : "先写出 f′(x)=2x，再把题目的起始点代进去。",
      };
    }
    if (!close(nextX, expectedX)) {
      return {
        correct: false,
        step: "更新位置",
        hint: "梯度已经正确。用起始位置减去「学习率 × 梯度」，并保留结果的符号。",
      };
    }
    return { correct: true, step: null, hint: "梯度和更新位置都计算正确。" };
  },
};

function close(a, b) {
  return Math.abs(a - b) < 1e-8;
}

const lessons = new Map([[gradient.id, gradient]]);

export function getLesson(id) {
  return lessons.get(id);
}

export function nextStage(stage, correct) {
  if (!correct) return "review";
  return stage === "variant" ? "passed" : "variant";
}
