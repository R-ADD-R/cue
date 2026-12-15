'use strict';

const tutorVisuals = (() => {
  function supports(kind) {
    return ['gradient', 'function', 'sort', 'flow', 'mindmap', 'network'].includes(kind);
  }

  function render(kind, graph, topic, sources = []) {
    if (kind === 'gradient' || kind === 'function') return math(kind);
    if (kind === 'sort') return sort();
    if (supports(kind)) return structure(kind, graph, topic, sources);
    return null;
  }

  function canvas(title) {
    const wrap = el('section', undefined, 'canvas-wrap');
    const board = el('canvas');
    board.width = 720;
    board.height = 260;
    board.setAttribute('role', 'img');
    board.setAttribute('aria-label', title);
    const readout = el('p');
    readout.setAttribute('aria-live', 'polite');
    wrap.append(el('h3', title), board, readout);
    return { wrap, board, readout, ctx: board.getContext('2d') };
  }

  function rule(label, min, max, step, value, changed) {
    const field = el('label', label + ' ');
    const input = el('input');
    Object.assign(input, { type: 'range', min, max, step, value });
    field.append(input);
    input.addEventListener('input', changed);
    return { field, input };
  }

  function axes(ctx, board, domain, range, f) {
    ctx.clearRect(0, 0, board.width, board.height);
    const x = (v) => 36 + (v + domain) / (2 * domain) * (board.width - 70);
    const y = (v) => board.height - 30 - (v - range[0]) / (range[1] - range[0]) * (board.height - 55);
    ctx.strokeStyle = '#d6e3db';
    ctx.fillStyle = '#395a52';
    ctx.font = '13px sans-serif';
    for (let index = 0; index <= 8; index++) {
      const v = (index - 4) * domain / 4;
      ctx.beginPath();
      ctx.moveTo(x(v), 25);
      ctx.lineTo(x(v), board.height - 30);
      ctx.stroke();
      ctx.fillText(String(Math.round(v * 10) / 10), x(v) - 10, board.height - 6);
    }
    if (range[0] <= 0) {
      ctx.beginPath();
      ctx.moveTo(36, y(0));
      ctx.lineTo(board.width - 34, y(0));
      ctx.stroke();
    }
    ctx.strokeStyle = '#18816a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let index = 0; index <= 120; index++) {
      const v = (index / 60 - 1) * domain;
      const py = y(f(v));
      if (index === 0) ctx.moveTo(x(v), py);
      else ctx.lineTo(x(v), py);
    }
    ctx.stroke();
    ctx.lineWidth = 1;
    return { x, y };
  }

  function math(kind) {
    const gd = kind === 'gradient';
    const title = gd ? '梯度下降 · 观察学习率' : '函数变化 · 拖动参数';
    const { wrap, board, readout, ctx } = canvas(title);
    const types = el('select');
    types.setAttribute('aria-label', '函数类型');
    for (const [value, name] of [['quadratic', 'y = a·x²'], ['sine', 'y = a·sin(x)'], ['linear', 'y = a·x']]) {
      const option = el('option', name);
      option.value = value;
      types.append(option);
    }
    let step = 0;
    const control = rule(gd ? '学习率 η' : '系数 a', gd ? 0.02 : -3, gd ? 1.2 : 3, gd ? 0.02 : 0.1, gd ? 0.2 : 1, draw);
    const initial = rule(gd ? '起点 x₀' : '观测 x', -3, 3, 0.1, 2, draw);
    types.addEventListener('change', draw);
    function draw() {
      const value = Number(control.input.value);
      const x0 = Number(initial.input.value);
      if (gd) {
        const positions = [x0];
        for (let i = 1; i <= step; i++) positions.push(positions.at(-1) * (1 - 2 * value));
        const domain = Math.max(4, ...positions.map((x) => Math.abs(x) * 1.1));
        const coords = axes(ctx, board, domain, [0, domain ** 2], (x) => x * x);
        ctx.strokeStyle = '#9a6d18';
        ctx.beginPath();
        positions.forEach((x, i) => {
          if (i) ctx.lineTo(coords.x(x), coords.y(x * x));
          else ctx.moveTo(coords.x(x), coords.y(x * x));
        });
        ctx.stroke();
        positions.forEach((x, i) => mark(ctx, coords.x(x), coords.y(x * x), i === positions.length - 1 ? 6 : 3));
        readout.textContent = 'η = ' + value + '，第 ' + step + ' 步 x = ' + positions.at(-1).toFixed(3)
          + '，f(x) = ' + (positions.at(-1) ** 2).toFixed(3) + '。拖过 η = 1，观察是否发散。';
      } else {
        const fn = (x) => value * (types.value === 'sine' ? Math.sin(x) : types.value === 'linear' ? x : x ** 2);
        const extent = types.value === 'quadratic' ? 48 : 13;
        const coords = axes(ctx, board, 4, [-extent, extent], fn);
        mark(ctx, coords.x(x0), coords.y(fn(x0)), 5);
        readout.textContent = 'a = ' + value + '，x = ' + x0 + '，y = ' + fn(x0).toFixed(3) + '。';
      }
    }
    const controls = el('div', undefined, 'actions');
    if (!gd) controls.append(types);
    controls.append(control.field, initial.field);
    if (gd) timeline(controls, () => step < 12, () => { step++; draw(); }, () => { step = 0; draw(); });
    wrap.append(controls);
    draw();
    return wrap;
  }

  function mark(ctx, x, y, radius) {
    ctx.beginPath();
    ctx.fillStyle = '#ad7027';
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fill();
  }

  function timeline(container, hasNext, forward, reset) {
    let id;
    const play = button('播放', () => {
      if (id) {
        stop();
        return;
      }
      play.textContent = '暂停';
      id = setInterval(() => {
        if (!container.isConnected || !hasNext()) stop();
        else forward();
      }, 570);
    }, 'secondary');
    function stop() {
      clearInterval(id);
      id = undefined;
      play.textContent = '播放';
    }
    container.append(button('下一步', () => { if (hasNext()) forward(); }, 'secondary'), play,
      button('重置', () => { stop(); reset(); }, 'secondary'));
  }

  function sort() {
    const { wrap, board, readout, ctx } = canvas('冒泡排序 · 比较与交换');
    const form = el('form', undefined, 'actions');
    const input = el('input');
    input.value = '8, 3, 6, 4, 1, 7';
    input.setAttribute('aria-label', '2 至 12 个非负数，用逗号分隔');
    const apply = el('button', '应用输入', 'secondary');
    form.append(input, apply);
    const controls = el('div', undefined, 'actions');
    let states = [];
    let step = 0;
    function reset() {
      const values = input.value.split(/[，,]+/).map((item) => Number(item.trim()));
      if (values.length < 2 || values.length > 12 || values.some((n) => !Number.isFinite(n) || n < 0 || n > 1000)) {
        throw new Error('请用逗号输入 2 至 12 个 0 至 1000 的数字。');
      }
      states = [{ values: [...values], changed: false, pair: [] }];
      for (let last = values.length - 1; last > 0; last--) {
        for (let j = 0; j < last; j++) {
          const changed = values[j] > values[j + 1];
          if (changed) [values[j], values[j + 1]] = [values[j + 1], values[j]];
          states.push({ values: [...values], changed, pair: [j, j + 1] });
        }
      }
      step = 0;
      draw();
    }
    function draw() {
      const state = states[step];
      const bound = Math.max(1, ...state.values);
      const slot = (board.width - 60) / state.values.length;
      ctx.clearRect(0, 0, board.width, board.height);
      state.values.forEach((value, i) => {
        const height = 10 + value / bound * 180;
        const x = 30 + i * slot;
        ctx.fillStyle = state.pair.includes(i) ? '#bd853c' : '#33907a';
        ctx.fillRect(x, board.height - 32 - height, slot * 0.74, height);
        ctx.font = '15px sans-serif';
        ctx.fillText(String(value), x + 6, board.height - 13);
      });
      readout.textContent = step === 0 ? '起始序列：' + state.values.join('，') :
        '第 ' + step + ' 步：比较位置 ' + state.pair.map((i) => i + 1).join(' 和 ') + (state.changed ? '，发生交换。' : '，保持顺序。');
    }
    form.addEventListener('submit', (event) => { event.preventDefault(); busy(apply, reset); });
    timeline(controls, () => step < states.length - 1, () => { step++; draw(); }, reset);
    wrap.append(form, controls);
    reset();
    return wrap;
  }

  function structure(kind, graph, topic, sources) {
    const wrap = el('section', undefined, 'canvas-wrap');
    const labels = { flow: '步骤流程', mindmap: '概念导图', network: '知识点关系' };
    const title = el('h3', labels[kind]);
    const mapScroll = el('div', undefined, 'map-scroll');
    const content = el('div', undefined, 'graph-steps');
    const edgesCanvas = el('canvas');
    const detail = el('div');
    const nodes = graph?.nodes?.length ? graph.nodes : [
      { id: 'topic', title: topic || '当前概念', detail: '先说出定义和必要条件。' },
      ...sources.slice(0, 4).map((row, i) => ({ id: 'source' + i, title: row.file_name, detail: row.quote.slice(0, 300) })),
      { id: 'check', title: '理解校验', detail: '选一个例子，解释哪个条件让它成立。' },
    ];
    const edges = graph?.edges || nodes.slice(1).map((row, i) => ({ from: nodes[kind === 'flow' ? i : 0].id, to: row.id, label: '连接' }));
    const index = new Map(nodes.map((row) => [row.id, row.title]));
    let buttons;
    function open(row) {
      for (const control of buttons) control.setAttribute('aria-pressed', String(control.dataset.id === row.id));
      const links = edges.filter((edge) => edge.from === row.id || edge.to === row.id);
      detail.replaceChildren(el('strong', row.title), el('p', row.detail),
        ...links.map((edge) => el('p', index.get(edge.from) + ' → ' + index.get(edge.to) + ' · ' + edge.label, 'muted')));
    }
    buttons = nodes.map((row) => {
      const control = button(row.title, () => open(row), 'secondary');
      control.dataset.id = row.id;
      return control;
    });
    const visualWidth = 740;
    const visualHeight = 300;
    const positions = nodes.map((row, i) => {
      if (kind === 'flow') {
        const size = Math.min(4, nodes.length);
        const order = Math.floor(i / size);
        const column = i % size;
        return [((order % 2 ? size - 1 - column : column) + 0.5) / size, (order + 0.5) / Math.ceil(nodes.length / size)];
      }
      if (i === 0) return [0.5, 0.5];
      const angle = (i - 1) * 2 * Math.PI / Math.max(1, nodes.length - 1) - Math.PI / 2;
      return [0.5 + 0.36 * Math.cos(angle), 0.5 + 0.36 * Math.sin(angle)];
    });
    const byId = new Map(nodes.map((row, i) => [row.id, positions[i]]));
    edgesCanvas.width = visualWidth;
    edgesCanvas.height = visualHeight;
    edgesCanvas.setAttribute('aria-hidden', 'true');
    const pen = edgesCanvas.getContext('2d');
    pen.lineWidth = 2;
    pen.strokeStyle = '#83a99a';
    for (const edge of edges) {
      const start = byId.get(edge.from);
      const end = byId.get(edge.to);
      if (!start || !end) continue;
      pen.beginPath();
      pen.moveTo(start[0] * visualWidth, start[1] * visualHeight);
      pen.lineTo(end[0] * visualWidth, end[1] * visualHeight);
      pen.stroke();
    }
    buttons.forEach((control, i) => {
      control.style.left = positions[i][0] * 100 + '%';
      control.style.top = positions[i][1] * 100 + '%';
      control.title = nodes[i].title;
    });
    content.append(edgesCanvas, ...buttons);
    mapScroll.append(content);
    wrap.append(title, mapScroll, detail);
    open(nodes[0]);
    return wrap;
  }

  return { render };
})();

