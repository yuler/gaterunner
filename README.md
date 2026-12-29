# 云门冲刺（Cloud Gate Runner）

一款面向小学生与幼儿园小朋友的 3D 网页选门跑酷学习游戏。采用零前端框架、原生 ES Modules + Three.js（WebGL 2）与纯程序化视觉/音频方案，搭配极简 Go + SQLite 匿名排行榜。

## 核心玩法

采用“选门冲刺（Gate Runner）”循环，把答题直接融入高速跑道中，避免弹窗打断节奏：

- **题目显示（HUD 抬头显示）**：当前题目固定贴在屏幕正上方，字号清晰稳定，不受镜头远近或视角切换影响；幼儿模式同时触发浏览器 `SpeechSynthesis` 语音朗读。
- **答案之门**：赛道前方横排生成 2 或 3 扇发光半透明门，门面文字与图标通过离屏 `CanvasTexture` 动态绘制，无需加载外部 Web 字体或重资源。
- **正负反馈**：
  - **穿对门**：光幕粒子爆裂（`InstancedMesh`）+ 五声音阶递升琴音 + FOV 拉宽与加速连击（Streak 倍率）。
  - **穿错门**：不做生硬“即死”，改为轻微震屏、短暂减速、闪红并高亮正确答案，让孩子真正记住。
- **双经典视角（可实时平滑切换）**：
  - **第一人称视角**：贴地冲刺、穿门速度快感强，适合四年级刷连击与冲榜。
  - **鸟瞰视角（高位 3/4 追尾）**：视野开阔，能提前看清所有车道与门面内容，适合幼儿及刚上手玩家。
- **操作方式**：`A / D` 或左右方向键切道，`W / ↑` 或按住加速吃双倍分，`C` 键切换视角；移动端支持滑动与点击按钮切换。

### 学习模式分层

同一套引擎靠配置驱动两个模式：

| 模式 | 车道数 | 节奏 | 学习内容 | 辅助特性 |
| :--- | :---: | :--- | :--- | :--- |
| 幼儿启蒙 | 2 车道 | 偏慢、无催速 | 简单识物、识词 | 大号图形符号 + 颜色 + 语音自动朗读 |
| 四年级闯关 | 3 车道 | 递增提速 | 口算、语文生词、英语单词 | 连击倍率、单科/混出题库、匿名排行榜 |

## 技术栈

### 前端（零框架 / 纯原生）

- **架构与加载**：原生 ES Modules + Three.js（WebGL 2），不依赖 React / Vue；首屏通过 `modulepreload` 预加载核心模块，进入画面前执行 `r.compile()` 预热着色器，避免首帧卡顿。
- **固定步长模拟**：不引入重型物理引擎，采用 `accumulator` 固定步长更新逻辑，渲染帧对上一状态与当前状态做线性插值，配合 AABB 碰撞检测保证切道与穿门手感。
- **渲染与 Shader**：
  - 纯程序化几何体与天空盒（FBM 噪声 + `PMREM` 环境反射）。
  - `THREE.AgXToneMapping` 色调映射 + `HalfFloatType` 后处理 Bloom 泛光。
  - 通过 `MeshStandardMaterial.onBeforeCompile` 注入自定义 GLSL 表面细节（反光、水洼、速度感）。
  - `InstancedMesh` / `InstancedBufferGeometry` 渲染批量光幕碎片与氛围粒子。
- **程序化音频**：纯原生 Web Audio API 实时合成风声、切道呼啸、碰撞低音与递升琴音，叠加 FOV 拉宽、相机微震与屏幕闪光增强打击感。
- **性能优化与兜底**：
  - 动态 DPR 像素预算限幅。
  - 运行时持续统计帧耗时，掉帧时自动逐档降级分辨率。
  - 基于 `sessionStorage` 的崩溃计数，移动端内存异常重载一次后自动切入 `lite` 模式（降采样、关 MSAA、精简粒子）。

### 后端（极简部署）

- **服务栈**：Go 单二进制 + SQLite（开启 WAL 模式），同源提供静态资源与 API，适合部署在阿里云轻量/ECS（99 元/年规格）。
- **核心接口**：
  - `GET / POST /api/board`：按模式与科目查询/提交匿名成绩，带时间戳签名校验防刷。
  - `POST /api/count`：通过 `navigator.sendBeacon` 上报基础匿名事件（打开、开局、完赛、设备档位），无 Cookie、无第三方统计。

## 规划目录结构

> 实际目录已调整为 `website/`（Bun + TS）和 `api/`（Go），以 `docs/DECISIONS.md` 为准。

## 本地运行

需要先安装 [mise](https://mise.jdx.dev/)，bun、go、air 的版本由 `mise.toml` 锁定。

```bash
mise install          # 安装工具链
mise run dev          # 前端 http://localhost:5173（HMR），/api 转发到 Go :8080
mise run test         # bun test + go test
mise run lint         # Biome + tsc + go vet
mise run build        # 前端构建（含首屏体积检查）+ 内嵌网页的 Go 二进制
mise run preview      # 跑生产二进制 http://127.0.0.1:8080
mise run clean
```

调试：按 `` ` `` 开关性能面板。URL 参数：`?tier=high|mid|lite` 强制画质档位；`?seed=123` 固定赛道；`?skip=800` 开局快进到 800 米处。

## 原始规划目录结构

```text
cloud-gate-runner/
├── public/
│   ├── index.html          # 入口、内联样式、modulepreload、HUD 骨架
│   ├── manifest.webmanifest
│   ├── vendor/             # 自托管 three.module.js
│   └── src/
│       ├── main.js         # 启动入口、渲染器、双相机、动态降级
│       ├── sim.js          # 固定步长主循环与 AABB 碰撞
│       ├── state.js        # 游戏状态、连击、模式配置
│       ├── input.js        # 键盘 / 触屏手势 / 视角切换
│       ├── questions.js    # 幼儿识物与四年级口算/语文/英语题库
│       ├── voice.js        # SpeechSynthesis 语音朗读封装
│       ├── sound.js        # Web Audio API 程序化音效
│       └── gfx/
│           ├── sky.js      # 程序化天空 Shader + PMREM
│           ├── mats.js     # onBeforeCompile 表面材质注入
│           ├── gates.js    # CanvasTexture 门面绘制与光门管理
│           ├── particles.js# InstancedMesh 碎片与速度粒子
│           ├── post.js     # HalfFloat Bloom 与速度线/闪光后处理
│           └── ready.js    # r.compile() 着色器预热
└── server/
    ├── main.go             # 静态托管 + /api/board + /api/count
    └── go.mod

