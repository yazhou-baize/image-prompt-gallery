# 拾光提示词库 · 图片与视频提示词网站

公开浏览、站长一人维护的提示词画廊。访客无需注册登录即可浏览图片/视频与对应提示词，
支持分类筛选、类型筛选、关键词搜索（多词 AND）、排序、一键复制提示词与分享链接；
只有管理员能上传、编辑、删除内容。

- **公开访问**：https://yazhou-baize.github.io/image-prompt-gallery/
- **仓库**：https://github.com/yazhou-baize/image-prompt-gallery
- **管理员入口**：打开公开页面 → 右上角「管理员」→ 输入 GitHub Fine-grained Token（见下）

## 架构与存储

纯静态站点（无构建、无第三方 CDN 依赖），由 GitHub Pages 托管（Settings → Pages →
Deploy from a branch → `main` / root），每次提交到 `main` 后自动重新部署。

| 内容 | 存储位置 |
| --- | --- |
| 提示词数据（标题/分类/标签/提示词/模型/参数…） | `data/prompts.json` |
| 管理员上传的图片 | `assets/uploads/`（浏览器端自动压缩至最长边 1920px，WebP/JPEG） |
| 站内示例图 | `assets/seed/` |
| 视频 | 外链 mp4/webm（`media.src`）+ 封面图，避免仓库体积膨胀 |

数据结构见 [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md)：`type` 已区分 `image` / `video`，
`prompt`、`generation.params`、`extra` 均为开放对象，新增字段无需迁移旧数据。

## 管理员权限（为什么访客改不了）

- 页面代码和仓库里**没有任何令牌或密钥**，访客拿到全部源码也无法写入。
- 管理员在页面里输入一个 GitHub Fine-grained Token，页面先验证：
  令牌属于站长账号 `yazhou-baize`，且对本仓库有写权限；验证通过才显示管理按钮。
- 增删改通过 GitHub Git Data API 原子提交（数据 JSON 与图片在同一个 commit），
  GitHub 服务端校验令牌权限——没有令牌的请求会被直接拒绝，不是靠前端隐藏按钮。
- 令牌只保存在当前标签页的 `sessionStorage`，关闭标签页即清除；只发送给
  `api.github.com`。页面带严格 CSP，脚本只能来自本站。

### 创建管理员令牌（一次性，约 1 分钟）

1. 打开 https://github.com/settings/personal-access-tokens/new
2. Token name 任意，如 `prompt-gallery-admin`；Expiration 建议 90 天以内。
3. Repository access 选 **Only select repositories** → 只勾选 `image-prompt-gallery`。
4. Repository permissions 中把 **Contents** 设为 **Read and write**，其余保持 No access。
5. Generate token 后复制，在网站右上角「管理员」里粘贴即可。
   令牌过期后重复以上步骤换新即可；怀疑泄露时在同一页面 Revoke 立即失效。

> 也可以不进网页，直接让 Muse 代为增删改内容（通过已连接的 GitHub 账号提交），
> 或在本地改 `data/prompts.json` 后推送——三条路径写的是同一份数据。

## 本地运行

```bash
cd image-prompt-gallery
python3 -m http.server 8000
# 打开 http://localhost:8000 （访客视图；管理员写入仍提交到 GitHub 仓库）
node tests/app.test.js   # 运行测试
```

## 目录

```
index.html                  页面结构
assets/styles.css           样式（桌面/移动自适应，深色模式跟随系统）
assets/app.js               浏览/筛选/搜索/详情/管理员增删改
assets/config.js            仓库配置（无密钥）
data/prompts.json           全部提示词数据
assets/uploads/             管理员上传的图片
assets/seed/                示例图
docs/DATA_MODEL.md          数据模型与扩展路径
tests/app.test.js           纯函数与数据完整性测试
```

## 后续扩展

- 视频：已支持外链播放；量大后迁对象存储（R2/S3）只换 `media.src`。
- 更多字段：往 `prompt` / `generation.params` / `extra` 加键，前端按需展示。
- 访客投稿/评论/账号体系：需引入后端（如 Cloudflare Workers + D1），
  现有 JSON 字段与关系表列一一对应，迁移成本低。
