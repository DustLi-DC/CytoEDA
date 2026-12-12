# CytoEDA · 合成生物学基因逻辑电路 EDA 工作台

> **Synthetic Biology Circuit EDA & Stochastic Dynamics Workbench**  
> 在线体验：**[https://cytoeda.fates.cloud/](https://cytoeda.fates.cloud/)** · 版本：`v0.8.1` · 协议：[MIT License](LICENSE) · 语言：**简体中文** | [English](README.en.md)

**CytoEDA** 是一个面向合成生物学基因逻辑电路设计自动化（Bio-EDA）的全栈科研工作台，打通了 **2–3 变量布尔逻辑综合 → 交互式 CAD 画布编辑 → MIT Cello UCF 真实正交阻遏元件分配 → 宿主资源约束非线性 ODE 与精确 PCG64 Gillespie 随机仿真 → 瓶颈灵敏度诊断与 SBOL 基因构建蓝图**的完整链路，同时内置 **Repressilator 三阻遏环周期振荡**与 **RegulonDB 大肠杆菌 K-12 天然调控网络**实时浏览器。

![CytoEDA 主工作台与实时二维扫参](docs/assets/workbench-main.png)

---

## 核心特性

### 1. 布尔综合与交互式基因电路 CAD 画布
- **272 个标准 2–3 变量布尔函数**：内置完备的最小深度 `NOT / NOR` 综合器（支持 `!`、`&`、`^`、`|` 表达式及 `OR / NOR / XOR / 多数表决 / MUX / XNOR / 3-Parity` 等模板），基于大肠杆菌转录阻遏蛋白 + 串联启动子的物理现实自动映射为无环基因门 DAG。
- **流畅画布交互**：支持输出端**拖拽拉线实时预览与自动吸附**、**单击导线断开**、**双击输入节点翻转 `0 ↔ 1`**、**双击逻辑门直达生物物理检视器**、底部悬浮 `+ NOT / + NOR / 删门` 工具栏及 50 步 `Ctrl+Z / Ctrl+Y` 撤销重做。

### 2. MIT Cello 真实元件库与单门生物物理检视器
- 集成 `Eco1C1G1T1.UCF.json` **12 个正交阻遏蛋白家族、20 个真实阻遏门**与 **240 条实测细胞毒性生长曲线**（`cytoeda.db`）。
- 支持**自动正交分配**（贪心基线 / 理想退火 / 资源感知退火三策略公平消融）与**手动单门替换**（带家族正交冲突实时告警）。
- 内置实时 **Hill 传递函数 $y(x)$ + 细胞毒性生长曲线**叠加图，并支持逐门微调 $y_{\max}, y_{\min}, K, n, c_i, \gamma$ 以模拟湿实验启动子/RBS 工程改造。

![单门生物物理检视器与逐门微调](docs/assets/workbench-gate-inspector.png)

### 3. 全自由度动力学参数、实时 ODE / Numba 加速精确 SSA
- **全参数自由调节**：内置宿主培养基预设（`LB Rich` / `M9 Glucose` / `M9 Glycerol` / `Stationary Stress`）与诱导剂传感器预设（`pTac/IPTG` / `pTet/aTc` / `pBAD/Ara` / `pLuxStar/AHL`），开放 `L_bg`、`c_scale`、`μ_max`、`β`、`Ω`、`N`、`T_end`、`θ_low / θ_high`、`In_LOW / In_HIGH` 与随机种子 `Seed`。
- **双轨求解引擎**：
  - 确定性 ODE：SciPy `RK45 → BDF → Radau` 自动降级求解；
  - 随机 SSA：Numba `@njit(cache=True)` 加速的依赖图局部增量 Gillespie SSA（独立 `SeedSequence` + `PCG64` 随机流），200 次重复秒级返回；
  - 双轨示波器同时展示 ODE 轨迹、15 条代表性 SSA 轨迹、**独立 SSA 均值曲线**及稳态窗口，直方图严格仅以可判定有效稳态样本统计并明示剔除未稳态计数。

### 4. 自定义电路实时二维扫参、瓶颈灵敏度诊断与 SBOL 蓝图
- **实时二维鲁棒性扫描（`POST /api/v1/sweep`）**：支持对任意自定义电路执行 `5×5 ~ 11×11` 的 `L_bg × c_scale` 或 `μ_max × c_scale` 实时扫描，点击任意格点可一键载入该参数点并同步刷新波形与判定矩阵。
- **瓶颈与灵敏度诊断（`POST /api/v1/diagnose`）**：基于 MIT Cello `gate_toxicity` 计算乘法**细胞生长存活率**（$\Pi g_i$）、逐门负载占比与工作区状态，执行 **±25% 参数对数灵敏度排序**定位改造瓶颈，并生成 **SBOL 线性基因构建蓝图**及一键导出 **Parts BOM CSV**。

| 自定义电路实时二维扫参 | 瓶颈灵敏度诊断与 SBOL 构建蓝图 |
|---|---|
| ![自定义电路二维扫参](docs/assets/workbench-custom-sweep.png) | ![瓶颈诊断与SBOL蓝图](docs/assets/workbench-diagnose-sbol.png) |

### 5. 扩展动力学与大肠杆菌天然网络实时浏览器
- **扩展 A · Repressilator 周期振荡（`POST /api/v1/repressilator`）**：自由更换三阻遏蛋白组合、调节负载/生长速率与双阶段 mRNA 延迟，实时求解并绘制波形、三节点阻遏环拓扑与 **R1–R2 相平面极限环**。
- **扩展 B · RegulonDB K-12 天然网络（`GET /api/v1/regulon/subnetwork`）**：内置 RegulonDB v14.5.1 全网 **6,987 条调控边**与 SQLite FTS5 全文索引，输入任意转录因子/基因（如 `Fur`、`Fis`、`MarA`、`LexA`、`CRP,AraC`）实时提取子网拓扑、FFL 基序（C1–C4 / I1–I4）与自调控/双节点反馈环。

| 实时 Repressilator 与相平面极限环 | 实时 RegulonDB K-12 子网浏览器 |
|---|---|
| ![Repressilator](docs/assets/workbench-repressilator.png) | ![RegulonDB](docs/assets/workbench-regulondb.png) |

### 6. 可复现导出、多语种与离线交付
- **全场景永久链接（`#logic=...`）**：完整保存并恢复逻辑图、模式、时间游标、视图标签、热图策略与选中格点。
- **科研级导出**：支持**仿真判定 CSV**（含数据来源、版本、UCF、有效数、失败率与 Wilson 95% 置信区间）、可再导入恢复的**完整运行配置 JSON**（`cytoeda.run/1`）、逻辑画布 JSON/CSV、Parts BOM CSV 及 300 DPI SVG / 2× & 3× PNG。
- **国际化与离线模式**：支持简体中文、English、Français、Español、العربية（RTL）；内置完整**使用指南**与**关于本项目**页面；支持单文件离线版 `dist/CytoEDA.html` 与 HTTPS Service Worker 离线回访。

---

## 数学模型概要

对每个基因阻遏门 $i$，串联启动子总输入 $x_{\text{in},i} = \sum_{u \to i} x_u$，其 Hill 阻遏合成速率为：

$$s_i(x) = (\gamma_i + \mu_{\max}) \left(y_{\min,i} + \frac{y_{\max,i} - y_{\min,i}}{1 + (x_{\text{in},i}/K_i)^{n_i}}\right)$$

宿主资源负载耦合方程（全局表达竞争与生长稀释衰减）：

$$L_{\text{int}} = \sum_{i} c_{\text{scale}}\, c_i\, s_i, \qquad \mu(L) = \frac{\mu_{\max}}{1 + \beta (L_{\text{bg}} + L_{\text{int}})}$$

受限生灭 Gillespie SSA 跃迁倾向函数：

$$a_{\text{birth},i} = \Omega \frac{s_i}{1 + L_{\text{int}}}, \qquad a_{\text{death},i} = (\gamma_i + \mu(L)) X_i$$

---

## 快速开始（源码运行）

环境要求：**Node.js ≥ 20（推荐 24）**、**Python ≥ 3.12**。

### 1. 安装依赖与前端构建

```bash
npm ci
npm run build
```

构建产物位于 `dist/`，同时生成可双击离线运行的单文件 `dist/CytoEDA.html` 及 SHA-256 校验清单 `dist/release.json`。

### 2. 启动后端实时计算服务（FastAPI + Numba）

```bash
python -m venv .venv
# Linux / macOS: source .venv/bin/activate
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --workers 1
```

### 3. 启动前端开发服务器（已内置 `/api` 代理至 `127.0.0.1:8000`）

```bash
npm run dev
```

浏览器打开 `http://127.0.0.1:5173/` 即可使用完整前后端联调版本。

---

## 后端 API 一览

| 接口 | 说明 |
|---|---|
| `GET /api/v1/health` | 服务健康检查、发布清单与 SQLite 完整性摘要 |
| `GET /api/v1/parts` | MIT Cello 20 门 Hill 参数、240 条毒性曲线与培养基/传感器预设 |
| `POST /api/v1/simulate` | 任意电路实时 ODE + PCG64 Gillespie SSA（支持逐门参数覆写与自定义输入 RPU） |
| `POST /api/v1/allocate` | 正交 UCF 元件自动分配（`baseline_greedy` / `ideal_sa` / `resource_aware_sa`） |
| `POST /api/v1/sweep` | 任意自定义电路实时二维参数扫参（`L_bg × c_scale` / `μ_max × c_scale`） |
| `POST /api/v1/diagnose` | 逐门负载、细胞毒性存活率、±25% 灵敏度诊断与 SBOL 构建清单 |
| `POST /api/v1/repressilator` | 实时三阻遏蛋白 Repressilator 振荡求解与相平面数据 |
| `GET /api/v1/regulon/subnetwork` | RegulonDB K-12 实时子网提取、FFL 分类与反馈环检测 |
| `GET /api/v1/precomputed/{preset}.json` | 只读预计算快照（`nor / or / xor / repressilator / regulondb_ffl`） |

---

## 测试、基准复现与 ETL

```bash
# 前端逻辑与数据契约单测（25 项）
npm test

# 后端物理引擎、API 边界与并发单测（64 项）
python -m pytest -q

# 端到端 Playwright 回归（需安装 playwright 与 chromium）
python tests/redesign_ui.py
python tests/review_audit_ui.py
python tests/workbench_v2_ui.py

# （可选）重新拉取 MIT Cello UCF 与 RegulonDB 重建 cytoeda.db
python backend/etl/fetch_and_build_db.py

# （可选）重跑完整基准实验并导出 300 DPI 论文图表（science/outputs/figures/）
python science/run_benchmarks.py
```

---

## 目录结构

```text
CytoEDA/
├── src/                        # React 19 前端（WorkbenchShell, LogicCanvas, AnalyzerDeck, GateInspector, ExtensionsView, DocsViews）
├── public/                     # 矢量与多尺寸 Favicon 套件、Open Graph 封面
├── backend/
│   ├── api/compute.py          # 实时仿真、分配、扫参、诊断、振荡环与 RegulonDB 路由
│   ├── core/                   # 非线性 ODE、Numba 加速 SSA、退火分配、灵敏度诊断、Repressilator、RegulonDB 分析
│   ├── etl/                    # MIT Cello UCF & RegulonDB SQLite + FTS5 ETL 脚本
│   ├── data/                   # cytoeda.db, logic.db, seed_parts.json 与预计算快照 precomputed/
│   └── main.py                 # FastAPI 主入口（2C2G 进程池与并发限流）
├── science/                    # 基准实验脚本与 300 DPI 论文图表（fig1–fig5）
├── deploy/                     # Linux systemd / Nginx 模板与发布校验清单生成器
├── tests/                      # Jest/Node 单测、pytest 后端测试与 Playwright E2E 套件
└── PRECOMPUTED_SCHEMA.md       # 预计算快照与实时仿真统一数据结构契约
```

---

## 许可与致谢

- 代码采用 [MIT License](LICENSE) 开源；引用信息见 [CITATION.cff](CITATION.cff)。
- 外部生物数据来源与许可说明见 [THIRD_PARTY_DATA.md](THIRD_PARTY_DATA.md) 与 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)（MIT Cello `Eco1C1G1T1.UCF.json`、RegulonDB v14.5.1）。
- Linux 单机部署与 HTTPS 配置参考 [deploy/README.md](deploy/README.md)。
