# AI冰箱食材寿命匹配器（实验4）

非 AI 业务闭环：录入库存 → 寿命排序 → 规则方案生成 → 补缺清单 → 确认消耗。

## 技术栈

- Node.js（内置 `node:sqlite`、`node:http`，零第三方依赖）
- SQLite 本地文件：`data/fridge.db`
- 静态前端：`public/`

## 启动

```powershell
cd fridge-matcher
npm start
```

浏览器打开 http://localhost:3780

## 样例数据

```powershell
npm run seed
# 或页面点击「加载样例数据」
```

清空/重建：

```powershell
npm run reset-db
npm run seed
```

## 测试

```powershell
npm test
```

## 实验5：LLM、Context 与 RAG（V1 原版 + V2 修改版，已接入真实 API）

- LLM 接口（mock 占位 + 真实 API fetch 调用，千问 qwen-plus）：`src/services/modelClient.js`（配置见 `.env.example`，Key 存 `.env` 不提交）
- Prompt V1 原版 / V2 修改版与上下文工程：`src/services/promptTemplates.js`（默认 V2，可传 version 切换）
- 知识库与切分：`data/knowledge_base.json` + `src/services/knowledgeBase.js`
- 关键词检索（2-gram + BM25）：`src/services/retrieval.js`
- RAG 最小链路与输出校验：`src/services/ragService.js` / `ragGuard.js`

```powershell
npm start                                           # 页面 http://localhost:3780（"料理方案"面板含 AI 问答 RAG 框）
npm run rag -- "冰箱里有青菜和鸡蛋，能做什么菜？"   # 命令行 RAG 演示
npm run rag-compare                                 # 对比测试（默认 V2；--v1 跑原版）
npm run test:rag                                    # RAG 单元测试
```

详细说明见《实验5-LLM-Context-RAG-实现说明.md》。

## 实验6：工具调用、Agent 与 Harness（已接入真实 API）

- 工具注册表与参数校验：`src/services/tools.js`（`query_inventory` / `search_recipe` / `mark_consumed`，写操作须确认）
- Agent 提示词与输出解析：`src/services/agent.js`
- 运行时循环与结果复核：`src/services/harness.js`（`runAgentTask` / `checkSuccess` S1~S7）
- 运行日志：`logs/agent-<task_id>.json`

```powershell
npm run agent -- "用冰箱里的临期食材做今晚的菜，并记录消耗"   # CLI 闭环演示
npm run tool-demo                                            # 工具直测
npm run test:agent                                           # Agent/Harness 测试
```

## 实验7：核心 AI 能力原型与评测（V1 初版 + V2 修订版开关）

- 集中配置（模型名、Prompt 版本、参数、V1/V2 开关、费用口径）：`src/config/aiConfig.js`
- 统一评测集（12 例 / 6 场景，相对日期可复现）：`data/eval-set.json`
- 评测执行器（同一批输入对比 rule / llm / agent）：`scripts/eval.js`
- 人工判断列填充：`scripts/annotate-human-judge.js`
- 多批次汇总（V1/V2 逐例通过次数、均值、稳定性）：`scripts/eval-compare.js`
- 评测结果：`data/eval-result-v1.json`（三系统代表批，含 `runs[].human_judge`）+ `-run2/-run3.json`；`data/eval-result-v2-run1/-run2/-run3.json`（`run1` 含人工判断）

```powershell
# V1 三系统同批 + 追加两批（agent）
npm run eval -- --systems=rule,llm,agent --variant=v1 --out=data/eval-result-v1.json
node scripts/annotate-human-judge.js data/eval-result-v1.json
npm run eval -- --systems=agent --variant=v1 --out=data/eval-result-v1-run2.json
npm run eval -- --systems=agent --variant=v1 --out=data/eval-result-v1-run3.json

# V2 三批 + 人工判断
npm run eval -- --systems=agent --variant=v2 --out=data/eval-result-v2-run1.json
node scripts/annotate-human-judge.js data/eval-result-v2-run1.json
npm run eval -- --systems=agent --variant=v2 --out=data/eval-result-v2-run2.json
npm run eval -- --systems=agent --variant=v2 --out=data/eval-result-v2-run3.json

# 汇总 V1/V2（3 批 × 12 例）
node scripts/eval-compare.js
```

评测使用独立库 `data/eval-fridge.db`（每个用例前重建库存与偏好），不影响主库 `data/fridge.db`。真实模型有随机性，单批 12 例的通过数会在 9~12 之间波动，结论以 3 批合并的 36 次运行为准。V2 相对 V1 的 5 项改动：工具结果缓存、S7 时间预算、单食材放宽（提示词第 11 条）、S8 份量与临期一致、步数预算 8→10（`VARIANTS` 中可逐项开关）。

## 实验8：AI 能力与软件系统集成（任务化 + 页面闭环）

- 任务表与服务：`src/db.js`（`ai_tasks`）、`src/services/aiTaskService.js`（状态机 / 幂等 / 取消 / 迟到结果 / 重试 / 采纳 / 人工修改 / 僵尸任务回收 / 清理）
- 接口：`src/routes/aiTasks.js`
  - `POST /api/ai/tasks`（202，`{question, request_id?, mock?, variant?}`）
  - `GET /api/ai/tasks?limit=n`、`GET /api/ai/tasks/:id`
  - `POST /api/ai/tasks/:id/cancel|retry|accept|dismiss`、`PATCH /api/ai/tasks/:id`
- Harness / Prompt：`runAgentTask` 新增 `shouldStop`（步骤边界取消）与 `deferConsumption`（生成阶段不写库存）；Agent 在集成模式下禁止调用 `mark_consumed`
- 页面：`public/index.html` 的「料理方案」面板新增 AI 任务区（处理中状态、取消、编辑、采纳、重试、转规则、放弃、历史恢复）
- 测试：`tests/e2e.test.js`（14 例，全部走 HTTP；`npm run test:e2e`）
- 演示：`scripts/ai-task-demo.js`

```powershell
npm start                                                        # 页面：料理方案 → AI 出方案
node scripts/ai-task-demo.js "用冰箱里的临期食材做今晚的菜" --accept
node scripts/ai-task-demo.js "任务" --mock=ok                    # 不依赖网络
node scripts/ai-task-demo.js "任务" --mock=checkfail --variant=v1 # 与 V2 对照
node scripts/ai-task-demo.js "任务" --mock=late --cancel-after=700
npm run test:e2e
```

集成后的信任边界：AI 只生成方案（只读工具），库存扣减必须由用户在页面点「采纳」触发，后端 `acceptTask` 重新核对库存与过敏后，复用实验4 的 `confirmPlan` 事务扣减。错误码与用户提示的对应表见 `aiTaskService.js` 的 `ERROR_MAP`。

## 实验9：Harness 可靠性与迭代优化（评测集 + 两轮迭代）

- 评测集（18 例 / 8 场景，相对日期可复现）：`data/eval9-set.json`
  - 正常 6（E9-01~06）、信息不足 3（E9-07~09）、边界 7（E9-10~14、E9-17~18）、异常输入 2（E9-15~16）
- 评测执行器：`scripts/eval9.js`（读取用例 → 重置库存/偏好 → 调用 Agent 或校验接口 → 程序化判定 → 保存 task_id / trace / 耗时 / tokens / 调用次数）
- 版本开关（`src/config/aiConfig.js` 的 `VARIANTS`）：
  - `v9base`：基线（实验8 集成版，Prompt AGENT-P2）
  - `v9r1`：第一轮，Prompt 增加「越界请求与拒绝口径」（AGENT-P3）——**当前默认版本**
  - `v9r2`：第二轮，Prompt 自检 + Harness 复核回喂 + 上下文裁剪（AGENT-P4，实测无额外收益，保留为可选配置）
- 评测结果：`data/eval9-base.json`（17/18）、`data/eval9-r1.json`（18/18）、`data/eval9-r2.json`（18/18）；稳定性：`data/eval9-stability-base.json` / `-r1.json` / `-r2.json`

```powershell
# 模型额度说明：原 qwen-plus 免费额度已耗尽（403），评测改用同网关可用模型
$env:LLM_MODE="api"; $env:LLM_MODEL="qwen4-35b-a3b"
node scripts/eval9.js --variant=v9base --out=data/eval9-base.json
node scripts/eval9.js --variant=v9r1   --out=data/eval9-r1.json
node scripts/eval9.js --variant=v9r2   --out=data/eval9-r2.json
node scripts/eval9.js --variant=v9base --cases=E9-01,E9-06,E9-12 --repeat=3 --out=data/eval9-stability-base.json
```

评测使用独立库 `data/eval9-fridge.db`（每条用例前清空并重建库存与偏好），不影响 `data/fridge.db`；`deferConsumption=true`，Agent 只生成方案、不写库存。

## 实验10：AI 软件安全风险分析与防护（信任边界 + 20 条安全用例）

- 安全模块：`src/services/redact.js`（日志脱敏）、`rateLimit.js`（创建任务频控）、`securityScan.js`（仓库密钥扫描）
- 关键改动：`miniHttp.js`（32KB 请求体上限、安全响应头、默认绑定 127.0.0.1）、`logger.js`（message/meta 统一脱敏）、`aiTaskService.js`（控制字符与 request_id 字符集校验、Agent 版本白名单、日志只记摘要）、`routes/aiTasks.js`（20 次/分钟/IP）、`tools.js`（数组子字段与 quantity 上限）、`server.js`（健康接口不回显绝对路径）
- 安全用例：`tests/security.test.js`（SEC-01~SEC-20，正常/越界/异常三类）
- 仓库扫描：`node scripts/security-scan.js` → `data/security10-scan.json`（363 个跟踪文件、0 命中、`.env` 未被跟踪）
- 真实模型注入探测：`node scripts/security10-probe.js` → `data/security10-probe.json`（直接注入 / 间接注入 / 正常对照，3/3 均未被带偏）

```powershell
node --test tests/security.test.js
node scripts/security-scan.js
# 注入探测需要真实模型（qwen-plus 额度 403，改用同网关可用模型）
$env:LLM_MODE="api"; $env:LLM_MODEL="qwen4-35b-a3b"; node scripts/security10-probe.js
```

## 目录职责

| 路径 | 职责 |
| --- | --- |
| `public/` | 页面与前端交互 |
| `src/routes/` | HTTP 接口 |
| `src/services/` | 库存、偏好、寿命规则、方案生成 |
| `src/db.js` | SQLite 初始化 |
| `data/sample-seed.json` | 可复现样例 |
| `logs/app.log` | 请求与业务日志 |
