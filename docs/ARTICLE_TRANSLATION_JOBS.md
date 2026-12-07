# 文章翻译扫尾定时任务

## 目标

- 爬取入库后的 **Bull 入队**仍是标题/摘要翻译快路径。
- 新增系统任务 **`translation.backfill`**：每 10 分钟扫尾漏译/失败重试。
- 文章表布尔字段 **`articles.is_translated`** 标记标题/摘要是否已译；正文仍用 `article_fulltexts.translation_status`。

## 数据模型

| 表 / 字段 | 说明 |
|-----------|------|
| `articles.is_translated` | 标题/摘要已译成功为 `true`；新建默认 `false` |
| `articles.title_zh` / `description_zh` | 译文内容（写回成功时同步翻转 `is_translated`） |
| `article_fulltexts.translation_status` | 正文：`none` / `pending` / `success` / `failed` / `skipped` |
| `system_jobs` | `translation.backfill` 注册项 |
| `system_job_runs` | 每次扫尾运行记录与 `stats` |

迁移会把已有非空 `title_zh` 回填为 `is_translated = true`。

## 扫尾范围

仅处理同时满足：

1. 私有 Feed：`feeds.needs_translation = true`
2. Feed 所有者已在设置页**启用翻译**

公开源订阅不在本任务范围内（仍走阅读器按需翻译）。

每轮两阶段：

1. **标题/摘要**：`is_translated = false`，上限 `titleLimit`（默认 100），按 Feed 分组走现有批量翻译。
2. **正文**：`article_fulltexts.status = success` 且 `translation_status` 为 `null` / `none` / `failed`，上限 `fulltextLimit`（默认 20）。

## Bull 队列

- 队列名：`translation-queue`（与爬取入队共用，concurrency = 1）
- Job type：`backfill`（携带 `runId`）
- 环境变量：`TRANSLATION_QUEUE_ENABLED=0` 可关闭队列与 worker

防叠跑：若已有同 key 的 `queued` / `running` run，定时与手动触发都会跳过。

## 默认 config

```json
{
  "titleLimit": 0,
  "fulltextLimit": 20,
  "fulltextArticleTimeoutMs": 180000,
  "fulltextMaxWordCount": 1200
}
```

- `titleLimit`：本轮标题处理上限；`0` = 不限制（还剩多少翻多少）。进度分母为**真实待译总数**
- `fulltextArticleTimeoutMs`：单篇正文超时，超时记失败并继续下一篇
- `fulltextMaxWordCount`：扫尾跳过更长正文（留给阅读器按需翻）；`0` 表示不限制
- 正文按 `word_count` 短文优先；进度会显示当前文章与段落 `done/total`

可在 Admin → 定时任务中修改；cron 默认 `*/10 * * * *`。

## Admin API

前缀：`/api/admin/jobs`（需管理员）

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/translation.backfill/trigger` | 手动触发扫尾 |
| POST | `/runs/:id/cancel` | 取消排队/运行中的扫尾 |
| PATCH | `/translation.backfill` | 改 cron / enabled / config |

## 运维备忘

```bash
# 应用迁移后重启后端（会 seed 内置任务并启动 scheduler）
cd backend && npx prisma migrate deploy
feedgen restart backend

# 查看任务是否注册
# Admin → 定时任务 →「文章翻译扫尾」
```

相关开关：

- `JOB_SCHEDULER_ENABLED=0`：关闭全部系统 cron（含本任务）
- `TRANSLATION_QUEUE_ENABLED=0`：关闭翻译队列（扫尾无法入队）
- 用户设置页翻译「启用」：未启用的所有者不会被扫到
