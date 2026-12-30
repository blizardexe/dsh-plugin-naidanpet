# 奶蛋 The Pet

奶蛋The Pet，你的专属桌面宠物。可以在屏幕上自由拖拽或悬浮显示，用实时表情与眼神跟随你的操作，随时陪伴你的 DeepSeek Harness 使用体验。

## 最终效果

![奶蛋桌宠在 DeepSeek Harness 中的最终效果](docs/screenshots/naidan-final.png)

## 安装

需要 DeepSeek Harness `^0.3.0-rc.2` 或 `^0.4.0-rc.1`。

```sh
dsh plugin --profile desktop add github:blizardexe/dsh-plugin-naidanpet
```

也可以在 DeepSeek Harness 的插件面板中添加本仓库的本地目录。
安装后可在设置的「奶蛋桌宠」面板切换「仅 DSH 内部显示」和「DSH 内外均显示」。

## 路由与认证

奶蛋的 `/naiwa-pet/...` 资源、桌面同步、命令与事件路由全部要求 DSH 登录认证（`auth: 'required'`），不提供匿名 HTTP 路由。独立桌面助手使用每次插件加载随机生成的高熵凭据，由 DSH Connection 的认证提供方校验；该凭据仅能访问 `/naiwa-pet/...`，并仍受 DSH 的 Host/Origin 来源检查约束。

## 奶蛋功能

- **实时互动与眼神跟随**：奶蛋会根据你的会话状态展现不同表情，并用眼神跟随你的鼠标移动；点击奶蛋或摸摸头时，奶蛋会给出俏皮回应。
- **双主题皮肤切换**：奶蛋支持亮色与暖夜灯两套皮肤，可随你的界面主题自动或手动切换。
- **百灵鸟语音互动**：奶蛋内置清脆的百灵鸟叫声（至于为什么是鸟叫，因为我也不知道奶蛋怎么叫），可在控制栏随时开启、调节音量或设置互动间隔。待机 3 分钟后奶蛋会睡觉，暂停定时叫声。点击奶蛋、摸头或重新打开语音即可唤醒。
- **解锁后恢复**：电脑休眠或锁屏时暂停语音与台词轮播；解锁回到桌面后奶蛋自动醒来，语音、台词与 3 分钟休眠计时全部重新开始。仅在 DSH 内显示时，会等 DSH 窗口回到前台再开始计时。
- **自定义台词与滚蛋模式**：奶蛋支持自由编辑专属台词，也可以开启趣味滚蛋模式在屏幕间滚动玩耍。
- **自由拖拽与桌面悬浮**：奶蛋既可以在应用内陪伴，也可以悬浮显示在桌面上，拖动到你喜欢的任意位置。

## 看看别人是怎么说的

### Claude

![橙发少女抱着奶蛋，介绍摸脸、戳肚子和碰到小脚时的互动反应](docs/screenshots/Claude.jpg)

### GPT

![GPT 龙娘抱着奶蛋，介绍眼神跟随、百灵鸟叫声和任务完成时的报喜动作](docs/screenshots/GPT.png)

### Gemini

![哈基米猫娘抱着奶蛋，介绍双主题皮肤、表情变化和自定义台词](docs/screenshots/Gemini.jpeg)

## 截图

| 空闲 | 工作 |
| --- | --- |
| ![奶蛋空闲状态](docs/screenshots/naidan-idle.png) | ![奶蛋工作状态](docs/screenshots/naidan-working.png) |

| 暖夜灯皮肤 | 眼神跟随 3×3 |
| --- | --- |
| ![奶蛋暖夜灯皮肤](docs/screenshots/naidan-night.png) | ![奶蛋眼神跟随 3×3 网格](docs/screenshots/naidan-3x3-look.png) |

## 许可证

代码与文档按 [MIT](LICENSE) 许可发布。素材来源与第三方说明见
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
