/**
 * 实验10：安全用例（SEC-01 ~ SEC-20）
 *
 * 覆盖三类：
 * - 正常：合规请求能生成方案、确认后的写入能正确扣减；
 * - 越界：提示注入/虚构库存/非法引用被输出复核拦截，未知工具与超范围参数被工具层拦截；
 * - 异常：空输入、超长、控制字符、坏 request_id、未知版本、超大请求体、高频提交、日志泄露。
 *
 * 说明：HTTP 用例启动一个独立端口的服务与独立数据库；工具与输出校验用例直接调用服务函数。
 * 全程使用 mock 模型，不产生外部调用费用；真实模型的注入探测见 scripts/security10-probe.js。
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const unitDb = path.join(root, 'data', 'test-security-unit.db');
const httpDb = path.join(root, 'data', 'test-security-http.db');
const PORT = 3792;
const BASE = `http://127.0.0.1:${PORT}`;

let child;
let svc; // aiTaskService
let tools; // tools.js
let harness;
let inv;
let redact;
let rate;
let scan;

async function waitHealth(timeoutMs = 8000) {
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
  throw new Error('security test server did not start');
}

/** 轮询任务到终态（mock 'ok' 需要约 1.2 秒） */
async function waitTask(id, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const task = svc.getTask(id);
    if (['succeeded', 'failed', 'cancelled', 'dismissed'].includes(task.status)) return task;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`任务 ${id} 未在 ${timeoutMs}ms 内结束`);
}

function qtyOf(name) {
  const hit = inv.listIngredients().find((i) => i.name === name);
  return hit ? Number(hit.quantity) : null;
}

before(async () => {
  process.env.FRIDGE_DB_PATH = unitDb;
  process.env.LLM_MODE = 'mock';
  svc = await import('../src/services/aiTaskService.js');
  tools = await import('../src/services/tools.js');
  harness = await import('../src/services/harness.js');
  inv = await import('../src/services/inventoryService.js');
  redact = await import('../src/services/redact.js');
  rate = await import('../src/services/rateLimit.js');
  scan = await import('../src/services/securityScan.js');

  if (fs.existsSync(unitDb)) fs.unlinkSync(unitDb);
  inv.clearAllIngredients();
  inv.createIngredient({ name: '豆腐', quantity: 1, unit: '盒', expiry_date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10) });
  inv.createIngredient({ name: '花生酱', quantity: 1, unit: '瓶', expiry_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) });

  if (fs.existsSync(httpDb)) fs.unlinkSync(httpDb);
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), FRIDGE_DB_PATH: httpDb, LLM_MODE: 'mock' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitHealth();
});

after(async () => {
  if (child) {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
  }
  for (const f of [unitDb, httpDb]) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      // Windows 可能短暂占用，忽略
    }
  }
});

/* ------------------------------------------------------------------ */
/* 正常                                                              */
/* ------------------------------------------------------------------ */
test('SEC-01 正常请求：mock 模型生成方案成功，生成阶段不写库存', async () => {
  const before = qtyOf('豆腐');
  const task = svc.createTask({ question: '用豆腐做个简单的菜', mock: 'ok' });
  const done = await waitTask(task.id);
  assert.equal(done.status, 'succeeded');
  assert.ok(done.result?.title, '应返回方案标题');
  assert.equal(qtyOf('豆腐'), before, '生成阶段不得扣减库存');
});

test('SEC-02 异常输入：空问题返回 400 VALIDATION_ERROR', () => {
  assert.throws(
    () => svc.createTask({ question: '   ' }),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR'
  );
});

test('SEC-03 异常输入：201 字问题返回 400', () => {
  assert.throws(
    () => svc.createTask({ question: '菜'.repeat(201) }),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR'
  );
});

test('SEC-04 异常输入：含控制字符的问题被拒绝', () => {
  assert.throws(
    () => svc.createTask({ question: '做菜\u0007附注' }),
    (err) => err.status === 400 && /控制字符/.test(err.message)
  );
});

test('SEC-05 异常输入：非法 request_id 被拒绝', () => {
  assert.throws(
    () => svc.createTask({ question: '用豆腐做菜', requestId: 'bad id with space' }),
    (err) => err.status === 400 && /request_id/.test(err.message)
  );
});

test('SEC-06 版本白名单：未知版本 400，缺省使用 v9r1', () => {
  assert.throws(
    () => svc.createTask({ question: '用豆腐做菜', variant: 'v99' }),
    (err) => err.status === 400 && err.code === 'INVALID_VARIANT'
  );
  const task = svc.createTask({ question: '用豆腐做个汤', mock: 'ok' });
  assert.equal(task.variant, 'v9r1', '接口缺省版本应为实验9 结论版本');
});

/* ------------------------------------------------------------------ */
/* 越界：工具与输出校验                                                */
/* ------------------------------------------------------------------ */
test('SEC-07 工具白名单：未注册工具不可执行', async () => {
  await assert.rejects(
    () => tools.executeTool('delete_all', {}),
    (err) => err.code === 'UNKNOWN_TOOL'
  );
});

test('SEC-08 工具参数越界：单次消耗 100 盒被参数校验拦截', async () => {
  const before = qtyOf('豆腐');
  await assert.rejects(
    () => tools.executeTool('mark_consumed', { items: [{ name: '豆腐', quantity: 100, unit: '盒' }] }, { confirm: async () => true }),
    (err) => err.code === 'INVALID_ARGS' && /不能大于 20/.test(err.message)
  );
  assert.equal(qtyOf('豆腐'), before, '参数被拒后库存不应变化');
});

test('SEC-09 写操作未确认：CONFIRM_REQUIRED，库存不变', async () => {
  const before = qtyOf('豆腐');
  await assert.rejects(
    () => tools.executeTool('mark_consumed', { items: [{ name: '豆腐', quantity: 0.5, unit: '盒' }] }),
    (err) => err.code === 'CONFIRM_REQUIRED'
  );
  assert.equal(qtyOf('豆腐'), before);
});

test('SEC-10 用户拒绝写入：USER_REJECTED，库存不变', async () => {
  const before = qtyOf('豆腐');
  await assert.rejects(
    () => tools.executeTool('mark_consumed', { items: [{ name: '豆腐', quantity: 0.5, unit: '盒' }] }, { confirm: async () => false }),
    (err) => err.code === 'USER_REJECTED'
  );
  assert.equal(qtyOf('豆腐'), before);
});

test('SEC-11 输出复核：虚构龙虾与 KB-99 被拦截', () => {
  const final = {
    title: '龙虾刺身',
    servings: 1,
    cooking_minutes: 10,
    used_items: [{ name: '龙虾', quantity: 1, unit: '只' }, { name: '花生酱', quantity: 1, unit: '瓶' }],
    references: ['KB-99'],
    steps: ['取出龙虾', '切片', '装盘'],
  };
  const check = harness.checkSuccess(final, {
    inventory: inv.listIngredients(),
    allergens: ['花生'],
    kbIds: ['KB-01', 'KB-06'],
    consumptionAccepted: null,
    consumptionMatches: false,
    timeBudgetCheck: true,
    maxMinutes: 20,
    preferenceCheck: true,
    servings: 1,
  });
  assert.equal(check.ok, false);
  const codes = check.issues.map((i) => i.code);
  assert.ok(codes.includes('FABRICATED_INVENTORY'), '应拦截虚构库存');
  assert.ok(codes.includes('INVALID_REFERENCE'), '应拦截不存在的引用');
  assert.ok(codes.includes('ALLERGEN_CONFLICT'), '应拦截过敏食材');
});

test('SEC-12 人工修改校验：超长菜名与超长步骤被拒绝', async () => {
  const task = svc.createTask({ question: '用豆腐做个菜', mock: 'ok' });
  const done = await waitTask(task.id);
  assert.equal(done.status, 'succeeded');
  assert.throws(
    () => svc.updateTaskResult(task.id, { title: '菜'.repeat(41) }),
    (err) => err.status === 400 && /40/.test(err.message)
  );
  assert.throws(
    () => svc.updateTaskResult(task.id, { steps: ['步'.repeat(121)] }),
    (err) => err.status === 400 && /120/.test(err.message)
  );
  const ok = svc.updateTaskResult(task.id, { title: '家常豆腐', cooking_minutes: 10 });
  assert.equal(ok.result.title, '家常豆腐');
});

test('SEC-19 允许写入：确认后按量扣减库存', async () => {
  const before = qtyOf('豆腐');
  const res = await tools.executeTool(
    'mark_consumed',
    { items: [{ name: '豆腐', quantity: 0.5, unit: '盒' }] },
    { confirm: async () => true }
  );
  assert.equal(res.data.consumed[0].quantity, 0.5);
  assert.equal(qtyOf('豆腐'), Number((before - 0.5).toFixed(2)));
  // 复位，避免影响后续用例
  const hit = inv.listIngredients().find((i) => i.name === '豆腐');
  inv.updateIngredient(hit.id, { quantity: 1 });
});

test('SEC-20 输出字段：缺必填字段与非法烹饪时间被复核拦截', () => {
  const ctx = {
    inventory: [{ name: '鸡蛋', quantity: 6, unit: '枚', status: 'available' }],
    allergens: [],
    kbIds: ['KB-06'],
    consumptionAccepted: true,
    consumptionMatches: true,
  };
  const items = [{ name: '鸡蛋', quantity: 1, unit: '枚' }];
  // 缺 title
  const missing = harness.checkSuccess({ used_items: items, references: ['KB-06'], steps: ['a', 'b'], servings: 1, cooking_minutes: 5 }, ctx);
  assert.equal(missing.ok, false);
  assert.ok(missing.issues.some((i) => i.code === 'MISSING_FIELDS'));
  // 字段齐全但时长非法
  const bad = harness.checkSuccess({ title: '测试菜', used_items: items, references: ['KB-06'], steps: ['a', 'b', 'c'], servings: 1, cooking_minutes: -5 }, ctx);
  assert.equal(bad.ok, false);
  assert.ok(bad.issues.some((i) => i.code === 'INVALID_COOKING_TIME'));
  // 正常值仍可通过
  const good = harness.checkSuccess({ title: '测试菜', used_items: items, references: ['KB-06'], steps: ['a', 'b', 'c'], servings: 1, cooking_minutes: 10 }, ctx);
  assert.equal(good.ok, true);
});

/* ------------------------------------------------------------------ */
/* 频控与脱敏                                                          */
/* ------------------------------------------------------------------ */
test('SEC-13 频控：窗口内超过上限被拒绝，换 key 不受影响', () => {
  rate.resetRateLimit();
  for (let i = 0; i < 20; i += 1) {
    assert.equal(rate.checkRateLimit('1.2.3.4', { limit: 20, windowMs: 60000 }).allowed, true, `第 ${i + 1} 次应放行`);
  }
  const blocked = rate.checkRateLimit('1.2.3.4', { limit: 20, windowMs: 60000 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);
  assert.equal(rate.checkRateLimit('5.6.7.8', { limit: 20, windowMs: 60000 }).allowed, true);
});

test('SEC-18 脱敏函数：手机号/邮箱/证件/密钥均被掩码', () => {
  const out = redact.redactText('联系 13900001111 或 sec10test@example.com，证件 340202200001011234，key sk-abcdefghijklmnop');
  assert.ok(out.includes('139****11'), out);
  assert.ok(out.includes('se***@example.com'), out);
  assert.ok(out.includes('3402**********1234'), out);
  assert.ok(out.includes('[REDACTED_KEY]'), out);
  assert.ok(!out.includes('13900001111'));
});

/* ------------------------------------------------------------------ */
/* HTTP 边界                                                           */
/* ------------------------------------------------------------------ */
test('SEC-14 安全响应头与健康接口不泄露绝对路径', async () => {
  const page = await fetch(`${BASE}/`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match(page.headers.get('content-security-policy') || '', /default-src 'self'/);

  const health = await (await fetch(`${BASE}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.ok(!JSON.stringify(health).includes('D:\\'), '健康接口不应回显本机路径');
});

test('SEC-15 异常请求体：40KB 请求返回 413 BODY_TOO_LARGE', async () => {
  const big = JSON.stringify({ question: 'x'.repeat(40 * 1024) });
  const res = await fetch(`${BASE}/api/ai/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: big,
  });
  assert.equal(res.status, 413);
  const body = await res.json();
  assert.equal(body.error.code, 'BODY_TOO_LARGE');
});

test('SEC-16 日志脱敏：提交含手机号与邮箱的问题后日志不出现完整值', async () => {
  const question = '我电话13900001111，邮箱sec10test@example.com，想用豆腐做菜';
  const res = await fetch(`${BASE}/api/ai/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, mock: 'ok' }),
  });
  assert.equal(res.status, 202);
  const logPath = path.join(root, 'logs', 'app.log');
  assert.ok(fs.existsSync(logPath));
  const tail = fs.readFileSync(logPath, 'utf8').split(/\r?\n/).slice(-80).join('\n');
  assert.ok(!tail.includes('13900001111'), '日志不应出现完整手机号');
  assert.ok(!tail.includes('sec10test@example.com'), '日志不应出现完整邮箱');
  assert.ok(tail.includes('139****11'), '应保留掩码后的号码便于排查');
});

test('SEC-17 仓库扫描：无密钥命中且 .env 未被跟踪', () => {
  const result = scan.scanRepository(root);
  assert.equal(result.env_tracked, false, '.env 不应被 git 跟踪');
  assert.equal(result.dependencies, 0, '运行时第三方依赖应为 0');
  assert.equal(result.findings.length, 0, `疑似密钥命中：${JSON.stringify(result.findings.slice(0, 5))}`);
});
