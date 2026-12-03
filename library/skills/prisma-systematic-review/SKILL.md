---
name: prisma-systematic-review
description: "开展生物医学或工程领域系统文献综述、范围综述（Scoping Review）与 PRISMA 2020 筛选流管理时按需装载：规范检索式记录、纳入排除标准、双轮筛选流与偏倚风险评估。"
---

# PRISMA 2020 系统文献综述执行规范（冷库备选卡）

## 1. 立题与 PICO / PCC 框架
- 临床/生物医学干预类综述先定 **PICO**（Population、Intervention、Comparator、Outcome）；工程/方法学或范围综述采用 **PCC**（Population/Problem、Concept、Context）。
- 正式检索前写出明确的 **纳入标准（Inclusion）** 与 **排除标准（Exclusion）**（语种、时间窗、实验类型、样本量下限、是否排除纯会议摘要或未同行评审预印本）。

## 2. 可复现检索记录表
- 至少交叉覆盖 2–3 个权威数据库（如 PubMed / Europe PMC、OpenAlex / Crossref、IEEE Xplore / Web of Science）。
- 完整保存每个数据库的：**精确检索日期、完整布尔检索式、检出条数、去重前/去重后条数**，禁止口头概括“搜了一些相关论文”。

## 3. PRISMA 2020 四阶段筛选计数
严格核对数字守恒（每一级筛选剔除数须标明具体排除原因）：
1. **Identification（检出与去重）**：各库检出总数 − 重复条数 = 进入初筛数；
2. **Screening（标题与摘要初筛）**：记录排除条数及主因；
3. **Eligibility（全文精读评估）**：记录未能获取全文数、全文评估排除数（按原因分类，如缺少对照、非目标指标、已撤稿）；
4. **Included（最终纳入综合分析）**：区分定性综合与定量荟萃（Meta-analysis）纳入篇数。

## 4. 质量与偏倚风险核查
- 联动 `literature-vault-search` 核验所有纳入文献 DOI 与撤稿状态（Retracted 一票否决）。
- 摘要提取表须包含：作者与年份、研究设计、样本量 `n`、核心参数/仪器、主要定量结果（含单位与离散度）、主要局限性。
