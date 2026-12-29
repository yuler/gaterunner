# 技术决策记录

本文记录“云门冲刺”的核心技术决策（2026-12-29 讨论确定）。玩法以 `README.md` 为准，技术做法参考 Wrong Way Chicken（原生 ESM、程序化模型、纯逻辑 sim、自托管 three r188、无 WASM）。

## 范围

- **第一阶段只做本地可运行的骨架**：工具链、构建、渲染管线、性能框架。玩法放到后续迭代。
- 部署（阿里云、systemd、Caddy、HTTPS）不在本次范围内，`api:build` 能交叉编译出 `linux/amd64` 即可。

## 工具与目录

- mise 锁定版本：`bun = "1.4.5"`、`go = "1.27.4"`。Go 热重载用 `air`。
- `website/` 是一个独立的 Bun 包（不用 workspaces）：TS + Biome（lint 和格式化）+ `tsc --noEmit`（只做类型检查）。
- `api/` 是 Go 服务，SQLite 驱动用 `modernc.org/sqlite`（纯 Go，不需要 CGO），开启 WAL，用内嵌 SQL 做迁移。
- 用 git 管理，`.gitignore` 忽略 `node_modules`、`dist`、`api/bin`、`api/tmp`、`*.db*`、`.env*`。

```text
gaterunner/
├── mise.toml
├── docs/DECISIONS.md
├── website/
│   ├── index.html
│   ├── public/            # manifest、图标
│   ├── src/
│   │   ├── main.ts
│   │   ├── sim/           # 纯逻辑，不 import three
│   │   ├── gfx/           # sky, mats, gates, particles, post, ready, models/
│   │   ├── audio/         # sound, voice（动态加载）
│   │   ├── input.ts, hud.ts, perf.ts, questions/
│   └── test/
└── api/                   # go.mod, main.go, internal/{board,count,db}, .air.toml
```

### mise 任务

| 任务 | 作用 |
| :--- | :--- |
| `website:dev` / `api:dev` / `dev` | 分别启动前端、后端；`dev` 并行启动两者 |
| `website:build` / `api:build` / `build` | 构建前端、构建后端、按顺序全部构建 |
| `website:test` / `api:test` / `test` | 前端测试、后端测试、全部测试 |
| `lint` | Biome + `tsc --noEmit` + `go vet` |
| `preview` | 用生产构建跑真实的 Go 单二进制 |
| `clean` | 删除 `dist`、`api/bin`、`tmp`、`*.db` |

## 构建与运行

- **开发**：Bun dev server 跑在 `:5173`（HTML 直接加载，支持 HMR），把 `/api/*` 转发给 Go 服务 `:8080`。
- **生产**：`Bun.build` 拆包加压缩，输出到 `website/dist`，再由构建后脚本把首屏模块的 `modulepreload` 注入到 HTML。Go 用 `go:embed` 把 `dist` 打进单个二进制，静态资源和 API 由同一个服务提供。
- **缓存**：文件名带哈希，返回 `Cache-Control: immutable`。只提供 manifest，不做 Service Worker。
- **three.js**：从 npm 安装，锁定具体版本，配合 `@types/three`，由 Bun 打包（只打进用到的部分）。
- **浏览器**：打包目标 `es2022`，必须支持 WebGL 2。最低版本为 Safari 16.4+、Chrome/Edge 100+、Firefox 110+。不支持的浏览器显示提示页，不做 WebGL 1 回退。

## 模拟（sim）

- 不引入物理引擎，不用 WASM。
- 纯 TS 实现，固定 60Hz 步长，用 accumulator 累积时间，渲染时在两帧状态之间插值。
- 随机数用 mulberry32 种子随机，保证结果确定（同一种子加同一输入序列，结果相同）。碰撞检测只用 AABB。
- 和主循环一起放在主线程的 `requestAnimationFrame` 里，不用 Worker。
- sim 每走一步把发生的事写进 `events` 数组（如 `laneChange`、`gatePass`、`gateWrong`），渲染层和音频层每帧读取后清空。sim 不调用任何画面或音频代码。
- 世界坐标：主角在原点附近，只在 X 方向切道，世界朝相机方向滚动。跑道分段放进对象池循环复用，总里程用 `distance` 数值记录，渲染层不使用很大的 Z 坐标。

## 渲染

- 渲染器用 `WebGLRenderer` 加 GLSL。自定义效果用 `onBeforeCompile` 注入或 `ShaderMaterial`。不用 WebGPU 和 TSL。
- **零美术资源**：模型全部由代码生成 `BufferGeometry`，表面纹理用 shader 噪声，不下载 jpg/webp。
- 主角是一个云朵小精灵，由球体和胶囊体拼成。动画靠代码驱动（压扁拉伸、弹跳、切道倾斜），不做骨骼蒙皮。
- **后处理（自己写）**：一个 HalfFloat 渲染目标，加一条降采样再升采样的 Bloom 链，最后一个合成 pass 统一做 AgX 色调映射、速度线、闪红和暗角。
- Bloom 按 HDR 亮度阈值提取，不做按物体选择的 Bloom。光门和粒子的自发光强度设得大于 1.0。
- 抗锯齿：画布关闭 `antialias`，MSAA 放在渲染目标上。high 档 4x，mid 档 2x，lite 档 0。
- **相机**：只用一个 `PerspectiveCamera`，第一人称和鸟瞰各是一组预设参数（位置偏移、注视点、FOV）。按 `C` 用约 0.4 秒的 smoothstep 平滑过渡，FOV 拉宽和相机微震作为额外偏移叠加。
- **门面文字**：用 CanvasTexture 加系统中文字体栈（`"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif`）。幼儿模式的图标用代码画的 `Path2D` 矢量图（约 20 个），不用系统 emoji。

## 性能

- **目标**：近 4 年的中端安卓机或 iPad 稳 60fps，旧 Windows 电脑稳 30fps。
- **体积**：首屏 JS 在 gzip 后不超过 250KB，构建时检查，超了就报错。4G 网络下 2 秒内可以开始玩。
- **档位**：high / mid / lite，DPR 上限分别是 2 / 1.5 / 1。
- **自动降级**：用最近约 2 秒帧耗时的 p90 判断。超过预算 20% 就把 DPR 下调 0.25；降到当前档位下限后再降一个档位。连续 10 秒有充足余量时才尝试升一级，每局最多升一次。
- **崩溃兜底**：用 `sessionStorage` 记录崩溃计数，页面因异常重载过一次就直接进入 lite。
- **预热和加载**：进入游戏前对所有材质调用 `renderer.compileAsync`。首屏只加载 three、sim、gfx。音频、语音和题库用 `import()` 在需要时才加载。

## 后端与排行榜

- **防刷**：密钥只放在服务端，从环境变量 `BOARD_SECRET` 读取。开发时由 mise `[env]` 提供默认值，生产环境必须显式配置。
  1. 开局时请求 `POST /api/run`，服务端返回一个令牌：开局时间、模式、随机数，加上它们的 HMAC 签名。
  2. 交卷时，客户端把令牌和分数一起提交。
  3. 服务端检查签名有效、时长合理、分数不超过“时长 × 最大得分速率”，并按 IP 限频。
- 不做服务端回放输入校验。
- **骨架阶段**：实现 `/api/health` 和启动时建库建表。`/api/run`、`/api/board`、`/api/count` 只定义接口，返回 501。

## 骨架阶段的验收内容

- **画面**：程序化天空（FBM 噪声 + PMREM）、无限滚动的跑道（带水洼反光注入）、能 A/D 切道的占位主角、3 扇写着中文的光门、Bloom 加合成 pass。
- **调试面板**：显示 FPS、帧耗时、当前档位、DPR、draw calls。
- **交互**：键盘（A/D、←/→、C 切视角）、触屏左右滑动。
- **音频**：一个切道呼啸声，用来验证首次手势解锁 AudioContext 和动态 `import()`。
- **测试**：`bun test` 覆盖 sim 确定性、AABB 碰撞、降级状态机；`go test` 覆盖 handler 和签名校验。
- **一键启动**：`mise run dev` 同时启动前后端。
