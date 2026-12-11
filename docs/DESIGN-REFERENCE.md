# 面板设计参考依据

> 用户于 2026-12-09 选定 Notion 风格作为「记忆管家」面板的视觉方向。
> 本文件记录设计依据，来源于 [oil-ui](https://github.com/oil-oil/oil-ui)（MIT，v0.35.2）
> 的 SKILL.md 核心原则，按本项目实际情况裁剪。完整原文见 docs/vendor/oil-ui-SKILL.md。

## 本项目采用的设计原则（来自 oil-ui）

1. **定一句设计北极星**：像一页安静的个人笔记——内容为主，装饰克制，一眼能认出是"我的记忆本"。
2. **工具/后台页面：首屏就是内容本身**。页头压成一行，第一排记忆完整出现在首屏；不放口号或解释页面的段落。
3. **反 AI 味（subtraction pass）**：删掉没有贡献的元素——不要眉标 pill、4px 强调条、嵌套卡片包装、编造的指标、无意义徽章。
4. **克制是留下最有力量的选择**，不是把风格磨成中庸；装饰只保留一两处记忆点。
5. **视觉和可用性分开验收**：好看归好看，交互走得通归走得通。

## Notion 风格的具体落点

- 底色 `#fff`，正文 `#37352f`，次级文字 `#9b9a97`，分隔线 `#e9e9e7`。
- 字体跟随系统 `-apple-system/Segoe UI/Microsoft YaHei`，正文 14px / 1.6。
- tab 用下划线而非药丸按钮；卡片用分隔线而非嵌套边框阴影。
- 常驻记忆用低调的琥珀色 `★`，不用高饱和色块。
- 标签用浅灰小圆角 `#f1f1ef`，选中才用蓝色 `#2383e2`。
- 留出呼吸感：留白多、行距松，像文档而非控制台。

## 主题适配（亮/暗模式）

面板所有颜色使用 DSH 宿主 alias token（`--dsw-alias-*`），不使用硬编码色值，因此自动跟随亮/暗主题：

- 正文 `--dsw-alias-label-primary`、次级 `--dsw-alias-label-secondary`、元信息 `--dsw-alias-label-tertiary`
- 边框 `--dsw-alias-border-l1/l2`、hover `--dsw-alias-interactive-bg-hover/active`
- 品牌蓝 `--dsw-alias-brand-primary-new-colorprimary-new-color`、危险红 `--dsw-alias-label-error`、常驻琥珀 `--dsw-alias-state-warn-label`
- 每个 var 都带中性 fallback，token 缺失时也不崩

早期版本用 Notion 字面色（`#37352f` / `#f7f7f5` / hover `#fbfbfa`），暗色主题下正文发黑、hover 变刺眼白块——这是兼容性 bug，已按宿主规范改为 token。token 清单从已安装的 `dsh-client-ui-theme/src/styles/design-platform.css` 实测取得，亮暗两套值均已核对。

## 备注

- oil-ui 完整 SKILL.md 存于 `docs/vendor/oil-ui-SKILL.md`，仅作设计判断参考，未安装其依赖 CLI。
- 本面板是 DSH 侧边栏 Client 组件，不使用独立前端框架，样式全部内联，故按上述原则手工落地，而非引入第二个 UI 库。
