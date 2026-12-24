# 数据模型（为视频与更多字段预留）

全部内容存放在 `data/prompts.json`，图片文件存放在 `assets/uploads/`（站内示例图在 `assets/seed/`）。
公开页面直接读取该 JSON 渲染；管理员的每一次增删改都是一次 Git 提交，天然带版本历史，可回滚。

```jsonc
{
  "schemaVersion": 1,
  "site": { "title": "拾光提示词库", "subtitle": "…", "owner": "Yazhou Wu" },
  "categories": ["风景", "人像"],
  "items": [
    {
      "id": "mountain-sunrise",          // 唯一 ID，分享链接 #item/<id>
      "type": "image",                    // "image" | "video"（已支持视频外链）
      "status": "published",              // "published" 访客可见 | "draft" 仅管理视图
      "title": "雪山日出 · 电影感风景",
      "category": "风景",
      "tags": ["雪山", "日出"],
      "description": "适用场景与技巧说明",
      "prompt": {
        "primary": "主提示词（必填）",
        "en": "English prompt",
        "negative": "负面提示词"
        // 未来可加：camera / lighting / composition 等结构化子字段
      },
      "generation": {
        "model": "生成模型名",
        "params": { "aspectRatio": "3:2", "style": "电影感写实" },
        // params 是开放对象：seed、steps、cfg、durationSec、fps、cameraMove…
        "extra": {}                       // 任意未来字段，无需迁移
      },
      "media": {
        "kind": "image",                  // 与 type 对应
        "src": "assets/uploads/xxx.webp", // 仓库内路径，或 https 外链
        "poster": "",                     // 视频封面图
        "alt": "无障碍描述",
        "width": 1920, "height": 1280,
        "mime": "image/webp",
        "durationSec": null               // 视频时长（秒）
      },
      "source": { "name": "原创", "url": "", "license": "" },
      "createdAt": "2026-12-24T09:22:00+08:00",
      "updatedAt": "2026-12-24T09:22:00+08:00",
      "extra": {}                         // 条目级扩展位
    }
  ]
}
```

## 扩展路径

- **视频**：`type: "video"` + `media.src` 填 mp4/webm 外链 + `media.poster` 封面，访客端已可播放；
  后续把视频迁到对象存储（如 Cloudflare R2 / S3）只需换 `src`，结构不变。
- **更多提示词字段**：往 `prompt`、`generation.params` 或 `extra` 里加键即可，旧数据无需迁移；
  前端按需展示新字段。
- **规模变大后**：当条目上千或需要访客投稿/评论时，可把 `data/prompts.json` 迁到
  数据库 + API（如 Cloudflare D1 / Supabase），字段命名已与关系表列对应，迁移成本低。
- **注意**：仓库是公开的，`status: "draft"` 只是不在访客页面展示，数据本身仍可在仓库中看到，
  不要在草稿里放私密内容。
