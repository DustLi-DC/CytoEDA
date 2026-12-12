import React from 'react'
import {
 Activity,ArrowLeft,BookOpen,CheckCircle2,Cpu,Database,Download,FlaskConical,
 GitBranch,Grid3x3,Info,Keyboard,Layers,Link2,Microscope,Network,ShieldCheck,SlidersHorizontal
} from 'lucide-react'
import BrandMark from './BrandMark'
import {label as l} from './snapshotLabels'
import {version} from './projects'

export function GuideView({onBack,onLaunch}){
 return <div className="extWorkspace docWorkspace">
  <div className="extHeader">
   <button type="button" className="edaBtn" onClick={onBack}><ArrowLeft/><span>{l('backToCircuit')}</span></button>
   <div className="extTitles">
    <h2><BookOpen/>{l('guideTitle')}</h2>
    <small>{l('guideSubtitle')}</small>
   </div>
   <div className="docHeaderActions">
    <button type="button" className="edaBtn edaPrimary" onClick={()=>onLaunch('xor-diagnose')}><FlaskConical/><span>体验 XOR 瓶颈诊断</span></button>
    <button type="button" className="edaBtn" onClick={()=>onLaunch('custom-3var')}><GitBranch/><span>试玩 (A &amp; B) | C</span></button>
   </div>
  </div>

  <div className="docGrid">
   {/* Section 1: 4-step workflow */}
   <section className="edaPanel docFull">
    <div className="panelHead"><h3><Layers/>快速上手：四步完成一次基因逻辑电路设计与验证</h3><code dir="ltr">Workflow · 4 Steps</code></div>
    <div className="stepCards">
     <div className="stepCard">
      <div className="stepNum">01</div>
      <b>综合或手绘逻辑拓扑</b>
      <p>在顶部切换预设（OR / NOR / XOR / 多数表决），或在左侧<b>综合</b>栏输入任意 2–3 变量布尔表达式（支持 <code>!</code> <code>&amp;</code> <code>^</code> <code>|</code>），也可直接在画布底部点击 <code>+ NOT / + NOR</code> 自由搭电路。</p>
     </div>
     <div className="stepCard">
      <div className="stepNum">02</div>
      <b>分配与微调 MIT Cello 元件</b>
      <p>点击<b>自动分配元件</b>（支持贪心 / 理想退火 / 资源感知退火），或<b>双击画布上的任意逻辑门</b>打开单门检视器，查看真实 Hill 传递曲线与细胞毒性曲线，手动换门或微调 <code>y_max / K / n / γ</code>。</p>
     </div>
     <div className="stepCard">
      <div className="stepNum">03</div>
      <b>自由调参与实时 ODE / SSA 求解</b>
      <p>在<b>参数</b>栏选择宿主培养基（LB / M9）与诱导剂传感器（pTac / pTet / pBAD / pLux），自由设置负载、生长率与尺度因子 Ω，点击顶部<b>运行实时仿真</b>即可在 1 秒内获得确定性 ODE 与精确 PCG64 随机轨迹。</p>
     </div>
     <div className="stepCard">
      <div className="stepNum">04</div>
      <b>扫参、诊断与论文级导出</b>
      <p>切换到<b>二维通过区域</b>运行自定义电路实时扫参并点击格点直连波形；在<b>诊断蓝图</b>查看细胞毒性存活率、±25% 参数灵敏度排序与 SBOL 构建图；通过右上角菜单导出仿真 CSV、完整配置 JSON、BOM 或永久链接。</p>
     </div>
    </div>
   </section>

   {/* Section 2: Canvas CAD controls & shortcuts */}
   <section className="edaPanel">
    <div className="panelHead"><h3><Keyboard/>画布交互与快捷操作速查</h3><code dir="ltr">CAD Controls</code></div>
    <table className="edaTable docTable" dir="ltr">
     <thead><tr><th>操作 / 快捷键</th><th>功能说明</th></tr></thead>
     <tbody>
      <tr><td><b>拖出右侧输出端圆点</b></td><td>显示虚线贝塞尔预览线，靠近目标输入端自动吸附连线</td></tr>
      <tr><td><b>单击任意导线</b></td><td>立即断开该条连线（悬停高亮红色，支持 Ctrl+Z 撤销）</td></tr>
      <tr><td><b>双击输入节点 (IN_A/B/C)</b></td><td>直接在画布上翻转该输入位 0 ↔ 1</td></tr>
      <tr><td><b>双击逻辑门 (G1/G2…)</b></td><td>直达左侧“单门生物物理检视器”（Hill 曲线 + 换门 + 参数微调）</td></tr>
      <tr><td><b>拖动画布空白 / 节点</b></td><td>平移视口或自由调整节点坐标；底部可缩放与居中适配</td></tr>
      <tr><td><b>Delete / Ctrl+Z / Ctrl+Y</b></td><td>删除选中逻辑门 / 撤销 / 重做（最多 50 步历史）；Esc 取消拉线</td></tr>
     </tbody>
    </table>
   </section>

   {/* Section 3: Why NOT & NOR only */}
   <section className="edaPanel">
    <div className="panelHead"><h3><Cpu/>为什么基因电路底层只有 NOT 和 NOR 门？</h3><code dir="ltr">Biology + Completeness</code></div>
    <p className="docP">这并非软件简化，而是大肠杆菌合成生物学（MIT Cello 体系，Nielsen et al., <i>Science</i> 2016）的物理与数学基础：</p>
    <ul className="docList">
     <li><b>转录阻遏 + 串联启动子天然实现 NOR/NOT</b>：单个输入启动子驱动阻遏蛋白构成 <code>NOT</code> 门；两个启动子串联驱动同一阻遏蛋白（输入加和 <code>x₁ + x₂</code>）时，任一输入为高即抑制下游输出，物理上天然构成 <code>NOR</code> 门。</li>
     <li><b>实测正交库规模最大</b>：<code>cytoeda.db</code> 收录的 MIT Cello <code>Eco1C1G1T1</code> 20 个高正交、已实测细胞毒性的阻遏元件全部遵循单调递减 Hill 阻遏方程。</li>
     <li><b>数学上功能完备</b>：<code>NOR</code> 是通用逻辑门，任何 <code>AND / OR / XOR / MUX / 多数表决</code> 表达式都可等价综合为无环 <code>NOT + NOR</code> 级联。</li>
    </ul>
   </section>

   {/* Section 4: Key parameters & metrics */}
   <section className="edaPanel docFull">
    <div className="panelHead"><h3><SlidersHorizontal/>核心生物物理参数与判定指标解读</h3><code dir="ltr">Biophysics Reference</code></div>
    <div className="refGrid">
     <div className="refCard">
      <b>L_bg 与 c_scale（宿主资源负载）</b>
      <p><code>L_bg</code> 表示细胞背景转录/翻译占用，<code>c_scale</code> 缩放外源电路各门代谢权重 <code>cᵢ</code>。总负载升高会同步压低蛋白合成速率与生长稀释率 <code>μ(L)</code>。</p>
     </div>
     <div className="refCard">
      <b>Ω 与 N（随机噪声与重复采样）</b>
      <p><code>Ω</code> 为系统特征体积（分子数尺度，越小拷贝数涨落越剧烈）；<code>N</code> 为独立 PCG64 随机轨线数。直方图仅统计可判定有效稳态样本，并明示剔除的未稳态样本数。</p>
     </div>
     <div className="refCard">
      <b>θ_low / θ_high 与灰区判定</b>
      <p>默认低阈值 <code>0.15 RPU</code>、高阈值 <code>1.00 RPU</code>。稳态均值落在 <code>(0.15, 1.00)</code> 内判为 <code>FAIL (灰区)</code>，落入相反区间判为<code>反向越界</code>，稳态窗口漂移超限判为<code>未稳态</code>。</p>
     </div>
     <div className="refCard">
      <b>t₅₀ 与 Wilson 95% 置信区间</b>
      <p><code>t₅₀</code> 为输出首次跨越初值与稳态中点的响应延迟（min）；<code>Wilson 95%</code> 为基于有效样本数计算的双侧失败率置信区间，适合 0% 与 100% 极端样本。</p>
     </div>
     <div className="refCard">
      <b>细胞生长存活率（毒性）</b>
      <p>基于 MIT Cello 实测 <code>gate_toxicity</code> 生长曲线，对各门当前工作输入 RPU 进行对数插值并相乘（<code>Π gᵢ</code>），定量评估过表达阻遏蛋白对宿主生长的毒性惩罚。</p>
     </div>
     <div className="refCard">
      <b>±25% 参数灵敏度排序</b>
      <p>对电路中每个门的 <code>ymax / k_val / n_hill / c_weight</code> 逐一做 ±25% 局部微扰，计算归一化对数弹性 <code>∂log₁₀(ON/OFF) / ∂log₁₀θ</code>，带 <code>★</code> 表示该微扰可直接挽救失败输入。</p>
     </div>
    </div>
   </section>

   {/* Section 5: Exports, permalinks, extensions */}
   <section className="edaPanel">
    <div className="panelHead"><h3><Download/>导出、永久链接与离线使用</h3><code dir="ltr">Reproducibility</code></div>
    <ul className="docList">
     <li><b>仿真判定 CSV</b>：与“逐输入判定矩阵”逐行严格一致，包含版本、数据来源、UCF 版本、宿主参数、ODE 稳态、判定、有效数、失败率与 Wilson 95% 区间。</li>
     <li><b>完整运行配置 JSON</b>（<code>cytoeda.run/1</code>）：保存拓扑、参数、元件分配、视图态与永久链接，可通过顶部导入按钮原样恢复。</li>
     <li><b>全场景永久链接</b>（<code>#logic=...</code>）：完整编码当前电路、模式、时间游标、标签页与热图选中格点，新开浏览器即可精确复现。</li>
     <li><b>离线单文件与 SW 缓存</b>：HTTPS 下自动注册 Service Worker 离线回访；双击本地 <code>dist/CytoEDA.html</code> 无需后端即可完整浏览预计算案例与画布编辑。</li>
    </ul>
   </section>

   <section className="edaPanel">
    <div className="panelHead"><h3><Network/>扩展动力学与天然网络入口</h3><code dir="ltr">Extensions A &amp; B</code></div>
    <ul className="docList">
     <li><b>振荡环（Repressilator）</b>：支持自由更换 3 个正交阻遏蛋白、调节负载/生长率与双阶段 mRNA 延迟，实时求解并展示 <code>R1–R2</code> 相平面极限环。</li>
     <li><b>天然网络（RegulonDB K-12）</b>：内置 6,987 条大肠杆菌 K-12 实测调控边（SQLite FTS5 检索），输入任意 TF/基因（如 <code>Fur</code>、<code>Fis</code>、<code>MarA</code>、<code>CRP,AraC</code>）实时提取子网、FFL 基序与自调控反馈环。</li>
    </ul>
    <div className="docQuickLinks">
     <button type="button" className="edaBtn" onClick={()=>onLaunch('repressilator')}><Activity/><span>打开振荡环工作区</span></button>
     <button type="button" className="edaBtn" onClick={()=>onLaunch('regulondb')}><Network/><span>打开天然网络浏览器</span></button>
    </div>
   </section>
  </div>
 </div>
}

export function AboutView({onBack,onOpenGuide}){
 return <div className="extWorkspace docWorkspace">
  <div className="extHeader">
   <button type="button" className="edaBtn" onClick={onBack}><ArrowLeft/><span>{l('backToCircuit')}</span></button>
   <div className="extTitles">
    <h2><Info/>{l('aboutTitle')}</h2>
    <small>{l('aboutSubtitle')}</small>
   </div>
   <button type="button" className="edaBtn" onClick={onOpenGuide}><BookOpen/><span>{l('guideTitle')}</span></button>
  </div>

  <div className="docGrid">
   {/* Hero Banner */}
   <section className="edaPanel docFull aboutPageHero">
    <div className="aboutBannerRow">
     <BrandMark size={56}/>
     <div className="aboutBannerText">
      <div className="aboutHeroTitle"><strong>CytoEDA</strong><code>v{version}</code><span className="edaBadge PASS">Pure-Flat Bio-EDA</span></div>
      <p className="docP">{l('aboutDesc')}</p>
     </div>
    </div>
    <div className="aboutStatStrip" dir="ltr">
     <div className="aboutStat"><b>272</b><span>Canonical 2–3 Var Logic Functions</span></div>
     <div className="aboutStat"><b>20 / 240</b><span>MIT Cello Gates &amp; Toxicity Curves</span></div>
     <div className="aboutStat"><b>6,987</b><span>RegulonDB v14.5.1 K-12 Edges</span></div>
     <div className="aboutStat"><b>5</b><span>Languages (zh / en / fr / es / ar RTL)</span></div>
    </div>
   </section>

   {/* Mathematical & Biophysical Foundation */}
   <section className="edaPanel">
    <div className="panelHead"><h3><FlaskConical/>数学模型与求解方法</h3><code dir="ltr">ODE · SSA · SA</code></div>
    <div className="formulaList" dir="ltr">
     <div className="formulaBox">
      <span>Hill Repression Synthesis</span>
      <code>s_i(x) = (γ_i + μ_max) · [y_min + (y_max − y_min) / (1 + (x_in / K_i)^n_i)]</code>
     </div>
     <div className="formulaBox">
      <span>Host Resource Burden Coupling</span>
      <code>L_int = Σ c_scale·c_i·s_i ,   μ(L) = μ_max / (1 + β·(L_bg + L_int))</code>
     </div>
     <div className="formulaBox">
      <span>Constrained Birth-Death SSA (PCG64)</span>
      <code>a_birth,i = Ω · s_i / (1 + L_int) ,   a_death,i = (γ_i + μ(L)) · X_i</code>
     </div>
    </div>
    <p className="docP">确定性 ODE 采用 SciPy <code>RK45 → BDF → Radau</code> 自动降级求解；随机动力学采用 Numba 加速的精确依赖图 Gillespie SSA（独立 <code>SeedSequence</code> / <code>PCG64</code> 派生流），严格按右连续阶梯轨迹经 <code>evaluator.assess</code> 统一判稳与计数。</p>
   </section>

   {/* Biological Data Provenance */}
   <section className="edaPanel">
    <div className="panelHead"><h3><Database/>生物数据源与可验证溯源</h3><code dir="ltr">Provenance</code></div>
    <table className="edaTable docTable" dir="ltr">
     <thead><tr><th>数据源</th><th>版本与内容</th></tr></thead>
     <tbody>
      <tr><td><b>MIT Cello UCF</b></td><td><code>Eco1C1G1T1.UCF.json</code> · 12 正交家族 20 门 Hill 参数与 240 点实测毒性曲线</td></tr>
      <tr><td><b>RegulonDB</b></td><td><code>v14.5.1</code> · 大肠杆菌 K-12 全网 6,987 条调控边、2,738 个 FFL 基序与 FTS5 索引</td></tr>
      <tr><td><b>逻辑综合库</b></td><td><code>logic-0.8.1</code> · 272 个 2–3 变量布尔函数最小深度 NOT/NOR DAG（2,112 行全核验）</td></tr>
      <tr><td><b>预计算快照</b></td><td>OR / NOR / XOR 统一 <code>N=200</code> 有效样本直方图（单文件 gzip &lt; 28 KB）</td></tr>
     </tbody>
    </table>
   </section>

   {/* Core Capabilities */}
   <section className="edaPanel">
    <div className="panelHead"><h3><CheckCircle2/>四大核心工程能力</h3><code dir="ltr">Capabilities</code></div>
    <div className="aboutCardGrid">
     {[1,2,3,4].map(n=><div key={n} className="aboutCard">
      <b>{l('aboutFeat'+n+'Title')}</b>
      <p>{l('aboutFeat'+n+'Desc')}</p>
     </div>)}
    </div>
   </section>

   {/* Architecture, Security & License */}
   <section className="edaPanel">
    <div className="panelHead"><h3><ShieldCheck/>系统架构、边界与开源许可</h3><code dir="ltr">Architecture &amp; MIT</code></div>
    <div className="kvList">
     <div className="kvRow"><span>前端架构</span><b dir="ltr">React 19 · Vite 8 · Lucide · Pure-Flat SVG CAD</b></div>
     <div className="kvRow"><span>后端与计算</span><b dir="ltr">FastAPI · Uvicorn · SciPy · Numba · SQLite FTS5</b></div>
     <div className="kvRow"><span>2C2G 安全边界</span><b dir="ltr">Ω ∈ [10, 500] · N ≤ 200 · T ≤ 2000 · Nodes ≤ 30 · Pool=2</b></div>
     <div className="kvRow"><span>线上服务</span><b dir="ltr">https://cytoeda.fates.cloud (HTTPS + HTTP/2 + SW)</b></div>
     <div className="kvRow"><span>开源协议</span><b dir="ltr">MIT License (含第三方 React / Lucide 许可声明)</b></div>
    </div>
    <p className="docFootnote">所有实时计算接口均配备 Pydantic 边界校验、异步并发信号量与 <code>AbortController</code> 中止机制；无后端或断网环境下自动优雅降级为预计算浏览与逻辑编辑模式。</p>
   </section>
  </div>
 </div>
}
