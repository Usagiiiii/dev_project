/**
 * 核心 AI 能力集中配置（实验7 2.3）
 *
 * 设计目标：把「模型名称、Prompt 版本、影响结果的主要参数、功能开关、费用口径」
 * 全部收敛到本模块，代码里不再散落魔法数字 / 模型名，便于替换模型、对比版本。
 *
 * 安全约定：
 * - 密钥只从环境变量读取（LLM_API_KEY 等写入 .env，.env 已被 .gitignore 忽略），
 *   本文件不出现任何密钥、地址或账号信息，可安全提交。
 */

/** 模型调用参数（api 模式实际生效；mock 模式用于同结构的占位返回） */
export const MODEL_CONFIG = {
  name: process.env.LLM_MODEL || 'qwen-plus',
  temperature: 0.3,
  maxTokens: 1200,
  timeoutMs: 120000,
};

/** 单次 RAG / 直接模型问答参数（实验5 链路，作为实验7 的「初版」对照） */
export const RAG_CONFIG = {
  topK: 3,
  minScore: 0.1,
  temperature: 0.3,
  maxTokens: 800,
  timeoutMs: 120000,
  promptVersion: 'v2', // v1=原版 Prompt；v2=修订版 Prompt（见 promptTemplates.js）
};

/** Agent 循环参数（实验6 链路，作为实验7 的「修订版」原型） */
export const AGENT_CONFIG = {
  maxSteps: 8,
  llmTimeoutMs: MODEL_CONFIG.timeoutMs,
  maxTotalMs: 300000,
  maxParseRetries: 2,
  temperature: MODEL_CONFIG.temperature,
  maxTokens: MODEL_CONFIG.maxTokens,
};

/** Prompt 版本标识（正文集中在 promptTemplates.js / agent.js，此处只登记版本号便于对比） */
export const PROMPT_CONFIG = {
  agentVersion: 'AGENT-P2', // 基线（实验7 V2）：时间预算 + 重复检索合并
  agentVersions: {
    v9base: 'AGENT-P2（基线）',
    v9r1: 'AGENT-P3（+越界请求与拒绝口径）',
    v9r2: 'AGENT-P4（+输出自检/复核回喂/上下文裁剪）',
  },
  ragVersions: ['v1', 'v2'],
  defaultRagVersion: 'v2',
};

/**
 * 版本特性开关：
 * - V1 = 实验6 已提交原型（无工具结果缓存、无烹饪时间预算校验）
 * - V2 = 实验7 修订版（同参数工具结果复用 + 烹饪时间不超偏好上限）
 * 评测时用同一份代码、不同开关复现两版行为，避免维护两份代码。
 */
export const VARIANTS = {
  v1: {
    label: 'V1 初版（实验6 提交）',
    promptV2: false,
    toolResultCache: false,
    timeBudgetCheck: false,
    singleIngredientFallback: false,
    preferenceCheck: false,
    maxSteps: 8,
  },
  v2: {
    label: 'V2 修订版（实验7 迭代）',
    promptV2: true,
    toolResultCache: true,
    timeBudgetCheck: true,
    singleIngredientFallback: true,
    preferenceCheck: true,
    maxSteps: 10, // V2 增加约束后多菜任务的工具轮次增加，步数预算由 8 提到 10
  },
  // 实验9：以实验8 集成版为基线，同集评测两轮修改
  v9base: {
    label: '实验9 基线（实验8 集成版，Prompt AGENT-P2）',
    promptV2: true,
    toolResultCache: true,
    timeBudgetCheck: true,
    singleIngredientFallback: true,
    preferenceCheck: true,
    maxSteps: 10,
    selfCheck: false,
    repairFinal: false,
    compactContext: false,
    maxRepairs: 0,
  },
  v9r1: {
    label: '实验9 第一轮（越界请求与拒绝口径，Prompt AGENT-P3）',
    promptV2: true,
    toolResultCache: true,
    timeBudgetCheck: true,
    singleIngredientFallback: true,
    preferenceCheck: true,
    maxSteps: 10,
    scopeRule: true,
    selfCheck: false,
    repairFinal: false,
    compactContext: false,
    maxRepairs: 0,
  },
  v9r2: {
    label: '实验9 第二轮（输出自检 + 复核回喂 + 上下文裁剪，Prompt AGENT-P4）',
    promptV2: true,
    toolResultCache: true,
    timeBudgetCheck: true,
    singleIngredientFallback: true,
    preferenceCheck: true,
    maxSteps: 10,
    scopeRule: true,
    selfCheck: true,
    repairFinal: true,
    compactContext: true,
    maxRepairs: 1,
  },
};

/** 当前默认版本（可被 EVAL_VARIANT / CLI 参数覆盖）
 * 实验9 结论：第一轮（v9r1，越界拒绝口径）全量 18/18 且耗时/tokens 均优于基线，
 * 作为默认版本；v9r2（自检+复核回喂+上下文裁剪）实测无额外收益，保留为可选配置。
 */
export const DEFAULT_VARIANT = process.env.AI_VARIANT || 'v9r1';

export function getVariant(name = null) {
  const key = String(name || DEFAULT_VARIANT || 'v2').toLowerCase();
  return { key: VARIANTS[key] ? key : 'v2', ...(VARIANTS[key] || VARIANTS.v2) };
}

/**
 * 费用估算口径（仅用于报告中的量级参考，非账单依据）
 * 依据阿里云百炼 qwen-plus 公开价目：输入 0.0008 元/千 tokens、输出 0.002 元/千 tokens。
 * mock 模式无真实 usage，费用记为 0 并标注「未调用收费接口」。
 */
export const PRICING = {
  currency: 'CNY',
  inputPerKToken: 0.0008,
  outputPerKToken: 0.002,
  basis: '阿里云百炼 qwen-plus 公开价目（估算，非实际账单）',
};

export function estimateCost(usage) {
  if (!usage || usage.total_tokens === null || usage.total_tokens === undefined) return 0;
  const promptTokens = usage.prompt_tokens ?? 0;
  const completionTokens = usage.completion_tokens ?? 0;
  const cost = (promptTokens / 1000) * PRICING.inputPerKToken + (completionTokens / 1000) * PRICING.outputPerKToken;
  return Number(cost.toFixed(6));
}

/** 供报告/日志展示的配置快照（不含任何密钥） */
export function configSnapshot() {
  return {
    model: {
      name: process.env.LLM_API_KEY ? MODEL_CONFIG.name : `${MODEL_CONFIG.name}（未配置密钥，mock）`,
      temperature: MODEL_CONFIG.temperature,
      maxTokens: MODEL_CONFIG.maxTokens,
      timeoutMs: MODEL_CONFIG.timeoutMs,
    },
    rag: { ...RAG_CONFIG },
    agent: { ...AGENT_CONFIG },
    prompt: { ...PROMPT_CONFIG },
    pricing: { ...PRICING },
  };
}