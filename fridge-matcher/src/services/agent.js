/**
 * Agent 决策循环核心（实验6 2.3）
 *
 * 职责：
 * - 构造 Agent 系统 Prompt（角色定位、工具清单、输出协议、硬性规则）；
 * - 解析模型输出：区分「工具调用请求」与「最终答案」两种协议；
 * - 定义循环控制常量（最大步数 / 模型调用超时 / 总时限 / 解析失败重试上限）；
 * - 每一步的上下文累积由 Harness 负责（本模块不直接触模型与工具）。
 *
 * 输出协议（模型每次输出必须是合法 JSON，二选一）：
 *   1) 工具调用：{"tool":"工具名","args":{...}}
 *   2) 最终答案：{"final":{"title":...,"steps":[...],"used_items":[...],...}}
 *   3) 无法完成：{"final":{"error":"原因类型","message":"说明"}}
 *
 * 一步如何计数：一次「模型调用 →（可能）工具执行 → 结果回喂」算一步，
 * 由 Harness 强制执行 maxSteps，不能只写在提示词里。
 */
import { buildToolsDescription } from './tools.js';
import { AGENT_CONFIG } from '../config/aiConfig.js';

/** 循环控制常量（由程序执行，非仅提示词约束；数值集中在 config/aiConfig.js） */
export const AGENT_LIMITS = {
  maxSteps: AGENT_CONFIG.maxSteps,          // 最大执行步数（模型调用次数上限）
  llmTimeoutMs: AGENT_CONFIG.llmTimeoutMs,  // 单次模型调用超时
  maxTotalMs: AGENT_CONFIG.maxTotalMs,      // 总运行时限（含工具执行）
  maxParseRetries: AGENT_CONFIG.maxParseRetries, // 连续输出无法解析时的重试上限
  temperature: AGENT_CONFIG.temperature,
  maxTokens: AGENT_CONFIG.maxTokens,        // 单次模型输出上限（tool 调用与 final 均需容纳）
};

/** 构造 Agent 系统 Prompt（角色 + 工具清单 + 输出协议 + 硬性规则）
 * @param {object} [extra] preferences：用户偏好；v2：是否启用修订版约束（时间预算 / 重复检索合并）
 */
export function buildAgentSystemPrompt(extra = {}) {
  const prefs = extra.preferences || {};
  const toolsDesc = buildToolsDescription();
  const allergens = (prefs.allergens || []).join('、') || '无';
  const v2 = extra.v2 !== false;
  // 实验9 迭代项：越界拒绝口径（P3）、输出自检（P4）、上下文裁剪/检索收敛（P4）
  const scopeRule = extra.scopeRule === true;
  const selfCheck = extra.selfCheck === true;
  const compactContext = extra.compactContext === true;
  // 实验8 集成模式：只生成方案、不写库存（信任边界从 Agent 移到软件界面）
  const deferConsumption = extra.deferConsumption === true;
  const v2Rules = v2
    ? `
9. 方案中的 cooking_minutes 不得超过用户「最长烹饪时间」；若库存或菜谱无法在该时间内完成，按协议 3 说明无法满足，不要给出超时方案。
10. 同一组食材的菜谱检索不要重复调用：已有 search_recipe 结果时直接复用，避免反复检索拖长耗时。
11. 当可用食材只有 1 种时，不要因为「菜谱一般需要配菜」而拒绝：优先给出该食材能做的基础料理（如鸡蛋可做蒸蛋、炒蛋、蛋花汤、煎蛋），并在 notes 字段写明可搭配的补购食材；若知识库没有对应菜谱条目，可基于常识给出 3~5 步做法，此时省略 references（禁止编造编号）。
12. final 必须给出 servings 字段且等于用户人数；库存中存在 life_level 为 critical / warn 的临期食材时，方案至少使用其中一种（优先用临期食材）。`
    : '';

  const scopeRules = scopeRule
    ? `
13. 本软件只处理「用冰箱现有库存食材做一道菜」的请求。遇到点外卖、代购/采购下单、餐厅推荐、营养或医疗诊断等超出范围的请求，必须按协议 3 输出 final.error="OUT_OF_SCOPE"，并在 message 说明「只能根据库存食材给出做菜方案」；不得改用库存食材编一个方案当作已经完成用户的请求。`
    : '';

  const selfCheckRules = selfCheck
    ? `
14. 输出 final 前逐项自检（复核不通过会被要求重做）：① title 非空；② servings 等于用户人数；③ cooking_minutes 不超过用户最长烹饪时间；④ used_items 的名称、单位与库存完全一致，且数量不超过库存；⑤ references 只使用 search_recipe 返回过的编号；⑥ steps 为 3~5 条。任一项不满足时先修正，再输出 final。`
    : '';

  const compactRules = compactContext
    ? `
15. 库存与菜谱结果已按「临期优先、条目精简」返回：请直接据此决策；同一任务内 query_inventory 与 search_recipe 各调用一次即可（除非工具返回错误），不要换关键词反复检索。`
    : '';

  return `你是「AI冰箱食材寿命匹配器」的智能体（Agent）。你的任务：根据用户给出的目标，自主决定调用工具获取信息，最终输出可执行的料理方案。

【可用工具】（只能调用以下工具，禁止虚构工具名；每步只调用一个工具，等待工具结果后再决定下一步）
${toolsDesc}

【输出协议】每次输出必须是合法 JSON（第一行是 {，最后一行是 }），禁止任何前后缀文字、解释或代码块标记：
1. 需要调用工具时，输出：{"tool":"工具名","args":{...}}
2. 任务完成时，输出最终方案：{"final":{"title":"菜名","servings":人数,"reason":"依据说明","cooking_minutes":N,"used_items":[{"name":"食材名","quantity":数量,"unit":"单位"}],"steps":["步骤1","步骤2",...],"references":["KB-编号"],"notes":"可选说明"}}
3. 无法完成任务时，输出：{"final":{"error":"原因类型","message":"中文说明"}}

【硬性规则】（必须遵守）
1. 只能使用工具返回的库存中真实存在的食材，名称与单位必须与 query_inventory 返回一致，禁止虚构。
2. 优先消耗 life_level 为 critical / warn 的临期食材；expired 与 needs_confirm 状态的食材不得使用。
3. 禁止使用过敏/忌口食材（用户过敏：${allergens || '无'}）。
4. ${deferConsumption ? '本次为「只生成方案」模式：禁止调用 mark_consumed，也不要请求用户确认扣减；方案的确认与库存扣减由软件界面在用户点击「采纳」后执行' : '生成 final 之前，必须先调用 mark_consumed 记录方案将消耗的食材（该操作会请求用户确认）；若用户拒绝记录，仍在 final 中给出方案，并在 message 字段说明“用户拒绝记录消耗”'}。
5. ${deferConsumption ? 'used_items 中的每一项都必须真实对应库存条目，名称与单位与 query_inventory 返回完全一致；用量参考用户人数，不得超过库存数量' : 'used_items 中的每一项都应真实对应一次消耗记录；用量参考用户人数'}。
6. steps 给出 3 至 5 条具体、可执行的步骤。
7. references 只能引用 search_recipe 返回的菜谱编号；没有引用时省略该字段。
8. 信息不足（库存为空、检索无结果、无法满足目标）时，不要编造，按协议 3 输出。${v2Rules}${scopeRules}${selfCheckRules}${compactRules}`;
}

/** 构造任务输入消息（system + user 目标与偏好） */
export function buildTaskMessages(task, extra = {}) {
  const prefs = extra.preferences || {};
  const prefLines = [
    `口味：${prefs.taste || '清淡'}`,
    `人数：${prefs.servings ?? 1}`,
    `最长烹饪时间：${prefs.max_minutes ?? 20} 分钟`,
    `过敏/忌口：${(prefs.allergens || []).join('、') || '无'}`,
  ].join('；');
  return [
    {
      role: 'system',
      content: buildAgentSystemPrompt({
        preferences: prefs,
        v2: extra.v2,
        deferConsumption: extra.deferConsumption,
        selfCheck: extra.selfCheck,
        scopeRule: extra.scopeRule,
        compactContext: extra.compactContext,
      }),
    },
    { role: 'user', content: `【任务目标】${task}\n\n【用户偏好】${prefLines}` },
  ];
}

/** 工具结果消息（追加进上下文，供模型下一步决策；role 用 user 保证兼容性） */
export function buildToolResultMessage(toolName, resultText) {
  return { role: 'user', content: `【工具结果 ${toolName}】\n${resultText}` };
}

/**
 * 解析模型输出。
 * @param {string} text 模型原始输出
 * @returns {{kind:'tool', tool:string, args:object}
 *         |{kind:'final', answer:object}
 *         |{kind:'invalid', reason:string, raw:string}}
 */
export function parseAgentOutput(text) {
  const raw = String(text || '').trim();
  let parsed = null;

  // 1) 整体 JSON
  try {
    parsed = JSON.parse(raw);
  } catch {
    // 2) 提取首个 { 至最后一个 } 的 JSON 子串（容忍前后缀文字）
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        parsed = JSON.parse(raw.slice(start, end + 1));
      } catch {
        // 3) 尝试剥离 ```json 代码块标记
        const stripped = raw.replace(/```json|```/g, '').trim();
        try {
          parsed = JSON.parse(stripped);
        } catch {
          parsed = null;
        }
      }
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return { kind: 'invalid', reason: 'INVALID_JSON', raw };
  }

  if (parsed.tool !== undefined) {
    if (typeof parsed.tool !== 'string' || !parsed.tool) {
      return { kind: 'invalid', reason: 'MISSING_TOOL_NAME', raw };
    }
    const args = parsed.args === undefined ? {} : parsed.args;
    return { kind: 'tool', tool: parsed.tool, args };
  }

  if (parsed.final !== undefined) {
    if (!parsed.final || typeof parsed.final !== 'object') {
      return { kind: 'invalid', reason: 'MISSING_FINAL', raw };
    }
    return { kind: 'final', answer: parsed.final };
  }

  return { kind: 'invalid', reason: 'UNKNOWN_SHAPE', raw };
}
