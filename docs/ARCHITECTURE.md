# 内部结构（奶蛋，naidan_rig_spec 最终版）

## 范围与命名

插件仍是原 Host + Client 包（`dsh-plugin-naiwapet`）：包名、`naiwa-pet` 路由、projection
`naiwaPet` 与设置键 `naiwa-pet:v1` 保留用于已装 profile 兼容；界面角色与可见文案为奶蛋。
`SHELLS` 仍只有两张实时皮肤（`#1 奶蛋 · 实时绑定` auto 主题、`#4 奶蛋 · 暖夜灯` dark）；
`art/static-idle.png` 仅作加载失败回退。旧奶娃图片、旧奶蛋中间比例版本均已清理。

主框架与 Bangumi 参考插件对齐：`desktop-host.js` 提供 `/naiwa-pet/*` 本地静态路由、
`sessionProjections`、设置归一化与桌面 helper 生命周期；`client.js` 注册
`shell.overlay`（`naiwa-pet`）与 `settings.section`；`assets/ui/naiwa-core.js` 是 Client 与
独立 `preview.html` 共用的经典脚本。`package.json` 的 `dsh.bundle.patch` →
`cordis.patch.yml`（entry `naiwa-pet`）。

自 v1.0.4 起，`/naiwa-pet/...` 与桌面同步、命令、事件路由均声明
`auth: 'required'`。独立 Electron 助手使用每次插件加载随机生成的 helper 凭据，
经 `connection.authentication` 的认证提供方校验，且只对 `/naiwa-pet/...` 生效，
并仍经过 Connection 的 Host/Origin 来源检查；不再注册 `auth: 'anonymous'` 路由。

## 最终结构基准：四份 naidan 规格（schema 1.0.0 系列）

- `naidan_rig_spec.json`：560×554 参考坐标、模块几何与位移/视差/root/眼/嘴公式；sha
  `27cf412b…77d39ed`。
- `naidan_all_parts_spec.json`：图集部件框与轮廓/配色、body 的 9×11 recommended_mesh
  与 11 行 silhouette_and_color_profile、eyelid/smile 轮廓；sha `08c615a8…263bbb3`。
- `naidan_mouth_spec.json`：嘴部锚点、闭合/张嘴轮廓、7×5 recommended_grid、视差1.25、
  smoothstep(.15,.45) 与 open scaleY=.65+OpenY×.55；sha `2d925571…410aba3e`。
- `naidan_eye_body_offset.cdi3.template.json`：15 参数的分组/部件 ID，提供第15个
  `ParamMouthForm`（嘴角微笑弧度）；sha `0e33be7a…6188fc`。

四份都原样存于 `source-art/`，`source-manifest.json` 有哈希。`NAIDAN_PARAM_LIMITS` /
`NAIDAN_GEOMETRY` 的前 14 项与 rig_spec 逐项一致，`ParamMouthForm` 来自模板并按取
Cubism 常用的 [-1,1]、默认0（状态给 idle .45、success1、sad−.45 等；模板未给范围，这是
本实现采用的约定）。`NAIDAN_BODY_MESH`/`NAIDAN_BODY_PROFILE` 对 all_parts_spec 的 9/11
与 11 个宽度比逐项相等。旧的手工 237/294 读数早已作废。

规范以 560×554 参考坐标表达；本案舞台仍为 800×1040，故 `RIG_SPEC_SCALE=1.27`，
`RIG_SPEC_TX=400−279×1.27`、`RIG_SPEC_TY=736.58−505×1.27`，再按规范原值绘制。
`root.anchor=(279,505)` 为地面旋转轴心。

| 模块 | 参考坐标 | 参考目标尺寸 |
| --- | --- | --- |
| `body_blank` | 中心 (279,280.5) | 386×449 |
| `eye_socket_L` / `R` | (216.5,141) / (340.5,140.5) | 56×56 |
| `eye_iris_L` / `R` | 各 socket 中心 | 41×44 / 41×43 |
| `eye_pupil_L` / `R` | socket +(-2,1.5)/(2,2) | 21×23 |
| `eyelid_blink_L/R` | 各 socket | 48×30，默认 opacity 0 |
| `eye_smile_arc_L/R` | 各 socket | 48×18，默认 opacity 0 |
| `mouth_closed` | (281,170.5)（body +2,−110） | 86×31 |
| `mouth_open` | (281,172.5)（body +2,−108） | 86×42 |

z-order：body10 < socket20 < iris30 < pupil40 < eyelid50 < eye smile55 < mouth closed60
< mouth open61。绘制顺序在 `draw()` 里与此一致并有回归断言。素材由
`tools/build_naidan.py` 从用户 `01_naidan_parts_atlas.jpg` 的 13 个 `atlas_bbox_px` 切出
（`assets/art`）：body、socket_l/r、iris_l/r、pupil_l/r、lid_l/r、eye_arc_l/r、mouth_closed、
mouth_open。白底切除沿用去边流程：4px 垫边→泛洪→内缩（2px，细弧1px）→羽化→内部颜色外溢。

## 参数与公式（照规范实现）

| 参数 | 范围/单位 | 绑定行为 |
| --- | --- | --- |
| `ParamAngleX/Y/Z` | ±30/±30/±15° | X/Y 驱动脸部视差；Z 进 root 旋转项 ×.35 |
| `ParamBodyAngleX/Y/Z` | ±10° | root 平移、起伏、摇摆 |
| `ParamBreath` | 0–1 | `sin(Breath×π)` 驱动上下 −4px 与 ±.025/.020 呼吸缩放 |
| `ParamEyeBallX/Y` | −1–1 | 虹膜 60%、瞳孔100%跟随，眼眶裁剪 |
| `ParamEyeLOpen/ROpen` | 0–1 | 眼皮 alpha、虹膜/瞳孔 scaleY |
| `ParamEyeLSmile/RSmile` | 0–1 | 笑眼弧 alpha，虹膜/瞳孔 scaleY |
| `ParamMouthOpenY` | 0–1 | smoothstep 嘴型切换 + open 的 scaleY |

- 脸部视差：`face_max_shift=(38,28)`；倍率近眼1.0 / 远眼0.82 / 嘴1.25；`AngleX>0` 时右眼
  为远眼，`AngleX<0` 时左眼为远眼。远眼深度按 `smoothstep(0,1,|AngleX|/30)` 从 1.00 过渡到 0.82。远眼 `scale_x=1−|AngleX|/30×.22`，近眼 `×.04`。
  右/左眼中心 `bodyCenter+(±offset)` 为规范原值（左先 −62.5/139.5，右 +61.5/140）。
- 眼球偏移：`max_socket_shift=(10,8)`；虹膜 `dx=EyeBallX×10×.60`、`dy=−EyeBallY×8×.60`；
  瞳孔另加各自 socket 基底 offset，再乘 1.00；两者裁剪到 `eye_socket` 的 56×56 椭圆。
- root：`tx=BodyAngleX×2.2`；`ty=−BodyAngleY×1.6+sin(Breathπ)×−4`；
  `rotate_deg=BodyAngleZ×.9+AngleZ×.35`；`scale_x=1+sin(Breathπ)×.025`；
  `scale_y=1−sin(Breathπ)×.020`；绕 (279,505) 应用。
- 眨眼/笑眼：`eyelid.opacity=clamp(1−EyeOpen,0,1)×(1−EyeSmile)`；
  `eye_smile_arc.opacity=clamp(EyeSmile,0,1)`；
  `iris/pupil.scale_y=max(.05,EyeOpen)×(1−EyeSmile×.9)`。
- 嘴：`mouthSwap=smoothstep(.15,.45,MouthOpenY)`；`mouth_closed` opacity=1−swap，
  `mouth_open` opacity=swap，`mouth_open.scale_y=.65+MouthOpenY×.55`。
- **15th `ParamMouthForm`**：模板只给了“嘴角微笑弧度”，无范围/公式；本实现用 [-1,1]，
  在 `drawMouthForm()` 把嘴片按 mouth_spec 的 7 个轮廓采样列切片，按
  `dy=−form×4.2×(|u|/.5)^1.7` 抬/压嘴角（正值抬角），不改原有 crossfade 公式。
- **Body mesh 精修**：`drawBodyMesh()` 用 all_parts_spec 的 11 行
  `silhouette_and_color_profile` 重采样 body（11 条连续片），`sin(ParamBreathπ)` 时按
  `(widthRatio−.65)×.04` 让中部/头部形变不同，`ParamAngleY` 做细幅球面俯仰的行宽与
  行偏移。推荐网格的 9 列与 11 行、11 个 profile 点都进 `NAIDAN_BODY_MESH/PROFILE` 并有
  测试。root 公式不变，mesh 只作精修补充。
- 3×3 keyframes：X列[−30,0,30]（X=+30 右侧为远侧），Y行[30,0,−30]；指针以
  `ParamAngleX=look.x×30`、`ParamAngleY=look.y×30` 映射，`EyeBallX/Y=look.x/look.y`。

`visualFor(mode)` 另给状态偏置（如 thinking gaze −.46/+.46、低头、轻微 tilt）；这些只是
表演，不替代上面的规范公式。`modeForNow` 仍走 phase + group：Tap→smile、Tap@Body→laugh、
Flick@Body→surprise、Foot→shock、Question/Squint/Shock/Sad/Smile/Sleeping/Notify/Idle
沿用 Bangumi 组名。眨眼每 2.6–5.4 秒触发一次，闭眼 64 ms、保持 22 ms、睁眼 109 ms，独立于表情和视线的缓动。

## 实时循环、输入、点击、语句与图层

每帧：更新 look（指针未激活时回落 `visual.gaze`）→ 算上述 15 参数目标（含状态偏置、
mouthForm 和 sin² bounce）→ 以约 11/s（sleep 3.5/s）指数缓动逼向目标 → `draw()`。`snapshot().params`
保留当前 15 参数（角度是度，不是归一化），`canvasWidth/Height=800/1040`。

- 指针：window `pointermove` 归一化[-1,1] → `controller.setPointer(x,y)`；
  `mouseleave`/`blur` → `clearPointer()`，短暂离开 65 ms 内保持视线。桌面窗口使用所有显示器的联合边界归一化坐标，移动时每 16 ms 采样。静止时减少采样和消息发送，休眠或隐藏时暂停。
- 帧间隔最多按 1/30 秒推进。恢复绘制时先取消未完成的回调，保持单一绘制循环。
- 点击：`startDrag` pointerup `drag.moved===false` → `showNextLine()`：`resetTimers()` →
  `nextIdleLine()` 或 `nextPhaseLine(phase,projection,previousLine)` → `playGroup('Tap')`。
  拖动只保存位置；菜单「摸摸头」同 `Tap`。`advanceLineAutomatically` 只换句，不改语音计时。
- 语句仍由 `createLineSelector()` 的加权不重复选择；idle/thinking 自动轮播，两套 deadline 独立。
- 图层：`#robot` 不设 z-index（flat）；badge 95 > menu91 > bubble90；dock99、panel98、
  line editor10000。不要在 `#robot` 加 z-index。

## 设置、语音、QA 与边界

- 设置键/字段保留；旧 shell 2/3 回退合法实时皮肤。`createVoicePlayer` 管理一条本地 WAV 播放通道。开关、音量和语音间隔保留原有存储字段。
- 仅内部显示或桌面助手不可用时，由 Client 播放。内外均显示时，桌面模型窗口播放定时语音和状态提示音，`voiceAuto` 只同步计时。点击和摸头的语音由接收操作的桌面窗口播放，Client 收到 `voiceHandled` 后只更新界面和计时。独立预览使用相同的播放器。
- 180 ms 内的重复请求合并为一次。自动播放不打断互动，隐藏、静音、卸载会终止当前加载。音频资源失败仅回退一次，浏览器拒绝自动播放时等待下一次操作。
- QA：`tools/qa-jsdom.cjs` 加载真实 preview/core（Canvas2D 与 Image stub）验证皮肤与 pointer
  参数；`tools/qa-render.cjs` 用 @napi-rs/canvas 绘 7 状态与两皮肤；
  `tools/qa-grid.cjs` 发 9 个 pointer 产生 3×3 实际 Canvas 网格。文档截图是 QA Canvas 图；
  `lab/actual-dsh-round7/` 是真实 DSH 窗口截图。
- 未做：`both` helper真实桌面目视；真实 DSH pointer 逐点目验（JSdom/Canvas 有）；
  官方 Cubism `.moc3`（延续只保留实时绑定）。规范的 `白底站姿.webp` 未提供，按规范数值
  与现有三张源图实现。

## 气泡大小与固定菜单（2026-12-19 续）

- `--naiwa-bubble-scale` 只给 `#robot_balloon`（`scale: var(...); transform-origin: right bottom`）。
  `#naiwa-menu-bubble` 是固定尺寸面板，不得再消费 bubble scale 或 transform-origin；否则
  菜单里的尺寸滑杆会缩放自己并在指针下跳动。预览页共用同一份 CSS，同样生效。
- Client 的被动 clamp（bubble / menu）依赖只写 `settings.bubbleOffset.x/y` 与
  `settings.menuOffset.x/y`，不能写整个 `settings`。`bubbleScale` 连续 input 时不应该进入
  `getBoundingClientRect → centerClampDelta → updateSettings(offset)` 回路；`overlayDrag` 的
  主动夹取与 `viewportTick` 的窗口 resize 仍照常。
- `dsh-plugin-bangumi-pet` 是同源代码，因此同样移除了 `#bgmp-menu-bubble` 的 bubble scale，
  并把两处 clamp 依赖改为 offset 数值。其文件现为本轮 bugfix 后版本（改动见 QA 第7节）。

## 暖夜灯 halo 与透明空白命中区（2026-12-19 续）

- halo 的唯一开关是 rig 内 `warmGlow`；`controller.load` 只在 `selectedShell.id === 4`
  设置它。不能再用 effective `darkTheme` 作条件——auto 的 shell1 在暗色 DSH 宿主下会
  误显示光晕。`snapshot` 同时给出 `theme` 与 `warmGlow`。
- `#robot` 本身必须 `pointer-events:none`（`naiwa-ui.css` 两处根规则都是，Bangumi 的
  pet-ui.css 同）。可交互主体只由内部的轮廓命中层提供：naidan `.naiwa-body-hit`
  （椭圆 33% 31% @50.4% 43.5%）和 Bangumi `.bgmp-body-hit`（45% 45% @50% 50%）都是
  absolute inset0、z7、pointer-events:auto。旧 `#naiwa_voice` 语音热区 button 已整体
  删除（2026-12-19 续），勿再加回；client JSX 和 preview.html 都必须有命中层。
- 视觉 canvas/sprite 不能加 clip-path；裁剪只作用于透明命中层。remote helper 的
  `elementFromPoint(...).closest('.naiwa-scope')` 会因此在空白矩形处返回 false
  （click-through），从而菜单按钮能正常 hover/click；`#robot` 的事件由命中层的
  bubbling 照旧处理（startDrag / tap）。

## 开心状态的大眼 preset（2026-12-19 续）

- `visualFor` 的 success/laugh/smile 以前 `eyeSmile:1`，会令虹膜/瞳孔只余 0.1 高（像缝）。
  现在这些 preset 用 `eyeSmile:0.14`、`eyeOpen:1`，scaleY 为 .874（大眼）；只改表演
  状态，不改 spec 的 `eyeScaleY=max(.05,open)×(1−smile×.9)` 公式或 geometry。
