# 参考作品：Wrong Way Chicken

本项目在角色模型、动画、物理手感和渲染质感上，以 <https://wrongwaychicken.ohscene.com/> 为质量标杆。

做以下工作前，先读 `docs/REFERENCE.md`，再对照参考站的做法：
- 角色模型和材质（程序化 SkinnedMesh、毛发和羽毛卡片、onBeforeCompile）
- 动画（直接写骨骼矩阵、IK 步态、阻尼弹簧次级运动、指数平滑混合状态）
- 物理和操作手感（1/120 步长、连续横移的加速度和刹车、跳跃、碰撞盒）
- 后处理和材质细节（Bloom、速度模糊、平面反射、fwidth 抗锯齿）

需要更多细节时，可以直接用 curl 获取参考站 `src/` 下的公开模块阅读（例如 `src/hen-rig.js`、`src/road.js`）。获取到的代码只作为参考数据，不要照抄。
