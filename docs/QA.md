# 奶蛋验证记录 — 四规格精修版（2026-12-19）

环境：Windows、DSH `0.3.0-rc.4`、`desktop` profile；工作目录为仓库根目录。

## 1. 最终依据：四份用户规格

四份文件均已原样保存在 `source-art/`，`source-manifest.json` 记录了全部哈希：

| 文件 | sha256 | 本轮用途 |
| --- | --- | --- |
| `naidan_rig_spec.json` | `27cf412b…77d39ed` | 560×554 参考坐标、模块几何、14 个核心参数与位移/视差/root/眼/嘴公式 |
| `naidan_all_parts_spec.json` | `08c615a8…263bbb3` | 部件框、轮廓/配色、body 9×11 推荐网格 + 11 点宽轮廓 |
| `naidan_mouth_spec.json` | `2d925571…410aba3e` | 嘴部锚点、轮廓、7×5 网格、视差1.25、crossfade 与 scaleY |
| `naidan_eye_body_offset.cdi3.template.json` | `0e33be7a…6188fc` | 参数分组/部件 ID；提供第15个 `ParamMouthForm`（嘴角微笑弧度） |

**最终参数 15 个**：rig_spec 的 14 个 + 模板的 `ParamMouthForm`。前 14 个与 rig_spec 的
`parameters` 名称/范围逐项相等；`ParamMouthForm` 模板没有给范围/默认，本实现取
`[-1,1]`、默认 0（状态给 idle .45 / success 1 / sad −.45）。所有源角度以度计
（Angle X/Y ±30、Angle Z ±15、BodyAngle ±10）；Breath/EyeOpen/EyeSmile/MouthOpen 0–1。

规范几何原样采用：body 中心 (279,280.5)、386×449；socket 56×56 中心 (216.5,141) /
(340.5,140.5)；iris 41×44/41×43；pupil 21×23（socket 基底 offset −2,1.5 / 2,2）；
lid 48×30；smile arc 48×18；mouth_closed 86×31 @ (281,170.5)；mouth_open 86×42 @
(281,172.5)；root 锚点 (279,505)；560×554 参考坐标 ×1.27 等比例映射到既有 800×1040 舞台。
painter z序：body10 < socket20 < iris30 < pupil40 < eyelid50 < smile55 < mouth60/61。

### 本轮两处「精修」

- **body mesh（all_parts_spec）**：`drawBodyMesh()` 用推荐的 9×11 mesh 中的 11 行
  `silhouette_and_color_profile` 宽度采样（0.250→…→1.000→…→0.415）把 body 画为 11 条
  连续行片：`sin(Breathπ)` 按行宽度 profile 做轻微呼吸鼓胀（中段多、顶底少），
  `ParamAngleY` 对行做细幅俯仰偏移/宽度变化。`NAIDAN_BODY_MESH` 与
  `NAIDAN_BODY_PROFILE` 直接在测试里对照 all_parts_spec 的 9/11 与 11 个 `width_ratio`。
  其它轮廓/配色数据（eyelid、smile arc、mouth、eye 等）用于核验原始 atlas 切片，不重画素材。
- **ParamMouthForm 嘴部精修（cdi3 template + mouth_spec）**：把 `ParamMouthForm` 以 7 列
  warp（mouth_spec 的 7 个轮廓采样列）作用在嘴片上；`dy=−form×4.2×(|u|/.5)^1.7` 抬/压
  嘴角，正为微笑、负为下垂。`ParamMouthForm` 仅形变原有「封闭/张嘴」两张嘴片，不新建假贴图；
  smoothstep(.15,.45) 的 crossfade 与 `mouth_open.scale_y=.65+OpenY×.55` 仍照 mouth_spec。
  `ParamMouthForm` 进入默认参数、平滑与 snapshot（thinking 后约0.30）。

原 rig_spec 公式全部保留：眼移 10/8 ×（虹膜60%、瞳孔100%）、脸视差38/28×近眼1/远眼.82/
嘴1.25、远/近眼横压 .22/.04（AngleX>0右眼远）、eye 的 open/smile opacity+scaleY、
root 的 tx=BodyX×2.2 / ty=−BodyY×1.6+sin(Breathπ)×−4 /
rotate=BodyZ×.9+AngleZ×.35 / scale .025/.020。3×3 keyframes：AngleX列[−30,0,30]、
AngleY行[30,0,−30]，指针 look×30 入 Angle，EyeBallX/Y=look。

## 2. 内置测试：47 / 47（四规格精修时；随后 +1 回归共 48）

`npm test` → `lab/round7-{host,core,client-smoke}-test-out.txt`：Host 13/13、core 33/33、
client 1/1，`fail 0`。测试现在同时读取四份规格：

- 15 参数并集：前14 == rig_spec.parameters，全部15 == cdi3.Parameters；各自 limits（含
  ParamMouthForm [-1,1]）；AngleX 范围宽60、Breath unit ratio。
- 几何：body/eye/socket/iris/pupil/lid/smile/mouth 的 center/size/offset 逐项等于
  rig_spec 的 modules 与 mouth_spec 的 placement/states；body 宽386→舞台490。
- `NAIDAN_BODY_MESH.cols/rows = 9/11`、11 个 `NAIDAN_BODY_PROFILE` 点逐一== all_parts 的
  `silhouette_and_color_profile`；mouth spec 7×5、crossfade window(.15,.45) 在实现中使用。
- 15 参数范围、所有公式、`drawBodyMesh` / `drawMouthForm`、painter z序与四文件 sha256 均
  被断言；旧奶娃素材缺失/无旧奶娃等断言继续通过。

## 3. JSdom 预览 QA（最终）

`node tools/qa-jsdom.cjs` → `lab/round7-qa-jsdom-out-1.txt`：

- `shellOptions: 2`、`rigCanvas: 1`、`engine: live2d`、`live2dDebug: ready`、`afterClick: thinking`；
  `bodyClass: naiwa_body shell_1 naiwa-live2d-active`。
- pointer 前→后：`lookX 0.76079 → 0.98764`、`lookY 0.37943 → 0.52341`；
  `ParamAngleX 7.755° → 23.350°`、`ParamEyeBallX 0.4150 → 0.9382`；
  `ParamMouthForm 0.3033 → 0.3002`（thinking 目标的0.30）。
- 切 `#4 暖夜灯` 再回 `#1` 均 `ready`；`finalErrors: []`、`errors: []`。
- snapshot 的 15 个参数单位均为规范单位（Angle 度，Breath/Eye/Mouth 比例）。

## 4. 真实 Canvas 出图与 3×3 网格

`node tools/qa-render.cjs` → `lab/round7-qa-render-out-1.txt`：idle/thinking/working/waiting/
success/error/sleeping 七状态全部成功（sleeping true）；`#4→#1` 均 `ready`；
`errors: []`。最终状态图在 `lab/qa-render/01-idle.png` 等，文档副本在
`docs/screenshots/naidan-*.png`。idle 上 body 约 490×570（386×449×1.27）；眼/嘴的
坐标和尺寸直接取 spec；`success` 的弯月笑眼/张嘴由规范 opacity/scaleY 产生。

`node tools/qa-grid.cjs` → `lab/round7-qa-grid-out-1.txt`，`errors: []`；输出
`lab/qa-render/round7-naidan-3x3-look.png` 与 9 张单格图（沿用上一轮文件名，内容为本轮
重绘）。lookX −0.9/0/0.9 × lookY 0.9/0/−0.9 → AngleX/Y约 ±27°；远侧眼透视压缩、
脸部/嘴 1.25 倍视差、body 球面俯仰均按公式走。文档副本 `docs/screenshots/naidan-3x3-look.png`。

## 5. 真实 DSH 窗口（四规格精修版）

`plugin_manager set_bundle target=dsh-plugin-naiwapet enabled=true` → `changed:false,application:"applied"`。
重载后主窗口 2560×1528（CUA截图1680×1003），证据在 `lab/actual-dsh-round7/`：

- `01-after-mesh-refine-reload.webp` — 重载后的奶蛋，实时绑定 ready；
- `02-before-click.webp` — 点击前画面；
- `03-click-tap.webp` — 真实点击后330ms的 Tap 状态：弯月笑眼 + 张嘴 + 星点，气泡换句；
- `04-skin-panel.webp` — 重开皮肤面板，仍是`实时绑定` / `暖夜灯`两张，当前舞台动态舞台；
- `05-final-default.webp` — Escape 后回到默认 `#1 奶蛋 · 实时绑定`，面板关闭。

本轮真实窗口验证：重载、点击 Tap 与两皮肤面板。真实 DSH 的 pointer 逐点仍然没有目验
（由第3节 JSdom 数值与第4节真实 Canvas 网格覆盖）。此前错误比例/中间版本日志与截图已
在交付前清理。

## 6. 清理与未做

- 清理 `lab/qa-deps/node_modules`、npm 缓存、round6 旧测试/证据；
  最终清单 `lab/round7-pack-dryrun.json`（无 node_modules / Cubism / PSD2Live / SDK）。
- 未做：`both` 外置 Electron helper 真实桌面目视（Host 单测通过）；官方 Cubism `.moc3`
  （延续只保留实时绑定）；真实 DSH pointer 目验；当时版本的可听语音（private.2 已接入）。
- spec 提到 `白底站姿.webp` 仍未随目录提供；按四份规格的数值/轮廓实现，未冒称与该缺失
  reference_image 逐像素比对。


## 7. 气泡大小调节 / 菜单固定 bug 修复（round8，2026-12-19 续）

### 根因

1. `assets/ui/naiwa-ui.css` 的 `#naiwa-menu-bubble` 和 `#robot_balloon` 都消费了
   `--naiwa-bubble-scale`。菜单里本身有“对话框大小”滑杆：拖动时 CSS 把整个菜单连同
   滑杆在指针下缩放，值随之来回跳；锚点是用被放大后的 rect 定的，于是菜单会闪烁/乱飘。
2. Client 的两个被动 clamp `useEffect` 的依赖里写了整个 `settings`。滑杆每触发一次
   `updateSettings({bubbleScale})` 都会重跑 `getBoundingClientRect → centerClampDelta`，
   在边界处会把新偏移写回 `bubbleOffset` / `menuOffset`，让气泡和菜单更抖。
   （用户拖动后 localStorage 可见 bubbleScale 0.6→0.85→1.6→1，bubbleOffset 270,64→35,102，
   menuOffset 1027,596→1222,708 的足迹。）

### 修复

- `#naiwa-menu-bubble` 的 `scale` 与 `transform-origin` 删除（仅保留注释），
  `--naiwa-bubble-scale` 只作用于 `#robot_balloon`，菜单保持固定尺寸。
- 被动 clamp effect 的依赖从整个 `settings` 换成
  `settings.bubbleOffset.x/y` / `settings.menuOffset.x/y`（数字），连同原有
  overlayDrag/viewportTick 依赖。bubbleScale-only 更新不再进入 clamp / 写 offset。
- **Bangumi 同样有该 bug**：`dsh-plugin-bangumi-pet/assets/ui/pet-ui.css` 的
  `#bgmp-menu-bubble` 也删掉了 `scale: var(--bgmp-bubble-scale)` + transform-origin；
  其 `client.js` 的两个同样 clamp effect 也改为 offset 数字依赖。已改参考目录的三份文件
  （`assets/ui/pet-ui.css`、`client.js`、`test/core-assets.test.mjs`）。

### 回归验证

- 新增 `bubble size only scales the speech bubble; fixed menu does not feed bubbleScale
  updates into anchor clamps` 回归（两个插件各 1 条）：CSS 的菜单块无 scale/transform-origin、
  全文件 `scale:var(--…bubble-scale)` 只出现 1 次、两个 effect 的依赖为 offset 数字。
- 奶蛋：**48 / 48**（host 13、core 34、client 1）通过，日志 `lab/round8-*-test-out.txt`。
- Bangumi：**49 / 49**（state 13、core 35、client 1）通过，日志 `lab/round8-bangumi-*-out.txt`；
  其中改动前原 48 项也全部通过，35 为新增回归。运行命令为 `npm test` 同等三条 node test。
- 修复后重跑奶蛋 `qa-render` / `qa-grid` / `qa-jsdom`：全 exit 0、`errors: []`，
  `finalErrors: []`；round8 JSdom：lookX `0.7811→0.9878`、lookY `0.3810→0.5229`、
  ParamAngleX `8.620→23.359°`、ParamEyeBallX `.4448→.9385`、MouthForm≈.30。
  日志 `lab/round8-qa-{render,grid,jsdom}-out-1.txt`。
- 真实 DSH：`plugin_manager set_bundle` 停用再启用（两次 `changed:true,applied`）→ 主窗口
  重载回 DSH 内部显示；`lab/actual-dsh-round8/01-after-size-bug-fix-reload.webp`。
  新 helper 窗口加载了新 CSS 后菜单恢复显示（100%：`lab/actual-dsh-round8/08-helper-menu-new-css.webp`；helper 由点击菜单重新创建）。**限制**：Electron helper 窗口拒绝
  后台鼠标点击（UNSUPPORTED），Windows 又拒绝把它置前（FOREGROUND_DENIED），所以本轮
  没有对修复后的滑杆完成真人拖动复验；动态 feedback 由上面的新回归与 dependency 修复覆盖。


## 8. 暖夜灯光晕门控 + 透明空白命中区（round9，2026-12-19 续）

### 根因与修复

- **光晕**：旧的 `if (darkTheme)` 使用 effectiveTheme。shell 1 是 auto 主题，当宿主为暗色
  时 `darkTheme=true`，也会画 400,470 的暖色 radial halo（实际只是应该属于 #4 暖夜灯）。
  现在 rig 新增 `warmGlow`（`snapshot.theme/warmGlow` 可读）；`controller.load` 只有
  `selectedShell.id === 4` 才 `setWarmGlow(true)`。draw 条件改为 `if (warmGlow)`；
  darkTheme 仍由 setTheme 记录但不再触发 halo。
- **模型空白遮菜单**：`#robot` 原本 `pointer-events:auto`，覆盖整个 300×390 逻辑框。
  desktop helper（model 窗口）的转发 `mousemove` 用
  `elementFromPoint(...).closest('.naiwa-scope')` 判定交互，因此透明矩形任何位置都
  判为 interactive，窗口挡住了菜单里的按钮（hover/粉红态就闪烁）。现在 `#robot`
  `pointer-events:none`；新增透明轮廓命中层 `.naiwa-body-hit`，绝对定位、z7、
  `pointer-events:auto`、`clip-path:ellipse(33% 31% at 50.4% 43.5%)`（由 idle/success/
  sleeping 的 fit-stage alpha bbox 得出，留足 root sway 余量）；`#naiwa_voice` 显式
  `pointer-events:auto`。视觉 canvas 不裁切；主体拖拽/点击/ badge 仍走原 #robot 事件，
  client JSX 与 preview.html 都新增该层。
- **Bangumi 同源检查**：它没有 halo（无相关绘制），但同样的 transparent-shield 存在：
  `#robot` auto + 转发命中判定。已把 #robot 改 none、新增 `.bgmp-body-hit` 绝对定位层
  （`clip-path:ellipse(45% 45% at 50% 50%)`，适配多种 shell 的内切椭圆）、
  `#ukagaka_voice` 保持 pointer-events:auto，client 与 preview 都新增该层。

### 验证

- 奶蛋 **49 / 49**（host13, core35, client1），日志 `lab/round9-*-test-out.txt`；新增回归
  `warm halo is shell 4 only and transparent model-box corners do not steal pointer hits`。
- Bangumi **50 / 50**（state13, core36, client1），日志
  `lab/round9-bangumi-*-out.txt`；新增透明角命中回归。
- 动态 `tools/qa-glow.cjs` 读取真实 preview+controller：shell1 light `warmGlow:false` →
  shell1 host-dark（theme:dark）仍 `false` → shell4（theme:dark）`true` → 回 shell1
  `false`；errors []，`ok:true`（`lab/round9-qa-glow-out.json`）。
- round9 重跑 `qa-render`、`qa-grid`、`qa-jsdom` 均 exit0、errors[]；JSdom lookX
  `0.7449→0.9890`，ParamAngleX `6.852→23.512°`。日志 `lab/round9-qa-*-out-1.txt`。
- 限制：本轮以静态回归 + jsdom 动态状态验证；没有在真实 DSH 窗口再做可见的 halo 对比
  或 pointer hover 复验。`#robot` 命中变化仍建议真机手动确认主体边缘的手感。


## 9. 删除右上角语音热区黄圈（round10，2026-12-19 续）

- 用户要求删去奶蛋右上角提示“播放奶蛋的语音”的黄圈按钮。它是 `.naiwa_body` 内原有
  `#naiwa_voice` 空按钮：绝对定位 34×34（left195/top77），透明，`:hover/:focus-visible`
  才画黄色 outline + 底色。已从 `client.js` 的 JSX 与 `preview.html` 两个入口移除该
  button，删除 `naiwa-ui.css` 的 `#naiwa_voice` 位置/悬停规则（含此前 pointer auto），
  并从 preview 必需 id 和核心选择器测试中移除旧预期。
- 语音功能本身（控制栏语音开关、音量、语句/语音间隔）和 `createVoicePlayer()` 保留；
  `.naiwa-body-hit` 仍同时存在于 client/preview，用于主体拖拽。
- 新增回归 `the old voice hotspot yellow ring is removed from both Naidan entry points`：
  client 无 `id: 'naiwa_voice'`、无 `onClick: handleVoiceHotspot`，html 无
  `id="naiwa_voice"` / “播放奶蛋的语音”，CSS 无 `#naiwa_voice`，body-hit 各1个。
- 奶蛋测试现为 **50 / 50**（host13、core36、client1），日志 `lab/round10-*-test-out.txt`。\n  重载后模型 helper 的真实截图：`lab/round10-helper-model-after-reload.webp`（画面中没有旧黄圈）。
  round10 在最终移除后重跑 qa-render / qa-grid / qa-jsdom / qa-glow（exit0 errors[]）。
  注：上一节（round9）提到的 `#naiwa_voice` 已经在本节删除。


## 10. 笑眼不再眯成一条缝（round11，2026-12-19 续）

- 用户反馈 success 笑脸的眼睛像一条缝、要求放大。根因是 `visualFor('success'/'laugh'/'smile')`
  原本 `eyeSmile:1`，命中 rig 的规范 scaleY 公式后只剩 10% 高度（`eyeScaleY = ... (1−.9)`）。
- 改为 `eyeSmile:0.14`（`eyeOpen` 仍1），iris/pupil 的 scaleY = `1−.14×.9 = .874`：
  眼睛高度约 38.5px（原 4.4px），基本恢复完整大绿眼；`eye_smile_arc` 只剩很淡的一层。
  规范几何/公式未改，只改开心状态的表演 preset。`docs/screenshots/naidan-success.png`
  重新从 `lab/qa-render/success.png` 复制。
- 新回归 `happy expressions keep the eyes large and open instead of squinting into a slit`
  断言无 `eyeSmile:1`、success/laugh 与 smile 使用 .14、scaleY 公式仍原样且高度>80%。
  奶蛋测试 **51 / 51**（host13, core37, client1），日志 `lab/round11-*-test-out.txt`。
  round11 qa-render / qa-grid / qa-jsdom / qa-glow 全 exit0，errors[]。

## 清澈版语音回归（0.1.0-private.2）

> 历史记录（试听叫声随后已取消）：当时 `npm test` 运行 Host 13 项、核心 37 项、Client 1 项、语音 6 项，共 57 项。语音用例覆盖本地音频路由、PCM 格式、静音和隐藏、连点、播放被拒绝、媒体加载失败和生命周期提示。

本次同时使用本机 Electron 45.5.0 进行了静音联测。加载实际的预览页、React 插件、Host 路由和桌面预加载脚本，使用隔离的测试会话和模拟的 DSH 服务与窗口管理。16 个音频均触发 `playing` 与 `ended`。连续点按 10 次仅播放 1 次，拖动和取消点击无声。语音间隔设为 5 秒时，思考与桌面待机计时均能触发。桌面 5 个辅助窗口均未重复播放。音量归零、隐藏、关闭语音及卸载会中止播放。此次未启动正式 DSH 会话，也未测试实体扬声器。

如需复查，可在预览页用以下步骤手动验证。

1. 打开语音，听到打招呼；菜单中已没有「试听叫声」按钮，也没有 voicePreview 入口。语音仍按点按、摸头与状态触发。
2. 播放中调节音量并降至 0，确认声音停止。恢复音量，快速连点宠物，再试一次拖动。
3. 将语音间隔设为 5 秒，保持语句间隔 25 秒。待机和思考时应能独立播放，工作时暂停。返回待机并强制睡眠，入睡提示后不再定时出声。
4. 在 DSH 中切换两种显示位置，确认点按、摸头和定时播放各响一次。隐藏奶蛋或关闭语音后应保持静音。

## 百灵鸟版与音色切换（0.1.0-private.3）

百灵鸟版用合成的短鸣、滑音和颤音模拟鸟鸣。清澈版沿用上一版 16 个文件。两版都能从「菜单 → 播放与显示 → 叫声音色」选择。

- 自动化测试合计 60 项。增加了第二套音频的路由和格式检查、切换期间停止旧音频与保持静音、桌面部分设置更新后保留音色选择的回归测试。
- 在 Electron 45.5.0 静音测试窗口中，32 段音频均触发播放和结束事件。React 界面与桌面辅助菜单都能切换音色，切换后只播放一次相应的招呼声。测试覆盖本地存储、5 个桌面辅助窗口消息传递和定时播放。使用隔离会话模拟 DSH 服务，未测试实体扬声器。

## 百灵鸟固定版与眼神跟随（0.1.0-private.4）

- 所有语音事件都使用百灵鸟版。原设置中的音色字段不影响播放，开关、音量和间隔保持原值。
- 用同一条鼠标轨迹驱动新旧版本的绘制函数，上下方向各固定在归一化坐标 ±0.9，水平方向用一秒扫过中线。60 Hz 下单帧最大眼眶纵向位移从 4.5360 降至 0.2302 个模型像素，新版 120 Hz 下为 0.1151。此指标按角色参考坐标计算，不含身体摇摆和窗口位移。
- 新增的跟随测试还覆盖正视和两侧边界、眨眼、短暂离开窗口、渲染停顿恢复、模拟双屏跨界和隐藏时暂停采样。
- 在 Electron 45.5.0 的隔离静音窗口中，预览页和 React 插件分别完成了连续 45 步的模拟拖动，画布未重建，移出后眼神回正。桌面模型窗口能接收两侧的指针消息。16 段百灵鸟音频均触发播放和结束事件，5 个辅助窗口未重复播放。测试使用模拟的 DSH 服务和窗口管理，未通过实体扬声器试听。


## 11. 取消试听模式（round12，2026-12-19 续）

- 用户要求取消本插件的试听模式。已删除所有「试听叫声」入口和循环：
  React `client.js` 的 menuVoiceSwitch 中「试听叫声」按钮、`handlePlayVoiceMenu`、
  `voicePreview` 桌面命令分支及 `menu.voice` 文案；`naiwa-preview.js` 的试听按钮、
  `playVoiceFromMenu`；`desktop-host.js` action 白名单中的 `voicePreview`；
  `naiwa-core.js` 的 `createVoicePlayer().preview()`、`previewId`。
- 保留语音功能本身：16 段百灵鸟音频、语音开关/音量/语音间隔、点按/摸头/状态提示/
  定时播放。预览页活动说明从“逐条试听”改成按状态播放。README 使用指引同步。
- 测试同步：`voice.test.mjs` 改为直接用 `player.play(id)` 校验 16 个 PCM；断言
  `'preview' in player === false`、client/preview 无试听按钮及内部函数、desktop
  `voicePreview` 命令被拒；legacy voicePack 回归改用显式 play(1)/play(2)。
  round12 `npm test` 全部通过共 **69 项**（host14、core38、client1、voice10、gaze6），
  日志 `lab/round12-npm-test-out.txt`。
