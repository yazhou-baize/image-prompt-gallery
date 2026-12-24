"use strict";
/* 运行：node tests/app.test.js */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

global.window = { SITE_CONFIG: {
  owner: "yazhou-baize", repo: "image-prompt-gallery", branch: "main",
  dataPath: "data/prompts.json", uploadDir: "assets/uploads", adminLogin: "yazhou-baize"
}};
const app = require("../assets/app.js");

const data = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/prompts.json"), "utf8"));
assert.strictEqual(data.schemaVersion, 1);
assert.ok(data.items.length >= 1, "应有内容条目");
for (const item of data.items) {
  assert.ok(item.id && item.title && item.category, "必填字段");
  assert.ok(["image", "video"].includes(item.type), "type 合法");
  assert.ok(item.prompt && item.prompt.primary, "主提示词必填");
  assert.ok(item.media && item.media.src, "媒体必填");
  assert.ok(app.isSafeUrl(item.media.src), "媒体地址安全: " + item.media.src);
  if (item.media.src.startsWith("assets/seed/")) assert.ok(fs.existsSync(path.join(__dirname, "..", item.media.src)), "种子图存在: " + item.media.src);
}

// 访客看不到草稿，管理员能看到
const withDraft = data.items.concat([{ ...data.items[0], id: "draft-1", status: "draft" }]);
assert.ok(!app.filterItems(withDraft, { query: "", type: "all", category: "all", sort: "newest" }, false)
  .some(i => i.id === "draft-1"), "访客不可见草稿");
assert.ok(app.filterItems(withDraft, { query: "", type: "all", category: "all", sort: "newest" }, true)
  .some(i => i.id === "draft-1"), "管理员可见草稿");

// 分类 + 关键词（多词 AND）+ 类型筛选
const landscape = app.filterItems(data.items, { query: "", type: "all", category: "风景", sort: "newest" }, false);
assert.ok(landscape.length >= 1 && landscape.every(i => i.category === "风景"));
const kw = app.filterItems(data.items, { query: "雪山 湖泊", type: "image", category: "all", sort: "newest" }, false);
assert.strictEqual(kw.length, 1);
assert.strictEqual(app.filterItems(data.items, { query: "不存在的词xyz", type: "all", category: "all", sort: "newest" }, false).length, 0);
assert.strictEqual(app.filterItems(data.items, { query: "", type: "video", category: "all", sort: "newest" }, false).length, 0);

// URL 安全
assert.ok(!app.isSafeUrl("javascript:alert(1)"));
assert.ok(!app.isSafeUrl("data:text/html;base64,PHNjcmlwdD4="));
assert.ok(app.isSafeUrl("https://example.com/a.mp4"));
assert.ok(app.isSafeUrl("assets/uploads/x.webp"));
assert.ok(!app.isSafeUrl("assets/../secret"));

// applyChange：新增（含新分类）、编辑换图、删除
let r = app.applyChange(data, { kind: "upsert", item: {
  id: "new-1", type: "video", status: "published", title: "新视频", category: "新分类",
  tags: [], prompt: { primary: "p" }, media: { kind: "video", src: "https://example.com/v.mp4", poster: "" }
}});
assert.ok(r.data.items.some(i => i.id === "new-1"));
assert.ok(r.data.categories.includes("新分类"));
assert.strictEqual(data.items.some(i => i.id === "new-1"), false, "不修改原数据");

const first = data.items[0];
r = app.applyChange(data, { kind: "upsert", item: { ...first, media: { ...first.media, src: "assets/uploads/new.webp" } } });
assert.strictEqual(r.removedMediaSrc, first.media.src, "换图应报告旧图路径");

r = app.applyChange(data, { kind: "delete", id: first.id });
assert.ok(!r.data.items.some(i => i.id === first.id));
assert.strictEqual(r.removedMediaSrc, first.media.src);

// 只有 uploads/ 下的文件才会被删除，示例图与外链不会被误删
assert.ok(app.isUploadedPath("assets/uploads/x.webp"));
assert.ok(!app.isUploadedPath("assets/seed/mountain-sunrise.svg"));
assert.ok(!app.isUploadedPath("https://example.com/x.webp"));
assert.ok(!app.isUploadedPath("assets/uploads/../prompts.json"));

console.log("全部测试通过 ✔");

// 待解析草稿不新增「未分类」分类
const pending = app.applyChange(data, { kind: "upsert", item: {
  id: "pending-1", title: "待解析图片", category: "未分类", type: "image",
  status: "draft", prompt: { primary: "x" }, media: { src: "assets/uploads/p.webp" },
  extra: { pendingAnalysis: true }
}});
assert.ok(!pending.data.categories.includes("未分类"), "待解析不新增分类");
console.log("待解析草稿测试通过 ✔");
