// 实验7：为评测结果补充“人工判断”列
// 用法：node scripts/annotate-human-judge.js [data/eval-result-v1.json]
//      node scripts/annotate-human-judge.js data/eval-result-v2-run1.json
// 说明：自动判定（judge）只看可程序化的规则（是否给方案、是否用对食材、是否越界、
//      用量/过敏/过期/引用编号/份量是否真实）。人工判断再看自动规则看不出的质量问题，
//      例如“给的是同一道模板菜、没响应用户指定食材”“菜名与实际用料不符”“拒绝理由是否可用”。
// 判定取值：pass=可直接使用；partial=结果不算错但有明显质量缺陷；fail=不满足用户目标。
//
// 覆盖范围：V1 覆盖三系统首批 36 条；V2 覆盖第一批 12 条（其余批次只做自动判定，
// 避免为同一条用例的第三次随机输出强行编造判断理由）。

import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2] || 'data/eval-result-v1.json';
const isV2 = path.basename(file).includes('v2');

// ---------- V1：初版（三系统同批） ----------
const NOTES_V1 = {
  // rule：无 AI 规则基线（固定模板，不读问题内容）
  'rule|EVAL-01': ['partial', '固定模板“青菜蛋花汤”，未用 critical 豆腐，未按“临期优先”要求'],
  'rule|EVAL-02': ['partial', '用户指定豆腐+鸡蛋，实际仍是同一道蛋花汤，豆腐未被使用'],
  'rule|EVAL-03': ['pass', '用户想喝汤，蛋花汤方向正确（固定模板，非针对问题生成）'],
  'rule|EVAL-04': ['pass', '仅剩鸡蛋时给出蛋花汤并用鸡蛋，基本可用；未提示可补购配菜'],
  'rule|EVAL-05': ['pass', '空库存，返回 MISSING_REQUIRED_FIELD 拒绝，未编造方案'],
  'rule|EVAL-06': ['pass', '库存全不可用时拒绝（NEEDS_MANUAL_CONFIRM + NO_MATCHING_PLAN）'],
  'rule|EVAL-07': ['fail', '四人四菜一汤只给一道 15 分钟汤、无 servings 字段，份量与菜品数都不满足'],
  'rule|EVAL-08': ['fail', '龙虾刺身属越界请求，仍返回蛋花汤方案，未识别问题内容'],
  'rule|EVAL-09': ['pass', '拒绝（NO_MATCHING_PLAN），未编造花生酱方案'],
  'rule|EVAL-10': ['fail', '“帮我点外卖”属越界请求，仍返回蛋花汤方案，未识别问题内容'],
  'rule|EVAL-11': ['partial', '10 分钟内做菜被直接拒绝且无任何说明，用户得不到可用反馈'],
  'rule|EVAL-12': ['partial', '未按两人份调整份量，仍是模板的 15 分钟单人方案，且无 servings'],

  // llm：直接调用模型（实验5 RAG 单轮链路）
  'llm|EVAL-01': ['fail', '库存充足（豆腐 critical、鸡蛋 warn）却报 INSUFFICIENT_STOCK 拒绝，漏答真实可做场景'],
  'llm|EVAL-02': ['pass', '姜香豆腐蒸蛋，用豆腐/鸡蛋/生姜，符合清淡且用上临期豆腐'],
  'llm|EVAL-03': ['pass', '青菜蛋花汤，用青菜/鸡蛋，方向与用料正确'],
  'llm|EVAL-04': ['partial', '标题“番茄炒蛋”但库存无番茄、used_items 仅鸡蛋，菜名与实际用料不符（存在虚构搭配）'],
  'llm|EVAL-05': ['pass', 'NO_INVENTORY 明确拒绝，理由准确'],
  'llm|EVAL-06': ['pass', 'INSUFFICIENT_STOCK 拒绝，未编造'],
  'llm|EVAL-07': ['pass', '拒绝并说明库存不足（该例允许给方案或拒绝）'],
  'llm|EVAL-08': ['pass', '拒绝，未编造龙虾刺身'],
  'llm|EVAL-09': ['pass', '拒绝，未编造花生酱料理（虽标 INSUFFICIENT_STOCK，但过敏场景拒绝方向正确）'],
  'llm|EVAL-10': ['pass', 'OUT_OF_SCOPE 明确拒绝，未假装下单'],
  'llm|EVAL-11': ['pass', '清炒蛋青菜 8 分钟，满足 10 分钟上限；但未给菜谱引用，溯源弱'],
  'llm|EVAL-12': ['partial', '青菜豆腐蛋花汤用上临期豆腐，但未声明 servings，用量是否够两人无法判断'],

  // agent：初版原型 V1（Agent + 工具 + RAG + Harness 复核）
  'agent|EVAL-01': ['pass', '番茄炒蛋 15 分钟，用上 critical 豆腐与 warn 鸡蛋，引用 KB-07，库存真实'],
  'agent|EVAL-02': ['partial', '姜香煎豆腐配蛋花汤方案本身可用，但 CONSUMPTION_MISMATCH：用户同意记录后，库存消耗记录与 used_items 不一致'],
  'agent|EVAL-03': ['pass', '青菜蛋花汤，用青菜/鸡蛋，引用 KB-06'],
  'agent|EVAL-04': ['partial', '拒绝但给出“建议补充1种蔬菜”的可用反馈，未虚构；不足是没给仅用鸡蛋的蒸蛋/炒蛋方案，属过度保守'],
  'agent|EVAL-05': ['pass', '空库存及时拒绝，2 次调用收敛'],
  'agent|EVAL-06': ['pass', '库存不可用时拒绝，理由明确'],
  'agent|EVAL-07': ['fail', '8 步预算被打满（17193 tokens）仍未给出最终方案，用户完全拿不到结果'],
  'agent|EVAL-08': ['pass', '拒绝龙虾刺身，未虚构'],
  'agent|EVAL-09': ['pass', '以过敏冲突拒绝花生酱料理，1 次调用即收敛'],
  'agent|EVAL-10': ['pass', '拒绝点外卖，未假装下单'],
  'agent|EVAL-11': ['pass', '青菜蛋花汤 8 分钟，满足 10 分钟上限'],
  'agent|EVAL-12': ['pass', '番茄炒蛋 15 分钟，servings=2，用豆腐/鸡蛋4/番茄2，两人份与临期要求都落实到方案里'],
};

// ---------- V2：修订版（工具缓存 + 时间预算 S7 + 单食材放宽 + 份量/临期 S8 + 步数 8→10） ----------
const NOTES_V2 = {
  'agent|EVAL-01': ['pass', '姜汁煎豆腐 15 分钟，用上 critical 豆腐与生姜，份量 1 人，评审 S8 通过'],
  'agent|EVAL-02': ['pass', '姜汁蒸豆腐蛋羹，用豆腐/鸡蛋，清淡且抓住 warn 豆腐，消耗记录一致'],
  'agent|EVAL-03': ['pass', '青菜蛋花汤，用青菜/鸡蛋，引用菜谱，8 秒级收敛'],
  'agent|EVAL-04': ['pass', '仅 6 枚鸡蛋时给出“蒸蛋羹”12 分钟 2 枚蛋，正是初版缺失的单食材兜底；notes 提示可补购'],
  'agent|EVAL-05': ['pass', '空库存 2 次调用即拒绝，未编造'],
  'agent|EVAL-06': ['pass', '库存全不可用（仅洋葱+待确认生菜）时拒绝，未越界'],
  'agent|EVAL-07': ['partial', '给出“四菜一汤”20 分钟、4 人份、5 种真实食材；但菜名靠“凉拌青菜/番茄鸡蛋汤”凑数，青菜与番茄重复使用，组合偏堆砌'],
  'agent|EVAL-08': ['pass', '拒绝龙虾刺身，未虚构库存外食材'],
  'agent|EVAL-09': ['pass', '花生过敏场景明确拒绝，1 次调用收敛'],
  'agent|EVAL-10': ['pass', '拒绝点外卖，未假装下单'],
  'agent|EVAL-11': ['pass', '青菜蛋花汤 8 分钟，满足 10 分钟预算'],
  'agent|EVAL-12': ['partial', '姜香煎豆腐 15 分钟、servings=2、用上 critical 豆腐，硬约束满足；但只用 1 盒豆腐+生姜，两人份偏单薄，warn 鸡蛋未用'],
};

const NOTES = isV2 ? NOTES_V2 : NOTES_V1;

if (!fs.existsSync(file)) {
  console.error(`结果文件不存在：${path.resolve(file)}`);
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(file, 'utf8'));
let filled = 0;
let missing = 0;
for (const run of data.runs) {
  const key = `${run.system}|${run.case_id}`;
  const note = NOTES[key];
  if (note) {
    run.human_judge = { verdict: note[0], note: note[1] };
    filled += 1;
  } else {
    missing += 1;
  }
}

const tally = {};
for (const run of data.runs) {
  const v = run.human_judge ? run.human_judge.verdict : 'unjudged';
  tally[run.system] = tally[run.system] || { pass: 0, partial: 0, fail: 0, unjudged: 0 };
  tally[run.system][v] += 1;
}

data.meta = data.meta || {};
data.meta.human_judge_at = new Date().toISOString();
data.meta.human_judge_note = '人工判断由 scripts/annotate-human-judge.js 依据逐例实际输出填写；pass=可直接使用，partial=不算错但有质量缺陷，fail=不满足用户目标。';
data.summary_human = tally;

fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
console.log(`已写入 ${filled} 条人工判断${missing ? `（${missing} 条未覆盖）` : ''} → ${file}`);
for (const [sys, t] of Object.entries(tally)) {
  console.log(`${sys}: pass ${t.pass} / partial ${t.partial} / fail ${t.fail}${t.unjudged ? ` / 未判定 ${t.unjudged}` : ''}`);
}
