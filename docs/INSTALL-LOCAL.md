# 本地安装记录（dsh-aide-memoire）

记录在 DSH 0.2.2-rc.5 桌面版（profile `desktop`）上的实际安装过程与踩坑，供复现与开源参考。

## 安装步骤

1. 备份 profile 配置：
   `~/.dsh/profiles/desktop/package.json` → `package.json.bak-assist-memory`
2. 创建 junction 链接（Windows，无需管理员）：
   ```
   New-Item -ItemType Junction `
     -Path "$env:DSH_PROFILE_DIR\node_modules\dsh-aide-memoire" `
     -Target "<你的项目目录>\dsh-aide-memoire"
   ```
3. 把 `"dsh-aide-memoire"` 加入 profile `package.json` 的 `dsh.profile.bundles` 数组。
4. 重启 DSH。

> 官方推荐用 `plugin_manager install_bundle` 或界面「插件 > 添加插件」安装本地目录；
> 上述手改方式可行但属非推荐路径，需自行备份与回退。

## 加载时遇到的三个错误（均已修复）

| 错误 | 原因 | 修复 |
|---|---|---|
| `cannot set property "assistMemory" without provide` | Cordis 的 `ctx` 不允许直接挂自定义属性 | 删除 `ctx.assistMemory = ...`，第一阶段面板不需要该服务 |
| `cannot get property "systemPrompt" without inject` | 使用了 `ctx.systemPrompt.section()` 但未声明依赖 | `inject = ['tools', 'systemPrompt']` |
| `unsupported JSON schema: ...items.additionalProperties must be explicitly true or false` | 官方 `defineTool` 要求嵌套 object schema 显式声明 `additionalProperties` | 为所有嵌套 object 补 `additionalProperties: true/false` |

## 验证状态

- ✅ `plugin_manager list_plugins` 显示 `include:dsh-aide-memoire` → `fiberPhase: "active"`
- ✅ 插件启动时创建了运行时目录：`~/.dsh/assist-memory/{local,repo/memories,state.json}`
- ✅ `set_plugin` 切换返回 `application: "applied"`，无 warnings
- ✅ 对话工具实测：`memory_remember` 写入成功（`scope=local` 落盘到 `local/`，`repo/` 为空）
- ✅ 对话工具实测：`memory_recall` 检索命中；重要度≥2 的记忆自动注入生效
- ✅ 侧边栏出现「记忆管家」入口，点开显示「记忆管家」面板

## 前端面板的 slot 契约（踩坑记录）

第一版把 slot 名猜成 `settings.plugins.details`，**该 slot 不存在，前端从不渲染**。正确做法（参照 `dshmarket` 与 `dsh-delete-session` 源码）：

| Slot | 作用 | 关键参数 |
|---|---|---|
| `sidebar.panellist` | 侧边栏列表里的图标行 | `id` + `label` |
| `main` | 点击后打开的面板内容 | `key` 必须等于上面的 `id` |
| `plugins.bundle.config` | 插件包页卡片 | `key` = 包名 |
| `plugins.row.config` | 插件行页卡片 | `key` = `包名#rowId` |

客户端与宿主的数据通路（参照 `dsh-delete-session`）：

- Host：`ctx.get('webServer')` → `webServer.register({ kind: 'exact', path, handler })`，用 `fiber.effect` 管理生命周期。
- 安全：loopback 地址 + Host header + Origin 三重校验，防止局域网/隧道读取私人记忆。
- Client：`fetch('/dsh-aide-memoire/list')`。

## 多设备同步配置

- 数据仓库属于**使用者自己**：插件包里不含任何具体仓库地址，每个安装在 `cordis.patch.yml` 的 `repoUrl` 里填自己的私有仓库（PRIVATE，只存记忆数据，不随插件一起开源）
- 填了 `repoUrl` 后首次启动自动 clone 到 `repoDir`（默认 `~/.dsh/assist-memory/repo/`），之后 pull/push 由插件完成；`repoUrl` 留空 = 纯本地运行，不推送
- 记忆仓库的 `.gitignore` 应排除 `local/`（设备私密记忆永不入库）

同步链路实测（2026-12-09）：

1. 设备 A 写入 synced 记忆 → `git commit` + `git push` 成功
2. 克隆为设备 B → `git pull --ff-only` → 看到相同记忆文件 ✅
3. 用 `git revert` 清理测试数据并推送，两设备 `memories/` 归零、无差异 ✅
4. 插件 HTTP `/list` 返回 `sync.remote` 与最新 commit，状态正常 ✅

> 注：测试数据的提交与 revert 仍留在 Git 历史里（文件内容已删）。若要连历史一起抹掉，需 rewrite 历史并强推——通常没必要。

## 自动体检与提醒的设计（复用官方机制）

### 自动体检（已实现）

- **官方扩展点**：`ctx.systemPrompt.section()`（practices.md 明确写的"用 section 加 prompt 文本"）。
- **自研部分**：`store.collectSync()` —— 从内存视图 `_view` 同步算过期/重复项，零 I/O。因为官方要求 section 的 `text()` 必须同步返回字符串（组装时直接对它做 `.indexOf`），所以不能读磁盘。
- **行为**：只提示、不自动删改。有问题时在注入的 section 末尾追加一行 `⚠ N memory item(s) need review... Say "整理一下记忆" to clean up.`；没问题则完全不显示。配置 `healthHint: false` 可关闭。
- **实测（2026-12-09）**：写入一条 `expires=2000-01-01` 的测试记忆后，`/health` 从 `issues=0` 变为 `issues=1` 并正确识别该条；测试记忆已删除，恢复 `issues=0`。

### 跨设备缓存刷新（实测中发现的真 bug，已修）

- **现象**：外部写入 / 另一台设备 push 新记忆后，插件因内存缓存（`_cache`/`_view`）未刷新而看不到——`/health` 一直报旧数据。
- **修复**：`all({ force: true })` 强制重读磁盘；`collect()` 与 `recall()` 默认 force（记忆总量仅几 KB，重读成本可忽略）；`pull()` 成功后仍重建视图。
- **边界**：`coreSync()` 的注入视图在会话启动时预热；若另一台设备 push 了新记忆、本机未重启也未手动 `memory_sync`，自动注入会滞后——可说"同步一下记忆"触发 `pull()` 刷新。

### 提醒联动（不改插件代码）

- **官方机制**：`@deepseek-ai/dsh-schedule` 提供 `ctx.schedule` 服务 + `schedule_create/list/view/edit` 四个工具，且官方用一个 system-prompt section 明确约束"Only create or modify scheduled tasks at the user's explicit request"。
- **设计决定**：插件**不碰提醒逻辑**——不检测日期、不建任务、不改数据结构。你要提醒时直接说「提醒我 12 月 20 日交物业费」，模型用官方 `schedule_create` 建任务；记忆插件只负责记住这件事。
- **理由**：这是官方的事交给官方，避免插件重复造轮子、避免绕过官方授权模型、保持系统简洁。记忆和提醒通过"记忆里的内容"自然关联，不需要代码层的耦合。

## 已知限制

- 记忆默认目录 `~/.dsh/assist-memory/`，在 DSH 工作区沙箱之外；插件进程内写入正常，但外部脚本受沙箱限制无法写入。
- 新设备首次使用：在 `cordis.patch.yml` 填自己的 `repoUrl`，首次启动自动 clone 并接续同步；留空则纯本地模式（记忆照常可用，`memory_sync` 会说明同步未配置）。
- Web 面板已支持编辑：新增 / 归档 / 恢复 / 删除 / 同步，走 loopback `/dsh-aide-memoire/write` 路由（action allowlist + 三重 loopback 校验），复用与对话工具相同的 store 方法。
- 删除是**真删除**（不可恢复），归档可逆。

## 数据模型变更（2026-12-09）

早期版本采用"一条记忆一个事件文件 + 追加式版本链 + tombstone 软删除"，会导致记忆数据随修订/删除不断膨胀。现已改为**单文件存储**（对齐 DSH 官方文档推荐的 MCP Reference Memory）：

- `repo/memories/memories.json`：全部 synced 记忆；`local/memories.json`：全部 local 记忆。
- 变更采用读-改-写单文件；修订原地改（id 不变），删除真移除（无 tombstone），归档保留 `status: archived`。
- 同步冲突：后写覆盖先写（本地为最后写入方），不产生冲突文件。
- 升级后旧版 `m<timestamp>-<rand>.json` 事件文件会被**忽略**（新代码只读 `memories.json`），可手动清理或留存作历史。

### 分类模型变更（2026-12-09 同日）

- 取消固定六类（`type: profile/health/...`），改为**自由标签 `tags`**：一条记忆可打任意多个标签，标签即分类。
- scope 提升为唯一顶层二分：云端同步 / 仅本机（物理上已是两个 `memories.json`）。
- 自动注入条件从 `type in {profile,health}` 改为 **`importance >= 2`**（面板里的「★ 常驻」），普通记忆不再注入。
- 默认寿命改为**永久**，只有显式 `expires` 才到期。
- 兼容旧数据：旧记录里的 `type` 读取时自动折成一个中文标签（如 `health` → `健康`），无需迁移。

## 回退方法

1. 删除 junction：`Remove-Item "$env:DSH_PROFILE_DIR\node_modules\dsh-aide-memoire"`
2. 用备份覆盖：`package.json.bak-assist-memory` → `package.json`
3. 重启 DSH。
