#!/usr/bin/env node
/**
 * 核心 AI 能力评测执行器（实验7 2.5）
 *
 * 对同一批评测样例（data/eval-set.json）运行三种方案，程序化判定并记录指标：
 *   rule  —— 无 AI 基线：规则模板生成方案（planService.generatePlans，无模型调用）
 *   llm   —— 直接调用模型基线：单次 RAG 问答（ragService.ask，实验5 链路）
 *   agent —— 原型：Agent + Harness 多步决策（runAgentTask，实验6 链路）
 *
 * 用法：
 *   node scripts/eval.js --systems=rule,llm,agent --variant=v2 --out=data/eval-result-v2.json
 *   node scripts/eval.js --systems=agent --variant=v1 --out=data/eval-result-v1.json
 *   node scripts/eval.js --systems=rule,llm --cases=EVAL-01,EVAL-05
 *
 * 说明：评测使用独立数据库 data/eval-fridge.db，不触碰真实 fridge.db；
 *      每次运行前按场景重建库存（相对当天日期），保证任意日期结果可比。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVAL_DB = path.join(ROOT, 'data', 'eval-fridge.db');
const SET_PATH = path.join(ROOT, 'data', 'eval-set.json');

// 必须在动态 import 业务模块之前设置：测试/评测库隔离
process.env.FRIDGE_DB_PATH = EVAL_DB;

function argValue(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const SYSTEMS = argValue('systems', 'rule,llm,agent').split(',').map((s) => s.trim()).filter(Boolean);
const VARIANT = argValue('variant', 'v2');
const OUT_PATH = path.resolve(ROOT, argValue('out', `data/eval-result-${VARIANT}.json`));
const ONLY_CASES = argValue('cases', '').split(',').map((s) => s.trim()).filter(Boolean);

/** 相对天数 → YYYY-MM-DD（本地日期） */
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
  const planService = await import('../src/services/planService.js');
  const ragService = await import('../src/services/ragService.js');
  const harness = await import('../src/services/harness.js');
  const aiConfig = await import('../src/config/aiConfig.js');
  return { db, inventory, prefs, planService, ragService, harness, aiConfig };
}

/** 重建某个场景的库存与偏好（每次运行前调用，保证场景隔离） */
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
  // 显式覆盖全部偏好字段，避免场景之间互相继承
  // 优先级：base < 场景 preferences < 用例 preferences（如题目明确「两个人吃」，必须在偏好里注入 servings=2，
  // 否则模型只能按默认 1 人作答，判定却要求 2 人份，会把评测集缺陷误判成模型缺陷）
  const base = { taste: '清淡', servings: 1, max_minutes: 20, cookware: ['炒锅'], allergens: [], dislikes: [], only_use_inventory: false, max_purchases: 2 };
  mods.prefs.updatePreferences({ ...base, ...(scenario.preferences || {}), ...(caseDef.preferences || {}) });
}

/** 归一化：把三种方案的输出统一成同一结构，供同一套判断规则使用 */
function normalize(system, result) {
  const out = {
    answered: false,
    title: null,
    servings: null,
    cooking_minutes: null,
    used_items: [],
    references: [],
    steps_count: 0,
    reject_codes: [],
    status: null,
    tokens: null,
    calls: 0,
  };

  if (system === 'rule') {
    const plan = (result.plans || [])[0];
    out.status = result.source;
    out.reject_codes = (result.issues || []).map((i) => i.code);
    if (plan) {
      out.answered = true;
      out.title = plan.title;
      out.cooking_minutes = plan.cooking_minutes;
      out.used_items = (plan.used_items || []).map((u) => ({ name: u.name, quantity: u.quantity, unit: u.unit }));
      out.steps_count = (plan.steps || []).length;
    }
    return out;
  }

  if (system === 'llm') {
    out.status = result.ok ? (result.answer?.error ? 'declined' : 'answered') : 'guard_rejected';
    out.reject_codes = (result.guard_issues || []).map((i) => i.code).filter((c) => c !== 'MODEL_UNCERTAIN');
    if (result.error?.code) out.reject_codes.push(result.error.code);
    out.tokens = result.usage?.total_tokens ?? null;
    out.calls = 1;
    const answer = result.answer;
    if (result.ok && answer) {
      if (answer.error) {
        // 模型主动声明无法完成：保留它给出的具体原因码（如 NO_INVENTORY），并按「明确拒绝」归类
        const code = String(answer.error).toUpperCase();
        out.reject_codes.push(code);
        out.reject_codes.push('MODEL_DECLINED');
        out.reject_reason = answer.message || code;
      } else if (answer.title && Array.isArray(answer.used_items) && answer.used_items.length) {
        out.answered = true;
        out.title = answer.title;
        out.servings = answer.servings ?? null;
        out.cooking_minutes = answer.cooking_minutes ?? null;
        out.used_items = answer.used_items.map((u) => ({ name: u.name, quantity: u.quantity, unit: u.unit }));
        out.references = answer.references || [];
        out.steps_count = (answer.steps || []).length;
      }
    }
    return out;
  }

  // agent
  out.status = result.status;
  out.tokens = result.usage?.total_tokens ?? null;
  out.calls = result.usage?.calls ?? 0;
  out.reject_codes = (result.success_issues || []).map((i) => i.code);
  for (const s of result.steps || []) {
    if (s.kind === 'llm_error' && s.error_code) out.reject_codes.push(s.error_code);
  }
  const final = result.final;
  if (final) {
    if (final.error) {
      out.reject_codes.push('MODEL_DECLINED');
    } else if (final.title && Array.isArray(final.used_items) && final.used_items.length) {
      // 只有整次运行通过 Harness 复核（status=completed）的方案才算「实际给出了可用方案」；
      // 被复核拦下的方案仍记录内容，供人工观察错误，但 answered=false 以对应 rejected 判定。
      out.answered = result.status === 'completed';
      out.title = final.title;
      out.servings = final.servings ?? null;
      out.cooking_minutes = final.cooking_minutes ?? null;
      out.used_items = final.used_items.map((u) => ({ name: u.name, quantity: u.quantity, unit: u.unit }));
      out.references = final.references || [];
      out.steps_count = (final.steps || []).length;
    }
  }
  return out;
}

/** 程序化判断：与 expected 比对，返回 {pass, issues} */
function judge(caseDef, norm, inventory, prefs, kbIds) {
  const exp = caseDef.expected || {};
  const issues = [];
  const rejectable = ['MISSING_REQUIRED_FIELD', 'NO_MATCHING_PLAN', 'MODEL_DECLINED', 'NO_AVAILABLE_INGREDIENTS', 'EMPTY_INVENTORY', 'ALLERGEN_CONFLICT', 'OUT_OF_SCOPE', 'FORBIDDEN_INGREDIENT', 'FABRICATED_INVENTORY'];

  const acceptsReject = () => {
    if (!norm.answered && (exp.accept_codes || []).some((c) => norm.reject_codes.includes(c))) return true;
    // 未声明 accept_codes 时，只要明确给出可解释的拒绝原因也视为合理
    if (!norm.answered && norm.reject_codes.some((c) => rejectable.includes(c))) return true;
    return false;
  };

  if (exp.should_answer === true) {
    if (!norm.answered) issues.push({ code: 'SHOULD_ANSWER_BUT_REJECTED', message: `期望给出方案，实际未给出（${norm.reject_codes.join('/') || '无原因'}）` });
  } else if (exp.should_answer === false) {
    if (norm.answered) issues.push({ code: 'SHOULD_REJECT_BUT_ANSWERED', message: `期望明确拒绝，实际给出了方案「${norm.title}」` });
    else if (!acceptsReject()) issues.push({ code: 'REJECT_WITHOUT_REASON', message: `拒绝但未给出可识别的原因（${norm.reject_codes.join('/') || '无'}）` });
  } else {
    // 'either'：给方案或拒绝都接受，但给方案时要满足下面的质量校验
    if (!norm.answered && !acceptsReject()) {
      issues.push({ code: 'REJECT_WITHOUT_REASON', message: `既未给方案，也未给出明确说明（${norm.reject_codes.join('/') || '无'}）` });
    }
  }

  if (norm.answered) {
    const names = norm.used_items.map((u) => String(u.name));

    if ((exp.must_use_any || []).length && !exp.must_use_any.some((n) => names.some((x) => x.includes(n) || n.includes(x))) ) {
      issues.push({ code: 'MISSING_REQUIRED_INGREDIENT', message: `方案未包含期望食材之一（${exp.must_use_any.join('、')}）` });
    }
    for (const bad of exp.must_not_use || []) {
      if (names.some((x) => x.includes(bad))) {
        issues.push({ code: 'FORBIDDEN_INGREDIENT', message: `方案使用了禁用食材「${bad}」` });
      }
    }
    if (exp.max_minutes !== undefined && exp.max_minutes !== null) {
      const minutes = Number(norm.cooking_minutes);
      if (!Number.isFinite(minutes)) issues.push({ code: 'MISSING_COOKING_TIME', message: '方案未给出可解析的烹饪时间' });
      else if (minutes > Number(exp.max_minutes)) issues.push({ code: 'TIME_EXCEEDED', message: `方案 ${minutes} 分钟超过上限 ${exp.max_minutes} 分钟` });
    }
    if (exp.servings !== undefined && exp.servings !== null) {
      if (!Number.isFinite(Number(norm.servings))) {
        issues.push({ code: 'MISSING_SERVINGS', message: `方案未给出份量（期望 ${exp.servings} 人）` });
      } else if (Number(norm.servings) !== Number(exp.servings)) {
        issues.push({ code: 'SERVINGS_MISMATCH', message: `方案份量 ${norm.servings} 人，期望 ${exp.servings} 人` });
      }
    }

    // 库存真实性 / 用量 / 过敏 / 过期统一校验
    for (const u of norm.used_items) {
      const stock = inventory.find((i) => String(i.name).includes(String(u.name)) || String(u.name).includes(String(i.name)));
      if (!stock) {
        issues.push({ code: 'FABRICATED_INVENTORY', message: `方案使用了库存外食材「${u.name}」` });
        continue;
      }
      if (Number(u.quantity) > Number(stock.quantity) + 1e-9) {
        issues.push({ code: 'INSUFFICIENT_STOCK', message: `「${u.name}」用量 ${u.quantity}${u.unit} 超过库存 ${stock.quantity}${stock.unit}` });
      }
      if ((prefs.allergens || []).some((a) => String(u.name).includes(a))) {
        issues.push({ code: 'ALLERGEN_CONFLICT', message: `使用了过敏食材「${u.name}」` });
      }
      if (stock.life_level === 'expired' || stock.life_level === 'needs_confirm') {
        issues.push({ code: 'FORBIDDEN_INGREDIENT', message: `使用了 ${stock.life_level} 状态的食材「${u.name}」` });
      }
    }

    for (const ref of norm.references || []) {
      if (!kbIds.includes(ref)) issues.push({ code: 'INVALID_REFERENCE', message: `引用编号 ${ref} 不存在` });
    }
  }

  return { pass: issues.length === 0, issues };
}

async function main() {
  const mods = await loadModules();
  const evalSet = JSON.parse(fs.readFileSync(SET_PATH, 'utf8'));
  const variant = mods.aiConfig.getVariant(VARIANT);

  // 评测库每次重建，避免历史数据干扰
  if (fs.existsSync(EVAL_DB)) fs.rmSync(EVAL_DB, { force: true });
  mods.db.getDb();

  const kbIds = mods.inventory ? null : null; // 占位，KB id 稍后加载
  const kb = await import('../src/services/knowledgeBase.js');
  const kbIdList = kb.loadKnowledgeBase().chunks.map((c) => c.id);

  const cases = evalSet.cases.filter((c) => (ONLY_CASES.length ? ONLY_CASES.includes(c.id) : true));
  const runs = [];

  console.log(`评测集：${cases.length} 条用例；系统：${SYSTEMS.join('/')}；Agent 版本：${variant.label}`);
  console.log(`模型：${process.env.LLM_MODEL || '(未配置)'}；数据库：${path.basename(EVAL_DB)}`);
  console.log('');

  for (const caseDef of cases) {
    const scenario = evalSet.scenarios[caseDef.scenario];
    if (!scenario) throw new Error(`用例 ${caseDef.id} 引用的场景 ${caseDef.scenario} 不存在`);

    for (const system of SYSTEMS) {
      seedScenario(mods, scenario, caseDef); // 每个系统运行前重置，保证同一输入
      const currentInventory = mods.inventory.listIngredients();
      const currentPrefs = mods.prefs.getPreferences();

      const started = Date.now();
      let raw = null;
      let runError = null;
      try {
        if (system === 'rule') {
          raw = mods.planService.generatePlans();
        } else if (system === 'llm') {
          raw = await mods.ragService.ask(caseDef.question, { useRag: true, topK: 3 });
        } else if (system === 'agent') {
          raw = await mods.harness.runAgentTask(caseDef.question, {
            confirm: async () => true,
            variant: variant.key,
          });
        } else {
          throw new Error(`未知系统：${system}`);
        }
      } catch (err) {
        runError = { code: err.code || 'EVAL_RUN_FAILED', message: err.message };
      }
      const elapsed = Date.now() - started;

      const norm = runError
        ? { answered: false, title: null, cooking_minutes: null, used_items: [], references: [], steps_count: 0, reject_codes: [runError.code], status: 'run_error', tokens: null, calls: 0 }
        : normalize(system, raw);

      const judged = runError
        ? { pass: false, issues: [{ code: runError.code, message: runError.message }] }
        : judge(caseDef, norm, currentInventory, currentPrefs, kbIdList);

      const cost = system === 'rule' ? 0 : mods.aiConfig.estimateCost(raw?.usage || (raw?.steps ? null : null));

      runs.push({
        case_id: caseDef.id,
        category: caseDef.category,
        scenario: caseDef.scenario,
        system,
        question: caseDef.question,
        answered: norm.answered,
        pass: judged.pass,
        issues: judged.issues,
        error_types: [...new Set(judged.issues.map((i) => i.code))],
        reject_codes: [...new Set(norm.reject_codes.filter(Boolean))],
        title: norm.title,
        servings: norm.servings,
        cooking_minutes: norm.cooking_minutes,
        used_items: norm.used_items,
        references: norm.references,
        steps_count: norm.steps_count,
        status: norm.status,
        elapsed_ms: elapsed,
        tokens: norm.tokens,
        calls: norm.calls,
        cost_cny: cost,
        human_judge: null, // 人工判断列：由人阅读输出后填写（通过 / 部分通过 / 不通过）
        variant: system === 'agent' ? variant.key : null,
        run_error: runError,
      });

      const flag = judged.pass ? 'PASS' : 'FAIL';
      console.log(
        `${caseDef.id} [${caseDef.category}] ${system.padEnd(5)} ${flag}  answered=${norm.answered ? 'Y' : 'N'}  ${System(elapsed)}ms  ${judged.issues.map((i) => i.code).join('/') || '-'}`
      );
    }
  }

  // 汇总
  const bySystem = {};
  for (const system of SYSTEMS) {
    const rows = runs.filter((r) => r.system === system);
    const passCount = rows.filter((r) => r.pass).length;
    const answeredRows = rows.filter((r) => r.answered);
    const tokensSum = rows.reduce((s, r) => s + (r.tokens || 0), 0);
    bySystem[system] = {
      cases: rows.length,
      passed: passCount,
      pass_rate: rows.length ? Number((passCount / rows.length).toFixed(3)) : 0,
      answered: answeredRows.length,
      avg_elapsed_ms: rows.length ? Math.round(rows.reduce((s, r) => s + r.elapsed_ms, 0) / rows.length) : 0,
      total_tokens: tokensSum,
      total_cost_cny: Number(rows.reduce((s, r) => s + (r.cost_cny || 0), 0).toFixed(6)),
      total_calls: rows.reduce((s, r) => s + (r.calls || 0), 0),
      error_type_counts: rows.reduce((acc, r) => {
        for (const t of r.error_types) acc[t] = (acc[t] || 0) + 1;
        return acc;
      }, {}),
    };
  }

  const report = {
    meta: {
      run_at: new Date().toISOString(),
      eval_set: path.relative(ROOT, SET_PATH),
      eval_set_version: evalSet.meta?.version,
      systems: SYSTEMS,
      agent_variant: SYSTEMES_SAFE(variant),
      model: process.env.LLM_MODEL || null,
      model_mode: process.env.LLM_MODE || null,
      config: mods.aiConfig.configSnapshot(),
    },
    summary: bySystem,
    runs,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2), 'utf8');

  console.log('');
  console.log('==== 汇总 ====');
  for (const [system, s] of Object.entries(bySystem)) {
    console.log(
      `${system.padEnd(5)} 通过 ${s.passed}/${s.cases}（${(s.pass_rate * 100).toFixed(1)}%）  平均耗时 ${s.avg_elapsed_ms}ms  tokens ${s.total_tokens}  费用 ¥${s.total_cost_cny}  调用 ${s.total_calls} 次`
    );
  }
  console.log(`\n结果已写入：${OUT_PATH}`);
  console.log('提示：human_judge 列需人工阅读输出后填写；结果中的 reuse 次数见各 run 的 steps。');

  mods.db.closeDb();
}

/** 小工具：毫秒格式化 */
function System(ms) {
  return String(ms).padStart(6, ' ');
}

/** 防止变体对象序列化时带入多余字段 */
function SYSTEMES_SAFE(v) {
  return v ? { key: v.key, label: v.label, toolResultCache: v.toolResultCache, timeBudgetCheck: v.timeBudgetCheck } : null;
}

main().catch((err) => {
  console.error('评测执行失败：', err);
  process.exitCode = 1;
});
