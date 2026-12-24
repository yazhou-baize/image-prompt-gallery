"use strict";
/* 拾光提示词库
 * 访客：只读浏览（数据来自 data/prompts.json，媒体来自仓库 assets/）。
 * 管理员：用只授权本仓库 Contents 读写的 GitHub Fine-grained Token，
 *         通过 GitHub Git Data API 原子提交（数据 + 图片同一 commit）。
 * 令牌仅存 sessionStorage，只发往 api.github.com，永不写入仓库。
 */
(function () {
  var CONFIG = (typeof window !== "undefined" && window.SITE_CONFIG) || {
    owner: "", repo: "", branch: "main",
    dataPath: "data/prompts.json", uploadDir: "assets/uploads", adminLogin: ""
  };
  var TOKEN_KEY = "prompt-gallery-admin-token";

  /* ---------- 纯函数（可被 Node 测试引用） ---------- */
  function normalizeText(s) { return String(s == null ? "" : s).toLowerCase().trim(); }

  function itemSearchText(item) {
    var p = item.prompt || {}, g = item.generation || {};
    return normalizeText([
      item.title, item.category, (item.tags || []).join(" "), item.description,
      p.primary, p.en, p.negative, g.model,
      g.params && g.params.style, g.params && g.params.aspectRatio
    ].join(" "));
  }

  function filterItems(items, filters, isAdmin) {
    var keywords = normalizeText(filters.query).split(/\s+/).filter(Boolean);
    var out = items.filter(function (item) {
      if (!isAdmin && item.status !== "published") return false;
      if (filters.type !== "all" && item.type !== filters.type) return false;
      if (filters.category !== "all" && item.category !== filters.category) return false;
      var hay = itemSearchText(item);
      return keywords.every(function (k) { return hay.indexOf(k) !== -1; });
    });
    out.sort(function (a, b) {
      if (filters.sort === "title") return String(a.title).localeCompare(String(b.title), "zh-CN");
      var ta = Date.parse(a.createdAt || 0) || 0, tb = Date.parse(b.createdAt || 0) || 0;
      return filters.sort === "oldest" ? ta - tb : tb - ta;
    });
    return out;
  }

  function isSafeUrl(url) {
    if (!url) return false;
    if (/^(assets\/|data\/)/.test(url) && url.indexOf("..") === -1) return true;
    try {
      var u = new URL(url);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch (e) { return false; }
  }

  function slugify(text) {
    var s = normalizeText(text).replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-").replace(/^-+|-+$/g, "");
    return s.slice(0, 40) || "prompt";
  }

  function makeId(title) {
    return slugify(title) + "-" + Date.now().toString(36) +
      Math.random().toString(36).slice(2, 6);
  }

  /* 把一次增/改/删应用到数据对象副本上，返回 {data, removedMediaSrc} */
  function applyChange(data, change) {
    var next = JSON.parse(JSON.stringify(data));
    next.items = next.items || [];
    next.categories = next.categories || [];
    var removedMediaSrc = "";
    if (change.kind === "delete") {
      var target = next.items.filter(function (i) { return i.id === change.id; })[0];
      if (target && target.media) removedMediaSrc = target.media.src || "";
      next.items = next.items.filter(function (i) { return i.id !== change.id; });
    } else {
      var idx = -1;
      next.items.forEach(function (i, n) { if (i.id === change.item.id) idx = n; });
      if (idx >= 0) {
        var old = next.items[idx];
        if (old.media && change.item.media && old.media.src !== change.item.media.src) {
          removedMediaSrc = old.media.src || "";
        }
        next.items[idx] = change.item;
      } else {
        next.items.unshift(change.item);
      }
      if (change.item.category && !(change.item.extra && change.item.extra.pendingAnalysis) &&
          next.categories.indexOf(change.item.category) === -1) {
        next.categories.push(change.item.category);
      }
    }
    return { data: next, removedMediaSrc: removedMediaSrc };
  }

  function isUploadedPath(src) {
    return !!src && src.indexOf(CONFIG.uploadDir + "/") === 0 && src.indexOf("..") === -1;
  }

  var api = { filterItems: filterItems, isSafeUrl: isSafeUrl, slugify: slugify,
              applyChange: applyChange, isUploadedPath: isUploadedPath, itemSearchText: itemSearchText };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  if (typeof document === "undefined") return;

  /* ---------- 浏览器端 ---------- */
  var state = {
    data: null, items: [], categories: [],
    filters: { query: "", type: "all", category: "all", sort: "newest" },
    admin: { token: sessionStorage.getItem(TOKEN_KEY) || "", login: "" },
    editingId: ""
  };
  var $ = function (id) { return document.getElementById(id); };

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isAdmin() { return !!state.admin.token && !!state.admin.login; }

  var toastTimer = null;
  function toast(msg) {
    var el = $("toast");
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3600);
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      var ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta);
      ta.select(); document.execCommand("copy"); ta.remove();
    }
    toast((label || "提示词") + "已复制");
  }

  /* ---------- 数据加载与渲染 ---------- */
  async function loadData() {
    var res = await fetch(CONFIG.dataPath, { cache: "no-cache" });
    if (!res.ok) throw new Error("数据文件读取失败（HTTP " + res.status + "）");
    state.data = await res.json();
    state.items = state.data.items || [];
    state.categories = state.data.categories || [];
    if (state.data.site) {
      $("site-title").textContent = state.data.site.title || "拾光提示词库";
      $("site-subtitle").textContent = state.data.site.subtitle || "";
      document.title = (state.data.site.title || "拾光提示词库") + " · 图片与视频提示词";
    }
    renderAll();
    var m = location.hash.match(/^#item\/(.+)$/);
    if (m) openDetail(decodeURIComponent(m[1]));
    if (location.hash === "#admin" && !isAdmin()) {
      $("admin-error").hidden = true;
      $("admin-dialog").showModal();
    }
  }

  function visibleItems() { return filterItems(state.items, state.filters, isAdmin()); }

  function renderAll() { renderStats(); renderFilters(); renderGallery(); renderAdminChrome(); }

  function renderStats() {
    var pub = state.items.filter(function (i) { return isAdmin() || i.status === "published"; });
    $("stat-total").textContent = pub.length;
    $("stat-images").textContent = pub.filter(function (i) { return i.type === "image"; }).length;
    $("stat-videos").textContent = pub.filter(function (i) { return i.type === "video"; }).length;
    $("stat-categories").textContent = state.categories.length;
  }

  function chip(label, count, pressed, onClick) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "chip";
    b.setAttribute("aria-pressed", pressed ? "true" : "false");
    b.innerHTML = escapeHtml(label) + (count != null ? '<span class="count">' + count + "</span>" : "");
    b.addEventListener("click", onClick);
    return b;
  }

  function renderFilters() {
    var pub = state.items.filter(function (i) { return isAdmin() || i.status === "published"; });
    var types = [["all", "全部", pub.length],
                 ["image", "图片", pub.filter(function (i) { return i.type === "image"; }).length],
                 ["video", "视频", pub.filter(function (i) { return i.type === "video"; }).length]];
    var tf = $("type-filters"); tf.innerHTML = "";
    types.forEach(function (t) {
      tf.appendChild(chip(t[1], t[2], state.filters.type === t[0], function () {
        state.filters.type = t[0]; renderFilters(); renderGallery();
      }));
    });
    var cf = $("category-filters"); cf.innerHTML = "";
    cf.appendChild(chip("全部分类", pub.length, state.filters.category === "all", function () {
      state.filters.category = "all"; renderFilters(); renderGallery();
    }));
    state.categories.forEach(function (cat) {
      var n = pub.filter(function (i) { return i.category === cat; }).length;
      cf.appendChild(chip(cat, n, state.filters.category === cat, function () {
        state.filters.category = cat; renderFilters(); renderGallery();
      }));
    });
    var dl = $("category-options"); dl.innerHTML = "";
    state.categories.forEach(function (cat) {
      var o = document.createElement("option"); o.value = cat; dl.appendChild(o);
    });
  }

  function mediaHtml(item, detail) {
    var media = item.media || {};
    var src = isSafeUrl(media.src) ? media.src : "";
    var poster = isSafeUrl(media.poster) ? media.poster : "";
    if (item.type === "video") {
      if (detail && src) {
        return '<video controls playsinline preload="metadata"' +
          (poster ? ' poster="' + escapeHtml(poster) + '"' : "") +
          ' src="' + escapeHtml(src) + '"></video>';
      }
      if (poster) return '<img loading="lazy" src="' + escapeHtml(poster) + '" alt="' + escapeHtml(media.alt || item.title) + '">';
      if (src) return '<video muted playsinline preload="metadata" src="' + escapeHtml(src) + '"></video>';
      return "";
    }
    if (!src) return "";
    var dims = (media.width > 0 && media.height > 0)
      ? ' width="' + media.width + '" height="' + media.height + '"' : "";
    return '<img loading="lazy"' + dims + ' src="' + escapeHtml(src) +
      '" alt="' + escapeHtml(media.alt || item.title) + '">';
  }

  function renderGallery() {
    var items = visibleItems();
    var gallery = $("gallery");
    gallery.innerHTML = "";
    $("empty-state").hidden = items.length > 0;
    $("result-summary").textContent = items.length
      ? "共 " + items.length + " 条" + (state.filters.category !== "all" ? " · 分类「" + state.filters.category + "」" : "") +
        (state.filters.query ? " · 关键词「" + state.filters.query + "」" : "")
      : "";
    items.forEach(function (item) {
      var card = document.createElement("article");
      card.className = "card";
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", "查看：" + item.title);
      var tags = (item.tags || []).slice(0, 4).map(function (t) {
        return '<span class="tag">' + escapeHtml(t) + "</span>";
      }).join("");
      card.innerHTML =
        '<div class="card-media">' + mediaHtml(item, false) +
          (item.type === "video" ? '<span class="badge badge-type">视频</span>' : "") +
          (item.status === "draft" ? '<span class="badge badge-draft">草稿</span>' : "") +
          '<span class="card-hint">点击查看提示词</span>' +
        "</div>" +
        '<div class="card-body"><h2>' + escapeHtml(item.title) + "</h2>" +
          '<div class="tags">' + tags + "</div></div>";
      card.addEventListener("click", function () { openDetail(item.id); });
      card.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openDetail(item.id); }
      });
      gallery.appendChild(card);
    });
  }

  /* ---------- 详情 ---------- */
  function promptBlock(title, text, label) {
    if (!text) return "";
    return '<div class="prompt-block"><h3>' + escapeHtml(title) + "</h3><p>" +
      escapeHtml(text) + '</p><button class="btn" type="button" data-copy="' +
      escapeHtml(label) + '">复制</button></div>';
  }

  function openDetail(id) {
    var item = state.items.filter(function (i) { return i.id === id; })[0];
    if (!item || (!isAdmin() && item.status !== "published")) return;
    var p = item.prompt || {}, g = item.generation || {}, params = g.params || {};
    var meta = [item.category, item.type === "video" ? "视频提示词" : "图片提示词",
      g.model, params.aspectRatio, params.style,
      item.createdAt ? String(item.createdAt).slice(0, 10) : ""].filter(Boolean).join(" · ");
    var source = item.source || {};
    var sourceHtml = source.name
      ? '<p class="meta-line">来源：' + (isSafeUrl(source.url)
          ? '<a href="' + escapeHtml(source.url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(source.name) + "</a>"
          : escapeHtml(source.name)) + (source.license ? " · " + escapeHtml(source.license) : "") + "</p>"
      : "";
    $("detail-content").innerHTML =
      '<div class="detail-layout"><div class="detail-media">' + mediaHtml(item, true) + "</div>" +
      '<div class="detail-body"><h2 id="detail-title">' + escapeHtml(item.title) + "</h2>" +
      '<p class="meta-line">' + escapeHtml(meta) + (item.status === "draft" ? " · 草稿" : "") + "</p>" +
      ((item.tags || []).length
        ? '<div class="tags">' + item.tags.map(function (t) {
            return '<span class="tag">' + escapeHtml(t) + "</span>"; }).join("") + "</div>" : "") +
      (item.description ? "<p>" + escapeHtml(item.description) + "</p>" : "") +
      promptBlock("主提示词", p.primary, "primary") +
      promptBlock("英文提示词", p.en, "en") +
      promptBlock("负面提示词", p.negative, "negative") +
      sourceHtml +
      '<div class="detail-actions">' +
        '<button class="btn" type="button" data-act="share">复制分享链接</button>' +
        (isAdmin()
          ? '<button class="btn btn-primary" type="button" data-act="edit">编辑</button>' +
            '<button class="btn btn-danger" type="button" data-act="delete">删除</button>'
          : "") +
      "</div></div></div>";
    var dlg = $("detail-dialog");
    dlg.querySelectorAll("[data-copy]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.dataset.copy;
        copyText(p[key] || "", key === "en" ? "英文提示词" : key === "negative" ? "负面提示词" : "主提示词");
      });
    });
    dlg.querySelector('[data-act="share"]').addEventListener("click", function () {
      copyText(location.origin + location.pathname + "#item/" + encodeURIComponent(item.id), "分享链接");
    });
    if (isAdmin()) {
      dlg.querySelector('[data-act="edit"]').addEventListener("click", function () {
        dlg.close(); openEditor(item);
      });
      var deleteBtn = dlg.querySelector('[data-act="delete"]');
      deleteBtn.addEventListener("click", async function () {
        if (deleteBtn.dataset.armed !== "1") {
          deleteBtn.dataset.armed = "1";
          deleteBtn.textContent = "再次点击确认删除（可通过 Git 历史恢复）";
          setTimeout(function () {
            deleteBtn.dataset.armed = "";
            deleteBtn.textContent = "删除";
          }, 4000);
          return;
        }
        try {
          await commitChange({ kind: "delete", id: item.id }, null,
            "Delete prompt: " + item.title);
          dlg.close();
          toast("已删除，公开页面将在部署完成后更新（通常 1 分钟内）");
          await refreshAfterWrite();
        } catch (e) { toast("删除失败：" + e.message); }
      });
    }
    if (!dlg.open) dlg.showModal();
    history.replaceState(null, "", "#item/" + encodeURIComponent(item.id));
  }

  /* ---------- 管理员登录 ---------- */
  function adminEntryVisible() { return isAdmin() || location.hash === "#admin"; }

  function renderAdminChrome() {
    var admin = isAdmin();
    $("admin-button").hidden = !adminEntryVisible();
    $("add-button").hidden = !admin;
    $("admin-status").hidden = !admin;
    $("admin-status").textContent = admin ? "管理中：" + state.admin.login : "";
    $("admin-button").textContent = admin ? "退出管理" : "管理员";
  }

  async function githubApi(path, options) {
    options = options || {};
    var res = await fetch("https://api.github.com" + path, {
      method: options.method || "GET",
      headers: {
        "Authorization": "Bearer " + state.admin.token,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json"
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    var data = null;
    try { data = await res.json(); } catch (e) { /* 无响应体 */ }
    if (!res.ok) {
      var msg = (data && data.message) || ("HTTP " + res.status);
      if (res.status === 401) msg = "令牌无效或已过期";
      if (res.status === 403) msg = "令牌权限不足（需要本仓库 Contents 读写）";
      if (res.status === 409) msg = "仓库刚刚被其他操作更新，请重试";
      throw new Error(msg);
    }
    return data;
  }

  async function verifyAdminToken(token) {
    state.admin.token = token;
    var me = await githubApi("/user");
    if (CONFIG.adminLogin && me.login !== CONFIG.adminLogin) {
      throw new Error("该令牌属于 " + me.login + "，不是站长账号 " + CONFIG.adminLogin);
    }
    var repo = await githubApi("/repos/" + CONFIG.owner + "/" + CONFIG.repo);
    if (!repo.permissions || !repo.permissions.push) {
      throw new Error("该令牌对本仓库没有写权限");
    }
    state.admin.login = me.login;
    sessionStorage.setItem(TOKEN_KEY, token);
  }

  function logoutAdmin() {
    state.admin = { token: "", login: "" };
    sessionStorage.removeItem(TOKEN_KEY);
    renderAll();
    toast("已退出管理模式");
  }

  /* ---------- 通过 Git Data API 原子提交 ---------- */
  function utf8ToBase64(text) {
    var bytes = new TextEncoder().encode(text), bin = "";
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin);
  }
  function base64ToUtf8(b64) {
    var bin = atob(String(b64).replace(/\s/g, ""));
    var bytes = Uint8Array.from(bin, function (c) { return c.charCodeAt(0); });
    return new TextDecoder().decode(bytes);
  }

  /* change: {kind:"upsert",item} | {kind:"delete",id}
   * upload: {path, base64} | null（新图片文件，与数据同一 commit） */
  async function commitChange(change, upload, message) {
    var base = "/repos/" + CONFIG.owner + "/" + CONFIG.repo;
    // 以仓库最新数据为准，避免覆盖其他端的修改
    var file = await githubApi(base + "/contents/" + CONFIG.dataPath +
      "?ref=" + encodeURIComponent(CONFIG.branch));
    var latest = JSON.parse(base64ToUtf8(file.content));
    var result = applyChange(latest, change);

    var ref = await githubApi(base + "/git/ref/heads/" + CONFIG.branch);
    var headSha = ref.object.sha;
    var headCommit = await githubApi(base + "/git/commits/" + headSha);

    var tree = [];
    var dataBlob = await githubApi(base + "/git/blobs", { method: "POST", body: {
      content: utf8ToBase64(JSON.stringify(result.data, null, 2) + "\n"), encoding: "base64"
    }});
    tree.push({ path: CONFIG.dataPath, mode: "100644", type: "blob", sha: dataBlob.sha });

    if (upload) {
      var imgBlob = await githubApi(base + "/git/blobs", { method: "POST", body: {
        content: upload.base64, encoding: "base64"
      }});
      tree.push({ path: upload.path, mode: "100644", type: "blob", sha: imgBlob.sha });
    }
    if (result.removedMediaSrc && isUploadedPath(result.removedMediaSrc) &&
        (!upload || upload.path !== result.removedMediaSrc)) {
      tree.push({ path: result.removedMediaSrc, mode: "100644", type: "blob", sha: null });
    }

    var newTree = await githubApi(base + "/git/trees", { method: "POST", body: {
      base_tree: headCommit.tree.sha, tree: tree
    }});
    var commit = await githubApi(base + "/git/commits", { method: "POST", body: {
      message: message, tree: newTree.sha, parents: [headSha]
    }});
    await githubApi(base + "/git/refs/heads/" + CONFIG.branch, { method: "PATCH", body: {
      sha: commit.sha, force: false
    }});
    state.data = result.data;
    state.items = result.data.items || [];
    state.categories = result.data.categories || [];
    return commit;
  }

  async function refreshAfterWrite() {
    // 本地状态已由 commitChange 更新；公开页面由 GitHub Pages 重新部署。
    renderAll();
  }

  /* ---------- 编辑器 ---------- */
  function setTypeUi() {
    var isVideo = $("field-type").value === "video";
    $("upload-label").hidden = isVideo;
    $("poster-label").hidden = !isVideo;
    $("media-url-label").textContent = isVideo ? "视频 URL（mp4 / webm 外链）*" : "或填写图片 URL";
  }

  function openEditor(item) {
    state.editingId = item ? item.id : "";
    var quick = !item;
    $("editor-quick").hidden = !quick;
    $("editor-full").hidden = quick;
    $("quick-file").value = "";
    $("quick-previews").innerHTML = "";
    ["field-title", "field-category", "field-prompt"].forEach(function (id) {
      $(id).required = !quick;
    });
    $("editor-submit").textContent = quick ? "上传并提交解析" : "保存并发布到仓库";
    $("editor-title").textContent = item ? "编辑提示词" : "上传图片";
    $("editor-error").hidden = true;
    $("editor-progress").hidden = true;
    var p = (item && item.prompt) || {}, g = (item && item.generation) || {},
        params = g.params || {}, media = (item && item.media) || {}, source = (item && item.source) || {};
    $("field-id").value = item ? item.id : "";
    $("field-title").value = item ? item.title : "";
    $("field-type").value = item ? item.type : "image";
    $("field-category").value = item ? item.category : "";
    $("field-tags").value = item ? (item.tags || []).join(", ") : "";
    $("field-status").value = item ? item.status : "published";
    $("field-model").value = g.model || "";
    $("field-file").value = "";
    $("field-media-url").value = media.src && !isUploadedPath(media.src) &&
      String(media.src).indexOf("assets/seed/") !== 0 ? media.src : "";
    $("field-poster-url").value = media.poster || "";
    $("field-prompt").value = p.primary || "";
    $("field-prompt-en").value = p.en || "";
    $("field-negative").value = p.negative || "";
    $("field-aspect").value = params.aspectRatio || "";
    $("field-style").value = params.style || "";
    $("field-source-name").value = source.name || "";
    $("field-source-url").value = source.url || "";
    $("field-description").value = item ? (item.description || "") : "";
    var preview = $("field-preview");
    var previewSrc = item && item.type === "image" ? media.src : media.poster;
    if (previewSrc && isSafeUrl(previewSrc)) { preview.src = previewSrc; preview.hidden = false; }
    else { preview.hidden = true; preview.removeAttribute("src"); }
    setTypeUi();
    $("editor-dialog").showModal();
  }

  /* 图片压缩：最长边 1920，输出 WebP（不支持时 JPEG），返回 {base64, ext, mime, width, height} */
  function processImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) {
        reject(new Error("只支持 JPG / PNG / WebP / GIF / AVIF 图片")); return;
      }
      if (file.size > 15 * 1024 * 1024) { reject(new Error("图片超过 15MB，请先压缩")); return; }
      if (file.type === "image/gif") { // 动图不压缩，原样上传（限 8MB）
        if (file.size > 8 * 1024 * 1024) { reject(new Error("GIF 超过 8MB，请压缩后再上传")); return; }
        var r = new FileReader();
        r.onload = function () {
          resolve({ base64: String(r.result).split(",")[1], ext: "gif", mime: "image/gif", width: null, height: null });
        };
        r.onerror = function () { reject(new Error("读取图片失败")); };
        r.readAsDataURL(file);
        return;
      }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
        var w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
        var canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (blob) {
          if (!blob) { reject(new Error("图片压缩失败")); return; }
          var ext = blob.type === "image/webp" ? "webp" : "jpg";
          var reader = new FileReader();
          reader.onload = function () {
            resolve({ base64: String(reader.result).split(",")[1], ext: ext,
                      mime: blob.type, width: w, height: h });
          };
          reader.onerror = function () { reject(new Error("读取压缩图片失败")); };
          reader.readAsDataURL(blob);
        }, "image/webp", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("无法读取这张图片")); };
      img.src = url;
    });
  }

  /* 快速上传：只传图片，生成待解析草稿，Muse 解析后补全并发布 */
  async function submitQuickUpload(errorEl, progressEl, submitBtn) {
    var files = Array.prototype.slice.call($("quick-file").files || []);
    if (!files.length) {
      errorEl.textContent = "请先选择至少一张图片。"; errorEl.hidden = false; return;
    }
    submitBtn.disabled = true;
    try {
      for (var n = 0; n < files.length; n++) {
        var file = files[n];
        progressEl.textContent = "正在上传第 " + (n + 1) + " / " + files.length + " 张…";
        progressEl.hidden = false;
        var processed = await processImageFile(file);
        var now = new Date();
        var stamp = (now.getMonth() + 1) + "月" + now.getDate() + "日 " +
          String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
        var title = "待解析图片 · " + stamp + (files.length > 1 ? "（" + (n + 1) + "）" : "");
        var item = {
          id: makeId("pending-" + file.name.replace(/\.[^.]+$/, "")),
          type: "image", status: "draft", title: title,
          category: "未分类", tags: ["待解析"], description: "",
          prompt: { primary: "（待 Muse 解析图片后生成）", en: "", negative: "" },
          generation: { model: "", params: {}, extra: {} },
          media: { kind: "image", alt: title, poster: "", durationSec: null,
                   mime: processed.mime, width: processed.width, height: processed.height },
          source: { name: "拾光提示词库原创", url: "", license: "" },
          createdAt: now.toISOString(), updatedAt: now.toISOString(),
          extra: { pendingAnalysis: true, originalFilename: file.name }
        };
        var path = CONFIG.uploadDir + "/" + item.id + "." + processed.ext;
        item.media.src = path;
        await commitChange({ kind: "upsert", item: item },
          { path: path, base64: processed.base64 },
          "Upload image pending analysis: " + file.name);
      }
      $("editor-dialog").close();
      toast("已上传 " + files.length + " 张，Muse 解析完成后会自动发布");
      await refreshAfterWrite();
    } catch (e) {
      errorEl.textContent = "上传失败：" + e.message;
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      progressEl.hidden = true;
    }
  }

  async function submitEditor(ev) {
    ev.preventDefault();
    var errorEl = $("editor-error"), progressEl = $("editor-progress"),
        submitBtn = $("editor-submit");
    errorEl.hidden = true;
    var existing = state.items.filter(function (i) { return i.id === state.editingId; })[0];
    if (!existing) { await submitQuickUpload(errorEl, progressEl, submitBtn); return; }
    var type = $("field-type").value;
    var title = $("field-title").value.trim();
    var now = new Date().toISOString();
    var item = {
      id: existing ? existing.id : makeId(title),
      type: type,
      status: $("field-status").value,
      title: title,
      category: $("field-category").value.trim(),
      tags: $("field-tags").value.split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean),
      description: $("field-description").value.trim(),
      prompt: {
        primary: $("field-prompt").value.trim(),
        en: $("field-prompt-en").value.trim(),
        negative: $("field-negative").value.trim()
      },
      generation: {
        model: $("field-model").value.trim(),
        params: Object.assign({}, existing && existing.generation && existing.generation.params, {
          aspectRatio: $("field-aspect").value.trim(),
          style: $("field-style").value.trim()
        }),
        extra: (existing && existing.generation && existing.generation.extra) || {}
      },
      media: Object.assign({}, existing && existing.media, {
        kind: type, alt: title,
        poster: type === "video" ? $("field-poster-url").value.trim() : "",
        durationSec: (existing && existing.media && existing.media.durationSec) || null
      }),
      source: {
        name: $("field-source-name").value.trim(),
        url: $("field-source-url").value.trim(),
        license: (existing && existing.source && existing.source.license) || ""
      },
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      extra: (existing && existing.extra) || {}
    };
    if (!item.title || !item.category || !item.prompt.primary) {
      errorEl.textContent = "标题、分类和主提示词不能为空。"; errorEl.hidden = false; return;
    }
    if (item.source.url && !isSafeUrl(item.source.url)) {
      errorEl.textContent = "来源链接必须是 http(s) 地址。"; errorEl.hidden = false; return;
    }

    submitBtn.disabled = true;
    try {
      var upload = null;
      var file = $("field-file").files[0];
      var mediaUrl = $("field-media-url").value.trim();
      if (type === "image" && file) {
        progressEl.textContent = "正在压缩图片…"; progressEl.hidden = false;
        var processed = await processImageFile(file);
        var path = CONFIG.uploadDir + "/" + item.id + "." + processed.ext;
        upload = { path: path, base64: processed.base64 };
        item.media.src = path;
        item.media.mime = processed.mime;
        item.media.width = processed.width;
        item.media.height = processed.height;
      } else if (mediaUrl) {
        if (!isSafeUrl(mediaUrl) || !/^https?:\/\//.test(mediaUrl)) {
          throw new Error(type === "video" ? "视频 URL 必须是 http(s) 外链" : "图片 URL 必须是 http(s) 地址");
        }
        item.media.src = mediaUrl;
        item.media.mime = type === "video" ? "video/mp4" : "";
      } else if (!existing || !existing.media || !existing.media.src) {
        throw new Error(type === "video" ? "请填写视频 URL" : "请上传图片或填写图片 URL");
      } else if (existing.type !== type) {
        throw new Error("切换类型时请重新提供媒体（上传图片或填写 URL）");
      }
      if (type === "video" && item.media.poster && !isSafeUrl(item.media.poster)) {
        throw new Error("封面图 URL 必须是 http(s) 地址");
      }
      progressEl.textContent = "正在提交到仓库…"; progressEl.hidden = false;
      await commitChange({ kind: "upsert", item: item }, upload,
        (existing ? "Update prompt: " : "Add prompt: ") + item.title);
      $("editor-dialog").close();
      toast("已保存，公开页面将在部署完成后更新（通常 1 分钟内）");
      await refreshAfterWrite();
    } catch (e) {
      errorEl.textContent = "保存失败：" + e.message;
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      progressEl.hidden = true;
    }
  }

  /* ---------- 事件绑定与初始化 ---------- */
  function init() {
    $("search-input").addEventListener("input", function (ev) {
      state.filters.query = ev.target.value;
      renderGallery();
    });
    $("sort-select").addEventListener("change", function (ev) {
      state.filters.sort = ev.target.value;
      renderGallery();
    });
    $("clear-filters").addEventListener("click", function () {
      state.filters = { query: "", type: "all", category: "all", sort: state.filters.sort };
      $("search-input").value = "";
      renderFilters(); renderGallery();
    });
    $("reload-button").addEventListener("click", function () { location.reload(); });

    document.querySelectorAll("[data-close]").forEach(function (btn) {
      btn.addEventListener("click", function () { $(btn.dataset.close).close(); });
    });
    $("detail-dialog").addEventListener("close", function () {
      history.replaceState(null, "", location.pathname + location.search);
    });

    $("admin-button").addEventListener("click", function () {
      if (isAdmin()) { logoutAdmin(); return; }
      $("admin-error").hidden = true;
      $("admin-dialog").showModal();
    });
    $("admin-form").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var btn = $("admin-submit"), err = $("admin-error");
      btn.disabled = true; err.hidden = true;
      try {
        await verifyAdminToken($("admin-token").value.trim());
        $("admin-token").value = "";
        $("admin-dialog").close();
        renderAll();
        toast("已进入管理模式，可以新增、编辑、删除内容");
      } catch (e) {
        state.admin = { token: "", login: "" };
        err.textContent = "验证失败：" + e.message;
        err.hidden = false;
      } finally { btn.disabled = false; }
    });

    $("add-button").addEventListener("click", function () { openEditor(null); });
    $("field-type").addEventListener("change", setTypeUi);
    $("field-file").addEventListener("change", function (ev) {
      var file = ev.target.files[0], preview = $("field-preview");
      if (file) { preview.src = URL.createObjectURL(file); preview.hidden = false; }
    });
    $("editor-form").addEventListener("submit", submitEditor);
    $("quick-file").addEventListener("change", function (ev) {
      var box = $("quick-previews"); box.innerHTML = "";
      Array.prototype.forEach.call(ev.target.files || [], function (file) {
        var img = document.createElement("img");
        img.src = URL.createObjectURL(file); img.alt = file.name;
        box.appendChild(img);
      });
    });
    var dz = $("quick-dropzone");
    ["dragover", "dragenter"].forEach(function (name) {
      dz.addEventListener(name, function (ev) { ev.preventDefault(); dz.classList.add("drag-over"); });
    });
    ["dragleave", "drop"].forEach(function (name) {
      dz.addEventListener(name, function (ev) { ev.preventDefault(); dz.classList.remove("drag-over"); });
    });
    dz.addEventListener("drop", function (ev) {
      var files = ev.dataTransfer && ev.dataTransfer.files;
      if (files && files.length) {
        $("quick-file").files = files;
        $("quick-file").dispatchEvent(new Event("change"));
      }
    });
    window.addEventListener("hashchange", function () {
      renderAdminChrome();
      if (location.hash === "#admin" && !isAdmin() && !$("admin-dialog").open) {
        $("admin-error").hidden = true;
        $("admin-dialog").showModal();
      }
    });

    // 刷新页面后，若 sessionStorage 里还有令牌，静默恢复管理模式
    var restore = state.admin.token
      ? verifyAdminToken(state.admin.token).catch(function () {
          state.admin = { token: "", login: "" };
          sessionStorage.removeItem(TOKEN_KEY);
        })
      : Promise.resolve();

    restore.then(loadData).catch(function (e) {
      $("error-state").hidden = false;
      $("error-message").textContent = e.message + "。请稍后刷新重试。";
      $("gallery").innerHTML = "";
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else { init(); }
})();
