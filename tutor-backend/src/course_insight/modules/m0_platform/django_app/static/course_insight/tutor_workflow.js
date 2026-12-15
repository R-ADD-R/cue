'use strict';

const tutorWorkflow = (() => {
  const statusName = { unseen: '未学习', learning: '学习中', doubt: '存疑需巩固', mastered: '已掌握' };
  const difficultyName = { basic: '基础', key: '重点', challenge: '进阶' };
  const paceName = { slow: '放慢', steady: '正常', fast: '加快' };
  let selected;
  let activeChat;
  let cursor;
  let displayed = [];
  let skills = new Map();

  function reset() {
    selected = undefined;
    activeChat = undefined;
    cursor = null;
    displayed = [];
    $('instant-practice').replaceChildren();
  }
  const url = (tail) => workspace.base_url + '/' + tail;
  const chatUrl = (suffix = '') => url('conversations/' + selected + '/' + suffix);

  async function render(view, version) {
    if (view === 'plan') {
      const data = await request(url('plan/'));
      if (version !== viewVersion) return;
      $('plan-form').elements.title.value = workspace.name;
      renderPlan(data);
    } else {
      await renderChats(version);
    }
  }

  function renderPlan(data) {
    const nodes = [];
    if (data.draft) nodes.push(planPanel(data.draft, false));
    if (data.active) nodes.push(planPanel(data.active, true));
    if (!nodes.length) nodes.push(el('p', '可根据教材目录生成，也可从已经导入的资料提取知识点。', 'panel'));
    $('plan-content').replaceChildren(...nodes);
  }

  function planPanel(plan, active) {
    const panel = el('div', undefined, 'panel');
    panel.append(el('h2', plan.title + (active ? ' · 当前计划' : ' · 待确认')));
    const counts = plan.overview;
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
    const progress = el('progress');
    progress.max = Math.max(1, total);
    progress.value = counts.mastered;
    progress.setAttribute('aria-label', '课程知识点掌握进度');
    panel.append(progress, el('p', plan.weeks + ' 周 · 已掌握 ' + counts.mastered + ' / ' + total + ' 项 · '
      + (plan.mode === 'ai' ? 'AI 规划' : '本地规划'), 'muted'));
    for (const [index, chapter] of plan.chapters.entries()) {
      const group = el('details');
      group.open = index === 0;
      group.append(el('summary', chapter.title + ' · ' + chapter.topics.length + ' 个知识点'));
      for (const topic of chapter.topics) {
        const row = el('div', undefined, 'plan-topic');
        const name = el('div');
        name.append(el('strong', topic.name), el('small', [
          difficultyName[topic.difficulty], topic.adjusted_minutes + ' 分钟', statusName[topic.status],
          topic.prerequisite ? '前置：' + topic.prerequisite : '', active ? paceName[topic.pace] + ' · ' + topic.next_action : '',
        ].filter(Boolean).join(' · ')));
        row.append(name);
        if (active) row.append(button('学习这个知识点', () => newChat(topic.name), 'secondary'));
        group.append(row);
      }
      panel.append(group);
    }
    if (!active) {
      panel.append(button('确认并开始学习', async () => renderPlan(await request(url('plan/'), {
        method: 'POST', data: { action: 'confirm', plan_id: plan.id },
      }))));
    }
    return panel;
  }

  async function newChat(topic = '') {
    const row = await request(url('conversations/'), { method: 'POST', data: topic ? { topic } : {} });
    selected = row.id;
    $('chat-archive-view').checked = false;
    $('chat-search').reset();
    $('instant-practice').replaceChildren();
    await showView('tutor');
  }

  async function renderChats(version) {
    const archived = $('chat-archive-view').checked;
    const filter = new URLSearchParams();
    if (archived) filter.set('archived', '1');
    const query = $('chat-search').elements.q.value.trim();
    if (query) filter.set('q', query);
    const data = await request(url('conversations/') + '?' + filter);
    if (version !== viewVersion) return;
    skills = new Map(data.skills.map((row) => [row.id, row.label]));
    const select = $('skill-select');
    const skill = select.value || 'study';
    select.replaceChildren(...Array.from(skills, ([key, label]) => {
      const option = el('option', label);
      option.value = key;
      return option;
    }));
    select.value = skill;
    const last = localStorage.getItem('zhixu:last-chat:' + workspace.course_id);
    const match = data.items.find((item) => item.id === selected) || data.items.find((item) => item.id === last) || data.items[0];
    selected = match?.id;
    $('chat-list').replaceChildren(...data.items.map((row) => {
      const chip = button(row.title, async () => {
        selected = row.id;
        $('instant-practice').replaceChildren();
        await renderChats(version);
      });
      chip.setAttribute('aria-pressed', String(row.id === selected));
      return chip;
    }));
    if (match) {
      await refreshHistory(version);
    } else {
      activeChat = undefined;
      displayed = [];
      $('chat-header').replaceChildren(el('h2', archived ? '暂无归档对话' : '开始一段学习对话'));
      $('chat-history').replaceChildren();
      $('chat-form').hidden = archived;
    }
  }

  async function refreshHistory(version, older = false) {
    const id = selected;
    const data = await request(chatUrl() + (older ? '?before=' + cursor : ''));
    if (version !== viewVersion || id !== selected) return;
    activeChat = data.conversation;
    if (!activeChat.archived) localStorage.setItem('zhixu:last-chat:' + workspace.course_id, selected);
    displayed = older ? [...data.turns, ...displayed] : data.turns;
    cursor = data.older_before;
    $('chat-form').hidden = activeChat.archived;
    renderHistory();
  }

  function renderHistory() {
    const header = el('div', undefined, 'actions');
    header.append(button(activeChat.archived ? '恢复对话' : '归档', async () => {
      await request(chatUrl(), { method: 'PATCH', data: { archived: !activeChat.archived } });
      $('chat-archive-view').checked = !activeChat.archived;
      await showView('tutor');
    }, 'secondary'));
    header.append(button('改名', async () => {
      const title = window.prompt('对话名称', activeChat.title);
      if (title?.trim()) {
        await request(chatUrl(), { method: 'PATCH', data: { title: title.trim() } });
        await showView('tutor');
      }
    }, 'secondary'));
    $('chat-header').replaceChildren(el('h2', activeChat.title), header);
    const nodes = [];
    if (cursor) nodes.push(button('查看更早的消息', () => refreshHistory(viewVersion, true), 'secondary'));
    if (!displayed.length) nodes.push(el('p', activeChat.topic ? '当前知识点 · ' + activeChat.topic : '可以先提一个问题，也可以上传讲义或作业。', 'muted'));
    nodes.push(...displayed.map(turnPanel));
    $('chat-history').replaceChildren(...nodes);
  }

  function turnPanel(turn) {
    const wrapper = el('article', undefined, 'chat-turn');
    wrapper.append(el('small', (skills.get(turn.skill) || turn.skill) + ' · ' + new Date(turn.created_at).toLocaleString('zh-CN')));
    wrapper.append(el('p', turn.question, 'chat-question'));
    if (turn.attachment?.name) {
      const detail = el('details');
      detail.append(el('summary', turn.attachment.name + ' · ' + turn.attachment.locator),
        el('blockquote', turn.attachment.text));
      wrapper.append(detail);
    }
    if (turn.status !== 'complete') {
      wrapper.append(el('p', turn.status === 'pending' ? '正在生成回复…' : (turn.response?.message || '这轮未完成，可以重试。'), 'muted'));
      if (!activeChat.archived && turn.status !== 'pending') {
        wrapper.append(button('重试此轮', async () => {
          try {
            await request(chatUrl('turns/'), { method: 'POST', data: { request_id: turn.request_id, retry: true } });
          } finally {
            await refreshHistory(viewVersion);
          }
        }, 'secondary'));
      }
      return wrapper;
    }
    const reply = turn.response;
    wrapper.append(el('small', reply.mode === 'ai' ? 'AI 教学' : '本地教学提示'), el('p', reply.reply, 'chat-reply'));
    if (reply.hint) wrapper.append(el('p', '提示 · ' + reply.hint, 'muted'));
    if (reply.check) wrapper.append(el('p', '自查 · ' + reply.check));
    for (const source of reply.sources) {
      const citation = el('details');
      citation.append(el('summary', source.file_name + ' · ' + locationLabel(source.locator)), el('blockquote', source.quote));
      wrapper.append(citation);
    }
    const visual = tutorVisuals.render(reply.visual, reply.graph, activeChat.topic, reply.sources);
    if (visual) wrapper.append(visual);
    const actions = el('div', undefined, 'actions');
    actions.append(button('从这一轮开分支', async () => {
      const row = await request(chatUrl('fork/'), { method: 'POST', data: { through: turn.id } });
      selected = row.id;
      $('chat-archive-view').checked = false;
    $('chat-search').reset();
      await showView('tutor');
    }, 'secondary'), button('写入笔记库', async () => {
      const note = await request(chatUrl('notes/'), { method: 'POST', data: { turn_id: turn.id } });
      showNotice('已写入笔记库：' + note.name);
    }, 'secondary'));
    wrapper.append(actions);
    return wrapper;
  }

  async function sendTurn(form) {
    const version = viewVersion;
    const data = new FormData(form);
    const file = data.get('file');
    const question = String(data.get('question') || '').trim();
    if (!question && !file?.size) throw new Error('请填写问题或上传资料。');
    if (!selected) {
      const chat = await request(url('conversations/'), { method: 'POST', data: {} });
      selected = chat.id;
    }
    const pending = el('p', '正在分析这一轮…', 'muted');
    $('chat-history').append(pending);
    data.set('request_id', crypto.randomUUID());
    if (!file?.size) data.delete('file');
    showNotice('正在读取问题和资料…');
    try {
      await request(chatUrl('turns/'), { method: 'POST', data });
      form.elements.question.value = '';
      form.elements.file.value = '';
      showNotice();
    } finally {
      if (version === viewVersion) await renderChats(version);
    }
  }

  function renderPractice(data, node) {
    const form = el('form');
    form.append(el('h2', '即时练习 · ' + data.topic));
    for (const item of data.questions) {
      const group = el('fieldset');
      group.append(el('legend', item.stem));
      if (item.options.length) {
        item.options.forEach((choice, index) => {
          const label = el('label');
          const control = el('input');
          Object.assign(control, { type: 'radio', required: true, name: 'answer-' + item.index, value: index });
          label.append(control, document.createTextNode(' ' + choice));
          group.append(label);
        });
      } else {
        const control = el('input');
        Object.assign(control, { type: 'number', step: 'any', required: true, name: 'answer-' + item.index });
        control.setAttribute('aria-label', '第 ' + (item.index + 1) + ' 题答案');
        group.append(control);
      }
      form.append(group);
    }
    const submit = el('button', '提交即时练习');
    form.append(submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      busy(submit, async () => {
        const answers = data.questions.map((row) => Number(new FormData(form).get('answer-' + row.index)));
        const result = await request(url('practice/' + data.id + '/submit/'), { method: 'POST', data: { answers } });
        const details = [];
        for (const row of result.details) {
          details.push(el('p', '第 ' + (row.index + 1) + ' 题 · ' + (row.correct ? '正确' : '待订正') + '。' +
            (row.hint || row.feedback)));
          if (!row.correct) details.push(button('将此错题记入学习档案', async () => {
            await request(url('mistakes/'), { method: 'POST', data: {
              topic: data.topic, question: data.questions[row.index].stem + '\n提示：' + row.hint,
            } });
            showNotice('错题已加入学习档案。');
          }, 'secondary'));
        }
        node.replaceChildren(el('h2', '答对 ' + result.correct + ' / ' + result.total + ' · ' + statusName[result.status]),
          ...details, button('查看课程进度', () => showView('plan'), 'secondary'));
      });
    });
    node.replaceChildren(form);
  }

  $('plan-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    busy(form.querySelector('button'), async () => renderPlan(await request(url('plan/'), {
      method: 'POST', data: Object.fromEntries(new FormData(form)),
    })));
  });
  let searchTimer;
  function searchChats() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => renderChats(viewVersion).catch((error) => showNotice(error.message)), 180);
  }
  $('chat-search').addEventListener('input', searchChats);
  $('chat-search').addEventListener('submit', (event) => { event.preventDefault(); searchChats(); });
  $('chat-new').onclick = () => busy($('chat-new'), () => newChat());
  $('chat-archive-view').onchange = () => busy($('chat-archive-view'), () => renderChats(viewVersion));
  $('chat-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    busy(form.querySelector('button'), () => sendTurn(form));
  });
  $('chat-practice').onclick = () => busy($('chat-practice'), async () => {
    const topic = activeChat?.topic || window.prompt('想练习哪个知识点？', '梯度下降');
    if (!topic?.trim()) return;
    const result = await request(url('practice/'), { method: 'POST', data: { topic: topic.trim() } });
    renderPractice(result, $('instant-practice'));
  });
  return { render, reset };
})();

