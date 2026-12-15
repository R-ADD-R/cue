'use strict';

const $ = (id) => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-view]')];
const labels = {
  priority_support: '建议优先复习', consolidating: '正在巩固', mastered: '已掌握',
  unseen: '待摸底', imported_mistakes: '有错题依据',
  understood: '已理解', needs_review: '还需复习', misclassified: '归类有误',
};
let csrf = '';
let spaces = [];
let workspace;
let currentView;
let activeFile;
let currentRevision;
let revisionUrl;
let viewVersion = 0;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, run, className = '') {
  const node = el('button', text, className);
  node.type = 'button';
  node.addEventListener('click', () => busy(node, run));
  return node;
}

function showNotice(message = '') { $('notice').textContent = message; }

async function request(url, { method = 'GET', data } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-CSRFToken'] = csrf;
  let body;
  if (data instanceof FormData) body = data;
  else if (data !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(data);
  }
  const response = await fetch(url, { method, body, headers, credentials: 'same-origin' });
  const content = response.headers.get('Content-Type')?.includes('application/json') ? await response.json() : {};
  if (!response.ok) {
    const formMessages = Object.values(content.errors || {}).flat().map((entry) => entry.message);
    throw new Error(content.message || formMessages.join(' ') || `请求失败（HTTP ${response.status}）`);
  }
  return content;
}

async function busy(node, run, errorBox) {
  node.disabled = true;
  if (errorBox) errorBox.textContent = '';
  else showNotice();
  try { await run(); }
  catch (error) {
    if (errorBox) errorBox.textContent = error.message;
    else showNotice(error.message);
  } finally { node.disabled = false; }
}

async function showView(view) {
  currentView = view;
  const version = ++viewVersion;
  tabs.forEach((tab) => {
    const active = tab.dataset.view === view;
    $(tab.dataset.view).hidden = !active;
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
  if (view === 'profile') {
    const data = await request(workspace.profile_url);
    if (version === viewVersion) renderProfile(data);
  } else if (view === 'materials') {
    const data = await request(`${workspace.base_url}/files/`);
    if (version === viewVersion) await renderFiles(data.files, version);
  } else if (view === 'quiz') {
    const data = await request(workspace.baseline_url);
    if (version === viewVersion) renderStart(data, version);
  } else {
    await tutorWorkflow.render(view, version);
  }
}

function renderProfile(data) {
  renderIntake(data.questionnaire || {});
  revisionUrl = data.revision_url;
  const evidence = new Map(data.imported_mistakes.map((item) => [item.id, item]));
  const cards = [...data.concept_cards].sort((left, right) => reviewPriority(left) - reviewPriority(right));
  $('concepts').replaceChildren(...cards.slice(0, 3).map((card) => conceptCard(card, evidence)));
  if (!cards.length) $('concepts').append(el('p', '完成摸底或导入错题后，这里会显示知识点。', 'panel'));
  const more = $('more-concepts');
  more.hidden = cards.length <= 3;
  $('more-concepts-title').textContent = '查看其余 ' + Math.max(0, cards.length - 3) + ' 个知识点';
  $('remaining-concepts').replaceChildren(...cards.slice(3).map((card) => conceptCard(card, evidence)));
  const guide = data.next_step;
  const review = guide.kind === 'review_concept';
  const prepare = guide.kind === 'build_profile';
  $('guide-title').textContent = prepare ? '准备课堂资料' : guide.title;
  $('guide-reason').textContent = prepare ? '导入课件或笔记，再按资料制定课程计划。' : guide.reason;
  $('guide-open').textContent = prepare ? '导入课堂资料' : review ? '回看资料' : '开始摸底';
  $('guide-open').onclick = () => busy($('guide-open'), () => showView(prepare || review ? 'materials' : 'quiz'));
}

function reviewPriority(card) {
  if (card.revision?.state === 'needs_review') return 0;
  if (card.revision?.state === 'understood' || card.revision?.state === 'misclassified') return 4;
  return { priority_support: 1, imported_mistakes: 1, consolidating: 2, mastered: 3 }[card.system_state] ?? 3;
}

function renderIntake(prefs) {
  const established = Object.keys(prefs).length > 0;
  const form = $('intake-form');
  form.reset();
  for (const [key, value] of Object.entries(prefs)) {
    if (form.elements[key]) form.elements[key].value = value;
  }
  const panel = $('intake-panel');
  panel.open = !established;
  $('intake-extra').open = false;
  $('intake-heading').textContent = established ? '修改学习偏好' : '填写学习偏好';
  const overview = $('intake-overview');
  const foundation = form.elements.foundation.selectedOptions[0]?.textContent;
  const style = form.elements.style.selectedOptions[0]?.textContent;
  const pace = form.elements.pace.selectedOptions[0]?.textContent;
  overview.hidden = !established;
  overview.replaceChildren(el('strong', prefs.goal || '学习偏好'), el('span',
    [foundation, style, pace, '每天 ' + prefs.daily_minutes + ' 分钟'].filter(Boolean).join(' · '), 'muted'));
}

function conceptCard(card, evidence) {
  const node = el('article', undefined, 'concept');
  const head = el('div', undefined, 'concept-header');
  const label = el('span', labels[card.system_state] || card.system_state, 'label');
  label.dataset.state = card.system_state;
  head.append(el('h3', card.name), label);
  node.append(head);
  if (card.mastery !== null) {
    const value = Math.round(card.mastery * 100);
    node.append(el('p', `掌握度 ${value}%`, 'muted'));
  } else {
    node.append(el('p', `${card.mistake_ids.length} 条导入错题 · 待摸底`, 'muted'));
  }
  if (card.revision) {
    node.append(el('p', `我的修订 · ${labels[card.revision.state]}`, 'revision'));
  }
  const detail = el('details');
  detail.append(el('summary', '查看依据或修订'));
  if (card.attempted_count) detail.append(el('p', `作答 ${card.attempted_count} 次，答对 ${card.correct_count} 次。`));
  if (card.revision?.reason) detail.append(el('p', '修订理由：' + card.revision.reason));
  for (const id of card.mistake_ids) {
    const source = evidence.get(id);
    if (!source) continue;
    detail.append(el('p', [source.file_name || '手动记录的错题', source.locator].filter(Boolean).join(' · ')), el('blockquote', source.question));
  }
  if (!card.attempted_count && !card.mistake_ids.length) detail.append(el('p', '暂无已记录的作答或错题。'));
  detail.append(button(card.revision ? '编辑修订' : '修订判断', () => openRevision(card), 'secondary'));
  node.append(detail);
  return node;
}

function openRevision(card) {
  currentRevision = { card, url: revisionUrl };
  $('revision-concept').textContent = card.name;
  const form = $('revision-form');
  form.elements.state.value = card.revision?.state || 'needs_review';
  form.elements.reason.value = card.revision?.reason || '';
  $('revision-error').textContent = '';
  $('revision-remove').hidden = !card.revision;
  $('revision-dialog').showModal();
}

async function changeRevision(method, changes = {}) {
  const revision = currentRevision;
  await request(revision.url, { method, data: { target_key: revision.card.key, ...changes } });
  $('revision-dialog').close();
  await showView('profile');
  showNotice(method === 'DELETE' ? '已撤回修订，学习建议已更新。' : '已保存修订，学习建议已更新。');
}

async function renderFiles(files, version) {
  const list = $('file-list');
  list.replaceChildren(...files.map((file) => {
    const control = button(file.name, () => showOutline(file, version));
    control.dataset.file = file.id;
    control.setAttribute('aria-pressed', 'false');
    return control;
  }));
  const next = files.find((file) => file.id === activeFile?.id) || files[0];
  if (next) await showOutline(next, version);
  else {
    activeFile = undefined;
    $('outline-title').textContent = '导入学习资料后开始梳理';
    $('outline-mode').textContent = '';
    $('outline-actions').hidden = true;
    $('outline-topics').replaceChildren();
  }
}

function locationLabel(locator) {
  const names = { paragraph: '段落', lines: '原文行', page: '页码', slide: '幻灯片', block: '文本块' };
  return locator.split(';').map((part) => {
    const [key, number] = part.split(':', 2);
    return names[key] ? names[key] + ' ' + number : part;
  }).join(' · ');
}

async function showOutline(file, version, method = 'GET') {
  activeFile = file;
  const data = await request(file.outline_url, { method });
  if (version !== viewVersion || activeFile?.id !== file.id) return;
  for (const control of $('file-list').querySelectorAll('button')) {
    control.setAttribute('aria-pressed', String(control.dataset.file === file.id));
  }
  $('outline-title').textContent = data.file_name;
  $('outline-mode').textContent = data.mode === 'ai' ? `AI 梳理 · ${data.topics.length} 个要点`
    : `本地提取 · ${data.topics.length} 段原文${data.can_generate ? '' : ' · 配置 DeepSeek 后可生成 AI 梳理'}`;
  $('outline-actions').hidden = false;
  $('download').href = file.download_url;
  const generate = $('generate-outline');
  generate.hidden = !data.can_generate || data.mode === 'ai';
  generate.onclick = () => busy(generate, async () => {
    showNotice('AI 正在阅读资料并提取要点…');
    await showOutline(file, version, 'POST');
    showNotice();
  });
  $('outline-topics').replaceChildren(...data.topics.map((topic) => {
    const item = el('article', undefined, 'topic');
    item.append(el('h3', topic.title));
    if (topic.summary) item.append(el('p', topic.summary));
    for (const source of topic.sources) {
      const detail = el('details');
      detail.append(el('summary', locationLabel(source.locator)), el('blockquote', source.quote));
      item.append(detail);
    }
    return item;
  }));
}

function renderStart(data, version) {
  const target = $('quiz-content');
  if (!data.ready) {
    target.replaceChildren(el('p', '当前资料还无法生成摸底题。可以导入包含多个概念定义的讲义。'),
      button('去导入资料', () => showView('materials')));
    return;
  }
  target.replaceChildren(button('开始摸底', async () => {
    const started = await request(workspace.baseline_url, { method: 'POST', data: { flow_token: data.flow_token } });
    const paper = await request(started.next);
    if (version === viewVersion) renderQuiz(paper, version);
  }));
}

function renderQuiz(paper, version) {
  const form = el('form');
  const items = paper.paper.sections.flatMap((section) => section.items);
  for (const item of items) {
    const group = el('fieldset');
    group.append(el('legend', item.stem));
    for (const option of item.options || []) {
      const label = el('label');
      const control = el('input');
      control.type = 'radio';
      control.name = item.field_name;
      control.value = option.value;
      control.required = true;
      label.append(control, document.createTextNode(` ${option.label}`));
      group.append(label);
    }
    if (item.input_type !== 'choice') {
      const control = el('input');
      control.type = item.input_type === 'text' ? 'text' : 'number';
      control.name = item.field_name;
      control.required = true;
      group.append(control);
    }
    form.append(group);
  }
  const send = el('button', '提交并查看反馈');
  form.append(send);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    busy(send, async () => {
      const data = { flow_token: paper.flow_token, ...Object.fromEntries(new FormData(form)) };
      const submitted = await request(paper.submit_url, { method: 'POST', data });
      const result = await request(submitted.next);
      if (version === viewVersion) renderResult(result);
    });
  });
  $('quiz-content').replaceChildren(form);
}

function renderResult(data) {
  const nodes = [el('h2', data.result ? `本次得分 ${data.result.total_score} / ${data.result.max_score}` : '判分处理中')];
  for (const item of data.questions || []) {
    const row = el('details');
    row.append(el('summary', item.stem), el('p', `得分 ${item.student_score} / ${item.max_score}`),
      el('p', `你的答案：${item.student_answer ?? '空白'}`), el('p', `正确答案：${item.correct_answer ?? '见资料'}`));
    nodes.push(row);
  }
  nodes.push(button('查看更新后的学习档案', () => showView('profile')));
  $('quiz-content').replaceChildren(...nodes);
}

async function loadWorkspace(selected) {
  spaces = (await request('/api/v1/student/')).workspaces;
  const select = $('workspaces');
  select.replaceChildren(...spaces.map((space) => {
    const option = el('option', space.name);
    option.value = space.course_id;
    return option;
  }));
  $('empty').hidden = Boolean(spaces.length);
  $('app').hidden = !spaces.length;
  select.disabled = !spaces.length;
  $('add-space').hidden = !spaces.length;
  if (spaces.length) {
    workspace = spaces.find((space) => space.course_id === selected) || spaces[0];
    select.value = workspace.course_id;
    await showView('profile');
  }
}

async function start() {
  csrf = (await request('/api/v1/session/')).csrf_token;
  await loadWorkspace(new URLSearchParams(location.search).get('course_id'));
}

tabs.forEach((tab) => tab.addEventListener('click', () => busy(tab, () => showView(tab.dataset.view))));
$('workspaces').addEventListener('change', (event) => {
  workspace = spaces.find((space) => space.course_id === event.target.value);
  tutorWorkflow.reset();
  activeFile = undefined;
  busy($('workspaces'), () => showView(currentView || 'profile'));
});
$('add-space').onclick = () => {
  $('empty').hidden = false;
  $('app').hidden = true;
  $('cancel-space').hidden = false;
  $('workspace-create').elements.name.focus();
};
$('cancel-space').onclick = () => {
  $('empty').hidden = true;
  $('app').hidden = false;
  $('cancel-space').hidden = true;
};
$('intake-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const target = workspace;
  busy(form.querySelector('button'), async () => {
    await request(target.base_url + '/intake/', { method: 'POST', data: Object.fromEntries(new FormData(form)) });
    if (workspace === target && currentView === 'profile') await showView('profile');
    showNotice('学习偏好已保存。');
  });
});
$('mistake-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  busy(form.querySelector('button'), async () => {
    const data = new FormData(form);
    if (!data.get('file')?.size) data.delete('file');
    await request(workspace.base_url + '/mistakes/', { method: 'POST', data });
    form.reset();
    $('add-mistake').open = false;
    await showView('profile');
    showNotice('已记录错题并更新学习档案。');
  });
});
$('workspace-create').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  busy(form.querySelector('button'), async () => {
    const created = await request('/api/v1/student/', { method: 'POST', data: Object.fromEntries(new FormData(form)) });
    await loadWorkspace(created.course_id);
  });
});
$('demo').addEventListener('click', () => busy($('demo'), async () => {
  const created = await request('/api/v1/student/', { method: 'POST', data: { use_demo: true } });
  await request(`${created.base_url}/mistakes/`, { method: 'POST', data: {
    topic: '数据划分', question: '示例错题：我把验证集当作模型选择完成后的独立评估集。',
  } });
  await loadWorkspace(created.course_id);
}));
$('file-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  busy(form.querySelector('button'), async () => {
    activeFile = await request(`${workspace.base_url}/files/`, { method: 'POST', data: new FormData(form) });
    form.reset();
    await showView('materials');
  });
});
$('revision-cancel').onclick = () => $('revision-dialog').close();
$('revision-remove').onclick = () => busy($('revision-remove'), () => changeRevision('DELETE'), $('revision-error'));
$('revision-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  busy($('revision-save'), () => changeRevision('POST', data), $('revision-error'));
});
start().catch((error) => showNotice(error.message));
