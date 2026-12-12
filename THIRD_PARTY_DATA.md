# 0.8.1 正式数据

正式工作台从二输入、三输入的布尔定义生成 272 个数字函数，构建时用 SHA-256 固定所产生的逻辑图清单。逻辑输入、输出、深度与门数均由程序计算。没有导入实验读数。下列内容只说明历次开发与回归测试中的样例文件。

# CytoEDA 数据来源说明

## 当前教学数据

`teaching-1` 于 2026-12-12 建档。三个逻辑案例的末帧值来自第一版界面示例，周期信号用于演示播放。曲线、阈值和真值表分别属于界面示意、教学约定和逻辑定义。所有数据均为无量纲，时间轴使用帧号。它们不能支持生物学有效性或真实实验成功率的结论。

| 数据 | 文件 | 来源和用途 |
|---|---|---|
| 案例、真值、末帧与规则 | `data/teaching-1/cases.json` | 项目自编，仅供界面、教学和软件测试 |
| 演示曲线 | `data/teaching-1/frames.mjs` | 项目自编，读取同目录下的关键帧，生成离线演示读数 |
| 文献摘要记录 | `data/teaching-1/references.json` | 人工核对公开摘要中的汇总数字，独立展示，未参与案例生成 |

## 文献记录 Nielsen2016

Nielsen A A K, Der B S, Shin J, et al. Genetic circuit design automation[J]. Science, 2016, 352(6281): aac7341. [DOI](https://doi.org/10.1126/science.aac7341) · [NIST 公开摘要](https://www.nist.gov/publications/genetic-circuit-design-automation) · [PubMed 书目信息](https://pubmed.ncbi.nlm.nih.gov/27034378/)

2026-12-12 核对 NIST 摘要第 2 段。原文报告 60 个电路中有 45 个符合预期，另有 92% 的输出状态符合预期。两项数据的统计单位不同。本文只记录汇总事实、题录及原文入口，未复制论文全文、图表、数据库或原始测量。原作权利归相应权利人所有，项目代码的许可不覆盖第三方内容。

## 第三方生物数据库收录与再分发声明（v0.8.1）

本地计算数据库 `backend/data/cytoeda.db` 通过自动化 ETL 脚本 `backend/etl/fetch_and_build_db.py` 由下列公开学术资源构建，所有导入版本、文件 SHA-256 与逐字段溯源标签（`raw_observation` / `curated_record` / `fitted_from_ucf` / `model_assumption`）均记录于库中：

1. **MIT Cello UCF 元件库（`Eco1C1G1T1.UCF.json`）**
   - 来源：`CIDARLAB/Cello-UCF` 公开仓库（`Eco1C1G1T1@222827d30a28`，宿主 *Escherichia coli* NEB 10-beta）
   - 校验摘要（SHA-256）：`55700031d764a7741251ea63ca5773fbe29bdaca25715968c87847c27837acf5`
   - 收录内容：20 个门（12 个正交阻遏蛋白家族）的拟合 Hill 响应参数（`fitted_from_ucf`）与 240 条实测生长毒性读数（`raw_observation`）。
   - 参考文献：Nielsen et al., *Science*, 2016 (`10.1126/science.aac7341`); Jones et al., *Nature Protocols*, 2022 (`10.1038/s41596-021-00675-2`)。
2. **RegulonDB 大肠杆菌 K-12 转录调控网络（`network_tf_gene.tsv`）**
   - 来源：RegulonDB `v14.5.1`（数据集编号 `RDBECOLIDLF00005`）
   - 校验摘要（SHA-256）：`99b2477bcc8cb11e8d5b9a7fd9e16f33d93311c5dbdabaa07d304652259e3483`
   - 收录内容：6,987 条 TF–靶基因调控边、316 个转录因子与 2,759 个靶基因（`curated_record`，保留 Confirmed/Strong/Weak 证据等级），支持 FTS5 全文检索与前馈环路（FFL）基序识别。
   - 参考文献：Salgado et al., *Nucleic Acids Research*, 2024 (`10.1093/nar/gkad1072`)。

**再分发与许可说明**：仓库 `.gitignore` 已排除第三方原始大文件（`backend/data/raw/`），用户可运行 `python backend/etl/fetch_and_build_db.py` 自行拉取并校验重建。本项目 MIT 开源协议仅覆盖自研代码，第三方科学数据的版权与使用条款归原权利人所有。在线和离线运行均不向第三方外部站点回传用户场景、输入或书签。
