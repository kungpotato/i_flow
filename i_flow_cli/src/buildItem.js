// รวม config เริ่มต้น + CLI options + ค่าต่อแถว (สำหรับ bulk) ให้เป็น "item" ที่ส่งให้ extension

function buildItem(cfg, cliOpts, row) {
  const type = row.type || cliOpts.type || cfg.type;
  return {
    prompt: row.prompt,
    type,
    imageRatio: row.imageRatio || cliOpts.imageRatio || cfg.imageRatio,
    imageCount: Number(row.imageCount || cliOpts.imageCount || cfg.imageCount),
    imageModel: row.imageModel || cliOpts.imageModel || cfg.imageModel,
    videoRatio: row.videoRatio || cliOpts.videoRatio || cfg.videoRatio,
    videoCount: Number(row.videoCount || cliOpts.videoCount || cfg.videoCount),
    videoModel: row.videoModel || cliOpts.videoModel || cfg.videoModel,
    videoDuration: row.videoDuration || cliOpts.videoDuration || cfg.videoDuration,
    videoResolution: row.videoResolution || cliOpts.videoResolution || cfg.videoResolution,
    timeoutMs: Number(row.timeoutMs || cliOpts.timeout || cfg.timeoutMs),
    // แปลง "new"/"current" เป็น boolean ให้ extension ใช้ตรงๆ (default = new)
    useNewProject: (row.project || cliOpts.project || cfg.project || "new") !== "current",
    downloadDir: row.downloadDir || cliOpts.downloadDir || cfg.downloadDir,
    filenameTemplate: row.filenameTemplate || cliOpts.filename || cfg.filenameTemplate,
  };
}

function buildSettings(cfg, cliOpts) {
  return {
    confirmBeforeCreate: cliOpts.confirm || cfg.confirm,
  };
}

module.exports = { buildItem, buildSettings };
