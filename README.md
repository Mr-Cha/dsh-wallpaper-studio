# DSH Wallpaper Studio · 壁纸工作台

一个带左侧栏入口的 DeepSeek Harness（DSH）界面壁纸插件。可以在左侧栏打开「壁纸」，上传自己的图片，或通过内置免费服务 / 自定义 OpenAI 兼容接口用文字生成壁纸；选中后壁纸会铺在整个 DSH 工作台背后，并记住你的选择。

[![GitHub Release](https://img.shields.io/github/v/release/Mr-Cha/dsh-wallpaper-studio?color=5b6cf0)](https://github.com/Mr-Cha/dsh-wallpaper-studio/releases) [![类型](https://img.shields.io/badge/DSH-UI%20plugin-4c6ef5)](https://github.com/Mr-Cha/dsh-wallpaper-studio) [![许可证](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

## 功能

- **左侧栏入口**：名为「壁纸」的侧栏按钮，配专属风景图标，可像其他侧栏入口一样固定或取消固定。
- **AI 创作**
  - **内置免费**：零配置，输入画面描述即可生成；通过 Pollinations 公共生图服务完成，无需填写 API Key。
  - **自定义接口**：支持 OpenAI 兼容的 `images/generations` 接口，可配置 API 地址、模型和 API Key。
  - 支持灵感快捷词、16:9 横屏 / 1:1 方形 / 9:16 竖屏；生成后自动设为当前壁纸。
- **上传自己的壁纸**：点击选择或拖放 PNG / JPG / WebP 图片，单张最大 20 MiB。图片只在本机处理。
- **显示效果**：`填充裁切`（cover）或 `完整展示`（contain），以及 20%–100% 的壁纸亮度。默认 **100%** 不叠加暗色；工作台的壁纸预览和面板外露出的壁纸直接呈现原图色彩，面板后的壁纸也保持清晰。承载正文的侧栏、对话、文档三块原生面板各用一层**纯色半透明背板**托住文字：侧栏略深以便工作区与会话名称清楚，中心对话区保留更多壁纸层次，右侧文档区介于两者之间；面板间用高对比分隔线和浅色内边界标出层次。亮度调低时，同一层全局暗色遮罩负责压暗画面，浅色背板随同增厚以保持较暗壁纸上的可读性；深色主题会自动换成深色半透明背板。原生 **不透明** 的聊天卡片、消息气泡与实际输入框另外处理：输入框使用干净的实色底、清晰描边和蓝色焦点环，不再透出壁纸干扰输入；整个外壳、面板和输入框均不使用背景模糊滤镜。拖动亮度时实时预览，点击「应用显示设置」后整个 DSH 立即生效并保存。旧版本保存的暗色遮罩会按「亮度 = 100 − 遮罩值」自动换算，不会丢失已保存的压暗程度。
- **状态与恢复**：预览卡片显示当前来源、播放方式和更新时间；点击「恢复默认」并确认后，会移除本机壁纸并还原 DSH 默认背景。
- **自适应界面**：壁纸面板的半透明底、文字可读性随 DSH 明暗主题调整；卸载插件时恢复 DSH 原有主题样式。
- **本机持久化**：刷新、重启后仍保持当前壁纸和显示设置。

## 安装与使用

### 系统要求

- DeepSeek Harness（已在 `0.3.0-rc.4` 桌面版上测试；其他版本尚未逐一验证）
- Node.js 20 或更高版本（使用 DSH 自带运行环境即可）
- 无需构建，也没有需要额外安装的运行时 npm 依赖
- 上传与显示壁纸完全在本机运行；AI 生成需要联网

### 从 GitHub Release 安装（推荐）

1. 打开 [Releases](https://github.com/Mr-Cha/dsh-wallpaper-studio/releases)，下载最新版本的 `.tgz` 安装包。
2. 解压该文件（7-Zip、`tar` 或系统自带解压工具均可）。解压后应得到一个 `package` 文件夹，里面直接包含 `package.json`、`index.js`、`client.js` 等文件。
3. 在 DSH 的「插件」管理器中选择 **安装本地 bundle / 添加插件**，选中解压出的 `package` 文件夹。
4. 安装成功后刷新页面或重启 DSH，左侧栏就会出现「壁纸」入口。

命令行或由智能体安装时，也可以使用 `plugin_manager` 的 `install_bundle`，目标填写解压目录的绝对路径。

### 从源码安装

```powershell
git clone https://github.com/Mr-Cha/dsh-wallpaper-studio.git
```

然后在 DSH 插件管理器中选择 **安装本地 bundle**，选中克隆下来的源码目录即可。无需 `npm install` 或打包步骤。

如果只想直接解压和阅读安装步骤，Release 还附带了纯文本的 `install-guide.txt`（中文安装说明）。


### 使用流程

1. 点击左侧栏的 **壁纸**。
2. 选择一种方式：
3. <img width="1280" height="820" alt="image" src="https://github.com/user-attachments/assets/c050e248-6bfa-4810-8053-fd1b9d80df50" />
4. <img width="1280" height="820" alt="image" src="https://github.com/user-attachments/assets/b9545085-2bd2-4f45-ace6-31932c887304" />

   - 在「AI 创作壁纸」填写提示词，选好比例，点击 **生成壁纸**；
   - 或切到「自定义接口」，填写配置并保存后再生成；
   - 或把图片拖到「上传自己的壁纸」区域，或点击区域选择文件。
5. 在「显示效果」里调整铺放方式和壁纸亮度（最高 100% 即原图），点击 **应用显示设置**。
6. 想还原时，点击预览卡片右上角的 **恢复默认** 并确认。

## AI 生成说明

### 内置免费

内置模式调用 Pollinations 公共生图服务（`image.pollinations.ai`，当前使用其支持的 `sana` 模型），**无需 API Key**。匿名免费额度为**每条公网出口 IP 每 45 秒 1 张**；生成通常需要几秒到数十秒，图片尺寸会按上游额度等比缩放，可能带有服务方水印。若在冷却期内再次生成，页面会提示预计还需等待的秒数，此时可以稍后重试或切换到自定义接口。它是第三方公共服务，可用性、额度、生成速度和结果中的水印由服务方决定，不适合发送敏感提示词，也不保证服务永久可用。

### 自定义 OpenAI 兼容接口

- API 地址可填写服务根路径（如 `https://api.openai.com/v1`）或完整的 `.../images/generations` 地址。只允许 `http://` / `https://`，不能包含用户名、密码、查询参数或片段。
- 默认模型为 `gpt-image-1`；可按你的服务修改，模型名为 1–128 个字符，只允许字母、数字及 `. _ : / -`。
- 插件向配置的地址发送 `POST` 请求，带 `Authorization: Bearer <API Key>`，请求体为：

```json
{
  "model": "gpt-image-1",
  "prompt": "你的画面描述",
  "n": 1,
  "size": "1536x1024",
  "response_format": "b64_json"
}
```

- 支持三种响应：JSON 中 `data[0].b64_json`、JSON 中 `data[0].url`（由 Host 拉取图片），或直接返回的 `image/*` 响应。部分服务不支持 `response_format` 或固定尺寸，需要选择兼容的实现或网关。
- API Key 是可选项，但自定义模式必须有 Key 才能生成。勾选「保存到 DSH 凭据库」（默认勾选）后，Key 通过 DSH 凭据服务保存（记录名 `dsh-wallpaper/custom`），**不会写入状态文件、公开状态或前端**；Host 日志会对密钥做脱敏。页面只显示「已安全保存」，不提供回读原文。点击「清除已保存的 Key」会删除凭据库中的记录。
- 留空 API Key 时会复用凭据库中已保存的 Key。

### 通用限制

- 提示词：1–1000 个字符。
- 生成请求超时：120 秒；生成图片：最大 20 MiB，仅接受真实内容为 PNG / JPEG / WebP 的图片（校验文件头，不只信任扩展名或 MIME）。
- 图片与显示设置的校验和错误信息均为中文；网络错误或上游报错会尽量显示状态码与经脱敏的摘要。

## 数据与隐私

数据根目录为 `$DSH_HOME/dsh-wallpaper`；未设置 `DSH_HOME` 时使用 `~/.dsh/dsh-wallpaper`（Windows 通常为 `C:\Users\<你>\.dsh\dsh-wallpaper`）。

```text
dsh-wallpaper/
├── state.json          # 当前壁纸元数据、fit / dim、AI 模式与接口/模型（绝不含 API Key）
└── assets/
    └── wl-*.jpg        # 当前唯一一张壁纸图片
```

- 上传的图片只在浏览器与**本机 DSH Host**之间通过受 DSH 认证保护的路由传输，不会发送到任何第三方。
- 内置 AI 模式会把提示词和画幅发给 Pollinations；自定义模式会把提示词、画幅、模型发给**你配置的接口**。请只向可信服务发送合适的内容。
- 仅保留当前这一张壁纸；更换壁纸或恢复默认时，旧资源会从磁盘移除。
- 插件挂载在 DSH 现有 Web 服务上（路径前缀 `/dsh-wallpaper`），不会另开端口。接口同样需要 DSH 自身的认证，直接匿名访问会得到 401。
- 离开插件页面时，进度提示和上传区域会清空，但壁纸依然生效。

## 接口一览（供维护者参考）

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/dsh-wallpaper/state` | 返回公开状态（不含密钥） |
| GET | `/dsh-wallpaper/image/<id>` | 返回当前壁纸原始字节，可长期缓存 |
| POST | `/dsh-wallpaper/upload` | `{ dataUrl, filename }` 保存上传图片 |
| POST | `/dsh-wallpaper/generate` | `{ provider, prompt, aspect, baseUrl?, model?, apiKey?, saveKey?, ... }` 生成并设为壁纸 |
| POST | `/dsh-wallpaper/display` | `{ fit: "cover" \| "contain", dim: 0..80 }`（界面亮度 = 100 − dim） |
| POST | `/dsh-wallpaper/reset` | 移除当前壁纸（保留显示偏好） |
| POST | `/dsh-wallpaper/ai-config` | 保存自定义接口地址、模型与可选 Key |
| POST | `/dsh-wallpaper/ai-config/clear-key` | 删除本插件保存在凭据库中的 Key |

生成/上传请求串行执行；资产文件名和读取路径经过白名单校验，状态写入使用临时文件加替换，并限制请求体大小（上传 HTTP 体 ≤30 MiB，图片本体 ≤20 MiB）。

## 开发与测试

目录结构：

```text
dsh-wallpaper/
├── index.js                  # Host 入口：注册前缀路由、初始化服务、释放资源
├── client.js                 # 浏览器端：侧栏入口、工作台、背景层、主题适配
├── lib/
│   ├── core.js               # 提示词、图片签名、Data URL、地址与显示参数校验
│   ├── service.js            # 持久化、凭据库、AI 生成、显示设置、单资产生命周期
│   └── http.js               # DSH webServer 处理器与安全响应头
├── tests/                    # Node 原生测试，无额外依赖
├── docs/安装说明.txt          # Release 附带的纯文本安装说明
├── .github/workflows/test.yml # GitHub Actions：Node 22 / 24 自动测试
├── cordis.patch.yml          # DSH bundle 声明
├── icon.svg                  # 侧栏图标
├── LICENSE                   # MIT 许可证
└── package.json
```

运行测试（Node.js ≥20）：

```powershell
cd dsh-wallpaper
node --test tests/*.test.mjs
```

在自带 Electron Node 的环境中，直接运行四个测试文件可避开 `node --test` 子进程限制：

```powershell
node tests/core.test.mjs
node tests/service.test.mjs
node tests/route.test.mjs
node tests/client.test.mjs
```

测试覆盖：提示词/Data URL/图片签名校验；持久化与替换时清理旧资产；内置与自定义生成请求格式；`b64_json` / URL / 图片响应；超时、上游错误与密钥脱敏；凭据保存/复用/清除；HTTP 方法、大小限制与公开状态不泄露敏感信息；客户端亮度换算、20%–100% 滑杆、输入时的实时压暗预览、100% 原图预览；原生外壳不叠白色、三块内容面板保有独立纯色半透明背板、面板分隔线不使用模糊且亮度降低时背板增厚；文字、次要说明、图标、悬停/选中态、消息气泡与输入区的对比度 token；实际输入卡片的实色底、清晰描边与焦点环；所有面板、输入区和客户端样式禁用背景模糊或提亮滤镜。

修改 `client.js` 或 Host 文件后，当前桌面版会自动载入更新后的客户端；刷新页面后再次点击左侧栏「壁纸」即可验证。若依赖或安装清单变更，请重新安装 bundle。

每次推送到 `main` 或提交 Pull Request 时，GitHub Actions 会自动在 Node.js 22 和 24 上运行完整测试。

## 已知边界

- 壁纸显示在 DSH 主界面背后，不属于 DSH 官方主题槽位。为让正文和控件在任意壁纸上都清楚，原生侧栏、对话和文档面板各有一层纯色半透明背板；它不会让壁纸本身变模糊，但面板覆盖处仍会带有浅色或深色的窗纱效果，壁纸层次以面板之间、输入框周围及未覆盖区域最完整。开启右侧栏或分割视图时可见背板与边界更多；如果希望壁纸更突出，可收起不用的面板，或选择颜色更简洁的壁纸。如果 DSH 大版本更新导致壳层结构变化，面板背板的选择器可能需要微调。
- 内置生图依赖第三方公共服务的当前可用性，生成结果的尺寸由上游实际返回为准；想要稳定规格和模型请使用自定义接口。
- 自定义接口仅实现「文生图」的 OpenAI 兼容调用，不涉及图生图、局部重绘或第三方专有 SDK。
- 本插件不提供壁纸历史画廊，也不在多设备之间同步；这是为了把本机磁盘占用限制为一张图片。

## 许可证

[MIT](LICENSE) © Mr-Cha
