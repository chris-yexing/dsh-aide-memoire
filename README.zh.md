# dsh-aide-memoire 记忆管家

为 DeepSeek Harness 设计的**个人生活助理**长期记忆插件。它记住"你是谁、你的偏好、你的经历"，并通过私有 Git 仓库在所有装了 DSH 的设备间保持同一份记忆。

## 它和别家记忆插件有什么不同

大多数 DSH 记忆插件面向编码 Agent：项目状态、调试历史、代码工作流。本插件面向生活助理真正要记的东西：

- 画像、习惯与偏好
- 健康信息（过敏、用药、病史）
- 账单、订阅、缴费周期
- 物品及其细节（例如"家里两台路由器及配置"）
- 日期、计划、承诺
- 一段时间后就该淡出的日常事件

## 功能

- **主动记录**：模型会在对话中把以后可能有用的信息主动记下来（以"长期是否有用"为判据，不限固定类别）；重要的事也可以直接说"记住 XX"确保写入。重复内容自动合并，不堆新条目。
- **混合召回**：重要度≥2 的记忆每次会话自动注入；细节按需用 `memory_recall` 检索。
- **自由标签分类**：取消固定六类；健康/财务/偏好等都是标签，一条记忆可打多个；scope（本机/云端）是唯一顶层二分。
- **寿命与打理**：记忆默认永久，需要才显式设到期；`memory_collect` 生成过期/重复清单，你确认后才归档或删除。
- **面板编辑**：侧边栏面板按「云端同步 / 仅本机」两个分区组织，带标签云筛选；可对每条记忆**修订**（行内编辑内容/标签/常驻）、归档、恢复、真删除；新增为折叠的低频入口；一键同步。写操作走 loopback 路由，复用与对话工具完全相同的存储方法。
- **多设备 Git 同步**：synced/local 各一个 JSON 文件（对齐官方参考实现），会话启动 pull、写入后 push；冲突采用后写覆盖先写（本地为最后写入方）。记忆数据不随修订/删除膨胀。
- **本地层**：`scope: local` 的记忆永不进 Git（例如公司电脑的约束）。
- **提醒**：由 DSH 官方 `schedule_create` 工具负责，本插件不碰提醒逻辑。你直接说「提醒我 X 月 X 日做 Y」即可；记忆插件只负责记住这件事，不创建也不修改定时任务。

## 工具

| 工具 | 用途 |
|---|---|
| `memory_remember` | 记录事实（自由标签；重要度≥2 自动注入；自动查重） |
| `memory_recall` | 检索记忆 |
| `memory_forget` | 删除记忆（先确认） |
| `memory_archive` | 归档记忆（可逆：不再召回，但保留在文件中可恢复） |
| `memory_restore` | 恢复已归档的记忆 |
| `memory_collect` | 体检 / 清理清单 |
| `memory_sync` | 手动 pull + push |

## 安装

### 桌面版：插件 → 添加插件（推荐）

1. 打开侧边栏 **「插件」** 页 → 右上角 **「添加插件」**。
2. 在「包名或地址」里粘贴本仓库地址：
   ```
   https://github.com/chris-yexing/dsh-aide-memoire
   ```
3. 确认 DSH 解析出的名称与版本，点 **「安装」**，再点 **「立即启用」**（或按提示重启）。
4. 重启 DeepSeek Harness，侧边栏面板与工具即可用。

同一个输入框也接受 `github:chris-yexing/dsh-aide-memoire`，以及本地开发目录的绝对路径。本插件是**纯 JavaScript、无构建步骤**的 bundle，git 源码安装不需要放行任何构建脚本（`allowBuilds`）。

命令行等价写法：

```sh
dsh plugin --profile desktop add github:chris-yexing/dsh-aide-memoire
```

需要 DSH `>=0.2.2-rc.5`、Node `>=20`。工具注册使用的 `defineTool` 来自插件内置的 `vendor/dsh-tools/`（与官方 `@deepseek-ai/dsh-tools` 行为一致的副本）——DSH 的 profile 安装不会自动安装 peer 依赖，宿主也不为 profile 模块提供解析钩子，声明成宿主 peer 会导致大多数机器安装后无法加载。

### 本地开发

把本目录链接进 profile 的 `node_modules`，加入 profile bundle 列表，重启 DSH。

## 配置

`cordis.patch.yml` 配置（一般无需手改，用面板「记忆仓库」卡片即可）：

```yaml
- insert:
    - id: dsh-aide-memoire
      name: 'dsh-aide-memoire'
      config:
        # 指向你自己的私有仓库。留空 = 纯本地，不推送任何东西。
        repoUrl: ''          # 例：git@github.com:<你的账号>/my-memory-data.git
        homeDir: ''          # 默认 <DSH_HOME>/assist-memory
        repoDir: ''          # 默认 <homeDir>/repo
        autoSync: true
        injectCore: true
        injectionBudget: 500
        compactAt: 300        # 数据仓库 Git 历史超过该提交数后自动压平;0 = 关闭
```

**图形界面配置**：打开左侧「记忆管家」面板 → 顶部「记忆仓库」卡片 → 点「配置」，填入仓库地址后点「保存并重载」。保存会写入当前 profile 的配置并触发插件重载，无需手改 YAML。

包里**不含**任何作者本人的仓库地址，每个安装点指向自己的仓库。

- 填了 `repoUrl`、`repoDir` 还没有仓库 → 首次启动自动 clone（空仓库也可以，第一次推送会自动建立 upstream）
- 填了 `repoUrl`、`repoDir` 已经是克隆 → 直接复用，往哪同步由该仓库自己的 `origin` 决定
- 填了 `repoUrl` 但 `repoDir` 是早期纯本地模式留下的非空目录 → 自动迁移：目录改名挪走 → clone → 旧记忆按 id 合并回克隆 → 推送；任一步失败原目录原样还原
- `repoUrl` 留空且 `repoDir` 没有仓库 → **纯本地模式**：记忆照常存储、注入、编辑，`memory_sync` 会说明同步不可用，不往任何地方推
- `repoUrl` 不可达 → 插件照常启动，`status()` 与 `memory_sync` 会带上 git 的原始错误，而不是静默失败

`scope: local` 的文件在仓库之外，永不推送。

## 隐私

第一阶段以明文存于私有 Git 仓库，加密后端已预留接口但**尚未实现**。不要在记忆里放密钥；设备专属敏感信息用 `scope: local` 留在本地。

## 测试

```bash
# 存储层逻辑（34 项检查）
node test/smoke.mjs

# 插件加载与工具注册（用 peer mock，6 项）
node --import ./test/register.mjs ./test/plugin-load.mjs

# 面板写入路由（7 项）
node --import ./test/register.mjs ./test/write-route.mjs

# 同步：仓库可配置（clone / 空仓库 / 纯本地 / 不可达，20 项）
node test/repo-config.mjs

# 同步：推送链路与失败上报（需要 git，两套共 26 项）
node test/sync-push.mjs
node --import ./test/register.mjs ./test/sync-routes.mjs
```

## 本地安装

见 [docs/INSTALL-LOCAL.md](docs/INSTALL-LOCAL.md)：含 DSH 0.2.2-rc.5 实测步骤、三个加载错误的修复记录与回退方法。

## 作者

**runman** — jwneedsugar@gmail.com

## 许可

MIT，详见 [LICENSE](LICENSE)。
