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

## 配置与安装

目标版本 DSH `0.2.2-rc.5`。工具注册复用 DSH 宿主自带的 `@deepseek-ai/dsh-tools`（peer 依赖，不重复安装）。把本目录链接进 profile 的 `node_modules`，加入 profile bundle 列表，重启 DSH。`cordis.patch.yml` 配置：

```yaml
- insert:
    - id: dsh-aide-memoire
      name: 'dsh-aide-memoire'
      config:
        homeDir: ''          # 默认 <DSH_HOME>/assist-memory
        repoDir: ''          # 默认 <homeDir>/repo
        autoSync: true
        injectCore: true
        injectionBudget: 500
```

在 `repoDir` 建一个私有 Git 仓库并设置 `origin`。`scope: local` 文件在仓库之外，永不推送。

## 隐私

第一阶段以明文存于私有 Git 仓库，加密后端已预留接口但**尚未实现**。不要在记忆里放密钥；设备专属敏感信息用 `scope: local` 留在本地。

## 测试

```bash
# 存储层逻辑（11 项检查）
node test/smoke.mjs

# 插件加载与工具注册（用 peer mock）
node --import ./test/register.mjs ./test/plugin-load.mjs
```

## 本地安装

见 [docs/INSTALL-LOCAL.md](docs/INSTALL-LOCAL.md)：含 DSH 0.2.2-rc.5 实测步骤、三个加载错误的修复记录与回退方法。

## 作者

**runman** — jwneedsugar@gmail.com

## 许可

MIT，详见 [LICENSE](LICENSE)。
