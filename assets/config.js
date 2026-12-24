// 站点与仓库配置。管理员写操作通过 GitHub API 提交到该仓库；
// 这里不存放任何令牌或密钥，访客拿到本文件也无法执行管理操作。
window.SITE_CONFIG = {
  owner: "yazhou-baize",
  repo: "image-prompt-gallery",
  branch: "main",
  dataPath: "data/prompts.json",
  uploadDir: "assets/uploads",
  adminLogin: "yazhou-baize"
};
