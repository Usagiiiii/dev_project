/**
 * AI 任务服务（实验8 2.1 / 2.3 / 2.4）
 *
 * 职责：把实验7 的 Agent 原型（runAgentTask）包装成「可持久化、可取消、可重试、
 * 可被用户修改并采纳」的后台任务，供 Web 页面调用。
 *
 * 关键设计：
 * 1) 状态机：queued → running → succeeded | failed | cancelled；dismissed 为用户主动放弃。
 *    accepted_plan_id / accepted_at 单独记录「采纳」，不改变 status（采纳是业务结果，不是运行状态）。
 * 2) 幂等：request_id 唯一，重复提交返回同一任务；同问题的在跑任务 15 秒内复用，避免连点重复计费。
 * 3) 取消只在步骤边界生效：harness 每步顶部检查 shouldStop；已发出的单次模型调用无法中止，
 *    其结果写 late_result_json 而不覆盖 cancelled 状态（2.3 如实说明）。
 * 4) 信任边界：生成阶段 deferConsumption=true，Agent 不写库存；用户点「采纳」后由
 *    confirmPlan 做二次校验（过敏 / 库存变化）并在事务中扣减。
 * 5) 错误映射：内部状态 → 用户可读提示 + 是否可重试 + 降级动作（rule_plan），见 ERROR_MAP。
 */
import fs from 'node:fs';
import { getDb } from '../db.js';import { AppError } from '../middleware/errorHandler.js';
import { log } from '../middleware/logger.js';
import { runAgentTask } from './harness.js';
import { LLMError } from './modelClient.js';
import { getPreferences } from './preferenceService.js';
import { confirmPlan } from './planService.js';
import { listIngredients } from './inventoryService.js';
import { loadKnowledgeBase } from './knowledgeBase.js';
import { DEFAULT_VARIANT as CONFIG_DEFAULT_VARIANT, VARIANTS } from '../config/aiConfig.js';
import { summarizeQuestion } from './redact.js';

const DEFAULT_VARIANT = CONFIG_DEFAULT_VARIANT;
const DEDUPE_WINDOW_MS = 15_000;
const STALE_MS = Number(process.env.AI_TASK_STALE_MS || 10 * 60 * 1000);
const MAX_QUESTION_LEN = 200;
const REQUEST_ID_RE = /^[A-Za-z0-9._:-]{1,80}$/;
/** 不可见控制字符与双向文本控制符：会污染日志、伪造行、干扰前端展示，入口直接拒绝 */
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E]/;
const POLL_RESULT_FIELDS = ['title', 'servings', 'cooking_minutes', 'reason', 'steps', 'used_items', 'references', 'notes'];

/** 只接受登记过的 Agent 版本，未知版本直接报错（避免客户端随意切配置） */
function normalizeVariant(variant) {
  if (variant === undefined || variant === null || variant === '') return DEFAULT_VARIANT;
  const key = String(variant).toLowerCase();
  if (!VARIANTS[key]) throw new AppError(400, 'INVALID_VARIANT', `不支持的 Agent 版本：${key}`);
  return key;
}

/** 内存取消标记：DB 状态为准，这里只是让 harness 的 shouldStop 不必每步读库 */
const cancelFlags = new Map();

const nowIso = () => new Date().toISOString();
const newTaskId = () => `AIT-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/* ------------------------------------------------------------------ */
/* 错误映射（2.4 错误提示与降级策略）                                   */
/* ------------------------------------------------------------------ */
const ERROR_MAP = {
  VALIDATION_ERROR: { message: '问题描述不能为空，且不超过 200 字', retryable: false, action: 'edit_question' },
  AI_TIMEOUT: { message: '模型响应超时，可重试一次，或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_NETWORK: { message: '模型服务连接失败，请检查网络后重试，或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_NOT_CONFIGURED: { message: '模型未配置（.env 缺少 LLM_API_URL / LLM_API_KEY / LLM_MODEL），请改用规则方案', retryable: false, action: 'rule_plan' },
  AI_SERVICE_ERROR: { message: '模型服务暂时不可用，请稍后重试，或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_QUOTA: { message: '模型接口拒绝请求（配额或权限不足，常见于免费额度用尽 HTTP 403），请充值或更换密钥，或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_BAD_RESPONSE: { message: '模型返回格式异常，可重试，或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_DECLINED: { message: '模型判断当前库存/偏好下无法给出安全方案，可调整库存或偏好后重试，或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_OUTPUT_INVALID: { message: 'AI 给出的方案未通过自动复核（库存/过敏/份量/时间/引用），可重试，或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_PARSE_FAILED: { message: 'AI 连续多次输出无法解析，请重试或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_STEP_LIMIT: { message: 'AI 在限定步数内未收敛，请换个更明确的任务描述，或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_TASK_TIMEOUT: { message: 'AI 任务超过总时限未完成，请重试或改用规则方案', retryable: true, action: 'rule_plan' },
  AI_INTERNAL_ERROR: { message: 'AI 服务内部错误，请稍后重试', retryable: true, action: 'rule_plan' },
  STALE_TASK: { message: '服务重启或任务中断，请重新发起', retryable: true, action: 'retry' },
  TASK_NOT_FOUND: { message: '任务不存在或已被清理', retryable: false, action: 'new_task' },
  TASK_NOT_FINISHED: { message: '任务仍在处理中，请等待结束或先取消', retryable: false, action: 'wait' },
  TASK_NOT_SUCCEEDED: { message: '只有已成功的任务才能采纳', retryable: false, action: 'new_task' },
  ALREADY_ACCEPTED: { message: '该方案已采纳并写入库存，请勿重复扣减', retryable: false, action: 'view_plan' },
  STOCK_CHANGED: { message: '库存已变化（数量不足或状态改变），请重新生成方案', retryable: true, action: 'retry' },
  ALLERGEN_CONFLICT: { message: '方案与过敏原冲突，禁止采纳', retryable: false, action: 'edit_preferences' },
  ALREADY_CONFIRMED: { message: '方案已确认，请勿重复扣减', retryable: false, action: 'view_plan' },
  TASK_TERMINAL: { message: '任务已结束（已取消或已放弃），不能继续此操作', retryable: false, action: 'new_task' },
};

function errorPayload(code, detail = null, extra = {}) {
  const base = ERROR_MAP[code] || { message: '未知错误', retryable: true, action: 'retry' };
  return { code, message: base.message, retryable: base.retryable, fallback: base.action, detail: detail || null, ...extra };
}

/* ------------------------------------------------------------------ */
/* 行 ↔ 对象                                                           */
/* ------------------------------------------------------------------ */
function parseJson(text, fallback = null) {
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function rowToTask(row) {
  if (!row) return null;
  return {
    id: row.id,
    request_id: row.request_id,
    question: row.question,
    status: row.status,
    variant: row.variant,
    mock: row.mock || null,
    created_at: row.created_at,
    started_at: row.started_at,
    finished_at: row.finished_at,
    cancelled_at: row.cancelled_at,
    dismissed_at: row.dismissed_at,
    accepted_plan_id: row.accepted_plan_id ? Number(row.accepted_plan_id) : null,
    accepted_at: row.accepted_at,
    retry_of: row.retry_of || null,
    edited_at: row.edited_at || null,
    elapsed_ms: row.elapsed_ms,
    model: row.model,
    usage: {
      prompt_tokens: row.prompt_tokens || 0,
      completion_tokens: row.completion_tokens || 0,
      total_tokens: row.total_tokens || 0,
      calls: row.calls || 0,
    },
    result: parseJson(row.result_json, null),
    issues: parseJson(row.issues_json, []),
    error: parseJson(row.error_json, null),
    late_result: parseJson(row.late_result_json, null),
    late_result_at: row.late_result_at || null,
    log_path: row.log_path || null,
  };
}

function getRow(id) {
  return getDb().prepare('SELECT * FROM ai_tasks WHERE id = ?').get(id);
}

/* ------------------------------------------------------------------ */
/* 查询                                                               */
/* ------------------------------------------------------------------ */
export function getTask(id) {
  const row = getRow(id);
  if (!row) throw new AppError(404, 'TASK_NOT_FOUND', `AI 任务 ${id} 不存在`);
  return rowToTask(row);
}

/** 列表（供页面刷新后恢复）。同时做一次僵尸任务回收。 */
export function listTasks({ limit = 10 } = {}) {
  recoverStaleTasks();
  const rows = getDb()
    .prepare('SELECT * FROM ai_tasks ORDER BY created_at DESC LIMIT ?')
    .all(Math.max(1, Math.min(Number(limit) || 10, 50)));
  return rows.map(rowToTask);
}

/** 服务重启 / 进程被杀时，queued|running 的任务实际已无人推进 → 标记失败并给出可重试提示 */
export function recoverStaleTasks() {
  const cutoff = new Date(Date.now() - STALE_MS).toISOString();
  const rows = getDb()
    .prepare("SELECT id, status, created_at FROM ai_tasks WHERE status IN ('queued','running') AND created_at < ?")
    .all(cutoff);
  if (rows.length === 0) return 0;
  const upd = getDb().prepare(
    `UPDATE ai_tasks SET status = 'failed', finished_at = ?, error_json = ?, issues_json = ?
     WHERE id = ? AND status IN ('queued','running')`
  );
  const payload = JSON.stringify(errorPayload('STALE_TASK', null, { interrupted: true }));
  for (const r of rows) {
    upd.run(nowIso(), payload, JSON.stringify([{ code: 'STALE_TASK', message: '任务中断（服务重启或超时未推进）' }]), r.id);
    cancelFlags.set(r.id, true);
    log('warn', 'ai_task_stale', { id: r.id, created_at: r.created_at });
  }
  return rows.length;
}

/** 清理策略：终态任务只保留最近 keep 条（默认 100），更早的连同结果一起删除；运行中的不清理 */
export function pruneTasks(keep = 100) {
  const db = getDb();
  const stale = db
    .prepare(
      `SELECT id FROM ai_tasks WHERE status NOT IN ('queued','running')
       ORDER BY created_at DESC LIMIT -1 OFFSET ?`
    )
    .all(Math.max(0, Number(keep) || 0));
  if (stale.length === 0) return 0;
  const del = db.prepare('DELETE FROM ai_tasks WHERE id = ?');
  for (const r of stale) del.run(r.id);
  log('info', 'ai_task_pruned', { removed: stale.length, keep });
  return stale.length;
}

/* ------------------------------------------------------------------ */
/* 创建与后台执行                                                      */
/* ------------------------------------------------------------------ */
export function createTask({ question, requestId = null, mock = null, variant = DEFAULT_VARIANT } = {}) {
  const cleaned = String(question || '').trim();
  if (!cleaned) throw new AppError(400, 'VALIDATION_ERROR', '问题描述不能为空');
  if (cleaned.length > MAX_QUESTION_LEN) {
    throw new AppError(400, 'VALIDATION_ERROR', `问题描述不能超过 ${MAX_QUESTION_LEN} 字（当前 ${cleaned.length} 字）`);
  }
  if (CONTROL_RE.test(cleaned)) {
    throw new AppError(400, 'VALIDATION_ERROR', '问题描述包含不可见控制字符，请改为普通文本');
  }
  if (requestId && !REQUEST_ID_RE.test(String(requestId))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'request_id 只允许字母、数字与 . _ : -，且不超过 80 字符');
  }
  // 版本白名单：未知版本不允许写入任务，避免绕过配置约束
  const safeVariant = normalizeVariant(variant);

  const db = getDb();

  // 1) 同一 request_id 重复提交 → 直接返回原任务（前端网络重试 / 双击）
  if (requestId) {
    const dup = db.prepare('SELECT * FROM ai_tasks WHERE request_id = ?').get(String(requestId));
    if (dup) return { ...rowToTask(dup), deduped: true };
  }

  // 2) 同一问题已有任务在跑（15 秒内）→ 复用，避免重复计费
  const running = db
    .prepare("SELECT * FROM ai_tasks WHERE question = ? AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1")
    .get(cleaned);
  if (running) {
    const age = Date.now() - new Date(running.created_at).getTime();
    if (Number.isFinite(age) && age >= 0 && age < DEDUPE_WINDOW_MS) {
      return { ...rowToTask(running), deduped: true };
    }
  }

  const id = newTaskId();
  const createdAt = nowIso();
  db.prepare(
    `INSERT INTO ai_tasks (id, request_id, question, status, variant, mock, created_at)
     VALUES (?, ?, ?, 'queued', ?, ?, ?)`
  ).run(id, requestId ? String(requestId) : null, cleaned, safeVariant, mock ? String(mock) : null, createdAt);
  log('info', 'ai_task_created', { id, question: summarizeQuestion(cleaned), variant: safeVariant, mock: mock || 'real' });

  const task = rowToTask(getRow(id));
  // 立即返回 202，后台推进（不阻塞 HTTP 请求）
  setImmediate(() => {
    runTask(task).catch((err) => {
      log('error', 'ai_task_run_crash', { id, error: err.message });
      finishFailed(id, errorPayload('AI_INTERNAL_ERROR', err.message), []);
    });
  });
  return { ...task, deduped: false };
}

/** 结果对外形态：只暴露页面需要的字段，附可编辑标记与证据路径 */
function buildResultPayload(run) {
  const final = run.final || {};
  const result = {};
  for (const key of POLL_RESULT_FIELDS) {
    if (final[key] !== undefined) result[key] = final[key];
  }
  result.servings = Number.isFinite(Number(final.servings)) ? Number(final.servings) : null;
  result.cooking_minutes = Number.isFinite(Number(final.cooking_minutes)) ? Number(final.cooking_minutes) : null;
  result.variant = run.variant;
  result.elapsed_ms = run.elapsed_ms;
  result.total_steps = run.total_steps;
  result.usage = run.usage || null;
  result.log_path = run.log_path || null;
  result.editable = true;
  return result;
}

function mapRunFailure(run) {
  const issues = run.success_issues || [];
  if (run.status === 'llm_failed') {
    const last = [...(run.steps || [])].reverse().find((s) => s.kind === 'llm_error');
    const code = last?.error_code || 'LLM_UNKNOWN';
    const mapped =
      code === 'LLM_TIMEOUT'
        ? 'AI_TIMEOUT'
        : code === 'LLM_NETWORK_ERROR'
          ? 'AI_NETWORK'
          : code === 'LLM_NOT_CONFIGURED'
            ? 'AI_NOT_CONFIGURED'
            : code === 'LLM_HTTP_ERROR'
              ? /403|quota|insufficient/i.test(last?.message || '')
                ? 'AI_QUOTA'
                : 'AI_SERVICE_ERROR'
              : code === 'LLM_BAD_RESPONSE'
                ? 'AI_BAD_RESPONSE'
                : 'AI_SERVICE_ERROR';
    return errorPayload(mapped, code, { issues, hint: last?.message ? String(last.message).slice(0, 220) : null });
  }
  if (run.status === 'parse_failed') return errorPayload('AI_PARSE_FAILED', 'parse_failed', { issues });
  if (run.status === 'max_steps_reached') return errorPayload('AI_STEP_LIMIT', 'max_steps_reached', { issues });
  if (run.status === 'total_timeout') return errorPayload('AI_TASK_TIMEOUT', 'total_timeout', { issues });
  if (run.status === 'harness_error') return errorPayload('AI_INTERNAL_ERROR', run.reason || 'harness_error', { issues });
  if (issues.some((i) => i.code === 'MODEL_DECLINED')) {
    return errorPayload('AI_DECLINED', `MODEL_DECLINED ${issues[0]?.message || ''}`.trim(), { issues });
  }
  return errorPayload('AI_OUTPUT_INVALID', run.status, {
    issues,
    hint: issues.map((i) => i.message).join('；'),
  });
}

function isCancelled(id) {
  if (cancelFlags.get(id)) return true;
  const row = getRow(id);
  return !!row && (row.status === 'cancelled' || row.status === 'dismissed');
}

function finishFailed(id, error, issues) {
  const db = getDb();
  db.prepare(
    `UPDATE ai_tasks SET status = 'failed', finished_at = ?, error_json = ?, issues_json = ?, elapsed_ms = COALESCE(elapsed_ms, ?)
     WHERE id = ? AND status IN ('queued','running')`
  ).run(nowIso(), JSON.stringify(error), JSON.stringify(issues), null, id);
  log('warn', 'ai_task_failed', { id, code: error.code });
}

async function runTask(task) {
  const db = getDb();
  db.prepare("UPDATE ai_tasks SET status = 'running', started_at = ? WHERE id = ? AND status = 'queued'").run(nowIso(), task.id);
  log('info', 'ai_task_started', { id: task.id, question: summarizeQuestion(task.question) });

  const llmOverride = buildMock(task.mock);
  let run;
  try {
    run = await runAgentTask(task.question, {
      variant: task.variant || DEFAULT_VARIANT,
      deferConsumption: true,
      llmOverride,
      shouldStop: () => isCancelled(task.id),
    });
  } catch (err) {
    finishFailed(task.id, errorPayload('AI_INTERNAL_ERROR', err.message), []);
    return;
  }

  const result = buildResultPayload(run);
  const usage = run.usage || {};
  const baseUpdate = {
    elapsed_ms: run.elapsed_ms,
    prompt_tokens: usage.prompt_tokens || 0,
    completion_tokens: usage.completion_tokens || 0,
    total_tokens: usage.total_tokens || 0,
    calls: usage.calls || 0,
    log_path: run.log_path || null,
  };
  const model = parseJsonSafeLog(run.log_path)?.model || null;

  // 取消 / 放弃后到达的结果：只留档，不覆盖用户已看到的状态（迟到结果）
  if (isCancelled(task.id)) {
    db.prepare(
      `UPDATE ai_tasks SET late_result_json = ?, late_result_at = ?, elapsed_ms = ?, prompt_tokens = ?, completion_tokens = ?, total_tokens = ?, calls = ?, log_path = ?, model = ?
       WHERE id = ?`
    ).run(
      JSON.stringify(result),
      nowIso(),
      baseUpdate.elapsed_ms,
      baseUpdate.prompt_tokens,
      baseUpdate.completion_tokens,
      baseUpdate.total_tokens,
      baseUpdate.calls,
      baseUpdate.log_path,
      model,
      task.id
    );
    log('info', 'ai_task_late_result', { id: task.id, run_status: run.status, success: run.success });
    return;
  }

  if (run.status === 'completed' && run.success) {
    db.prepare(
      `UPDATE ai_tasks SET status = 'succeeded', finished_at = ?, result_json = ?, issues_json = '[]', error_json = NULL,
       elapsed_ms = ?, prompt_tokens = ?, completion_tokens = ?, total_tokens = ?, calls = ?, log_path = ?, model = ?
       WHERE id = ? AND status = 'running'`
    ).run(
      nowIso(),
      JSON.stringify(result),
      baseUpdate.elapsed_ms,
      baseUpdate.prompt_tokens,
      baseUpdate.completion_tokens,
      baseUpdate.total_tokens,
      baseUpdate.calls,
      baseUpdate.log_path,
      model,
      task.id
    );
    log('info', 'ai_task_succeeded', { id: task.id, elapsed_ms: run.elapsed_ms, steps: run.total_steps });
    return;
  }

  // 失败 / 取消（harness 返回 cancelled 但 DB 仍是 running 的兜底）
  if (run.status === 'cancelled') {
    db.prepare("UPDATE ai_tasks SET status = 'cancelled', cancelled_at = ?, finished_at = ?, log_path = ? WHERE id = ? AND status = 'running'").run(
      nowIso(),
      nowIso(),
      run.log_path || null,
      task.id
    );
    log('info', 'ai_task_cancelled', { id: task.id });
    return;
  }

  const err = mapRunFailure(run);
  db.prepare(
    `UPDATE ai_tasks SET status = 'failed', finished_at = ?, error_json = ?, issues_json = ?, result_json = NULL,
     elapsed_ms = ?, prompt_tokens = ?, completion_tokens = ?, total_tokens = ?, calls = ?, log_path = ?, model = ?
     WHERE id = ? AND status = 'running'`
  ).run(
    nowIso(),
    JSON.stringify(err),
    JSON.stringify(run.success_issues || []),
    baseUpdate.elapsed_ms,
    baseUpdate.prompt_tokens,
    baseUpdate.completion_tokens,
    baseUpdate.total_tokens,
    baseUpdate.calls,
    baseUpdate.log_path,
    model,
    task.id
  );
  log('warn', 'ai_task_failed', { id: task.id, code: err.code, run_status: run.status });
}

function parseJsonSafeLog(logPath) {
  try {
    // 只读回日志里的 model 字段（不读消息全文），用于页面展示「本次使用哪个模型」
    return JSON.parse(fs.readFileSync(logPath, 'utf8'));
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 取消 / 重试 / 放弃                                                  */
/* ------------------------------------------------------------------ */
export function cancelTask(id) {
  const task = getTask(id);
  if (task.status === 'succeeded') throw new AppError(409, 'TASK_TERMINAL', '任务已完成，无需取消；如需作废可点击「放弃」');
  if (task.status !== 'queued' && task.status !== 'running') throw new AppError(409, 'TASK_TERMINAL', '任务已结束，不能取消');
  cancelFlags.set(id, true);
  getDb()
    .prepare("UPDATE ai_tasks SET status = 'cancelled', cancelled_at = ?, finished_at = ? WHERE id = ? AND status IN ('queued','running')")
    .run(nowIso(), nowIso(), id);
  log('info', 'ai_task_cancel_requested', { id });
  // 提示语要如实：已发出的单次模型调用不能中断，结果将以「迟到结果」留档
  return { ...getTask(id), note: '已取消。正在进行的单次模型调用无法立即中断，其返回结果会记为「迟到结果」，只做留档、不覆盖本次状态。' };
}

export function dismissTask(id) {
  const task = getTask(id);
  if (task.accepted_plan_id) throw new AppError(409, 'ALREADY_ACCEPTED', '方案已采纳并扣减库存，不能再放弃');
  if (!['succeeded', 'failed', 'cancelled'].includes(task.status)) {
    throw new AppError(409, 'TASK_NOT_FINISHED', '任务尚未结束，请先取消');
  }
  getDb().prepare("UPDATE ai_tasks SET status = 'dismissed', dismissed_at = ? WHERE id = ?").run(nowIso(), id);
  cancelFlags.set(id, true);
  log('info', 'ai_task_dismissed', { id });
  return getTask(id);
}

/**
 * 重试：不复制旧结果，而是新建一条同问题任务（新的 request_id 由调用方生成）。
 * 已采纳的任务禁止重试，避免同一次消耗被写两遍。
 */
export function retryTask(id, { requestId = null, mock = null, variant = null } = {}) {
  const task = getTask(id);
  if (task.accepted_plan_id) throw new AppError(409, 'ALREADY_ACCEPTED', '该方案已采纳并扣减库存，不能再次重试生成');
  if (task.status === 'queued' || task.status === 'running') {
    throw new AppError(409, 'TASK_NOT_FINISHED', '任务仍在处理中，请等待结束或先取消');
  }
  const created = createTask({
    question: task.question,
    requestId: requestId || `retry-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    mock,
    variant: variant || task.variant || DEFAULT_VARIANT,
  });
  getDb().prepare('UPDATE ai_tasks SET retry_of = ? WHERE id = ?').run(id, created.id);
  log('info', 'ai_task_retried', { from: id, to: created.id });
  return created;
}

/* ------------------------------------------------------------------ */
/* 人工修改与采纳                                                      */
/* ------------------------------------------------------------------ */
export function updateTaskResult(id, patch = {}) {
  const task = getTask(id);
  if (task.status !== 'succeeded') throw new AppError(409, 'TASK_NOT_SUCCEEDED', '只有成功的任务才能修改方案');
  if (task.accepted_plan_id) throw new AppError(409, 'ALREADY_ACCEPTED', '方案已采纳，不能再修改');

  const result = { ...(task.result || {}) };
  if (patch.title !== undefined) {
    const title = String(patch.title).trim();
    if (!title) throw new AppError(400, 'VALIDATION_ERROR', '菜名不能为空');
    if (title.length > 40) throw new AppError(400, 'VALIDATION_ERROR', '菜名不超过 40 字');
    result.title = title;
  }
  if (patch.steps !== undefined) {
    const steps = Array.isArray(patch.steps) ? patch.steps : String(patch.steps).split(/\r?\n/);
    const cleaned = steps.map((s) => String(s).trim()).filter(Boolean).slice(0, 8);
    if (cleaned.length === 0) throw new AppError(400, 'VALIDATION_ERROR', '步骤至少保留 1 条');
    if (cleaned.some((s) => s.length > 120)) throw new AppError(400, 'VALIDATION_ERROR', '单条步骤不超过 120 字');
    if (!result.title) throw new AppError(400, 'VALIDATION_ERROR', '请先填写菜名');
    result.steps = cleaned;
  }
  if (patch.notes !== undefined) result.notes = String(patch.notes).slice(0, 200);
  if (patch.cooking_minutes !== undefined) {
    const minutes = Number(patch.cooking_minutes);
    const prefs = getPreferences();
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 240) throw new AppError(400, 'VALIDATION_ERROR', '烹饪时间需为 1~240 分钟');
    if (prefs.max_minutes && minutes > prefs.max_minutes) {
      throw new AppError(400, 'VALIDATION_ERROR', `烹饪时间不能超过你的上限 ${prefs.max_minutes} 分钟`);
    }
    result.cooking_minutes = minutes;
  }
  // 用量与食材不允许在页面随意改：库存一致性必须由「采纳」时的二次校验保证
  if (patch.used_items !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', '食材用量不支持手工修改，请重新生成方案');
  }

  getDb()
    .prepare("UPDATE ai_tasks SET result_json = ?, edited_at = ? WHERE id = ?")
    .run(JSON.stringify(result), nowIso(), id);
  log('info', 'ai_task_edited', { id, title: result.title });
  return getTask(id);
}

export function acceptTask(id, { consume = true } = {}) {
  const task = getTask(id);
  if (task.status !== 'succeeded' || !task.result) throw new AppError(409, 'TASK_NOT_SUCCEEDED', '只有成功的任务才能采纳');
  if (task.accepted_plan_id) {
    throw new AppError(409, 'ALREADY_ACCEPTED', `方案已采纳为计划 #${task.accepted_plan_id}，请勿重复扣减`);
  }

  const final = task.result;
  const current = listIngredients();
  const usedItems = [];
  for (const u of final.used_items || []) {
    const hit = current.find(
      (i) => i.name === u.name && i.unit === u.unit && i.status === 'available' && i.life_level !== 'expired' && i.life_level !== 'needs_confirm'
    );
    if (!hit) throw new AppError(409, 'STOCK_CHANGED', `食材「${u.name}${u.unit}」已不可用，请重新生成方案`);
    if (Number(u.quantity) > Number(hit.quantity)) {
      throw new AppError(409, 'STOCK_CHANGED', `食材「${u.name}」库存不足（需 ${u.quantity}${u.unit}，现有 ${hit.quantity}${u.unit}），请重新生成方案`);
    }
    usedItems.push({ ingredient_id: hit.id, name: hit.name, quantity: Number(u.quantity), unit: hit.unit });
  }
  if (usedItems.length === 0) throw new AppError(409, 'STOCK_CHANGED', '方案未包含任何可用食材，请重新生成');

  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO plans
       (title, reason, cooking_minutes, source, used_items_json, required_purchases_json, optional_purchases_json, steps_json)
       VALUES (?, ?, ?, 'ai_agent', ?, '[]', '[]', ?)`
    )
    .run(
      final.title,
      final.reason || `由 AI 任务 ${id} 生成，用户采纳`,
      Number(final.cooking_minutes) || 0,
      JSON.stringify(usedItems),
      JSON.stringify(final.steps || [])
    );
  const planId = Number(info.lastInsertRowid);
  db.prepare('UPDATE ai_tasks SET accepted_plan_id = ?, accepted_at = ? WHERE id = ?').run(planId, nowIso(), id);
  log('info', 'ai_task_accepted', { id, plan_id: planId, consume });

  // 复用实验4 的确认链路：过敏二次扫描 + 库存复核 + 事务扣减（失败时抛出 409）
  const confirmed = confirmPlan(planId, { consume });
  return { task: getTask(id), ...confirmed };
}

/* ------------------------------------------------------------------ */
/* 离线 mock（供 e2e 测试与课堂演示，不依赖网络）                        */
/* ------------------------------------------------------------------ */
/**
 * kind: ok | decline | timeout | network | invalid | checkfail | slow | late
 * - ok：按真实库存动态组装一个必然通过 S1~S8 的方案（份量=偏好人数、时间≤上限、必含临期）
 * - timeou / network：抛 LLMError，验证 2.4 的提示与降级
 * - invalid：非 JSON 输出，触发 parse_failed（连续 3 次）
 * - checkfail：缺 servings，触发 S8 MISSING_SERVINGS
 * - slow / late：延迟后成功，用于验证取消与迟到结果
 */
export function buildMock(kind) {
  if (!kind) return null;
  const delayMs = 1200;

  const makePlan = () => {
    const prefs = getPreferences();
    const inventory = listIngredients();
    const allergens = prefs.allergens || [];
    const usable = inventory.filter(
      (i) =>
        i.status === 'available' &&
        i.life_level !== 'expired' &&
        i.life_level !== 'needs_confirm' &&
        !allergens.some((a) => i.name.includes(a) || a.includes(i.name))
    );
    if (usable.length === 0) {
      return { final: { error: 'NO_SAFE_INGREDIENT', message: '当前库存没有可安全使用的食材（过期/待确认/过敏）' } };
    }
    const urgent = usable.filter((i) => i.life_level === 'warn' || i.life_level === 'critical');
    const picked = (urgent.length > 0 ? urgent : usable).slice(0, 3);
    const maxMinutes = Number(prefs.max_minutes) || 20;
    const chunks = loadKnowledgeBase().chunks || [];
    return {
      final: {
        title: `${picked[0].name}${picked[1] ? `配${picked[1].name}` : ''}家常做法`,
        servings: Number(prefs.servings) || 1,
        reason: `优先使用临期食材 ${picked.map((p) => p.name).join('、')}，在 ${maxMinutes} 分钟内完成`,
        cooking_minutes: Math.max(3, Math.min(maxMinutes, 15)),
        used_items: picked.map((i) => ({ name: i.name, quantity: Math.min(Number(i.quantity), 2), unit: i.unit })),
        steps: ['清洗并处理食材', '热锅下油，先炒主料', '加入配料翻炒并调味', '出锅装盘'],
        references: chunks.slice(0, 1).map((c) => c.id),
      },
    };
  };

  switch (kind) {
    case 'ok':
      return async () => JSON.stringify(makePlan());
    case 'decline':
      return async () =>
        JSON.stringify({ final: { error: 'MODEL_DECLINED', message: '库存均为过期或待确认状态，无法给出安全方案' } });
    case 'checkfail':
      return async () => {
        const plan = makePlan();
        if (plan.final && !plan.final.error) delete plan.final.servings;
        return JSON.stringify(plan);
      };
    case 'invalid':
      return async () => '抱歉，我这次没法按 JSON 输出，建议你再问一次。';
    case 'timeout':
      return async () => {
        throw new LLMError('LLM_TIMEOUT', '模型调用超时（模拟 120s 无响应）', { simulated: true });
      };
    case 'network':
      return async () => {
        throw new LLMError('LLM_NETWORK_ERROR', '网络请求失败：fetch failed（模拟）', { simulated: true });
      };
    case 'slow':
      return async () => {
        await new Promise((r) => setTimeout(r, delayMs));
        return JSON.stringify(makePlan());
      };
    case 'late':
      return async () => {
        await new Promise((r) => setTimeout(r, delayMs * 2));
        return JSON.stringify(makePlan());
      };
    default:
      return null;
  }
}
