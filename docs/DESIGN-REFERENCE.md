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

## 侧边栏图标

双态单色：未选中是线框，选中是实心，全程不出现品牌蓝。

- 图形：Phosphor `book-bookmark`（MIT，见 [THIRD-PARTY.md](THIRD-PARTY.md)），内联 SVG，无运行时依赖。
- 只用 Outline 字重：宿主自带的 193 个图标组件实测只有 `OutlineRegular`(613) / `OutlineMedium`(107) / `FillRegular`(38) / `FillMedium`(10) 四种，**没有任何 Duotone**；且同时具备描边与实心的家族只有 `Close`/`Pin`/`Like`/`Dislike`/`CheckCircle` 五个状态图标，因此双色或双态形状都不属于 DSH 的设计语言。
- 尺寸：宿主经 `.panelGlyph` 传入 `size`，展开 16px、收起 18px（`SidebarRoot.tsx` 的 `wide ? 16 : 18`）。
- 裁切：原图墨迹仅占 x:40–216 / y:24–232。按 `0 0 256 256` 渲染时 16px 下只剩约 11×13px（偏小），裁满到墨迹外接又会变成 13.5×16px（比宿主最大的图标还高）。最终取 `8.5 8.5 239 239`，墨迹约 **11.8×13.9px**。
- 圆角：上游八段小圆弧半径是 8，256 画布换算到 16px 只有 **0.5px**，观感偏尖。插件里把这八段的 `rx/ry` 改成 **16（≈1px）**，坐标一个未动。严格几何上这会让拐角趋近斜切而非真正的圆角重绘，但在 16px 下效果就是"没那么扎手"。想更圆继续调这一个数值即可（24≈1.5px、32≈2px）。
- 目标区间来自实测：把一张 2× 侧边栏截图按行距反推比例（行距 68 图像 px ÷ 34 CSS px = 2.0），宿主自带图标的墨迹落在 **12–15 CSS px**（插件 15、插件市场 12、自动化任务 13、更多 12）。
- 选中态由属性驱动：未选中渲染 `ICON_OUTLINE`（色 `--dsw-alias-menu-icon`），`[aria-current='page']` 下隐藏 Outline、显示 `ICON_SOLID`（色 `--dsw-alias-brand-primary`，即宿主黑白主色：亮色 `#0F1115`、暗色 `#F9FAFB`）；`.dsam-glyph` 挂 `transition: color .16s ease`，形状切换瞬时完成。用 `aria-current` 而不是类名，因为侧边栏的类名是 CSS Module 哈希，属性才是稳定契约。
- 为什么不用品牌蓝：选中行本来就有 `--dsw-specific-sidebar-nav-item-active` 底色，再叠一层蓝色是重复强调；实测对比度也不达标（暗色 `#5686FE` on `#43454A` = 2.85:1，低于图形 3:1 下限）。改黑白后亮色 16.24:1、暗色 9.18:1。
- 被否掉的方案：未选中固定 `#FFF` 描边 + 选中固定 `#000` 实心。亮色主题下白描边对 `#F9FAFB` 只有 1.05:1，等于隐形；暗色下黑实心 on `#43454A` 只有 2.19:1。对比演示页存在工作区根目录 `icon-states.html`（仓库外，不随包发布）。

## 备注

- oil-ui 完整 SKILL.md 存于 `docs/vendor/oil-ui-SKILL.md`，仅作设计判断参考，未安装其依赖 CLI。
- 本面板是 DSH 侧边栏 Client 组件，不使用独立前端框架，样式全部内联，故按上述原则手工落地，而非引入第二个 UI 库。
