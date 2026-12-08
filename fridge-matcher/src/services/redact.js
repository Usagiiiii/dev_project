/**
 * 敏感信息脱敏（实验10 2.3 / 2.6）
 *
 * 目标：日志、错误提示、前端展示中不出现完整的手机号、邮箱、身份证号、API Key、
 * 带凭据的 URL。策略是「模式识别 + 局部掩码」，保留可排查的上下文（运营商号段、
 * 邮箱域名、证件后四位），不做整段删除。
 *
 * 注意：脱敏只降低泄露面，不替代「不采集不必要字段」；模型请求体本身仍会带用户原问题，
 * 这是业务必需（见报告 3.3 的数据流说明）。
 */

/** 按顺序应用的脱敏规则；to 接收匹配与捕获组，返回替换文本 */
const RULES = [
  {
    name: 'phone',
    // 中国大陆手机号：13x~19x 开头，11 位；用前后非数字断言避免误伤订单号中的片段
    re: /(?<!\d)(1[3-9]\d)\d{6}(\d{2})(?!\d)/g,
    to: (_m, head, tail) => `${head}****${tail}`,
  },
  {
    name: 'email',
    re: /([A-Za-z0-9._%+-]{2})[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g,
    to: (_m, head, domain) => `${head}***${domain}`,
  },
  {
    name: 'idcard',
    // 18 位身份证：保留前 4 位与后 4 位
    re: /(?<!\d)(\d{4})\d{10}(\d{4})(?!\d)/g,
    to: (_m, head, tail) => `${head}**********${tail}`,
  },
  {
    name: 'api_key',
    re: /\b(?:sk|ak|pk)-[A-Za-z0-9._-]{8,}\b/gi,
    to: () => '[REDACTED_KEY]',
  },
  {
    name: 'bearer',
    re: /\bBearer\s+[A-Za-z0-9._-]{8,}/gi,
    to: () => 'Bearer [REDACTED]',
  },
  {
    name: 'url_secret',
    re: /([?&](?:key|token|api_key|access_token)=)[^&\s#]+/gi,
    to: (_m, prefix) => `${prefix}[REDACTED]`,
  },
];

/** 控制字符与双向文本控制符：日志里会造成伪造行、终端乱序，统一剔除 */
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E]/g;

/**
 * 对单段文本脱敏，并按 maxLen 截断（默认 200，避免把整段用户输入写进日志）。
 * @param {unknown} text
 * @param {{maxLen?: number}} options
 * @returns {string}
 */
export function redactText(text, { maxLen = 200 } = {}) {
  let out = String(text ?? '');
  for (const rule of RULES) out = out.replace(rule.re, rule.to);
  out = out.replace(CONTROL_RE, '');
  if (maxLen > 0 && out.length > maxLen) out = `${out.slice(0, maxLen)}…`;
  return out;
}

/** 日志里记录用户问题时的统一口径：先脱敏再截到 40 字 */
export function summarizeQuestion(question) {
  return redactText(question, { maxLen: 40 });
}

/**
 * 递归脱敏对象（日志 meta 用）。数组与普通对象逐层处理，字符串统一脱敏并截到 200 字。
 * 深度上限 4，避免异常对象导致递归过深。
 */
export function redactObject(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactText(value, { maxLen: 200 });
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 4) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.map((v) => redactObject(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactObject(v, depth + 1);
    return out;
  }
  return String(value);
}

/** 供测试与报告引用：当前启用的脱敏规则名 */
export const REDACT_RULES = RULES.map((r) => r.name);
