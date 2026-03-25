/**
 * 分享海报生成 — 文物海报风格
 *
 * 风格: 竖版, 藏品大图占 2/3, 底部暗色信息栏, 古铜金色文字
 * 使用 Canvas 2D API 绘制
 */

/**
 * 生成文物海报卡片
 * @param {Object} canvas Canvas 实例
 * @param {Object} artifact 藏品数据
 * @param {number} width Canvas 宽度
 * @param {number} height Canvas 高度
 * @returns {Promise<void>}
 */
export function drawPoster(ctx, artifact, width, height) {
  const COLORS = {
    bg: '#1A1A1A',
    gold: '#8B6914',
    goldLight: '#C4A44A',
    white: '#FFFFFF',
    whiteAlpha: 'rgba(255,255,255,0.7)',
    overlay: 'rgba(0,0,0,0.6)'
  }

  // --- 背景 ---
  ctx.fillStyle = COLORS.bg
  ctx.fillRect(0, 0, width, height)

  // --- 藏品图片区域 (上 2/3) ---
  const imageHeight = height * 0.65
  // 占位: 渐变背景模拟图片区域
  const gradient = ctx.createLinearGradient(0, 0, 0, imageHeight)
  gradient.addColorStop(0, '#2A2A2A')
  gradient.addColorStop(1, '#1A1A1A')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, imageHeight)

  // 图片区域中心放置提示文字
  ctx.fillStyle = 'rgba(255,255,255,0.3)'
  ctx.font = `${width * 0.04}px "PingFang SC"`
  ctx.textAlign = 'center'
  ctx.fillText('藏品图片', width / 2, imageHeight / 2)

  // --- 底部渐变遮罩 ---
  const overlayGradient = ctx.createLinearGradient(0, imageHeight - 100, 0, imageHeight)
  overlayGradient.addColorStop(0, 'rgba(26,26,26,0)')
  overlayGradient.addColorStop(1, 'rgba(26,26,26,1)')
  ctx.fillStyle = overlayGradient
  ctx.fillRect(0, imageHeight - 100, width, 100)

  // --- 信息区域 (下 1/3) ---
  const infoY = imageHeight + 20
  const padding = width * 0.06

  // 藏品名称 (大号金色)
  ctx.fillStyle = COLORS.goldLight
  ctx.font = `bold ${width * 0.07}px "PingFang SC"`
  ctx.textAlign = 'left'
  ctx.fillText(artifact.name || '未知藏品', padding, infoY + 10)

  // 朝代标签
  const dynastyY = infoY + width * 0.08 + 10
  ctx.fillStyle = COLORS.gold
  ctx.font = `${width * 0.035}px "PingFang SC"`
  ctx.fillText(artifact.dynasty || '', padding, dynastyY)

  // 品类
  if (artifact.category) {
    const dynastyWidth = ctx.measureText(artifact.dynasty || '').width
    ctx.fillStyle = COLORS.whiteAlpha
    ctx.fillText(` · ${artifact.category}`, padding + dynastyWidth, dynastyY)
  }

  // 分隔线
  const lineY = dynastyY + 24
  ctx.strokeStyle = 'rgba(139,105,20,0.3)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(padding, lineY)
  ctx.lineTo(width - padding, lineY)
  ctx.stroke()

  // 一句话介绍 (截取前 60 字)
  const descY = lineY + 28
  ctx.fillStyle = COLORS.whiteAlpha
  ctx.font = `${width * 0.032}px "PingFang SC"`
  const desc = (artifact.description || '').slice(0, 60) + (artifact.description?.length > 60 ? '...' : '')
  _wrapText(ctx, desc, padding, descY, width - padding * 2, width * 0.045)

  // --- 底部品牌区 ---
  const brandY = height - 50
  ctx.fillStyle = COLORS.gold
  ctx.font = `bold ${width * 0.035}px "PingFang SC"`
  ctx.textAlign = 'left'
  ctx.fillText('识宝', padding, brandY)

  ctx.fillStyle = COLORS.whiteAlpha
  ctx.font = `${width * 0.025}px "PingFang SC"`
  ctx.fillText('扫码识别博物馆藏品', padding + ctx.measureText('识宝  ').width, brandY)

  // 小程序码占位 (右下角)
  ctx.fillStyle = 'rgba(255,255,255,0.1)'
  const qrSize = width * 0.15
  const qrX = width - padding - qrSize
  const qrY = height - 30 - qrSize
  ctx.fillRect(qrX, qrY, qrSize, qrSize)
  ctx.fillStyle = COLORS.whiteAlpha
  ctx.font = `${width * 0.02}px "PingFang SC"`
  ctx.textAlign = 'center'
  ctx.fillText('小程序码', qrX + qrSize / 2, qrY + qrSize / 2 + 5)

  ctx.textAlign = 'left' // reset
}

/**
 * 文字自动换行
 */
function _wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  let line = ''
  let currentY = y

  for (let i = 0; i < text.length; i++) {
    const testLine = line + text[i]
    const metrics = ctx.measureText(testLine)
    if (metrics.width > maxWidth && line.length > 0) {
      ctx.fillText(line, x, currentY)
      line = text[i]
      currentY += lineHeight
    } else {
      line = testLine
    }
  }
  ctx.fillText(line, x, currentY)
}

/**
 * 保存 Canvas 为图片并提示保存到相册
 * @param {Object} canvas Canvas 节点
 */
export function saveToAlbum(canvas) {
  return new Promise((resolve, reject) => {
    wx.canvasToTempFilePath({
      canvas,
      success(res) {
        wx.saveImageToPhotosAlbum({
          filePath: res.tempFilePath,
          success() {
            wx.showToast({ title: '已保存到相册', icon: 'success' })
            resolve(res.tempFilePath)
          },
          fail(err) {
            if (err.errMsg.includes('auth deny')) {
              wx.showModal({
                title: '需要授权',
                content: '请允许保存图片到相册',
                confirmText: '去设置',
                success(modalRes) {
                  if (modalRes.confirm) wx.openSetting()
                }
              })
            }
            reject(err)
          }
        })
      },
      fail: reject
    })
  })
}
