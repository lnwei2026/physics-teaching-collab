# 物理集备室

面向高中物理教研组的轻量级协同备课与教学资料管理平台。适合几位到几十位老师在校内服务器、教研组电脑或云主机上部署使用。

## 功能

- **协同备课**：共同编辑教案正文与教学目标，自动保存、Markdown 预览、LaTeX 公式、集备评论、最近 40 个历史版本及版本恢复。
- **教学资料库**：上传和下载课件、教案、学案、试题、实验资料；按年级、章节、类型整理，支持关键词检索。
- **集备任务**：主备人与负责人、截止日期、优先级、任务说明和“待开始 / 进行中 / 已完成”看板。
- **物理学科工具**：LaTeX 公式排版、可调参数的直流串联电路演示、实验数据描点与最小二乘线性拟合。
- **多人协作**：账号注册与邀请码、WebSocket 实时更新、密码加盐哈希、登录限流、30MB 上传限制。
- **数据持久化**：教案、任务和资料索引保存在服务器端 JSON 数据库，上传文件保存在数据目录，重启不丢失。

## 快速开始

要求：Node.js 20 或更高版本。

```bash
npm install
npm start
```

打开 <http://localhost:3000>。

初始管理员：

- 用户名：`admin`
- 密码：`Physics@2026`

**正式使用前请修改初始密码和邀请码。** 当前版本的密码在首次初始化管理员时写入数据文件，因此应在第一次启动前设置环境变量；已有数据需要重新初始化或后续增加管理员改密功能。

Windows PowerShell 示例：

```powershell
$env:ADMIN_PASSWORD="请替换为强密码"
$env:INVITE_CODE="请替换为教研组邀请码"
$env:SESSION_SECRET="请替换为一段足够长的随机字符串"
npm start
```

Linux / macOS 示例：

```bash
export ADMIN_PASSWORD="请替换为强密码"
export INVITE_CODE="请替换为教研组邀请码"
export SESSION_SECRET="请替换为一段足够长的随机字符串"
npm start
```

其他老师点击“加入教研组，注册账号”，填写姓名、用户名、密码和邀请码即可加入。

## 局域网多人使用

1. 在教研组一台持续开机的电脑上启动服务。
2. 查看该电脑的局域网 IP，例如 `192.168.1.20`。
3. 同一校园网内的老师访问 `http://192.168.1.20:3000`。
4. 如果无法访问，请在系统防火墙中允许 Node.js 或 TCP 3000 端口，并确认网络设备没有启用客户端隔离。

## Docker 部署

```bash
cp .env.example .env
# 编辑 .env，修改密码、邀请码和 SESSION_SECRET
docker compose up -d --build
```

访问 `http://服务器IP:3000`。数据保存在 Docker 命名卷 `physics_data` 中。

正式对互联网开放时，建议放在支持 HTTPS 的反向代理之后，并正确转发 WebSocket。不要把默认密码、默认邀请码或示例会话密钥用于公开服务。

## 数据与备份

默认数据目录为 `data/`：

```text
data/
├── db.json       # 用户、教案、评论、版本、任务与资料索引
└── uploads/      # 实际上传的资料
```

可通过 `DATA_DIR` 环境变量指定其他位置。备份时暂停服务，完整复制整个数据目录。该目录已加入 `.gitignore`，不会上传至 GitHub。

## 测试

```bash
npm test
```

测试覆盖登录、注册、教案创建与修改、评论、版本恢复、任务状态、资料上传和未登录访问控制，使用独立临时数据目录，不影响真实数据。

在已启动本地服务的情况下，还可以运行真实浏览器冒烟测试（默认使用本机 Chrome，可用 `CHROME_PATH` 指定浏览器路径）：

```bash
npm run test:ui
```

## 技术结构

- Node.js 22 + Express 5
- 原生 HTML / CSS / JavaScript，无前端构建步骤
- WebSocket 实时协作
- Marked + DOMPurify + KaTeX
- Multer 文件上传
- JSON 单文件原子写入，适合单实例、小团队部署

```text
server.js            # HTTP API、鉴权与 WebSocket
lib/store.js         # 数据模型、密码哈希与持久化
public/index.html    # 应用入口
public/app.js        # 页面与协作交互
public/physics.js    # 物理学科工具
public/styles.css    # 响应式界面
tests/api.test.js    # API 集成测试
tests/ui-smoke.js    # 浏览器端冒烟测试
```

## 当前边界与后续方向

本项目第一版定位为“小团队、单实例”的可用 MVP。多人同时编辑采用自动保存与版本保留，不是逐字符协同算法；发生保存交叉时，应以历史版本核对。当前不支持在线预览 Office 文件、细粒度教案权限和可视化冲突合并。

后续可迭代：PostgreSQL / SQLite、对象存储、WebRTC 或 OT 协同编辑、教案分享审批、集备签到与纪要模板、Word/PPT 在线预览、细粒度权限、消息通知和移动端体验。

## License

MIT
