import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

/**
 * 实验8 端到端测试：全部通过 HTTP 走真实服务进程（与 api.test.js 同一范式），
 * 模型一律用服务端 mock 注入（mock 字段），不依赖外网，可重复执行。
 * 覆盖 2.5 要求：正常流程、模型拒绝、超时、输出复核失败、取消与迟到结果、
 * 重复提交幂等、刷新恢复、两任务交错、采纳扣减、非法输入、僵尸任务恢复。
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const testDb = path.join(root, 'data', 'test-e2e-fridge.db');
const PORT = 3791;
const BASE = `http://127.0.0.1:${PORT}`;

let child;

async function waitHealth(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server did not start');
}

before(async () => {
  if (fs.existsSync(testDb)) fs.unlinkSync(testDb);
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), FRIDGE_DB_PATH: testDb, LLM_MODE: 'mock' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitHealth();
});

after(async () => {
  if (child) {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
  }
  try {
    if (fs.existsSync(testDb)) fs.unlinkSync(testDb);
  } catch {
    // Windows 下文件可能短暂被占用，忽略清理失败
  }
});

async function json(pathname, options) {
  const res = await fetch(`${BASE}${pathname}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const body = await res.json();
  return { res, body };
}

/** 重置库存与偏好为样例数据（每个依赖库存的用例开头调用，避免用例间相互影响） */
async function resetData() {
  await json('/api/dev/clear', { method: 'POST' });
  await json('/api/dev/seed', { method: 'POST' });
}

async function createTask(question, mock, requestId = null) {
  const { res, body } = await json('/api/ai/tasks', {
    method: 'POST',
    body: JSON.stringify({ question, mock, request_id: requestId }),
  });
  assert.equal(res.status, 202, `创建任务应返回 202，实际 ${res.status}`);
  assert.equal(body.ok, true);
  return body.data;
}

async function getTask(id) {
  const { body } = await json(`/api/ai/tasks/${id}`);
  return body.data;
}

/** 轮询到终态（queued/running 以外） */
async function waitTask(id, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const task = await getTask(id);
    if (task.status !== 'queued' && task.status !== 'running') return task;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`task ${id} 未在 ${timeoutMs}ms 内结束`);
}

test('E2E-01 正常流程：提交后状态推进到 succeeded，结果通过 S1~S8', async () => {
  await resetData();
  const prefs = (await json('/api/preferences')).body.data;
  const created = await createTask('用冰箱里的临期食材做今晚的菜，清淡一点', 'ok');
  assert.equal(created.status === 'queued' || created.status === 'running', true, '创建后应立即返回未完成状态');

  const task = await waitTask(created.id);
  assert.equal(task.status, 'succeeded');
  assert.equal(task.result.servings, Number(prefs.servings), '份量应等于偏好人数');
  assert.ok(task.result.title && task.result.steps.length >= 3, '方案需有菜名与 3 条以上步骤');
  assert.ok(task.result.used_items.length >= 1, '方案需使用至少一种库存食材');
  assert.equal(task.issues.length, 0, '成功任务不应带复核问题');
  assert.ok(task.result.elapsed_ms >= 0);
  assert.ok(task.log_path && fs.existsSync(task.log_path), '每次运行都应有日志文件');
});

test('E2E-02 采纳：写入 plans、按 used_items 扣减库存；重复采纳返回 409', async () => {
  await resetData();
  const before = (await json('/api/ingredients')).body.data;
  const created = await createTask('把临期鸡蛋和豆腐做成家常菜', 'ok');
  const task = await waitTask(created.id);
  assert.equal(task.status, 'succeeded');

  const used = task.result.used_items[0];
  const stock = before.find((i) => i.name === used.name && i.unit === used.unit);
  assert.ok(stock, '方案食材必须来自真实库存');

  const accept = await json(`/api/ai/tasks/${task.id}/accept`, { method: 'POST', body: '{}' });
  assert.equal(accept.body.ok, true);
  const plan = accept.body.data.plan;
  assert.equal(plan.source, 'ai_agent');
  assert.equal(plan.confirmed, true);
  assert.equal(accept.body.data.task.accepted_plan_id, plan.id);

  const afterInv = (await json('/api/ingredients')).body.data;
  const afterStock = afterInv.find((i) => i.name === used.name && i.unit === used.unit);
  assert.ok(afterStock.quantity < stock.quantity || afterStock.status !== 'available', '库存应被扣减');

  const again = await json(`/api/ai/tasks/${task.id}/accept`, { method: 'POST', body: '{}' });
  assert.equal(again.res.status, 409);
  assert.equal(again.body.error.code, 'ALREADY_ACCEPTED');
});

test('E2E-03 模型拒绝：failed + AI_DECLINED，保留问题清单供页面展示', async () => {
  await resetData();
  const created = await createTask('帮我用现有食材做一桌菜', 'decline');
  const task = await waitTask(created.id);
  assert.equal(task.status, 'failed');
  assert.equal(task.error.code, 'AI_DECLINED');
  assert.equal(task.error.retryable, true);
  assert.equal(task.error.fallback, 'rule_plan');
  assert.ok(task.issues.some((i) => i.code === 'MODEL_DECLINED'), '应保留模型拒答原因');
});

test('E2E-04 模型超时：failed + AI_TIMEOUT，提示可重试或降级', async () => {
  await resetData();
  const created = await createTask('用青菜做一道快手菜', 'timeout');
  const task = await waitTask(created.id);
  assert.equal(task.status, 'failed');
  assert.equal(task.error.code, 'AI_TIMEOUT');
  assert.equal(task.error.retryable, true);
  assert.equal(task.error.detail, 'LLM_TIMEOUT');
});

test('E2E-05 输出复核失败：缺 servings 被 S8 拦下，返回 MISSING_SERVINGS 证据', async () => {
  await resetData();
  const created = await createTask('用临期食材做两人份晚饭', 'checkfail');
  const task = await waitTask(created.id);
  assert.equal(task.status, 'failed');
  assert.equal(task.error.code, 'AI_OUTPUT_INVALID');
  assert.ok(task.issues.some((i) => i.code === 'MISSING_SERVINGS'), '应给出具体的复核失败项');
  assert.ok(task.error.hint.includes('servings'), '提示应能定位到具体字段');
});

test('E2E-06 输出无法解析：AI_PARSE_FAILED，可重试', async () => {
  await resetData();
  const created = await createTask('随便来个菜', 'invalid');
  const task = await waitTask(created.id);
  assert.equal(task.status, 'failed');
  assert.equal(task.error.code, 'AI_PARSE_FAILED');
  assert.equal(task.error.detail, 'parse_failed');
});

test('E2E-07 取消：立即 cancelled；迟到结果只留档、不覆盖状态', async () => {
  await resetData();
  const created = await createTask('用临期豆腐做个慢菜', 'late');
  await new Promise((r) => setTimeout(r, 120));
  const cancelRes = await json(`/api/ai/tasks/${created.id}/cancel`, { method: 'POST', body: '{}' });
  assert.equal(cancelRes.body.ok, true);
  assert.equal(cancelRes.body.data.status, 'cancelled');
  assert.ok(cancelRes.body.data.note.includes('迟到'));

  const now = await getTask(created.id);
  assert.equal(now.status, 'cancelled');

  // mock late 在 2.4s 后返回；等待后状态必须仍是 cancelled，结果进 late_result
  await new Promise((r) => setTimeout(r, 3000));
  const later = await getTask(created.id);
  assert.equal(later.status, 'cancelled', '迟到结果不能把状态改回 succeeded');
  assert.ok(later.late_result, '迟到结果应留档');
  assert.ok(later.late_result_at);
});

test('E2E-08 重复提交：同一 request_id 只建一条任务，连点不重复计费', async () => {
  await resetData();
  const rid = 'e2e-dedupe-001';
  const a = await createTask('用番茄和鸡蛋做菜', 'slow', rid);
  const b = await createTask('用番茄和鸡蛋做菜', 'slow', rid);
  assert.equal(b.id, a.id, '同一 request_id 应返回同一任务');
  assert.equal(b.deduped, true);

  const list = (await json('/api/ai/tasks?limit=50')).body.data;
  assert.equal(list.filter((t) => t.id === a.id).length, 1);
  await waitTask(a.id);
});

test('E2E-09 两个任务交错执行：各自结果不串台', async () => {
  await resetData();
  const slow = await createTask('用临期食材做一个需要等待的菜', 'slow');
  const fast = await createTask('用鸡蛋做一个快手菜', 'ok');
  assert.notEqual(slow.id, fast.id, '不同问题应创建不同任务');

  const fastDone = await waitTask(fast.id);
  assert.equal(fastDone.status, 'succeeded');
  const slowDone = await waitTask(slow.id);
  assert.equal(slowDone.status, 'succeeded');
  assert.ok(fastDone.finished_at <= slowDone.finished_at, 'ok 应比 slow 先完成');
  assert.ok(slowDone.result.title && fastDone.result.title, '两个任务都要有各自结果');
});

test('E2E-10 刷新恢复：按 id 与列表都能取回已完成任务与结果', async () => {
  await resetData();
  const created = await createTask('用豆腐做个简单的菜', 'ok');
  const done = await waitTask(created.id);
  assert.equal(done.status, 'succeeded');

  // 模拟浏览器刷新：重新 GET
  const reload = await getTask(created.id);
  assert.equal(reload.status, 'succeeded');
  assert.equal(reload.result.title, done.result.title);
  const list = (await json('/api/ai/tasks?limit=10')).body.data;
  assert.ok(list.some((t) => t.id === created.id), '列表应包含该任务（含状态与摘要）');
});

test('E2E-11 非法输入：空问题与超长问题都返回 400 VALIDATION_ERROR', async () => {
  const empty = await json('/api/ai/tasks', { method: 'POST', body: JSON.stringify({ question: '  ' }) });
  assert.equal(empty.res.status, 400);
  assert.equal(empty.body.error.code, 'VALIDATION_ERROR');

  const long = await json('/api/ai/tasks', { method: 'POST', body: JSON.stringify({ question: '菜'.repeat(201) }) });
  assert.equal(long.res.status, 400);
  assert.equal(long.body.error.code, 'VALIDATION_ERROR');
});

test('E2E-12 僵尸任务恢复：重启后残留的 running 任务被标记 STALE_TASK', async () => {
  const db = new DatabaseSync(testDb);
  try {
    const old = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    db.prepare(
      "INSERT INTO ai_tasks (id, question, status, variant, created_at) VALUES ('AIT-stale-e2e', '旧任务', 'running', 'v2', ?)"
    ).run(old);
  } finally {
    db.close();
  }
  const list = (await json('/api/ai/tasks?limit=50')).body.data;
  const stale = list.find((t) => t.id === 'AIT-stale-e2e');
  assert.ok(stale, '列表应包含该行');
  assert.equal(stale.status, 'failed');
  assert.equal(stale.error.code, 'STALE_TASK');
  assert.equal(stale.error.retryable, true);
});

test('E2E-13 人工修改后采纳：计划标题与步骤采用用户修改后的内容', async () => {
  await resetData();
  const created = await createTask('用青菜做个汤', 'ok');
  const task = await waitTask(created.id);
  assert.equal(task.status, 'succeeded');

  const patched = await json(`/api/ai/tasks/${task.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title: '我改过的青菜汤', steps: ['洗菜', '烧水', '下锅', '调味'] }),
  });
  assert.equal(patched.res.status, 200);
  assert.equal(patched.body.data.result.title, '我改过的青菜汤');

  const accept = await json(`/api/ai/tasks/${task.id}/accept`, { method: 'POST', body: '{}' });
  assert.equal(accept.body.data.plan.title, '我改过的青菜汤');
  assert.deepEqual(accept.body.data.plan.steps, ['洗菜', '烧水', '下锅', '调味']);
});

test('E2E-14 已采纳任务不能再重试：返回 409，避免同一消耗写两遍', async () => {
  const task = await getTask((await createTask('用番茄做个菜', 'ok')).id);
  const done = await waitTask(task.id);
  await json(`/api/ai/tasks/${done.id}/accept`, { method: 'POST', body: '{}' });
  const retry = await json(`/api/ai/tasks/${done.id}/retry`, { method: 'POST', body: '{}' });
  assert.equal(retry.res.status, 409);
  assert.equal(retry.body.error.code, 'ALREADY_ACCEPTED');
});
