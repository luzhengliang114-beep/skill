---
name: motionvault-studio
description: >-
  本地动效素材库与代码沙盒 Web 应用（MotionVault Studio）：支持视频/动效参考片段收藏管理、标签分类筛选、逐帧预览以及内置 HTML/CSS/JS 动效代码沙盒，配合 editorial-paper-editing 剪辑 Skill 一键复用电影纪录片与纸质编辑部动效。
---

# MotionVault Studio（动效参考库 & 代码沙盒网站）

本 Skill 包含本地动效管理与预览网站 **MotionVault Studio** 的完整前后端源码与动效配置清单（不含大体积本地音视频原片）。

## 目录结构

- `server.mjs`：Node.js 本地服务（默认监听 `http://127.0.0.1:3456/`），提供素材检索、收藏管理与静态资源服务。
- `public/index.html`、`public/app.js`、`public/styles.css`：动效库前端界面与内置动效代码沙盒。
- `data/favorites.json`：星标动效配方、分类标签与代码沙盒数据清单。
- `sync_to_external.mjs`：可选的外部存储盘素材同步脚本。
- `uploads/`：本地音视频原片存放目录（大文件不随仓库分发，按需自行放入）。

## 快速启动

1. 环境要求：Node.js 18+（无第三方 npm 依赖，开箱即跑）。
2. 在本目录执行：
   ```bash
   node server.mjs
   ```
3. 浏览器打开 `http://127.0.0.1:3456/` 即可浏览动效配方、使用动效代码沙盒并管理收藏片段。

## 与剪辑 Skill 协同

配合 `editorial-paper-editing` Skill 使用时，保持本服务在 `127.0.0.1:3456` 运行，AI 在第 2 步拆解文案时可直接检索星标动效配方与代码沙盒模板进行复用。

## 授权与获取

如需获取完整代码与后续更新，请通过药智中枢商城页面联系管理员 QQ 开通授权。
