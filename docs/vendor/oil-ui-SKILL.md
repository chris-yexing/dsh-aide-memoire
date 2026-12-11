# oil-ui SKILL.md（设计参考副本）

> 来源：https://github.com/oil-oil/oil-ui （MIT License，version 0.35.2）
> 抓取日期：2026-12-09。仅作设计判断参考；本项目未安装其 CLI，也未接入任何付费服务。
> 这里保留与本面板设计直接相关的核心段落，完整原文请以来源仓库为准。

---

name: oil-ui
description: "UI/UX design skill for AI coding agents: design, refine, and review frontend interfaces. 设计、改进和评审界面，只负责设计判断，不用于纯业务逻辑。"
metadata:
  version: "0.35.2"

# oil-ui

Interface & UI/UX design workflow for AI coding agents — establishes a clear visual north star, builds comparisons on request, audits DESIGN.md conflicts, and polishes interfaces.

先定下一句设计北极星，再让构图、字体、色彩、素材和交互都朝它靠拢，做出一眼认得出来的界面。克制是留下最有力量的选择、删掉没有贡献的元素，不是把所有风格磨成中庸。界面好不好看、任务走不走得通，分开验收。

## 开始前的原则

- 只读和任务相关的页面与资料，不先通读整个项目。
- 用户定下的品牌、参考、页面结构和交互约束优先。
- 分清用户要的是借鉴风格、重新设计还是精准还原，不自己换目标。

## 选择范围

- **小改动**：用户点名了要改的元素和改法 → 直接改，一两句话交付。
- **新界面 / 用户已选定方向** → 轻路径：方向 → 实现 → 看一眼 → 按需评审。
- **明确要求比较方向** → 生成对比页让用户选。

## 页面类型

- **处理对象的工具与后台，浏览与挑选内容的页面**：首屏就是第一排内容或工作区本身；页头压成一行，第一排内容完整出现在首屏，不放首屏口号和解释这个页面的段落。

## 反 AI 味（fixing generic "AI slop" UI）

具体减法清单（本项目面板重点对照）：

- 去掉眉标 pill（eyebrow pills）
- 去掉 4px 强调条（4px accent bars）
- 去掉嵌套卡片包装（nested card wrappers）
- 去掉编造的指标（invented metrics）
- 界面结束前做一次 subtraction pass：删掉装饰性填充，只保留一两处记忆点。

## 视觉语言（按需）

- 字体、色彩、层级、图标拿不准时再深入；层级与可读性优先。
- 展示功能特性或业务证据时，先判断内容适不适合用卡片；靠大图和连续排版建立气氛的页面，不强塞卡片。

## 评审与交付

- 新界面、整体改版：做完代表性页面、自查后派一轮评审，10 分制。
- 已有界面润色一整页以上：一轮，不打分。
- 小改动、局部低风险修改：主 Agent 自己看，不派评审。
- 看不了图时写明"未验证实际视觉"，不给视觉打分；没有可运行环境时不说交互已通过。

## 能力边界

只用任务已授权的服务，不自己接入付费服务；上不了网时用已有参考并说明来源。

---

完整 SKILL.md 与 references/ 请以来源仓库为准：https://github.com/oil-oil/oil-ui
