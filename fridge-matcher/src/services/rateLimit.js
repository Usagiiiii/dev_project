/**
 * 轻量频控（实验10 2.5 / 2.6）
 *
 * 目的：限制单位时间内「创建 AI 任务」的次数，避免误点、脚本刷接口或
 * 提示注入被用来放大模型调用次数（每次任务最多 10 步模型调用）。
 *
 * 实现：进程内固定窗口计数（单机单进程的个人软件足够；多实例部署需换 Redis 等共享存储）。
 * 键为调用方 IP，窗口默认 60 秒、上限 20 次，可用环境变量 AI_RATE_LIMIT_MAX 调整。
 */

const buckets = new Map();

/**
 * 检查一次调用是否放行。
 * @param {string} key 调用方标识（通常为 IP）
 * @param {{limit?: number, windowMs?: number}} options
 * @returns {{allowed: boolean, remaining: number, retryAfterMs: number}}
 */
export function checkRateLimit(key, { limit = 20, windowMs = 60_000 } = {}) {
  const now = Date.now();
  const safeKey = String(key || 'unknown');
  let bucket = buckets.get(safeKey);
  if (!bucket || now - bucket.start >= windowMs) {
    bucket = { start: now, count: 0 };
    buckets.set(safeKey, bucket);
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return { allowed: false, remaining: 0, retryAfterMs: Math.max(0, bucket.start + windowMs - now) };
  }
  return { allowed: true, remaining: limit - bucket.count, retryAfterMs: 0 };
}

/** 测试用：清空计数 */
export function resetRateLimit() {
  buckets.clear();
}

/** 测试/报告用：查看某个键当前计数（不增加） */
export function peekRateLimit(key) {
  return buckets.get(String(key)) || null;
}
