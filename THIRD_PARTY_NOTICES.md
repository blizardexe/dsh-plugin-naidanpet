# 来源与第三方声明（第三轮：奶蛋）

本文件是 `dsh-plugin-naiwapet` 的来源记录，不是法律意见。项目已按 MIT 许可公开发布；
代码与文档适用根目录 [`LICENSE`](LICENSE) 中的 MIT 许可，素材来源与说明见下。

## 1. 用户提供的奶蛋图片与模板

- 来源：作者在本轮提供的三张奶蛋图片及一个 JSON 模板，原样保存在
  [`source-art/`](source-art/)；逐文件 SHA-256 在
  [`source-art/source-manifest.json`](source-art/source-manifest.json)。
  - `01_naidan_parts_atlas.jpg`（原附件名 `01_奶蛋_Live2D拆分部件贴图集.jpg`）
  - `02_naidan_body_offset_3x3.jpg`（原附件名 `02_奶蛋_身体偏移角度参考图_3x3.jpg`）
  - `03_naidan_eye_offset_3x3.jpg`（原附件名 `03_奶蛋_眼睛偏移追踪参考图_3x3.jpg`）
  - `naidan_eye_body_offset.cdi3.template.json`（用户提供的参数/分组/部件模板）
- 作者称这些立绘由 AI 生成，并已确认有权随本项目公开发布。本项目只做了裁切、去白边、
  部件化与参数绑定，不主张拥有该角色设计；相关第三方权利仍归其各自权利人。
- 本轮不再使用前两轮的奶娃素材：旧 `source-art` 五张图、旧 `assets/art` 部件与旧截图
  已从包内删除。

## 2. 只读参考插件（Bangumi）

- `dsh-plugin-bangumi-pet`（只读参考，原项目未声明开源许可）：项目只参考其交互行为、
  点击/语句轮播规则、运动组命名与图层顺序，不复制其角色素材、模型、语音、台词、图标、
  CSS 或第三方运行库；没有修改其目录。
- 其 `assets/live2d/musume_2d_2026/...model3.json` 的动作组命名（Idle、Notify、Tap、
  Tap@Body、Flick@Body、Foot、Question、Squint、Shock、Sad、Sleeping、Smile…）被保留为
  奶蛋 rig 的 `RIG_GROUP_MODES` 触发组；模型的 15 个参数与分组则来自用户本轮模板，不取自
  该参考模型的 `.moc3`。
- 参考目录的文件哈希基线仍保留在工作区根目录的 `.naiwa-baseline/`；本轮未对参考目录做写操作。

## 3. 运行库 / 工具 / 第三方依赖

- 本轮仍沿用用户上一轮选择的“仅实时绑定”：运行时是项目内自行编写的 Canvas 2D 参数绑定，
  **没有引入 Cubism SDK、没有 `.moc3`，也没有 PSD2Live**。
- 第一、二轮曾为 Cubism 实验评估下载的 PSD2Live 3.15.0（GPL-3.0，
  <https://github.com/tsunehimatoi/psd2live>）和官方 Live2D Cubism SDK for Web 5-r.5 Core
  （Live2D Proprietary Software License）已在第二轮清除；第三轮完全没有使用/安装它们。
  若未来重新引入，须自行确认并遵守各自许可（尤其 Core 不可作为开源代码分发）。
- 包 `package.json` 没有 `dependencies`；插件运行时不需要 npm 依赖。仅为了 QA 在
  `lab/qa-deps/` 临时安装过：
  - `jsdom`（MIT）——执行真实 preview/core 脚本；
  - `@napi-rs/canvas`（MIT）——无头真实 Canvas 出图。
  这些不是运行时依赖；交付前会删除 `node_modules` 和 npm 缓存，重跑方法见
  [docs/QA.md](docs/QA.md)。
- DSH 与 Electron 由用户本机安装提供，本包未打包其二进制。
- 本包的 16 段百灵鸟叫声为奶蛋专门合成，使用参数化音高、谐波、包络和气声，未使用第三方录音或克隆音色。

## 4. 派生美术与代码

`tools/build_naidan.py` 对用户三张图的部件裁切、白色泛洪去背、2px 内缩、羽化、颜色外溢，
以及 `assets/ui/naiwa-core.js` 中的参数映射、眨眼/呼吸/表情/3×3 网格逻辑，都是本轮为
本项目生成或重写的，按根目录 [`LICENSE`](LICENSE) 的 MIT 许可提供。
