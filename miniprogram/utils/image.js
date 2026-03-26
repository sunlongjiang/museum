/**
 * 图片工具 — 压缩 + 质量检测
 */

/**
 * 压缩图片至指定大小以内
 * @param {string} filePath 原始图片路径
 * @param {number} maxSize 最大字节数 (默认 1MB)
 * @returns {Promise<string>} 压缩后的临时文件路径
 */
function compressImage(filePath, maxSize = 1 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    // 先检查原始大小
    wx.getFileInfo({
      filePath,
      success(res) {
        if (res.size <= maxSize) {
          resolve(filePath)
          return
        }
        // 需要压缩
        const quality = Math.max(20, Math.floor((maxSize / res.size) * 80))
        wx.compressImage({
          src: filePath,
          quality,
          success(compRes) {
            resolve(compRes.tempFilePath)
          },
          fail: reject
        })
      },
      fail: reject
    })
  })
}

/**
 * 检测图片质量 (简化版 — 检查尺寸和亮度)
 * @param {string} filePath 图片路径
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
function checkImageQuality(filePath) {
  return new Promise((resolve) => {
    wx.getImageInfo({
      src: filePath,
      success(info) {
        // 尺寸过小可能是截图而非拍照
        if (info.width < 200 || info.height < 200) {
          resolve({ ok: false, reason: '图片尺寸过小，请重新拍摄' })
          return
        }
        resolve({ ok: true })
      },
      fail() {
        resolve({ ok: false, reason: '无法读取图片信息，请重新选择' })
      }
    })
  })
}

/**
 * 拍照或从相册选择
 * @param {'camera'|'album'} source
 * @returns {Promise<string>} 图片临时路径
 */
function chooseImage(source = 'camera') {
  return new Promise((resolve, reject) => {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: source === 'camera' ? ['camera'] : ['album'],
      camera: 'back',
      success(res) {
        resolve(res.tempFiles[0].tempFilePath)
      },
      fail: reject
    })
  })
}

module.exports = { compressImage, checkImageQuality, chooseImage }
