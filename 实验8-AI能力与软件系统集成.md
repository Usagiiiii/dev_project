# 实验8：AI能力与软件系统集成

## 学习通提交说明

- **提交平台：** 只向学习通对应的作业上传一份PDF文件。
- **文件命名：** 班级-学号-姓名-实验8-AI能力与软件系统集成.pdf。
- **PDF内容：** 集成方案、核心用户流程、任务状态、端到端测试、试用、两周版本对比，附仓库链接与Commit。
- **截止时间：** 以学习通作业设置为准。

## 1. 实验目的

- 将核心AI原型接入个人软件的界面、业务和数据层，形成用户可完成的真实任务流程。
- 处理模型等待过程、会话或任务状态、错误提示、取消、重试和降级等AI软件集成问题。
- 通过端到端测试验证功能、交互、数据和AI结果的一致性。

## 2. 实验内容

### 2.1 集成边界与接口统一

- 比较AI原型与现有软件的输入输出，列出需要统一的字段名称、数据格式、任务状态和错误信息；项目具有账号或权限控制时，还应说明身份验证和权限要求。
- 使用顺序图或流程图描述界面、业务、AI模块及实际使用的数据或工具之间的调用，标出等待步骤，以及信任级别或权限发生变化的位置，例如用户输入进入后端、外部资料进入模型上下文。
- 建立接口字段和状态对应表，说明各模块的职责；关键输入校验与权限检查由后端或实际执行模块负责，不能只依赖界面限制。

### 2.2 页面与核心用户流程

- 将实验7的AI能力接入实验4的基础软件，使用户能从正常入口完成一条核心任务。
- 实现与项目有关的输入、等待提示、编辑和保存等交互；使用RAG时展示来源。无法获知实际进度时，显示“处理中”等状态，不编造进度百分比。
- 对不确定或需要核验的AI结果给出明显提示，并允许用户修改、重新生成、转为人工处理或放弃结果，明确人和AI如何接力完成任务。

### 2.3 状态、会话与数据持久化

- 定义任务状态及转换条件，如等待、处理中、成功、失败和取消，处理重复提交及刷新后的状态恢复；不支持恢复的任务，应明确提示重新操作。
- 说明最终输出以及项目实际使用的会话历史、检索结果或工具结果是否保存、保存多久和如何清理；不使用会话、RAG或工具的项目不必增加相应数据。
- 使用任务编号、会话编号或其他方式区分任务，交错发起两个不同任务，检查不同返回顺序下输入、中间结果和最终结果不会混用。
- 支持取消时，说明是否只停止界面等待、是否停止后续模型或工具调用，并处理迟到结果。

### 2.4 错误提示与降级策略

- 处理与项目有关的输入不合法、模型拒绝、模型超时、输出校验失败或网络中断；项目使用RAG或工具时，还应处理没有检索结果或工具调用失败。
- 错误提示说明当前状态和可采取的操作，按需提供规则流程、明确标注的缓存结果或人工处理入口。重试可能修改数据的任务前，先核对执行状态，避免重复写入。
- 演示至少一种AI不可用时的处理流程，可通过模拟超时或服务异常触发，确认用户能够继续操作或安全退出。

### 2.5 端到端测试与缺陷修复

- 建立不少于8个端到端用例，覆盖正常流程、错误输入、等待或失败、重复操作及数据保存等相关情况，记录前置条件、操作、预期、实际结果和日志或截图。
- 对实际发现的缺陷记录影响、复现步骤、可能原因、修复Commit和复测结果，并重跑相关原有用例，检查修改是否破坏已有功能；未发现缺陷时说明检查范围与依据。
- 在固定的软件版本、模型和主要配置下，邀请至少1名同学试用核心流程。试用过程中只提供正常的运行说明，不直接替试用者操作，记录其完成情况、困惑、反馈、修改和再次测试结果。

## 3. 操作记录

- 截图、代码和日志等必须编号并配文字说明。

本节按 2.1~2.5 的顺序给出实现与证据；图1~图6 的截图脚本见《截图操作清单-实验8.md》，试用记录见《试用记录表-实验8.md》。

### 3.1 对应 2.1：集成边界与接口统一

**（1）AI 原型与基础软件的输入输出对照**

实验7 的 Agent 原型是一个命令行程序：输入是一句自然语言任务，输出是一份 `final` 方案 JSON 和一份运行日志；它没有自己的页面、任务记录和库存写入权限。实验4 的基础软件是一个有页面、有 SQLite、有人工确认的专业化库存软件。两者要接起来，必须先把「一句话 → 一个结果」改造成「一条任务 → 一个可被用户接手的业务对象」。

| 项目 | 实验7 原型（CLI） | 实验4 软件（Web） | 集成后的统一形态 |
| --- | --- | --- | --- |
| 输入 | 命令行参数字符串 | 表单 / JSON 请求 | `question`（≤200 字）+ `request_id`（幂等键） |
| 执行者 | 当前进程同步跑完 | 页面请求后立即返回 | 后台任务，HTTP 202 + 任务编号 |
| 中间状态 | 只打印在终端 | 无 | `ai_tasks` 表 + 页面状态条 |
| 输出 | `final` JSON | `plans` 表记录 | 先把 `final` 存为任务结果，用户采纳后才写入 `plans` |
| 写库存 | Agent 调 `mark_consumed` 并询问确认 | 用户点「确认执行」调 `confirmPlan` | 生成阶段只读；采纳时由 `confirmPlan` 统一扣减 |
| 失败 | 进程退出码 + 文本 | 统一 `{ok:false,error:{code,message}}` | 任务 `failed` + 错误码 + 可执行动作 |

**（2）字段统一（`final` → 任务结果 → `plans`）**

| `final` 字段 | 任务结果（`ai_tasks.result_json`） | `plans` 表字段 | 统一规则 |
| --- | --- | --- | --- |
| `title` | `title` | `title` | 必填，采纳前允许用户改写（≤40 字） |
| `servings` | `servings`（数字） | 不落库 | 必须等于偏好人数（S8），否则任务失败 |
| `cooking_minutes` | `cooking_minutes`（数字） | `cooking_minutes` | 不得超过偏好上限（S7） |
| `used_items[{name,quantity,unit}]` | 原样保存 | `used_items_json`，并补 `ingredient_id` | 采纳时按「名称+单位」在库存中解析出 `ingredient_id`，解析失败即 `STOCK_CHANGED` |
| `steps[]` | `steps` | `steps_json` | 允许页面编辑；用量不可改 |
| `references[]` | `references` | 不落库 | 只允许知识库真实编号（S5） |
| `reason` / `notes` | 同名字段 | `reason` / `notes` 不单独建列 | 作为方案依据展示 |
| `error` / `message` | 转成 `error_json` | — | `MODEL_DECLINED` 单独映射为 `AI_DECLINED` |
| — | `variant` / `usage` / `elapsed_ms` / `log_path` | `source='ai_agent'` | 便于在页面上说明「哪个版本、花了多少、日志在哪」 |

**（3）状态对应表**

原型只有「跑完/失败」两种结果；软件需要区分「用户在等」「用户取消」「用户放弃」「已采纳」。统一后的状态机见 3.3，这里先给对应关系。

| 原型内部状态 | 任务状态 | 页面文案 | 允许的用户动作 |
| --- | --- | --- | --- |
| 刚创建、尚未执行 | `queued` | 排队中 | 取消 |
| 循环执行中 | `running` | 处理中（已等待 Ns） | 取消 |
| `completed` 且复核通过 | `succeeded` | 已完成 | 修改、采纳、重新生成、放弃 |
| `failed` / `llm_failed` / `parse_failed` / `max_steps_reached` / `total_timeout` | `failed` | 未产出可用方案 | 重试、转规则方案、放弃 |
| 用户取消 | `cancelled` | 已取消 | 重新发起 |
| 用户放弃结果 | `dismissed` | 已放弃 | 重新发起 |
| 已采纳 | 状态仍为 `succeeded`，另记 `accepted_plan_id` | 已采纳为计划 #N | 查看计划，不再重复扣减 |

**（4）错误码统一**

原型抛的是 `LLMError.code`（如 `LLM_TIMEOUT`），直接展示给用户没有意义。集成层把「内部错误 → 用户能理解的话 + 能不能重试 + 下一步做什么」固定成一张表（`aiTaskService.js` 的 `ERROR_MAP`），完整表见 3.4。举例：`LLM_TIMEOUT → AI_TIMEOUT`（“模型响应超时，可重试一次，或改用规则方案”）；库存已变 → `STOCK_CHANGED`（“请重新生成”）。

**（5）接口清单**

| 方法与路径 | 输入 | 输出 | 职责 |
| --- | --- | --- | --- |
| `POST /api/ai/tasks` | `{question, request_id?, mock?, variant?}` | 202 + 任务快照 | 校验问题长度；`request_id` 幂等；同问题在跑任务 15 秒内复用；落库后异步执行 |
| `GET /api/ai/tasks?limit=n` | 条数 | 任务列表（含状态、耗时、摘要） | 刷新恢复与历史；顺带回收僵尸任务 |
| `GET /api/ai/tasks/:id` | 任务号 | 任务快照 | 轮询状态与结果 |
| `POST /api/ai/tasks/:id/cancel` | — | 取消后的任务 + 说明 | 置 `cancelled`，置内存停止标记 |
| `POST /api/ai/tasks/:id/retry` | `{request_id?, mock?, variant?}` | 202 + 新任务 | 新建同问题任务，记 `retry_of`；已采纳禁止 |
| `POST /api/ai/tasks/:id/accept` | `{consume?}` | `{task, plan, shopping_list, inventory}` | 解析食材 → 写 `plans`（`source='ai_agent'`）→ `confirmPlan` 二次校验并事务扣减 |
| `PATCH /api/ai/tasks/:id` | `{title?, steps?, notes?, cooking_minutes?}` | 更新后的任务 | 仅未采纳的已成功任务可改；用量不可改 |
| `POST /api/ai/tasks/:id/dismiss` | — | 任务快照 | 放弃结果（已采纳禁止） |

**（6）调用顺序与信任级别变化（图1）**

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户（浏览器）
    participant UI as 页面 app.js
    participant API as 后端路由 /api/ai/tasks
    participant SVC as aiTaskService
    participant DB as SQLite（ai_tasks/plans）
    participant AG as Harness + Agent
    participant T as 工具层（库存/菜谱只读）
    participant LLM as qwen-plus

    U->>UI: 输入任务，点击「让 AI 出方案」
    Note over UI,API: ① 用户输入进入后端（唯一的输入入口）
    UI->>API: POST /api/ai/tasks {question, request_id}
    API->>SVC: 校验长度 / 幂等 / 同问题复用
    SVC->>DB: INSERT ai_tasks(status=queued)
    API-->>UI: 202 {task_id,status}
    Note over UI: ② 等待步骤：只显示「处理中（已等待 Ns）」，不显示百分比
    SVC->>AG: setImmediate 启动 runAgentTask(deferConsumption=true)
    AG->>T: query_inventory（只读，库存快照）
    AG->>LLM: 第 1 次调用（system+user）
    LLM-->>AG: tool 调用 / final JSON
    Note over LLM,AG: ③ 模型输出是不可信文本：解析失败重试、final 需通过 S1~S8
    AG->>T: search_recipe（只读，编号来自知识库）
    AG->>AG: checkSuccess 复核（库存/过敏/份量/时间/引用）
    AG-->>SVC: run 结果（成功或带失败原因）
    SVC->>DB: UPDATE ai_tasks(status/result/error/usage/log_path)
    UI->>API: GET /api/ai/tasks/:id（800ms 轮询）
    API-->>UI: succeeded + result
    Note over UI,U: ④ 信任级别变化：AI 只给建议，写库权限留在用户
    U->>UI: 可修改菜名/步骤 → 点击「采纳并更新库存」
    UI->>API: POST accept
    API->>SVC: 名称+单位 → ingredient_id；不足则 409 STOCK_CHANGED
    SVC->>DB: INSERT plans(source=ai_agent)
    SVC->>SVC: confirmPlan（过敏二次扫描 + 库存复核 + BEGIN/COMMIT 扣减）
    SVC-->>UI: 计划 + 补购清单 + 最新库存
    Note over SVC,DB: ⑤ 任何异常都返回错误码与建议动作，不把原始异常抛给页面
```

图1 用 Mermaid 源码呈现，答辩时可在支持 Mermaid 的编辑器中直接渲染；对应的截图见《截图操作清单-实验8.md》图1。

**（7）信任级别变化点（必须写清楚的地方）**

1. **用户输入进入后端**：`question` 在后端做非空与 ≤200 字校验，页面 `maxlength` 只是体验优化；`request_id` 由后端判重，不能只靠按钮禁用。
2. **模型输出进入业务**：`final` 一律当不可信文本处理，先解析、再复核（`checkSuccess` S1~S8），通过后才写 `result_json`；页面渲染前统一 HTML 转义。
3. **AI 与库存之间**：这是本次集成最关键的权限变化。实验6/7 中 Agent 可以请求 `mark_consumed` 并在确认后直接扣库存；集成后生成阶段 `deferConsumption=true`，Agent 的系统提示明文禁止调用 `mark_consumed`，扣减只在用户点「采纳」时由 `confirmPlan` 执行。这样 AI 的失败/幻觉不会直接改库存。
4. **知识库/工具结果进入上下文**：`search_recipe` 只返回知识库条目编号，`references` 必须命中真实编号（S5）；工具返回的库存项带 `life_level`，模型必须遵守 `expired` / `needs_confirm` 禁用规则。
5. **权限与账号**：本项目是本地单用户应用，没有登录与多角色，因此权限边界用「后端校验 + 用户点击确认」实现；若后续加账号，任务表已有 `request_id` 可以扩展为 `user_id`，接口层再加鉴权即可，不需要改状态机。

### 3.2 对应 2.2：页面与核心用户流程

**（1）页面入口**

AI 能力放在「料理方案」面板顶部，与实验4 的规则方案、实验5 的 RAG 问答同屏，用户不需要记命令：

- 任务输入框（默认「用冰箱里的临期食材做今晚的菜，清淡一点」，`maxlength=200`）
- 「让 AI 出方案」按钮 + 「直接用规则方案」按钮（降级入口，随时可用）
- 状态条：spinner + 「处理中（已等待 Ns）」+「取消任务」
- 结果卡：菜名、依据、用时、人数、消耗库存、步骤、引用编号、备注；「人工修改」（折叠区）；「采纳并更新库存」「重新生成」「放弃结果」
- 最近任务列表：状态徽标 + 问题 + 时间，点击可回看；刷新页面后自动恢复

**（2）核心用户流程（真实执行记录）**

| 步骤 | 用户操作 | 系统行为 | 本次实测证据 |
| --- | --- | --- | --- |
| 1 | 点击「加载样例数据」 | 写入 7 条库存（含 1 条需人工确认、1 条过敏原花生酱） | `POST /api/dev/seed` 返回 7 |
| 2 | 输入任务并提交 | 后端校验、建任务、立即 202 | 任务 `AIT-mx2mv1jp-zb40`，状态 `queued` |
| 3 | 等待 | 页面每 800ms 轮询；只显示已等待秒数 | 0.1s 内完成，期间显示「处理中」 |
| 4 | 查看结果 | 展示方案与引用；服务端已复核 | `鸡蛋配豆腐家常做法`，1 人份，15 分钟，消耗鸡蛋 2 枚、豆腐 1 盒，引用 `KB-01`，一次模型调用，日志 `logs/agent-T1796004759495-e4vi.json` |
| 5 | （可选）修改 | PATCH 改菜名/步骤/用时，立即回显 | E2E-13：改为「我改过的青菜汤」后采纳，计划标题即为修改后内容 |
| 6 | 采纳 | 后端解析食材 → 写计划 → 二次校验 → 事务扣减 | 生成计划 #1；库存 `鸡蛋 6→4 枚`、`豆腐 1 盒` 扣完 |
| 7 | （可选）重试/降级/放弃 | 重新生成新任务；或调用规则方案；或置 `dismissed` | E2E-14 已采纳重试返回 409；失败卡「改用规则方案」直连实验4 接口 |
| 8 | 刷新页面 | 读取最近任务，若仍在跑则继续轮询 | E2E-10 按 id 与列表都能取回结果 |

> 说明：步骤 2~6 的这次成功链路是用服务端内置 mock 驱动的（`mock=ok`，页面对应地址 `?mock=ok`），因为本人模型账户的免费额度在实验当天已用尽（真实调用返回 HTTP 403 `insufficient_quota`，见 3.4 的实测证据）。因此表中的 14ms 耗时与 0 tokens 只证明「页面 → 接口 → 任务 → 复核 → 写库」这条链路是通的，不代表真实模型的质量与成本；真实模型在实验7 的单例均值为 V2 9665ms / 4616 tokens。此处不把 mock 结果当作模型能力证据。

上述流程除 CLI 演示外，已在浏览器里实际点击验证过一遍：`?mock=slow` 提交 → 抓到「处理中（已等待 1s）」→ 约 1.2 秒后出结果卡 → 点「采纳并更新库存」→ 左列鸡蛋 6→4 枚、豆腐变为 0 盒/已消耗、提示「已采纳为计划 #1」→ 刷新页面后最近任务自动恢复并显示“已采纳”；再用 `?mock=checkfail` 提交，页面显示 `AI_OUTPUT_INVALID` 与 `[MISSING_SERVINGS]` 复核项，以及「重试一次 / 改用规则方案（降级）」。这两组界面证据对应图2 与图3。

**（3）等待与不确定提示**

- 页面**不显示百分比**。因为一次任务的模型调用次数由模型自己决定（可能 1 次也可能 4 次），前端无法得知真实进度；显示百分比就是编造。
- 状态条给出「已等待 Ns」这一可观测的客观值，并附一句经验区间「模型通常 3~15s」；超过总时限（5 分钟）任务会被标为 `failed` 并提示重试。
- 长任务期间页面其余功能（库存列表、偏好、规则方案、RAG 问答）仍可操作，不阻塞。

**（4）人对 AI 结果的核验与接力**

- 结果卡明确写出「将消耗库存」的每一项，和「引用」编号；没有引用的方案不展示伪造编号。
- 用户可修改菜名、步骤、用时；**用量与食材不允许改**，因为改用量会绕过采纳时的库存一致性校验（接口直接返回 400 并说明原因）。
- 三条退路都在卡片上：**重新生成**（新任务、旧结果保留对比）、**改用规则方案**（不依赖模型，实验4 原有模板）、**放弃结果**（`dismissed`，不再占用待办）。
- 只有 `succeeded` 且用户点「采纳」才会创建 `plans` 记录并扣库存；「已采纳」状态会写回任务，重复点击返回 `ALREADY_ACCEPTED`。

**（5）RAG 来源展示**

沿用实验5 的实现：RAG 问答仍展示检索片段编号、标题与得分，以及 `source/model/prompt.version/elapsed_ms`；AI 任务卡展示的是 Agent 检索到的菜谱编号，不把知识库原文整段塞进页面。

### 3.3 对应 2.3：状态、会话与数据持久化

**（1）状态机与转换条件**

| 当前状态 | 触发 | 下一状态 | 条件 / 说明 |
| --- | --- | --- | --- |
| （无） | 创建任务 | `queued` | 问题非空且 ≤200 字；`request_id` 未重复；同问题无在跑任务 |
| `queued` | 后台线程启动 | `running` | `setImmediate` 执行；写 `started_at` |
| `queued`/`running` | 用户取消 | `cancelled` | 立即写 `cancelled_at`；置停止标记 |
| `queued`/`running` | 复核通过 | `succeeded` | `checkSuccess` 无 issue；写结果、usage、日志路径 |
| `queued`/`running` | 模型拒绝/超时/网络/解析失败/超时/步数超限/复核失败 | `failed` | 写 `error_json`（code/message/retryable/fallback）与 `issues_json` |
| `queued`/`running` | 服务重启或超过 10 分钟未推进 | `failed`（`STALE_TASK`） | 启动时与每次列表查询时回收 |
| `succeeded`/`failed`/`cancelled` | 用户放弃 | `dismissed` | 已采纳的任务禁止放弃 |
| `succeeded` | 用户采纳 | 状态不变，记 `accepted_plan_id` | 写 `plans` 并扣减；重复采纳 409 |
| `cancelled` | 模型迟到返回 | 状态不变，写 `late_result_json` | 只留档，不覆盖用户看到的状态 |

**（2）重复提交与刷新恢复（实测）**

- 幂等键：前端每次点击生成 `request_id`（`crypto.randomUUID`）。同一 `request_id` 第二次提交返回第一次的任务（`deduped=true`），E2E-08 验证列表里只有 1 条。
- 同问题防连点：15 秒内同一问题若已有 `queued/running` 任务，直接复用，不重复调用模型（避免重复计费）。
- 刷新恢复：`GET /api/ai/tasks?limit=6` 返回最近任务；页面加载时若最新任务是 `queued/running`，自动接着轮询（任务在服务端跑，刷新不中断）。E2E-10 验证按 id 与列表都能取回完整结果。
- 不支持恢复的情况：服务进程被杀 / 断电导致任务停在 `running`。回收规则：`created_at` 早于 10 分钟的 `queued/running` 任务标为 `failed` + `STALE_TASK`（“服务重启或任务中断，请重新发起”），E2E-12 用一条 30 分钟前的假任务验证。阈值可用 `AI_TASK_STALE_MS` 覆盖。

**（3）保存什么、保存多久、怎么清理**

| 数据 | 是否保存 | 位置 | 说明 |
| --- | --- | --- | --- |
| 任务与结果 | 保存 | `ai_tasks`（`result_json` / `issues_json` / `error_json`） | 结果只存页面需要的字段，不存完整 `messages` |
| 模型调用明细 | 保存 | `logs/agent-<task_id>.json` | 每步 tool/解析/耗时、final、usage；便于事后追责与评测复用 |
| 请求与业务日志 | 保存 | `logs/app.log` | 创建/开始/取消/采纳/迟到结果等事件 |
| 检索片段原文 | 不保存 | — | 只保留 `references` 编号；知识库是可重建数据 |
| 会话历史 | 不使用 | — | 单轮任务，不引入多轮会话；避免把无关上下文带进模型 |
| 清理 | 自动 | 启动时 `pruneTasks(100)` | 终态任务保留最近 100 条；运行中的不清理；如需全清可删 `data/fridge.db` 后重新 seed |

**（4）任务编号与交错执行**

- 任务编号格式 `AIT-<base36 时间戳>-<4 位随机>`，与实验6/7 的 harness 内部 `T...` 编号区分：前者是业务任务，后者是单次运行，日志里同时记录两者。
- E2E-09 同时发起两个任务（一个 `slow` 延迟 1.2 秒、一个 `ok` 立即返回），验证：先返回的任务不会覆盖后返回任务的结果，两个任务各自有独立的 `question/result/log_path/finished_at`，`ok` 先完成。任务之间不共享内存上下文，每次 `runAgentTask` 重新读库存与偏好快照。

**（5）取消的语义与迟到结果（实测）**

- 取消**立即**把数据库状态置 `cancelled`，页面立刻停止轮询——用户不必继续等。
- 取消**能停止后续步骤**：harness 在每步循环顶部检查 `shouldStop`，为真则 `status='cancelled'` 并 break，不再发起下一次模型调用或工具调用。
- 取消**不能中断已经发出的那一次模型 HTTP 请求**（Node 侧没有把 `AbortSignal` 传到 harness 的调用层）。这次调用的返回如果晚于取消，服务端把结果写进 `late_result_json` / `late_result_at`，状态保持 `cancelled`，并记日志 `ai_task_late_result`。
- 实测：任务 `AIT-mx2mvg7y-9y3m`（`mock=late`，2.4 秒后返回），0.7 秒时取消，页面显示“已取消…结果会记为迟到结果”；3 秒后查询，状态仍为 `cancelled`，`late_result.title = 鸡蛋家常做法`，留档时间已写入。E2E-07 固化为自动化用例。

### 3.4 对应 2.4：错误提示与降级策略

**（1）错误码与用户可执行动作**

| 错误码 | 触发场景 | 页面提示 | 可重试 | 降级动作 |
| --- | --- | --- | --- | --- |
| `VALIDATION_ERROR` | 问题为空/超 200 字/`request_id` 过长 | 问题描述不能为空且不超过 200 字 | 否 | 修改输入 |
| `AI_TIMEOUT` | 单次模型调用超过 120 秒 | 模型响应超时，可重试一次，或改用规则方案 | 是 | 规则方案 |
| `AI_NETWORK` | DNS/连接失败（fetch failed） | 模型服务连接失败，请检查网络后重试 | 是 | 规则方案 |
| `AI_QUOTA` | HTTP 403 配额/权限不足（免费额度用尽） | 模型接口拒绝请求（配额或权限不足），请充值/换密钥，或改用规则方案 | 是 | 规则方案 |
| `AI_SERVICE_ERROR` | 其他 HTTP 错误（500/502 等） | 模型服务暂时不可用，请稍后重试 | 是 | 规则方案 |
| `AI_NOT_CONFIGURED` | 缺少 URL/Key/Model | 模型未配置，请改用规则方案 | 否 | 规则方案 |
| `AI_BAD_RESPONSE` | 返回体不是合法 JSON / 缺 `content` | 模型返回格式异常，可重试 | 是 | 规则方案 |
| `AI_DECLINED` | 模型声明无法完成（如库存全过期） | 判定当前库存/偏好下无法给出安全方案，可调整后重试 | 是 | 规则方案 |
| `AI_OUTPUT_INVALID` | `final` 未过 S1~S8（虚构食材/过敏/超时/份量/引用） | 方案未通过自动复核，附具体失败项 | 是 | 规则方案 |
| `AI_PARSE_FAILED` | 连续 3 次非 JSON 输出 | AI 连续多次输出无法解析 | 是 | 规则方案 |
| `AI_STEP_LIMIT` | 达到 8/10 步仍未结束 | 在限定步数内未收敛，换更明确的任务描述 | 是 | 规则方案 |
| `AI_TASK_TIMEOUT` | 总时限 5 分钟 | 任务超过总时限未完成 | 是 | 规则方案 |
| `AI_INTERNAL_ERROR` | harness 抛异常 | AI 服务内部错误，请稍后重试 | 是 | 规则方案 |
| `STALE_TASK` | 服务重启/任务中断 | 请重新发起 | 是 | 重新发起 |
| `TASK_NOT_FINISHED` | 对在跑任务重试/放弃 | 任务仍在处理中，请等待或先取消 | 否 | 等待 |
| `TASK_NOT_SUCCEEDED` | 采纳未成功的任务 | 只有成功的任务才能采纳 | 否 | 新任务 |
| `ALREADY_ACCEPTED` | 重复采纳 / 已采纳后重试 | 已采纳为计划 #N，请勿重复扣减 | 否 | 查看计划 |
| `STOCK_CHANGED` | 采纳时食材不可用或数量不足 | 库存已变化，请重新生成 | 是 | 重新生成 |
| `ALLERGEN_CONFLICT` | 二次扫描命中过敏原 | 与过敏原冲突，禁止采纳 | 否 | 改偏好 |
| `ALREADY_CONFIRMED` | 计划已确认 | 方案已确认，请勿重复扣减 | 否 | 查看计划 |
| `TASK_TERMINAL` | 对已取消/已放弃任务继续操作 | 任务已结束，不能继续此操作 | 否 | 新任务 |

**（2）AI 不可用的真实演练（不是模拟）**

实验当日本人模型账户的免费额度用尽，真实调用直接返回：

```text
任务 AIT-mx2mvq3w-gi0e（variant=v2，真实模型）
0.1s running → 0.6s failed
AI_QUOTA：模型接口拒绝请求（配额或权限不足，常见于免费额度用尽 HTTP 403），请充值或更换密钥，或改用规则方案
可重试=true，降级动作=rule_plan
```

模型原始响应（日志 `agent-T1796004703753-cse3.json`）：

```text
HTTP 403：{"error":{"message":"Free quota exhausted. To continue accessing the model on a paid basis, please add funds or disable the \"use free tier only\" mode in the management console.","type":"insufficient_quota","code":"insufficient_quota"}}
```

这条记录同时证明三件事：后端确实调用了真实 API（不是 mock）；错误被归一成用户能懂的 `AI_QUOTA`；页面提供了「重试一次」和「改用规则方案」两个出口。用户此时可以继续用规则方案完成“今天吃什么”，或去充值后再回来，软件不会崩溃、不会卡在“处理中”。

同一类失败在实验5/6/7 也出现过（网络偶发 `fetch failed`、超时），对应 `AI_NETWORK` / `AI_TIMEOUT`，处理路径一致。

**（3）降级链路可用性**

- 失败卡的「改用规则方案」直接触发实验4 的 `POST /api/plans/generate`，与 AI 任务完全解耦；即使模型、密钥、网络三者全坏，这条流程仍然可用。
- 降级按钮不自动扣库存，仍需用户在规则方案卡上点「确认执行并更新库存」，与实验4 行为一致。
- 选择降级时不复制 AI 的半成品，避免把未复核的内容混进人工流程。

**（4）重试前先核对状态，避免重复写入**

1. 任务在 `queued/running` 时，`retry` 返回 409 `TASK_NOT_FINISHED`，不新建任务。
2. 已采纳的任务（`accepted_plan_id` 非空）`retry` 返回 409 `ALREADY_ACCEPTED`，从源头阻止“同一份消耗被生成两次”。
3. 采纳本身也幂等：任务已采纳 → 409；计划已确认 → 409；库存二次校验在事务前完成。E2E-02 与 E2E-14 分别固定这两条。

**（5）工具与检索异常**

- 工具参数错误 → `executeTool` 返回结构化错误（`INVALID_ARGS`/`TOOL_ARGUMENT_ERROR`），错误文本回喂模型让它修正，不抛给页面。
- 写工具无确认回调 → `CONFIRM_REQUIRED`；集成模式下 Agent 根本不允许调用写工具（Prompt 明文禁止 + 系统提示隔离）。
- 检索无结果 → 模型按协议输出 `INSUFFICIENT_DOCS`，任务转 `AI_DECLINED`，页面提示“资料不足”，不编造引用（沿用实验5 的 GUARD 规则）。

### 3.5 对应 2.5：端到端测试与缺陷修复

**（1）测试方式与环境**

- 用例文件 `tests/e2e.test.js`，用 `node --test` 启动真实服务子进程（`spawn node src/server.js`，独立库 `data/test-e2e-fridge.db`，`LLM_MODE=mock`），全部通过 HTTP 调用，不直接调服务函数。
- 模型一律由请求参数 `mock=` 注入（服务端 `buildMock`），不依赖外网，可重复执行；真实模型的可用性单独在 3.4 记录。
- 固定配置：`variant=v2`（除 V1 对照显式指定 `variant=v1`），数据库隔离，每个依赖库存的用例先 `clear + seed`。

**（2）14 条端到端用例**

| 编号 | 前置 | 操作 | 预期 | 实际 |
| --- | --- | --- | --- | --- |
| E2E-01 | 样例库存 | 提交 `mock=ok`，轮询 | 状态 `succeeded`；份量=偏好人数；步骤≥3；issues 空；有日志 | 通过（结果见 3.2） |
| E2E-02 | 同上 | 采纳 | 写入 `plans(source=ai_agent)`；库存下降；重复采纳 409 | 通过（鸡蛋 6→4、豆腐扣完） |
| E2E-03 | 样例库存 | `mock=decline` | `failed` + `AI_DECLINED` + `MODEL_DECLINED` 原因 | 通过 |
| E2E-04 | — | `mock=timeout` | `failed` + `AI_TIMEOUT` + 可重试 | 通过 |
| E2E-05 | — | `mock=checkfail`（缺 servings） | `failed` + `AI_OUTPUT_INVALID` + `MISSING_SERVINGS` | 通过 |
| E2E-06 | — | `mock=invalid` | `failed` + `AI_PARSE_FAILED` | 通过 |
| E2E-07 | — | `mock=late`，0.12s 后取消，等 3s | 状态保持 `cancelled`；`late_result` 留档 | 通过 |
| E2E-08 | — | 同一 `request_id` 连提两次 | 返回同一任务；列表只有 1 条 | 通过 |
| E2E-09 | — | 同时发 `slow` 与 `ok` | 两个任务独立；`ok` 先完成 | 通过 |
| E2E-10 | — | 完成后重新 GET 与列表 | 结果一致；列表含该任务 | 通过 |
| E2E-11 | — | 空问题 / 201 字问题 | 400 `VALIDATION_ERROR` | 通过 |
| E2E-12 | 插入 30 分钟前的 `running` 行 | `GET /api/ai/tasks` | 该行变 `failed` + `STALE_TASK` | 通过 |
| E2E-13 | 成功任务 | PATCH 改菜名与步骤后采纳 | 计划采用修改后内容 | 通过 |
| E2E-14 | 已采纳任务 | 再次 retry | 409 `ALREADY_ACCEPTED` | 通过 |

执行结果（修复后）：

```text
> node --test tests/e2e.test.js
# tests 14
# pass 14
# fail 0
# duration_ms 13647.3427
```

**（3）回归原有用例**

```text
> node --test tests/api.test.js tests/rag.test.js tests/agent.test.js
# tests 47
# pass 46
# fail 0
# skipped 1
# duration_ms 9146.8073
```

唯一跳过的是 `AGENT-01`（真实模型 qwen-plus 用例），跳过原因写在测试里：「网络或模型服务暂不可用」。与本次改动的代码无关（本实验改动集中在 `ai_tasks`、`aiTaskService`、`aiTasks` 路由、harness 的两个可选参数、页面与样式），实验4/5/6/7 的 46 个逻辑用例全部通过。

四个测试文件一起跑的总结果（最终回归）：

```text
> node --test tests/api.test.js tests/rag.test.js tests/agent.test.js tests/e2e.test.js
# tests 61
# pass 60
# fail 0
# skipped 1     （AGENT-01，真实模型不可用）
# duration_ms 16126.0816
```

**（4）实际发现的缺陷与修复**

| 编号 | 影响 | 复现步骤 | 可能原因 | 修复 | 复测 |
| --- | --- | --- | --- | --- | --- |
| DEF-01 | 提交 `mock=ok` 的任务必定失败，页面显示 `AI_PARSE_FAILED`，无法演示成功链路 | 服务启动 → `POST /api/ai/tasks {question, mock:"ok"}` → 轮询 | `createTask` 把 `mock` 落库了，但 `rowToTask` 没把 `mock` 读回，`runTask` 拿到 `undefined`，没用注入的 mock，而是走了真实模型分支；mock 模式的 `mockGenerate` 返回的是裸方案（没有 `{final:...}` 外壳），解析失败 | `rowToTask` 增加 `mock: row.mock ?? null` | 重跑 E2E-01 通过；14 例全部通过 |
| DEF-02 | 取消后页面提示没有说明「正在进行的那次调用还会返回」，用户可能误以为结果被丢弃 | `mock=late` 提交 → 700ms 后取消 → 读 `note` | 提示文案遗漏；代码与状态机本身是对的 | 文案改为“…其返回结果会记为「迟到结果」，只做留档、不覆盖本次状态” | E2E-07 由失败转通过；14/14 |
| DEF-03 | 真实模型配额用尽（403）时提示为“模型服务暂时不可用”，用户无法判断是额度问题还是服务故障 | 真实模型调用返回 403 → 页面读错误 | 映射把 `LLM_HTTP_ERROR` 一律当成 `AI_SERVICE_ERROR` | 按响应内容区分：含 `403/quota/insufficient` → `AI_QUOTA`，并把原始错误摘要放进 `hint` | 复测任务 `AIT-mx2mvq3w-gi0e`，显示 `AI_QUOTA` 与可执行建议 |

三个缺陷都在集成阶段实际触发过（DEF-01、DEF-02 由自动化用例发现，DEF-03 由真实模型演示发现），修复后重跑了 e2e 与三组原有用例。

**（5）两周版本对比（V1 原型 vs V2 修订版）**

集成默认使用 `variant=v2`（实验7 修订版）。同一任务、同一份输入、同一个复核器，只切换版本开关，结果如下：

| 对比项 | V1（实验6 提交版） | V2（实验7 修订版） |
| --- | --- | --- |
| 份量与临期校验（S8） | 关闭 | 开启 |
| 同任务（`mock=checkfail`，方案缺 `servings`） | `succeeded`，页面显示“? 人份”，可被采纳 | `failed` + `MISSING_SERVINGS`（应为 1 人） |
| 本实验实测任务号 | `AIT-mx2mv2at-zta4` | `AIT-mx2mv1yg-txzg` |
| 时间预算（S7） | 关闭 | 开启 |
| 工具结果缓存 | 关闭 | 开启（实测未降本：耗时 +54%） |
| 步数预算 | 8 | 10 |
| 实验7 36 次评测通过率 | 80.6%（29/36） | 86.1%（31/36） |

这张表说明：**集成不只是“把 Agent 搬进页面”，还要决定接入哪个版本**。如果直接接 V1，页面会放过“份量不明”的方案，用户点采纳就会按不明份量扣库存；接 V2 后，同类方案在入库前被拦下，并给出具体原因。代价是 V2 更慢、更贵（实验7 数据：耗时 +54%、tokens +25%），这是集成时必须向用户交代的取舍。

**（6）试用安排（必须由本人完成，报告中如实标注）**

模板要求邀请至少 1 名同学、只给运行说明、记录完成情况/困惑/反馈/修改/再次测试。试用必须由真人完成，本文不代填、不虚构。已准备：

- 《试用记录表-实验8.md》：固定版本（`variant=v2`）、模型（qwen-plus，额度可用时）与配置口径；给试用者的运行说明（只写“启动 → 打开页面 → 输入任务 → 等待 → 采纳”，不提示按钮位置与预期结果）；观察点（是否能自己找到入口、是否理解“处理中”没有百分比、是否敢点采纳、遇到失败是否会用降级）。
- 报告提交前由本人邀请同学按表执行，把「完成情况 / 困惑 / 反馈 / 修改 / 再次测试」填进记录表，并把记录表作为报告附录一并提交。

当前状态：**试用待执行，记录待回填**（不使用任何虚构的试用数据）。若时间不足，至少在提交前完成 1 人、1 轮，并把其原话摘录进附录。

### 3.6 图与证据编号说明

| 编号 | 内容 | 取证方式 |
| --- | --- | --- |
| 图1 | 集成调用顺序图（含等待步骤与信任级别变化点） | 本文 3.1 的 Mermaid 源码整屏截图；或渲染后的图片 |
| 图2 | 页面 AI 面板：处理中状态 + 成功结果卡（含“将消耗库存”、引用、修改区） | `npm start` → 页面「料理方案」→ 提交任务 → 截图（两张拼一张） |
| 图3 | 失败与降级：`AI_QUOTA` / `AI_OUTPUT_INVALID` 提示 + 「改用规则方案」按钮；可拼 V1/V2 对照终端 | 真实模型失败任务截图；终端执行 `node scripts/ai-task-demo.js "…" --mock=checkfail --variant=v1/v2` 拼接 |
| 图4 | 端到端测试 14/14 通过 | PowerShell 执行 `npm run test:e2e`，截取 `# pass 14 # fail 0` 段 |
| 图5 | 采纳前后库存对比（左列“今天优先处理” + 计划 #1 卡片） | 采纳前截一张、采纳后截一张，拼图并标注鸡蛋 6→4、豆腐 1→0 |
| 图6 | 提交与推送 | 两次 commit + `git push origin main --tags` 的终端输出 |

表编号：表1 输入输出对照（3.1）、表2 字段统一、表3 状态对应、表5 接口清单、表6 核心流程实测、表7 任务状态机、表8 错误码、表9 端到端用例、表10 缺陷、表11 V1/V2 对比。正文中已按顺序引用。

## 4. 实验小结

- 这次集成的核心不是“把模型接进页面”，而是**把一次性调用改造成可被用户接手的任务**：有编号、有状态、有错误码、有退路。页面上线后，用户看到的是“处理中 / 已完成 / 失败可重试”，背后是 `ai_tasks` 的状态机与幂等键。
- 最关键的判断是**信任边界**：AI 生成阶段只读库存，写库必须由用户点「采纳」，后端再做一次库存与过敏复核。这样模型幻觉、超时、迟到结果都不会直接改动库存；代价是用户多一次点击，但这次点击换来的是可回滚、可解释。
- 集成暴露了原型阶段看不到的问题：mock 参数没透传（DEF-01）、取消提示不完整（DEF-02）、HTTP 403 被笼统归为“服务不可用”（DEF-03）。前两个是自动化用例抓到的，第三个是真实额度用尽时抓到的——这也说明端到端测试必须有一条“真实依赖失败”的路径，不能全用理想 mock。
- 版本选择有代价：V2 的 S8/S7 让“份量不明”的方案进不了库，但更慢更贵（+54% 耗时、+25% tokens）。集成默认 V2 是有意的取舍，报告里把数据摆出来，供后续决定是否对简单任务降级到 V1 或规则方案。
- 不足：取消只能停在步骤边界，已发出的单次模型调用不能中断；没有做多用户与鉴权；试用环节需真人完成，当前尚未回填。这三点都已在正文写清，不当作已完成的能力。

## 附录 A：运行与复现

```powershell
cd D:\dev_project\p1\dev_project\fridge-matcher
npm start                                   # http://localhost:3780
npm run test:e2e                            # 14 例端到端
node --test tests/api.test.js tests/rag.test.js tests/agent.test.js   # 原有 47 例回归

# CLI 演示（不依赖浏览器）
node scripts/ai-task-demo.js "用冰箱里的临期食材做今晚的菜，清淡一点" --accept
node scripts/ai-task-demo.js "任务" --mock=ok
node scripts/ai-task-demo.js "任务" --mock=checkfail --variant=v1
node scripts/ai-task-demo.js "任务" --mock=late --cancel-after=700
```

页面演示模式（离线 mock，用于无额度/无网络时截图）：`http://localhost:3780/?mock=ok`，可选 `slow` / `late` / `decline` / `timeout` / `checkfail`；不带参数时一律走真实模型。

演示数据建议使用独立库，避免覆盖主库：

```powershell
$env:FRIDGE_DB_PATH="data\lab8-demo.db"
node scripts/seed.js
npm start
```

## 附录 B：仓库与 Commit

| 项目 | 内容 |
| --- | --- |
| 仓库地址 | https://github.com/Usagiiiii/dev_project.git |
| 工程路径 | `fridge-matcher/` |
| 本次实验提交 | `________`（提交后回填短哈希） |
| 前序版本 | `exp7-v2` / `dde2600`（实验7 修订版），`exp7-v1` / `f2f5bc5`（实验7 初版） |
| 关键文件 | `src/services/aiTaskService.js`、`src/routes/aiTasks.js`、`src/db.js`、`src/services/harness.js`、`src/services/agent.js`、`public/index.html`、`public/app.js`、`public/styles.css`、`tests/e2e.test.js`、`scripts/ai-task-demo.js` |
