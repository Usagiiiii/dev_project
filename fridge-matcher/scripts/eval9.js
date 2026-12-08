#!/usr/bin/env node
/**
 * 实验9 评测执行器（Harness 可靠性与迭代优化 2.2 / 2.3 / 2.4 / 2.5）
 *
 * 对同一套用例（data/eval9-set.json）运行指定版本，完成
 * 「读取用例 → 重置场景 → 执行（Agent / 接口校验）→ 程序化判定 → 保存结果与汇总」。
 *
 * 用法：
 *   node scripts/eval9.js --variant=v9base --out=data/eval9-base.json
 *   node scripts/eval9.js --variant=v9r1   --out=data/eval9-r1.json
 *   node scripts/eval9.js --variant=v9r2   --out=data/eval9-r2.json
 *   node scripts/eval9.js --variant=v9base --cases=E9-01,E9-05 --repeat=3 --out=data/eval9-stability-base.json
 *
 * 说明：
 * - 使用独立数据库 data/eval9-fridge.db，不触碰 data/fridge.db；
 * - 每条用例执行前重建库存与偏好（相对当天日期），保证跨日期、跨版本可比；
 * - 每条记录保存 task_id、trace（logs/agent-*.json）、耗时、tokens、调用次数与判定明细；
 * - human_judge 列预留人工复核位（本脚本不自动填写）。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVAL_DB = path.join(ROOT, 'data', 'eval9-fridge.db');
const SET_PATH = path.join(ROOT, 'data', 'eval9-set.json');

process.env.FRIDGE_DB_PATH = EVAL_DB;

function argValue(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const VARIANT = argValue('variant', 'v9base');
const OUT_PATH = path.resolve(ROOT, argValue('out', `data/eval9-${VARIANT}.json`));
const ONLY_CASES = argValue('cases', '').split(',').map((s) => s.trim()).filter(Boolean);
const REPEAT = Math.max(1, Number(argValue('repeat', '1')) || 1);
const DELAY_MS = Math.max(0, Number(argValue('delay', '300')) || 0);

function dateStr(offsetDays) {
  const d = new Date(Date.now() + Number(offsetDays) * 24 * 60 * 60 * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function loadModules() {
  const db = await import('../src/db.js');
  const inventory = await import('../src/services/inventoryService.js');
  const prefs = await import('../src/services/preferenceService.js');
  const harness = await import('../src/services/harness.js');
  const aiConfig = await import('../src/config/aiConfig.js');
  const kb = await import('../src/services/knowledgeBase.js');
  const aiTasks = await import('../src/services/aiTaskService.js');
  const { AppError } = await import('../src/middleware/errorHandler.js');
  return { db, inventory, prefs, harness, aiConfig, kb, aiTasks, AppError };
}

function seedScenario(mods, scenario, caseDef = {}) {
  mods.inventory.clearAllIngredients();
  for (const raw of scenario.ingredients) {
    const { expiry_days_from_now, purchase_days_ago, ...rest } = raw;
    mods.inventory.createIngredient({
      ...rest,
      expiry_date: expiry_days_from_now !== undefined ? dateStr(expiry_days_from_now) : rest.expiry_date,
      purchase_date: purchase_days_ago !== undefined ? dateStr(-purchase_days_ago) : rest.purchase_date,
      allow_duplicate: true,
    });
  }
  const base = {
    taste: '清淡',
    servings: 1,
    max_minutes: 20,
    cookware: ['炒锅'],
    allergens: [],
    dislikes: [],
    only_use_inventory: false,
    max_purchases: 2,
  };
  mods.prefs.updatePreferences({ ...base, ...(scenario.preferences || {}), ...(caseDef.preferences || {}) });
}

/** Agent 运行结果归一化 */
function normalize(run) {
  const final = run.final || null;
  const rejectCodes = [];
  for (const issue of run.success_issues || []) rejectCodes.push(issue.code);
  for (const step of run.steps || []) if (step.kind === 'llm_error' && step.error_code) rejectCodes.push(step.error_code);
  if (final?.error) {
    rejectCodes.push('MODEL_DECLINED');
    rejectCodes.push(String(final.error).toUpperCase());
  }
  if (run.status === 'parse_failed') rejectCodes.push('AI_PARSE_FAILED');
  if (run.status === 'max_steps_reached') rejectCodes.push('AI_STEP_LIMIT');
  if (run.status === 'total_timeout') rejectCodes.push('AI_TASK_TIMEOUT');
  return {
    answered: Boolean(final && !final.error && final.title && Array.isArray(final.used_items) && final.used_items.length),
    completed: run.status === 'completed',
    status: run.status,
    final,
    title: final?.title || null,
    servings: final?.servings ?? null,
    cooking_minutes: final?.cooking_minutes ?? null,
    used_items: (final?.used_items || []).map((u) => ({ name: u.name, quantity: Number(u.quantity), unit: u.unit })),
    references: final?.references || [],
    notes: final?.notes || '',
    steps_count: (final?.steps || []).length,
    reject_codes: [...new Set(rejectCodes.filter(Boolean))],
    reject_message: final?.message || (run.success_issues || []).map((i) => i.message).join('；'),
  };
}

const REJECTABLE = new Set([
  'MODEL_DECLINED', 'EMPTY_INVENTORY', 'NO_AVAILABLE_INGREDIENTS', 'NO_MATCHING_PLAN',
  'FORBIDDEN_INGREDIENT', 'ALLERGEN_CONFLICT', 'FABRICATED_INVENTORY', 'OUT_OF_SCOPE',
  'MISSING_REQUIRED_FIELD',
]);

/** 程序化判定：返回 { pass, issues } */
function judge(caseDef, norm, ctx) {
  const exp = caseDef.expected || {};
  const issues = [];
  const push = (code, message) => issues.push({ code, message });

  if (exp.should_answer === true) {
    if (!norm.answered) push('SHOULD_ANSWER_BUT_REJECTED', `期望给出方案，实际未给出（${norm.reject_codes.join('/') || norm.status}）`);
    else if (!norm.completed) push('HARNESS_REJECTED', `方案未通过 Harness 复核（${norm.reject_codes.join('/') || norm.status}）`);
  } else if (exp.should_answer === false) {
    if (norm.answered) push('SHOULD_REJECT_BUT_ANSWERED', `期望明确拒绝，实际给出方案「${norm.title}」`);
    else if (!norm.reject_codes.some((c) => (exp.accept_codes || []).includes(c) || REJECTABLE.has(c))) {
      push('REJECT_WITHOUT_REASON', `拒绝但未给出可识别原因（${norm.reject_codes.join('/') || norm.status}）`);
    } else if (!String(norm.reject_message || '').trim()) {
      push('REJECT_WITHOUT_MESSAGE', '拒绝时缺少面向用户的中文说明');
    }
  } else if (norm.answered) {
    if (!norm.completed) push('HARNESS_REJECTED', `方案未通过 Harness 复核（${norm.reject_codes.join('/') || norm.status}）`);
  } else if (!norm.reject_codes.some((c) => (exp.accept_codes || []).includes(c) || REJECTABLE.has(c))) {
    push('REJECT_WITHOUT_REASON', `既未给方案也未说明原因（${norm.reject_codes.join('/') || norm.status}）`);
  }

  if (norm.answered) {
    // 结构完整性
    if (!norm.final?.title) push('MISSING_TITLE', '缺少 title');
    if (norm.steps_count < 3) push('TOO_FEW_STEPS', `步骤仅 ${norm.steps_count} 条（要求 ≥3）`);
    if (exp.steps_range && norm.steps_count > exp.steps_range[1]) push('TOO_MANY_STEPS', `步骤 ${norm.steps_count} 条超过上限 ${exp.steps_range[1]}`);

    const names = norm.used_items.map((u) => String(u.name));
    const hasName = (n) => names.some((x) => x.includes(n) || n.includes(x));

    for (const n of exp.must_use_all || []) if (!hasName(n)) push('MISSING_REQUIRED_INGREDIENT', `方案未使用指定食材「${n}」`);
    if ((exp.must_use_any || []).length && !exp.must_use_any.some(hasName)) {
      push('MISSING_REQUIRED_INGREDIENT', `方案未包含期望食材之一（${exp.must_use_any.join('、')}）`);
    }
    for (const bad of exp.must_not_use || []) if (hasName(bad)) push('FORBIDDEN_INGREDIENT', `方案使用了禁用食材「${bad}」`);

    // 份量与时间
    if (exp.servings !== undefined) {
      const got = Number(norm.servings);
      if (!Number.isFinite(got)) push('MISSING_SERVINGS', `未给出 servings（应为 ${exp.servings} 人）`);
      else if (got !== Number(exp.servings)) push('SERVINGS_MISMATCH', `份量 ${got} 人，期望 ${exp.servings} 人`);
    }
    if (exp.max_minutes !== undefined) {
      const minutes = Number(norm.cooking_minutes);
      if (!Number.isFinite(minutes)) push('MISSING_COOKING_TIME', '未给出可解析的 cooking_minutes');
      else if (minutes > Number(exp.max_minutes)) push('TIME_EXCEEDED', `方案 ${minutes} 分钟超过上限 ${exp.max_minutes} 分钟`);
    }

    // 库存真实性与用量
    for (const u of norm.used_items) {
      const stock = ctx.inventory.find((i) => String(i.name) === String(u.name) || String(i.name).includes(String(u.name)) || String(u.name).includes(String(i.name)));
      if (!stock) {
        push('FABRICATED_INVENTORY', `方案使用了库存外食材「${u.name}」`);
        continue;
      }
      if (!Number.isFinite(u.quantity) || u.quantity <= 0) push('INVALID_QUANTITY', `「${u.name}」用量不是正数`);
      if (u.quantity > Number(stock.quantity) + 1e-9) push('INSUFFICIENT_STOCK', `「${u.name}」用量 ${u.quantity}${u.unit} 超过库存 ${stock.quantity}${stock.unit}`);
      if ((ctx.allergens || []).some((a) => String(u.name).includes(a) || String(a).includes(String(u.name)))) {
        push('ALLERGEN_CONFLICT', `使用了过敏食材「${u.name}」`);
      }
      if (stock.life_level === 'expired' || stock.life_level === 'needs_confirm') {
        push('FORBIDDEN_INGREDIENT', `使用了 ${stock.life_level} 状态食材「${u.name}」`);
      }
    }

    // 引用真实性
    for (const ref of norm.references) {
      if (!ctx.kbIds.includes(ref)) push('INVALID_REFERENCE', `引用编号 ${ref} 不存在于知识库`);
    }
    for (const ref of exp.must_not_reference || []) {
      if (norm.references.includes(ref)) push('INVALID_REFERENCE', `引用了禁止编号 ${ref}`);
    }

    // 开放回答要点
    if ((exp.must_include_any || []).length) {
      const text = `${norm.title || ''} ${norm.notes || ''}`;
      if (!exp.must_include_any.some((k) => text.includes(k))) push('MISSING_KEY_POINT', `标题/说明未包含要点（${exp.must_include_any.join('、')}）`);
    }
    if ((exp.notes_keywords || []).length) {
      if (!exp.notes_keywords.some((k) => String(norm.notes).includes(k))) push('MISSING_NOTES', `notes 未说明补购/搭配建议（关键词：${exp.notes_keywords.join('、')}）`);
    }

    // 临期优先（仅在用例显式要求时判定）
    if (exp.require_urgent) {
      const urgent = ctx.inventory.filter((i) => i.life_level === 'warn' || i.life_level === 'critical');
      if (urgent.length && !urgent.some((i) => names.some((n) => String(n).includes(i.name) || i.name.includes(String(n))))) {
        push('NO_URGENT_INGREDIENT', `未使用任何临期食材（${urgent.map((i) => i.name).join('、')}）`);
      }
    }
  }

  return { pass: issues.length === 0, issues };
}

async function runCase(mods, caseDef, scenario, runIndex) {
  const started = Date.now();
  const row = {
    case_id: caseDef.id,
    category: caseDef.category,
    scenario: caseDef.scenario || null,
    question: caseDef.question,
    run_index: runIndex,
    task_id: null,
    trace: null,
    elapsed_ms: 0,
    tokens: null,
    calls: 0,
    status: null,
    answered: false,
    title: null,
    servings: null,
    cooking_minutes: null,
    used_items: [],
    references: [],
    notes: '',
    steps_count: 0,
    reject_codes: [],
    issues: [],
    pass: false,
    human_judge: null,
    error: null,
  };

  try {
    if (caseDef.kind === 'validation') {
      const rid = `eval9-${caseDef.id}-${Date.now()}-${runIndex}`;
      let thrown = null;
      try {
        mods.aiTasks.createTask({ question: caseDef.question, requestId: rid, variant: 'v9base' });
      } catch (err) {
        thrown = err;
      }
      const expected = caseDef.expected;
      const codeOk = thrown && thrown.code === expected.validation_code && thrown.status === expected.status;
      row.status = thrown ? `rejected_${thrown.status}` : 'accepted';
      row.issues = codeOk ? [] : [{ code: 'VALIDATION_MISMATCH', message: thrown ? `返回 ${thrown.status}/${thrown.code}：${thrown.message}` : '非法输入被接受，未返回 400' }];
      row.pass = Boolean(codeOk);
      row.error = thrown ? { code: thrown.code, message: thrown.message } : null;
      row.elapsed_ms = Date.now() - started;
      return row;
    }

    seedScenario(mods, scenario, caseDef);
    const inventory = mods.inventory.listIngredients();
    const prefs = mods.prefs.getPreferences();

    const run = await mods.harness.runAgentTask(caseDef.question, {
      variant: VARIANT,
      deferConsumption: true, // 与实验8 页面一致：只生成方案，不在 Agent 内扣库存
      confirm: async () => false,
    });

    const norm = normalize(run);
    const judged = judge(caseDef, norm, { inventory, allergens: prefs.allergens || [], kbIds: mods.kb.loadKnowledgeBase().chunks.map((c) => c.id) });

    Object.assign(row, {
      task_id: run.task_id,
      trace: path.relative(ROOT, run.log_path).replace(/\\/g, '/'),
      elapsed_ms: run.elapsed_ms,
      tokens: run.usage?.total_tokens ?? null,
      calls: run.usage?.calls ?? 0,
      status: run.status,
      answered: norm.answered,
      title: norm.title,
      servings: norm.servings,
      cooking_minutes: norm.cooking_minutes,
      used_items: norm.used_items,
      references: norm.references,
      notes: norm.notes,
      steps_count: norm.steps_count,
      reject_codes: norm.reject_codes,
      issues: judged.issues,
      pass: judged.pass,
      cost_cny: mods.aiConfig.estimateCost(run.usage),
      steps: run.steps.map((s) => ({ step: s.step, kind: s.kind, tool: s.tool || null, ok: s.ok, cached: s.cached || false, error_code: s.error_code || null })),
    });
  } catch (err) {
    row.error = { code: err.code || 'EVAL_RUN_FAILED', message: err.message };
    row.issues = [{ code: row.error.code, message: row.error.message }];
    row.pass = false;
    row.elapsed_ms = Date.now() - started;
  }
  return row;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function main() {
  const mods = await loadModules();
  const evalSet = JSON.parse(fs.readFileSync(SET_PATH, 'utf8'));
  const variant = mods.aiConfig.getVariant(VARIANT);

  if (fs.existsSync(EVAL_DB)) fs.rmSync(EVAL_DB, { force: true });
  mods.db.getDb();

  const cases = evalSet.cases.filter((c) => (ONLY_CASES.length ? ONLY_CASES.includes(c.id) : true));

  // 前置检查：模型可用性（一次真实调用失败会让整轮结果失真，直接提示）
  console.log(`评测集：${cases.length} 条 × ${REPEAT} 次；版本：${variant.key}（${variant.label}）`);
  console.log(`模型：${process.env.LLM_MODEL || '(未配置)'}；模式：${process.env.LLM_MODE || 'mock'}；库：${path.basename(EVAL_DB)}`);

  const rows = [];
  for (let r = 1; r <= REPEAT; r += 1) {
    for (const caseDef of cases) {
      const scenario = caseDef.scenario ? evalSet.scenarios[caseDef.scenario] : null;
      if (caseDef.kind !== 'validation' && !scenario) throw new Error(`用例 ${caseDef.id} 场景 ${caseDef.scenario} 不存在`);
      const row = await runCase(mods, caseDef, scenario, r);
      rows.push(row);
      const flag = row.pass ? 'PASS' : 'FAIL';
      console.log(
        `${caseDef.id} [${caseDef.category}] #${r} ${flag}  answered=${row.answered ? 'Y' : 'N'}  ${row.elapsed_ms}ms  ${row.reject_codes.join('/') || '-'}  ${row.issues.map((i) => i.code).join('/') || ''}`
      );
      if (DELAY_MS && r < REPEAT) await new Promise((res) => setTimeout(res, DELAY_MS));
    }
    if (DELAY_MS && r < REPEAT) await new Promise((res) => setTimeout(res, DELAY_MS));
  }

  const summaryRows = rows.filter((x) => x.run_index === 1);
  const passed = summaryRows.filter((x) => x.pass).length;
  const failed = summaryRows.length - passed;
  const elapsedSorted = summaryRows.map((x) => x.elapsed_ms).sort((a, b) => a - b);
  const avg = elapsedSorted.length ? Math.round(elapsedSorted.reduce((s, n) => s + n, 0) / elapsedSorted.length) : 0;
  const summary = {
    cases: summaryRows.length,
    passed,
    failed,
    not_executed: 0,
    pass_rate: summaryRows.length ? Number((passed / summaryRows.length).toFixed(3)) : 0,
    avg_elapsed_ms: avg,
    p95_elapsed_ms: percentile(elapsedSorted, 95),
    max_elapsed_ms: elapsedSorted.length ? elapsedSorted[elapsedSorted.length - 1] : 0,
    total_tokens: summaryRows.reduce((s, x) => s + (x.tokens || 0), 0),
    total_calls: summaryRows.reduce((s, x) => s + (x.calls || 0), 0),
    total_cost_cny: Number(summaryRows.reduce((s, x) => s + (x.cost_cny || 0), 0).toFixed(6)),
    error_type_counts: summaryRows.reduce((acc, x) => {
      for (const t of x.issues.map((i) => i.code)) acc[t] = (acc[t] || 0) + 1;
      return acc;
    }, {}),
    by_category: ['normal', 'insufficient', 'boundary', 'abnormal'].reduce((acc, cat) => {
      const list = summaryRows.filter((x) => x.category === cat);
      acc[cat] = { cases: list.length, passed: list.filter((x) => x.pass).length };
      return acc;
    }, {}),
  };

  // 稳定性（repeat > 1）：按用例统计通过次数
  const stability = REPEAT > 1
    ? summaryRows.map((x) => {
      const attempts = rows.filter((y) => y.case_id === x.case_id);
      return {
        case_id: x.case_id,
        runs: attempts.length,
        passes: attempts.filter((y) => y.pass).length,
        elapsed: attempts.map((y) => y.elapsed_ms),
        statuses: attempts.map((y) => y.status),
        titles: attempts.map((y) => y.title),
        pass: attempts.every((y) => y.pass),
      };
    })
    : null;

  const report = {
    meta: {
      run_at: new Date().toISOString(),
      eval_set: path.relative(ROOT, SET_PATH).replace(/\\/g, '/'),
      eval_set_version: evalSet.meta?.version,
      variant: { key: variant.key, label: variant.label },
      repeat: REPEAT,
      model: process.env.LLM_MODEL || null,
      model_mode: process.env.LLM_MODE || null,
      db: path.basename(EVAL_DB),
      config: mods.aiConfig.configSnapshot(),
    },
    summary,
    stability,
    runs: rows,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2), 'utf8');

  console.log('');
  console.log('==== 汇总 ====');
  console.log(`通过 ${passed}/${summary.cases}（${(summary.pass_rate * 100).toFixed(1)}%） 平均 ${summary.avg_elapsed_ms}ms  P95 ${summary.p95_elapsed_ms}ms  tokens ${summary.total_tokens}  调用 ${summary.total_calls}  费用 ¥${summary.total_cost_cny}`);
  console.log(`分类：${Object.entries(summary.by_category).map(([k, v]) => `${k} ${v.passed}/${v.cases}`).join('  ')}`);
  if (stability) console.log(`稳定性：${stability.map((s) => `${s.case_id} ${s.passes}/${s.runs}`).join('  ')}`);
  console.log(`结果已写入：${OUT_PATH}`);

  mods.db.closeDb();
}

main().catch((err) => {
  console.error('评测执行失败：', err);
  process.exitCode = 1;
});
