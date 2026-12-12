# 里程碑 A 数值测试记录

2026 年 12 月 12 日，本地 Python 3.13.9、NumPy 2.3.5、SciPy 1.16.3。里程碑 A 尚未通过整体验收。前端和纯数字逻辑未修改。以下只记录数学单元测试及软件核查，不能充当 v3.3 第六节的实验结果。

## 复核命令

在 CytoEDA 根目录执行。原有 API 测试依赖已构建的前端文件和逻辑库。新测试可以单独执行。

```sh
python -m pip install -r backend/requirements.txt pytest httpx
python -m pytest tests/test_linear_process.py tests/test_evaluator.py tests/test_scan_records.py -q
python -m pytest tests -q
```

本地完整运行共 41 项通过，其中 36 项为本轮新增。Starlette 的 TestClient 对 httpx 发出 1 条弃用警告。未在远程 CI 运行。

## 数值基准

[线性过程](../backend/core/linear_process.py)采用两个计数器。到达只增加第一个计数器，离开会减少相应计数，两者之间允许对称交换。交换为零时，第二个计数器由零出发始终为零。此时第一个计数器从零出发，有限时间内服从泊松分布。到达率取 4、单位离开率取 1、时刻取 2，解析均值和方差均为 4(1−exp(−2))。这些常数只用于验证数值算法。

| 核查项 | 本机结果 |
|---|---|
| 精确均值和方差 | 3.4586588671 |
| [自适应 ODE](../backend/core/ode_engine.py) 末时刻均值 | 3.4586588610 |
| [直接 SSA](../backend/core/gillespie_engine.py) 末时刻均值、样本方差 | 3.4375000000、3.4949938950 |
| 随机流 | 主种子 91，PCG64，依序派生 4096 个子流，单条最多 256 个事件。全部正常结束 |
| 刚性回退 | 独立刚性测试触发 RK45 导数调用上限，BDF 成功。Radau 分支使用受控返回值测试 |
| 失败处理 | 求解失败与事件超限均不提供可误用的截断轨迹 |

完整参数和断言见[线性过程测试](../tests/test_linear_process.py)。这些验证只覆盖线性过程。§3.1 指定的两种模型和 §3.2 的非线性耦合过程未实现。

## 时间序列与统计

[评估模块](../backend/core/evaluator.py)要求显式提供阈值和容差。取最后 20% 时间段，用两半均值之差的绝对值除以两半均值和绝对容差三者中的最大值。超过相对容差则返回 NON_STEADY，保留窗口均值和越界占比供检查。阶梯序列按实际驻留时长计算，线性段在阈值交点分开计时。响应延迟取首次到达中点的时刻。常量、未到达和非稳态各有单独原因码。

失败比例只使用 PASS 与 FAIL，包含灰区失败。0/200 这一计数测试的双侧 95% Wilson 上限为 0.01884533。独立计数 1/10 对 11/14 的双侧 Fisher p 值为 0.00275946，前组减后组的 Newcombe 区间为 [−0.84679338, −0.28453447]。两个算例均为[统计函数测试](../tests/test_evaluator.py)，没有执行里程碑 B。

## 网格与可用数据

[网格模块](../backend/core/scanner.py)只生成坐标并检查已记录状态，检查两份运行记录的算法标识、种子、预算和实际评估次数。UNASSIGNABLE 不能计作失败。缺失、重复和越界点的处理见[记录测试](../tests/test_scan_records.py)。未运行三种分配算法或模型扫描。

现有 backend/data/cytoeda.db 仅有 catalog、bibliography、releases、cases、readings。未下载、解析或导入 UCF 与 RegulonDB。两类目标表均不存在，无法报告其行数。未将旧读数用于数值测试。
