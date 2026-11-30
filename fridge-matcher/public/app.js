const $ = (sel) => document.querySelector(sel);

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const msg = data?.error?.message || `请求失败 (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

function levelLabel(level) {
  const map = {
    needs_confirm: '需人工确认',
    expired: '已过期',
    critical: '今天优先',
    warn: '尽快处理',
    ok: '状态正常',
    unknown: '日期未知',
    consumed: '已消耗',
    discarded: '已丢弃',
  };
  return map[level] || level;
}

async function loadInventory() {
  const { data } = await api('/api/ingredients');
  const list = $('#priority-list');
  list.innerHTML = '';
  if (!data.length) {
    list.innerHTML = '<li>还没有记录食材。请新增或加载样例数据。</li>';
    return;
  }
  for (const item of data) {
    const li = document.createElement('li');
    const days =
      item.days_left === null || item.days_left === undefined
        ? '日期未知'
        : item.days_left < 0
          ? `已过期 ${-item.days_left} 天`
          : `剩余 ${item.days_left} 天`;
    li.innerHTML = `
      <div>
        <strong>${item.name}</strong>
        <div class="meta">${item.quantity}${item.unit} · ${days}${item.notes ? ' · ' + item.notes : ''}</div>
      </div>
      <div>
        <span class="badge ${item.life_level}">${levelLabel(item.life_level)}</span>
        ${
          item.status === 'needs_confirm'
            ? `<button class="small" data-confirm="${item.id}">人工确认</button>`
            : ''
        }
      </div>`;
    list.appendChild(li);
  }
  list.querySelectorAll('[data-confirm]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/ingredients/${btn.dataset.confirm}/confirm`, { method: 'POST', body: '{}' });
        $('#inventory-msg').textContent = '已人工确认，可参与推荐';
        await loadInventory();
      } catch (e) {
        $('#inventory-msg').className = 'msg error';
        $('#inventory-msg').textContent = e.message;
      }
    });
  });
}

async function loadPreferences() {
  const { data } = await api('/api/preferences');
  const form = $('#form-pref');
  form.taste.value = data.taste || '清淡';
  form.servings.value = data.servings;
  form.max_minutes.value = data.max_minutes;
  form.allergens.value = (data.allergens || []).join(',');
  form.only_use_inventory.checked = !!data.only_use_inventory;
  form.max_purchases.value = data.max_purchases;
}

function renderPlans(payload) {
  const issuesEl = $('#issues');
  const plansEl = $('#plans');
  issuesEl.innerHTML = '';
  plansEl.innerHTML = '';

  for (const issue of payload.issues || []) {
    const div = document.createElement('div');
    div.className = 'item';
    div.textContent = `[${issue.code}] ${issue.message}`;
    issuesEl.appendChild(div);
  }

  if (!payload.plans?.length) {
    plansEl.innerHTML = '<p class="hint">暂无可用方案。</p>';
    return;
  }

  for (const plan of payload.plans) {
    const card = document.createElement('article');
    card.className = 'card';
    card.innerHTML = `
      <h3>${plan.title}</h3>
      <div class="meta">${plan.reason} · 约 ${plan.cooking_minutes} 分钟 · 来源：${plan.source}</div>
      <strong>消耗库存</strong>
      <ul>${plan.used_items.map((u) => `<li>${u.name} ${u.quantity}${u.unit}</li>`).join('')}</ul>
      <strong>必需补购</strong>
      <ul>${
        plan.required_purchases.length
          ? plan.required_purchases.map((p) => `<li>${p.name} ${p.quantity}${p.unit}</li>`).join('')
          : '<li>无</li>'
      }</ul>
      <strong>步骤</strong>
      <ul>${plan.steps.map((s) => `<li>${s}</li>`).join('')}</ul>
      <button type="button" data-confirm-plan="${plan.id}">确认执行并更新库存</button>`;
    plansEl.appendChild(card);
  }

  plansEl.querySelectorAll('[data-confirm-plan]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const result = await api(`/api/plans/${btn.dataset.confirmPlan}/confirm`, {
          method: 'POST',
          body: JSON.stringify({ consume: true }),
        });
        $('#plan-msg').className = 'msg';
        $('#plan-msg').textContent = `已确认「${result.data.plan.title}」，库存已更新`;
        await loadInventory();
        btn.disabled = true;
        btn.textContent = '已确认';
      } catch (e) {
        $('#plan-msg').className = 'msg error';
        $('#plan-msg').textContent = e.message;
      }
    });
  });
}

$('#form-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = Object.fromEntries(fd.entries());
  body.quantity = Number(body.quantity);
  body.allow_duplicate = true;
  try {
    await api('/api/ingredients', { method: 'POST', body: JSON.stringify(body) });
    e.target.reset();
    e.target.unit.value = '把';
    e.target.quantity.value = '1';
    $('#inventory-msg').className = 'msg';
    $('#inventory-msg').textContent = '食材已保存';
    await loadInventory();
  } catch (err) {
    $('#inventory-msg').className = 'msg error';
    $('#inventory-msg').textContent = err.message;
  }
});

$('#form-pref').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = {
    taste: fd.get('taste'),
    servings: Number(fd.get('servings')),
    max_minutes: Number(fd.get('max_minutes')),
    allergens: String(fd.get('allergens') || '')
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean),
    only_use_inventory: !!fd.get('only_use_inventory'),
    max_purchases: Number(fd.get('max_purchases')),
    cookware: ['炒锅', '锅'],
  };
  try {
    await api('/api/preferences', { method: 'PUT', body: JSON.stringify(body) });
    $('#pref-msg').className = 'msg';
    $('#pref-msg').textContent = '偏好已保存';
  } catch (err) {
    $('#pref-msg').className = 'msg error';
    $('#pref-msg').textContent = err.message;
  }
});

/** 渲染一次 RAG / 直接模型问答结果（实验5：来源、检索片段、回答或错误） */
function renderRagAnswer(r) {
  const el = $('#rag-result');
  el.innerHTML = '';
  const meta = `来源：${r.source} · 模型：${r.model}（${r.mode}）· Prompt ${r.prompt?.version || '?'} · 耗时 ${r.elapsed_ms}ms`;

  if (!r.ok) {
    el.innerHTML = `<div class="card rag-error">
      <div class="meta">${meta}</div>
      <p><strong>模型不可用（${r.error?.code}）</strong>：${r.error?.message}</p>
      <p class="hint">已按失败处理降级返回，可检查 .env 中 LLM_API_URL / LLM_API_KEY / LLM_MODEL 配置。</p>
    </div>`;
    return;
  }

  if (r.chunks?.length) {
    const chips = r.chunks.map((c) => `<span class="chip">${c.id} · ${c.title}（${c.score.toFixed(2)}）</span>`).join('');
    el.insertAdjacentHTML('beforeend', `<div class="rag-chunks">检索片段：${chips}</div>`);
  } else if (r.source === 'rag') {
    el.insertAdjacentHTML('beforeend', '<div class="rag-chunks">检索片段：无（资料不足，模型将按规则提示）</div>');
  }

  if (r.answer?.error) {
    el.insertAdjacentHTML('beforeend', `<div class="card rag-error">
      <div class="meta">${meta}</div>
      <p><strong>${r.answer.error}</strong>：${r.answer.message}</p>
      ${r.guard_issues?.length ? `<p class="hint">校验提示：${r.guard_issues.map((i) => `[${i.code}] ${i.message}`).join('；')}</p>` : ''}
    </div>`);
    return;
  }

  const a = r.answer;
  const refs = a.references?.length
    ? a.references.map((x) => `<span class="chip ref">${x}</span>`).join('')
    : '<span class="hint">无引用</span>';
  const purchases = (a.required_purchases?.length || a.optional_purchases?.length)
    ? `<strong>补购</strong><ul>
        ${(a.required_purchases || []).map((p) => `<li>${p.name} ${p.quantity}${p.unit}（必需）</li>`).join('')}
        ${(a.optional_purchases || []).map((p) => `<li>${p.name} ${p.quantity}${p.unit}（可选）</li>`).join('')}
      </ul>`
    : '';
  el.insertAdjacentHTML('beforeend', `<article class="card rag-answer">
    <div class="meta">${meta}</div>
    <h3>${a.title || '(未命名方案)'}</h3>
    <p class="meta">${a.reason || ''}</p>
    <p class="meta">约 ${a.cooking_minutes ?? '?'} 分钟</p>
    <strong>消耗库存</strong>
    <ul>${(a.used_items || []).map((u) => `<li>${u.name} ${u.quantity}${u.unit}</li>`).join('')}</ul>
    ${purchases}
    <strong>步骤</strong>
    <ol>${(a.steps || []).map((s) => `<li>${s}</li>`).join('')}</ol>
    <p class="meta">引用：${refs}</p>
  </article>`);
  if (r.guard_issues?.length) {
    el.insertAdjacentHTML('beforeend', `<p class="hint">校验提示：${r.guard_issues.map((i) => `[${i.code}] ${i.message}`).join('；')}</p>`);
  }
}

$('#form-rag').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const question = String(fd.get('question') || '').trim();
  if (!question) return;
  const useRag = !!fd.get('use_rag');
  const btn = e.target.querySelector('button[type="submit"]');
  const msg = $('#rag-msg');
  btn.disabled = true;
  btn.textContent = '思考中…（真实模型约 2~10 秒）';
  msg.className = 'msg';
  msg.textContent = '正在调用模型…';
  try {
    const res = await api('/api/rag/ask', {
      method: 'POST',
      body: JSON.stringify({ question, use_rag: useRag, top_k: 3 }),
    });
    renderRagAnswer(res.data);
    msg.textContent = `生成完成，来源：${res.data.source} · 模型：${res.data.model} · Prompt ${res.data.prompt?.version}`;
  } catch (err) {
    msg.className = 'msg error';
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = '提问';
  }
});

$('#btn-generate').addEventListener('click', async () => {
  try {
    await $('#form-pref').requestSubmit?.();
    const fd = new FormData($('#form-pref'));
    const body = {
      preferences: {
        taste: fd.get('taste'),
        servings: Number(fd.get('servings')),
        max_minutes: Number(fd.get('max_minutes')),
        allergens: String(fd.get('allergens') || '')
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
      },
      only_use_inventory: !!fd.get('only_use_inventory'),
      max_purchases: Number(fd.get('max_purchases')),
    };
    // 确保偏好先写入
    await api('/api/preferences', {
      method: 'PUT',
      body: JSON.stringify({
        ...body.preferences,
        only_use_inventory: body.only_use_inventory,
        max_purchases: body.max_purchases,
        cookware: ['炒锅', '锅'],
      }),
    });
    const result = await api('/api/plans/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    renderPlans(result);
    $('#plan-msg').className = 'msg';
    $('#plan-msg').textContent = `生成完成，来源：${result.source}`;
  } catch (err) {
    $('#plan-msg').className = 'msg error';
    $('#plan-msg').textContent = err.message;
  }
});

$('#btn-seed').addEventListener('click', async () => {
  try {
    const res = await fetch('/api/dev/seed', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || '导入失败');
    $('#inventory-msg').textContent = `已导入样例 ${data.count} 条`;
    await loadInventory();
    await loadPreferences();
  } catch (e) {
    $('#inventory-msg').className = 'msg error';
    $('#inventory-msg').textContent = e.message;
  }
});

$('#btn-clear').addEventListener('click', async () => {
  try {
    await fetch('/api/dev/clear', { method: 'POST' });
    $('#inventory-msg').textContent = '库存已清空';
    $('#plans').innerHTML = '';
    $('#issues').innerHTML = '';
    await loadInventory();
  } catch (e) {
    $('#inventory-msg').className = 'msg error';
    $('#inventory-msg').textContent = e.message;
  }
});

/* ------------------------------------------------------------------ */
/* 实验8：AI 任务（提交 → 轮询 → 取消 / 修改 / 采纳 / 重试 / 降级）      */
/* ------------------------------------------------------------------ */
const AI_STATUS_LABEL = {
  queued: '排队中',
  running: '处理中',
  succeeded: '已完成',
  failed: '失败（可重试或降级）',
  cancelled: '已取消',
  dismissed: '已放弃',
};

/** 把 ISO 时间转成本地「YYYY-MM-DD HH:mm」；无法解析时原样返回 */
function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 模型输出是不可信文本，注入 DOM 前统一转义 */
function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function newRequestId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 课堂演示开关：地址栏 ?mock=ok|slow|late|decline|timeout|checkfail 时，
 * 任务请求带上 mock 参数，由服务端注入离线模型，便于在没有额度/没有网络时演示。
 * 正常使用不带该参数，一律走真实模型。
 */
function demoMock() {
  const v = new URLSearchParams(location.search).get('mock');
  return ['ok', 'slow', 'late', 'decline', 'timeout', 'checkfail'].includes(v) ? v : undefined;
}

const aiState = { task: null, timer: null, waitingSince: 0 };

function stopAiPolling() {
  if (aiState.timer) {
    clearTimeout(aiState.timer);
    aiState.timer = null;
  }
}

function showAiStatus(text, cancelable) {
  const bar = $('#ai-status');
  bar.hidden = !text;
  $('#ai-status-text').textContent = text || '';
  $('#btn-ai-cancel').hidden = !cancelable;
}

function aiMetaLine(task) {
  const parts = [`状态：${AI_STATUS_LABEL[task.status] || task.status}`, `版本：${task.variant || 'v2'}`];
  if (task.result?.elapsed_ms) parts.push(`耗时 ${task.result.elapsed_ms}ms`);
  if (task.usage?.total_tokens) parts.push(`tokens ${task.usage.total_tokens}`);
  if (task.model) parts.push(`模型 ${task.model}`);
  if (task.log_path) parts.push('日志已留存');
  return parts.join(' · ');
}

function renderAiCard(task) {
  const el = $('#ai-card');
  el.innerHTML = '';
  if (!task.result && !task.error) return;

  if (task.status === 'succeeded' && task.result) {
    const r = task.result;
    const accepted = !!task.accepted_plan_id;
    el.innerHTML = `<article class="card ai-card">
      <div class="meta">${esc(aiMetaLine(task))}</div>
      <h3>${esc(r.title)}</h3>
      <p class="meta">${esc(r.reason || '')} · 约 ${esc(r.cooking_minutes ?? '?')} 分钟 · ${esc(r.servings ?? '?')} 人份</p>
      <strong>将消耗库存</strong>
      <ul>${(r.used_items || []).map((u) => `<li>${esc(u.name)} ${esc(u.quantity)}${esc(u.unit)}</li>`).join('')}</ul>
      <strong>步骤</strong>
      <ol>${(r.steps || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      ${r.references?.length ? `<p class="meta">引用：${r.references.map((x) => `<span class="chip ref">${esc(x)}</span>`).join('')}</p>` : ''}
      ${r.notes ? `<p class="meta">备注：${esc(r.notes)}</p>` : ''}
      ${accepted
        ? `<p class="msg">已采纳为计划 #${task.accepted_plan_id}，库存已扣减（${esc(fmtTime(task.accepted_at))}）。</p>`
        : `
      <details class="ai-edit">
        <summary>人工修改方案（菜名 / 步骤 / 用时）</summary>
        <label>菜名 <input id="ai-edit-title" maxlength="40" value="${esc(r.title)}" /></label>
        <label>用时（分钟） <input id="ai-edit-minutes" type="number" min="1" max="240" value="${esc(r.cooking_minutes ?? '')}" /></label>
        <label>步骤（每行一步） <textarea id="ai-edit-steps" rows="5">${esc((r.steps || []).join('\n'))}</textarea></label>
        <button type="button" id="btn-ai-save" class="small">保存修改</button>
      </details>
      <div class="ai-actions">
        <button type="button" id="btn-ai-accept" class="primary">采纳并更新库存</button>
        <button type="button" id="btn-ai-retry" class="ghost">重新生成</button>
        <button type="button" id="btn-ai-dismiss" class="ghost">放弃结果</button>
      </div>`}
    </article>`;

    $('#btn-ai-save')?.addEventListener('click', async () => {
      try {
        const updated = await api(`/api/ai/tasks/${task.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: $('#ai-edit-title').value,
            cooking_minutes: $('#ai-edit-minutes').value ? Number($('#ai-edit-minutes').value) : undefined,
            steps: $('#ai-edit-steps').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
          }),
        });
        aiState.task = updated.data;
        $('#ai-msg').className = 'msg';
        $('#ai-msg').textContent = '方案已保存（未扣库存）';
        renderAiCard(updated.data);
      } catch (e) {
        $('#ai-msg').className = 'msg error';
        $('#ai-msg').textContent = e.message;
      }
    });
    $('#btn-ai-accept')?.addEventListener('click', async () => {
      try {
        const res = await api(`/api/ai/tasks/${task.id}/accept`, { method: 'POST', body: JSON.stringify({ consume: true }) });
        $('#ai-msg').className = 'msg';
        $('#ai-msg').textContent = `已采纳「${res.data.plan.title}」，计划 #${res.data.plan.id}，库存已扣减`;
        await loadInventory();
        await refreshAiTask(task.id, { render: true });
      } catch (e) {
        $('#ai-msg').className = 'msg error';
        $('#ai-msg').textContent = e.message;
      }
    });
    $('#btn-ai-retry')?.addEventListener('click', () => retryAiTask(task.id));
    $('#btn-ai-dismiss')?.addEventListener('click', async () => {
      try {
        const res = await api(`/api/ai/tasks/${task.id}/dismiss`, { method: 'POST', body: '{}' });
        aiState.task = res.data;
        renderAiCard(res.data);
        $('#ai-msg').className = 'msg';
        $('#ai-msg').textContent = '已放弃该结果';
      } catch (e) {
        $('#ai-msg').className = 'msg error';
        $('#ai-msg').textContent = e.message;
      }
    });
    return;
  }

  if (task.status === 'failed' && task.error) {
    const e = task.error;
    const issues = (task.issues || []).map((i) => `<li>[${esc(i.code)}] ${esc(i.message)}</li>`).join('');
    el.innerHTML = `<article class="card ai-card ai-error">
      <div class="meta">${esc(aiMetaLine(task))}</div>
      <h3>本次未产出可用方案（${esc(e.code)}）</h3>
      <p>${esc(e.message)}</p>
      ${e.hint ? `<p class="hint">${esc(e.hint)}</p>` : ''}
      ${issues ? `<strong>复核问题</strong><ul>${issues}</ul>` : ''}
      <div class="ai-actions">
        <button type="button" id="btn-ai-retry" class="primary">重试一次</button>
        <button type="button" id="btn-ai-rule2" class="ghost">改用规则方案（降级）</button>
      </div>
      <p class="hint">错误码与处理建议见报告 3.4；降级链路复用实验4 的规则模板，不依赖模型。</p>
    </article>`;
    $('#btn-ai-retry')?.addEventListener('click', () => retryAiTask(task.id));
    $('#btn-ai-rule2')?.addEventListener('click', () => $('#btn-generate').click());
    return;
  }

  if (task.status === 'cancelled' || task.status === 'dismissed') {
    el.innerHTML = `<article class="card ai-card">
      <div class="meta">${esc(aiMetaLine(task))}</div>
      <p>${task.status === 'cancelled' ? '任务已取消。' : '已放弃该结果。'}${task.late_result ? '（取消后模型仍返回了结果，已留档为迟到结果，不覆盖当前状态。）' : ''}</p>
      <button type="button" id="btn-ai-retry" class="small">重新发起</button>
    </article>`;
    $('#btn-ai-retry')?.addEventListener('click', () => startAiTask(task.question));
  }
}

async function refreshAiTask(id, { render = true } = {}) {
  const res = await api(`/api/ai/tasks/${id}`);
  const task = res.data;
  aiState.task = task;
  if (render) renderAiCard(task);
  return task;
}

async function pollAiTask(id) {
  stopAiPolling();
  const tick = async () => {
    try {
      const task = await refreshAiTask(id, { render: false });
      const waited = Math.round((Date.now() - aiState.waitingSince) / 1000);
      if (task.status === 'queued' || task.status === 'running') {
        showAiStatus(`${AI_STATUS_LABEL[task.status]}（已等待 ${waited}s，模型通常 3~15s）`, true);
        $('#ai-card').innerHTML = '<p class="hint">AI 正在读取库存、检索菜谱…此阶段不写库存。</p>';
      } else {
        showAiStatus('', false);
        renderAiCard(task);
        $('#ai-msg').className = task.status === 'failed' ? 'msg error' : 'msg';
        $('#ai-msg').textContent =
          task.status === 'succeeded'
            ? `方案已生成（${task.result?.elapsed_ms ?? '?'}ms），可修改后采纳`
            : task.status === 'failed'
              ? `未产出可用方案：${task.error?.code}`
              : '任务已结束';
        await loadAiHistory();
        return;
      }
      aiState.timer = setTimeout(tick, 800);
    } catch (e) {
      showAiStatus('', false);
      $('#ai-msg').className = 'msg error';
      $('#ai-msg').textContent = `查询任务状态失败：${e.message}`;
    }
  };
  await tick();
}

async function startAiTask(question) {
  try {
    $('#ai-msg').className = 'msg';
    $('#ai-msg').textContent = '已提交，后台运行中…';
    aiState.waitingSince = Date.now();
    showAiStatus('排队中（已等待 0s）', true);
    const res = await api('/api/ai/tasks', {
      method: 'POST',
      body: JSON.stringify({ question, request_id: newRequestId(), mock: demoMock() }),
    });
    aiState.task = res.data;
    await pollAiTask(res.data.id);
  } catch (e) {
    showAiStatus('', false);
    $('#ai-msg').className = 'msg error';
    $('#ai-msg').textContent = e.message;
  }
}

async function retryAiTask(id) {
  try {
    $('#ai-msg').className = 'msg';
    $('#ai-msg').textContent = '已重新发起…';
    aiState.waitingSince = Date.now();
    showAiStatus('排队中（已等待 0s）', true);
    const res = await api(`/api/ai/tasks/${id}/retry`, {
      method: 'POST',
      body: JSON.stringify({ request_id: newRequestId(), mock: demoMock() }),
    });
    aiState.task = res.data;
    await pollAiTask(res.data.id);
  } catch (e) {
    showAiStatus('', false);
    $('#ai-msg').className = 'msg error';
    $('#ai-msg').textContent = e.message;
  }
}

async function loadAiHistory() {
  try {
    const res = await api('/api/ai/tasks?limit=6');
    const list = $('#ai-history');
    list.innerHTML = '';
    if (!res.data.length) {
      list.innerHTML = '<li class="hint">暂无任务记录</li>';
      return;
    }
    for (const t of res.data) {
      const li = document.createElement('li');
      li.innerHTML = `<button type="button" class="link" data-task="${esc(t.id)}">
        <span class="badge ${t.status}">${esc(AI_STATUS_LABEL[t.status] || t.status)}</span>
        ${esc(t.question)}<span class="meta"> · ${esc((t.created_at || '').replace('T', ' ').slice(0, 19))}</span>
      </button>`;
      list.appendChild(li);
    }
    list.querySelectorAll('[data-task]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const task = await refreshAiTask(btn.dataset.task);
          if (task.status === 'queued' || task.status === 'running') {
            aiState.waitingSince = Date.now();
            await pollAiTask(task.id);
          } else {
            renderAiCard(task);
          }
        } catch (e) {
          $('#ai-msg').className = 'msg error';
          $('#ai-msg').textContent = e.message;
        }
      });
    });
  } catch {
    // 历史加载失败不阻塞主流程
  }
}

$('#form-ai').addEventListener('submit', (e) => {
  e.preventDefault();
  const question = String(new FormData(e.target).get('question') || '').trim();
  if (!question) {
    $('#ai-msg').className = 'msg error';
    $('#ai-msg').textContent = '请填写任务描述';
    return;
  }
  startAiTask(question);
});

$('#btn-ai-cancel').addEventListener('click', async () => {
  if (!aiState.task) return;
  try {
    const res = await api(`/api/ai/tasks/${aiState.task.id}/cancel`, { method: 'POST', body: '{}' });
    stopAiPolling();
    showAiStatus('', false);
    $('#ai-msg').className = 'msg';
    $('#ai-msg').textContent = res.data.note || '任务已取消';
    renderAiCard(res.data);
    await loadAiHistory();
  } catch (e) {
    $('#ai-msg').className = 'msg error';
    $('#ai-msg').textContent = e.message;
  }
});

$('#btn-ai-rule').addEventListener('click', () => $('#btn-generate').click());

/** 刷新恢复：读取最近任务，若有未结束任务则继续轮询 */
(async () => {
  await loadAiHistory();
  try {
    const res = await api('/api/ai/tasks?limit=1');
    const latest = res.data[0];
    if (latest && (latest.status === 'queued' || latest.status === 'running')) {
      aiState.task = latest;
      aiState.waitingSince = Date.now();
      await pollAiTask(latest.id);
    } else if (latest) {
      aiState.task = latest;
      renderAiCard(latest);
    }
  } catch {
    // 忽略
  }
})();

loadInventory().catch((e) => {
  $('#inventory-msg').className = 'msg error';
  $('#inventory-msg').textContent = e.message;
});
loadPreferences().catch(() => {});

