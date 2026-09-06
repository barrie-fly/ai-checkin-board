# AI 智能打卡表

基于 **React + Vite** 前端 + **零依赖 Node 后端**，调用**本机 Ollama 部署的 `qwen3:8b`** 自动生成定时打卡表，到点提醒、漏卡告警。数据默认持久化到本地 SQLite，不依赖任何第三方云服务。

## 两种运行模式

### 模式 A：带后端（推荐，数据可持久化 / 可部署）

后端用内置 `node:sqlite` 存数据，并托管前端、反向代理 Ollama，一条命令即可启动：

```bash
# 1. 准备 Ollama
ollama serve
ollama pull qwen3:8b

# 2. 安装依赖并构建前端
npm install
npm run build

# 3. 启动后端（默认 http://127.0.0.1:8787）
npm run server
# 或一步到位： npm run serve   （build + 启动）
```

顶栏右侧会出现 **数据同步状态**（☁ 已同步 / 💾 仅本地 / 连接中），点击可重连。后端在线时，打卡数据存进 `.data/checkin.db`（SQLite），换浏览器、清缓存都不丢；离线时自动降级为浏览器 localStorage。

环境变量：`PORT`（默认 8787）、`HOST`（默认 127.0.0.1，设 `0.0.0.0` 可局域网访问）、`OLLAMA_HOST`（默认 `http://127.0.0.1:11434`）、`DATA_DIR`（默认 `<项目>/.data`）。

### 模式 B：纯前端开发（Vite）

适合改代码时热更新。此模式下没有持久化后端，数据只存在当前浏览器：

```bash
npm install
npm run dev          # http://127.0.0.1:5178
```

## 账户系统（多用户）

应用已升级为**多用户账户制**：数据按用户隔离存储，分**管理员**与**普通用户**两种角色。

- **普通用户**：拥有独立的打卡空间（打卡项 / 记录 / 设置 / 计划互不可见），可自助修改自己的密码。
- **管理员**：除正常使用外，还能进入「管理后台」——创建 / 禁用 / 删除用户、重置任意用户密码、调整角色（普通 ⇄ 管理员），并查看全站各用户的打卡总览（今日完成率、连续全勤、最近打卡等）。
- 密码使用 Node 内置 `crypto` 的 **scrypt** 加盐哈希存储，无明文、无第三方依赖。
- 登录后服务端签发 **Bearer Token**（默认 30 天有效），所有数据接口均按当前登录用户隔离；管理员可通过 `?user=<id>` 查看他人数据。

**首次启动**会自动创建默认管理员（仅当数据库无用户时）：

| 项目 | 默认值 | 可通过环境变量覆盖 |
| --- | --- | --- |
| 管理员用户名 | `admin` | `ADMIN_USER` |
| 管理员密码 | `admin123` | `ADMIN_PASS` |
| 自助注册 | 开放 | `REGISTER_OPEN=false` 关闭（仅管理员可建账号） |
| 会话有效期 | 30 天 | `SESSION_DAYS` |
| 监听端口 | 8787 | `PORT` |

> ⚠️ 首次启动后请**尽快在「修改密码」中改掉默认管理员密码**。
> 旧版单用户数据会在首次升级时自动迁移到默认管理员账户下，不会丢失。

账户功能**依赖后端**：请使用「模式 A」启动（`npm run server` 或 `npm run serve`）。纯前端 `npm run dev` 模式下无账户能力，数据仅存当前浏览器。

## 功能

| 模块 | 说明 |
| --- | --- |
| AI 生成计划 | 一句话描述作息 → qwen3:8b 流式输出 JSON → 校验后一键写入打卡表 |
| 打卡表 | 时间 / 打卡项 / 生效星期 / 宽限期 / 实时状态 / 打卡时间戳；支持手动增删改、临时停用 |
| 状态机 | 待打卡 → 即将开始 → 可打卡 → 未打卡（超宽限期）/ 已打卡 / 迟到打卡 / 休息 |
| 定时提醒 | 每 15 秒扫描一次：提前 N 分钟预告、到点提醒、超时后每隔 M 分钟重复告警（可设上限） |
| 通知方式 | 系统桌面通知 + 页面内 Toast + WebAudio 提示音 + 标签页标题闪烁 |
| 统计 | 今日完成率环形图、7 天完成率柱状图、连续全勤天数、4 周热力图、提醒记录流水 |
| 历史 | 可翻到过去任意一天查看漏卡情况并补卡 |
| 数据 | 后端模式下 SQLite 持久化（localStorage 作离线缓存），支持导出/导入 JSON |

## 关于 Ollama 连接

浏览器直连 `http://localhost:11434` 会遇到 CORS，因此前端统一走代理路径 `/api/ollama`：

```
前端 /api/ollama/*  ->  本地服务/开发服务器  ->  http://127.0.0.1:11434/*
```

- 模式 A 由 `server/index.js` 代理；模式 B 由 Vite dev/preview 代理。前端无需区分。
- Ollama 不在本机默认端口？启动时指定：`OLLAMA_HOST=http://192.168.1.10:11434 npm run server`
- 想让前端直连（不经代理）：设置里把地址改成 `http://localhost:11434`，并给 Ollama 设置环境变量 `OLLAMA_ORIGINS=*` 后重启。

### 首次生成慢？

qwen3:8b 冷启动加载约需 30~60 秒。应用会在检测到模型后**自动后台预热**，并用 `keep_alive=30m` 让模型常驻内存，之后每次生成通常只要几秒。顶栏状态灯会显示「预热中 / 已就绪」。

自检脚本（不开浏览器直接测模型输出）：

```bash
node scripts/probe-ollama.mjs "备考学生，每天保证6小时学习"
```

## 提醒机制说明

对每个当天生效且未打卡的时段：

1. `time - notifyBefore` → 「即将开始」提醒（默认提前 10 分钟）
2. 到达 `time` → 「该打卡了」提醒
3. 超过 `time + graceMinutes` → 「未打卡」告警，之后每 `repeatEvery` 分钟重复一次，最多 `maxRepeat` 次

已触发记录写入 localStorage，**刷新页面不会重复轰炸**；超过 3 小时的历史漏卡不再弹窗，只在表格里标红等待补卡。

> 桌面通知依赖浏览器进程存活，页面可以最小化但别关标签页。

## 数据库（SQLite）

后端用 Node 22 内置的 `node:sqlite` 做持久化，零依赖、零额外安装。库文件位于 `.data/checkin.db`（首次启动自动建库，已被 `.gitignore` 忽略）。

数据为**规范化关系表**，而非单个 JSON blob：

| 表 | 作用 | 关键字段 |
| --- | --- | --- |
| `slots` | 打卡项定义 | `id` PK、`label`、`time`、`grace_minutes`、`days`(JSON)、`category`、`enabled`、`sort_order` |
| `records` | 打卡记录 | `id` PK(=`日期__slotId`)、`date`、`slot_id`→`slots.id`(外键 ON DELETE CASCADE)、`checked_at`、`late`；含 `idx_records_date` / `idx_records_slot` 索引 |
| `settings` | 各项设置 | `key` PK、`value`(JSON) |
| `plan` | AI 计划 | 单例行(`id=1`)、`name`、`content`(JSON) |

前端仍以「`slots` / `records` / `settings` / `plan` 四个对象」与后端通信（`GET /api/state` 读出、`POST /api/sync` 全量 upsert，事务保证原子性），后端负责在内部拆成结构化表存储——因此前端无需改动。

**查看 / 备份数据库**（无需打开浏览器）：

```bash
npm run db                 # 概览：各表行数 + 打卡项 + 最近记录
npm run db slots           # 列出所有打卡项
npm run db records         # 最近的打卡记录
npm run db records 2026-08-11   # 指定某天
npm run db backup          # 备份 .data/checkin.db 到 .data/backups/带时间戳文件
```

> 旧版本用的是单 `kv` 表（JSON 整存）。升级后会**自动迁移**旧数据到新表（原表重命名为 `kv_legacy` 留存），无需手动处理。

## 目录结构

```
server/
  index.js               零依赖 Node 后端：静态托管 + Ollama 代理 + SQLite 持久化
src/
  App.jsx                 主界面与状态编排（含后端同步/离线降级）
  hooks/useReminder.js    定时提醒引擎
  lib/ollama.js           Ollama 流式调用、预热、JSON 抽取
  lib/backend.js          后端通信层（拉取/同步/导出/导入，带离线降级）
  lib/prompt.js           提示词与预设场景
  lib/schedule.js         数据模型、状态机、统计
  lib/notify.js           桌面通知 / 提示音 / 标题闪烁
  lib/storage.js          localStorage 读写（离线缓存）
  components/             AI 生成器、打卡表、编辑器、侧栏、设置、Toast、热力图
scripts/probe-ollama.mjs  模型输出自检
scripts/db-cli.mjs         数据库查看 / 备份 CLI
```
