// pages/identify/identify.js
const { compressImage, checkImageQuality, chooseImage } = require('../../utils/image')
const { CLOUD_FN } = require('../../utils/constants')

const app = getApp()

Page({
  data: {
    identifying: false,
    hasResult: false,
    noMatch: false,
    noMatchMessage: '',
    aiDescription: '',
    result: null,
    resultImageSrc: '',
    confidence: 0,
    confidencePercent: 0,
    uncertain: false,
    candidates: [],
    hasCandidates: false,
    hasHighlights: false,
    hasTags: false,
    tempImagePath: '',
    error: null,
    currentStep: -1, // 识别过程可视化步骤
    showOnboarding: false,
    recommendations: [] // 智能推荐
  },

  _stepTimer: null,

  onLoad() {
    // 首次使用引导
    const hasSeenGuide = wx.getStorageSync('identify_guide_seen')
    if (!hasSeenGuide) {
      this.setData({ showOnboarding: true })
    }
  },

  dismissOnboarding() {
    this.setData({ showOnboarding: false })
    wx.setStorageSync('identify_guide_seen', true)
  },

  // --- 拍照 / 选图 ---

  async takePhoto() {
    try {
      const filePath = await chooseImage('camera')
      this.uploadAndIdentify(filePath)
    } catch (err) {
      if (err.errMsg && err.errMsg.includes('cancel')) return
      console.error('拍照失败:', err)
    }
  },

  async chooseFromAlbum() {
    try {
      const filePath = await chooseImage('album')
      this.uploadAndIdentify(filePath)
    } catch (err) {
      if (err.errMsg && err.errMsg.includes('cancel')) return
      console.error('选图失败:', err)
    }
  },

  // --- 核心: 上传 + 识别 ---

  async uploadAndIdentify(filePath) {
    // 质量检测
    const quality = await checkImageQuality(filePath)
    if (!quality.ok) {
      wx.showToast({ title: quality.reason, icon: 'none' })
      return
    }

    this.setData({
      identifying: true,
      hasResult: false,
      noMatch: false,
      error: null,
      tempImagePath: filePath,
      currentStep: -1
    })

    // 启动分步过程可视化
    this._startStepAnimation()

    try {
      // 1. 压缩
      const compressed = await compressImage(filePath)

      // 2. 上传到云存储
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath: `identify/${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`,
        filePath: compressed
      })

      // 3. 调用识别云函数
      const res = await wx.cloud.callFunction({
        name: CLOUD_FN.IDENTIFY,
        data: { fileID: uploadRes.fileID }
      })

      const data = res.result
      if (!data.success) {
        this.setData({ identifying: false, error: data.message || '识别失败' })
        return
      }

      if (data.matched) {
        // 识别成功
        const result = this._normalizeArtifact(data.artifact || {})
        const confidence = Number(data.confidence) || 0
        const confidencePercent = Math.max(0, Math.min(100, Math.round(confidence * 100)))
        const candidates = Array.isArray(data.candidates) ? data.candidates : []
        const uncertain = !!data.uncertain

        this.setData({
          identifying: false,
          hasResult: true,
          result,
          resultImageSrc: result.image_url || this.data.tempImagePath,
          confidence,
          confidencePercent,
          uncertain,
          candidates,
          hasCandidates: uncertain && candidates.length > 0,
          hasHighlights: result.highlights.length > 0,
          hasTags: result.tags.length > 0,
          currentStep: -1
        })
        this._stopStepAnimation()

        // 识别成功震动反馈
        wx.vibrateShort({ type: 'medium' })

        // 加载智能推荐
        this._loadRecommendations(result)

        // 存入全局数据 + 添加护照印章
        app.globalData.currentArtifact = result
        this._addToPassport(result)
        this._addToTodayRecords(result)
      } else {
        // 未匹配
        this.setData({
          identifying: false,
          noMatch: true,
          noMatchMessage: data.message || '未能识别此藏品',
          aiDescription: data.aiDescription || '',
          currentStep: -1
        })
        this._stopStepAnimation()
      }
    } catch (err) {
      console.error('识别流程出错:', err)
      const message = this._getIdentifyErrorMessage(err)
      this.setData({
        identifying: false,
        error: message
      })
    }
  },

  retryIdentify() {
    if (this.data.tempImagePath) {
      this.uploadAndIdentify(this.data.tempImagePath)
    }
    this.setData({ error: null })
  },

  // --- 操作按钮 ---

  goToChat() {
    const r = this.data.result
    if (!r) return
    wx.navigateTo({
      url: `/pages/chat/chat?artifactId=${r.artifact_id}&artifactName=${encodeURIComponent(r.name)}&dynasty=${encodeURIComponent(r.dynasty || '')}&category=${encodeURIComponent(r.category || '')}`
    })
  },

  // shareArtifact 已移除，分享通过 button open-type="share" 触发 onShareAppMessage,

  retake() {
    this.setData({
      hasResult: false,
      noMatch: false,
      result: null,
      resultImageSrc: '',
      confidence: 0,
      confidencePercent: 0,
      uncertain: false,
      candidates: [],
      hasCandidates: false,
      hasHighlights: false,
      hasTags: false,
      tempImagePath: '',
      error: null,
      currentStep: -1,
      recommendations: []
    })
  },

  selectCandidate(e) {
    const idx = e.currentTarget.dataset.index
    const candidate = this.data.candidates[idx]
    if (candidate) {
      // 可以重新查询该藏品的完整信息
      wx.showToast({ title: `已选择: ${candidate.name}`, icon: 'none' })
    }
  },

  goToPassport() {
    wx.switchTab({ url: '/pages/passport/passport' })
  },

  // --- 内部方法 ---

  _addToPassport(artifact) {
    wx.cloud.callFunction({
      name: CLOUD_FN.PASSPORT,
      data: {
        action: 'addStamp',
        artifactId: artifact.artifact_id,
        artifactName: artifact.name,
        dynasty: artifact.dynasty,
        category: artifact.category,
        museumId: artifact.museum_id
      }
    }).then(res => {
      const result = res.result
      if (result && result.newAchievements && result.newAchievements.length > 0) {
        const a = result.newAchievements[0]
        wx.showToast({ title: `${a.icon} 解锁: ${a.name}`, icon: 'none', duration: 2000 })
      }
    }).catch(err => {
      console.warn('添加护照印章失败:', err)
    })
  },

  _addToTodayRecords(artifact) {
    app.globalData.todayRecords.push({
      artifact_id: artifact.artifact_id,
      name: artifact.name,
      dynasty: artifact.dynasty,
      category: artifact.category,
      timestamp: new Date()
    })
  },

  _normalizeArtifact(artifact) {
    return {
      artifact_id: artifact.artifact_id || '',
      name: artifact.name || '',
      dynasty: artifact.dynasty || '',
      category: artifact.category || '',
      museum_id: artifact.museum_id || '',
      description: artifact.description || '',
      fun_fact: artifact.fun_fact || '',
      image_url: artifact.image_url || '',
      highlights: Array.isArray(artifact.highlights) ? artifact.highlights : [],
      tags: Array.isArray(artifact.tags) ? artifact.tags : []
    }
  },

  // --- 识别过程可视化 ---

  _startStepAnimation() {
    const steps = [0, 1, 2, 3]
    const delays = [0, 1500, 3000, 5000] // 每步出现的延迟
    this._stepTimers = []

    steps.forEach((step, i) => {
      const timer = setTimeout(() => {
        if (this.data.identifying) {
          this.setData({ currentStep: step })
        }
      }, delays[i])
      this._stepTimers.push(timer)
    })
  },

  _stopStepAnimation() {
    if (this._stepTimers) {
      this._stepTimers.forEach(t => clearTimeout(t))
      this._stepTimers = null
    }
  },

  // --- 智能推荐 ---

  async _loadRecommendations(currentArtifact) {
    try {
      const db = wx.cloud.database()
      const { data: all } = await db.collection('artifacts')
        .where({ museum_id: currentArtifact.museum_id || '' })
        .limit(50)
        .get()

      // 过滤掉当前藏品，按相关性排序（同朝代 > 同品类 > 其他）
      const others = (all || []).filter(a => a.artifact_id !== currentArtifact.artifact_id)
      const scored = others.map(a => {
        let relevance = 0
        if (a.dynasty && currentArtifact.dynasty && a.dynasty.includes(currentArtifact.dynasty)) relevance += 2
        if (a.category && currentArtifact.category && a.category.includes(currentArtifact.category)) relevance += 1
        return { ...a, relevance }
      })
      scored.sort((a, b) => b.relevance - a.relevance)

      this.setData({ recommendations: scored.slice(0, 3) })
    } catch (err) {
      console.warn('加载推荐失败:', err)
    }
  },

  onRecommendTap(e) {
    const id = e.currentTarget.dataset.id
    const item = this.data.recommendations.find(r => r.artifact_id === id)
    if (item) {
      wx.showToast({ title: `查看: ${item.name}`, icon: 'none' })
    }
  },

  // --- 海报生成 ---

  generatePoster() {
    const r = this.data.result
    if (!r) return

    wx.showLoading({ title: '生成海报中...' })

    const query = wx.createSelectorQuery()
    query.select('#poster-canvas').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) {
        wx.hideLoading()
        wx.showToast({ title: '海报生成失败', icon: 'none' })
        return
      }

      const canvas = res[0].node
      const ctx = canvas.getContext('2d')
      const dpr = wx.getSystemInfoSync().pixelRatio
      canvas.width = 600 * dpr
      canvas.height = 800 * dpr
      ctx.scale(dpr, dpr)

      // 深色背景
      ctx.fillStyle = '#1A1A1A'
      ctx.fillRect(0, 0, 600, 800)

      // 金色装饰线
      ctx.fillStyle = '#8B6914'
      ctx.fillRect(40, 40, 520, 3)
      ctx.fillRect(40, 757, 520, 3)

      // 藏品名称
      ctx.fillStyle = '#FFFFFF'
      ctx.font = 'bold 36px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(r.name, 300, 420)

      // 朝代
      ctx.fillStyle = '#8B6914'
      ctx.font = '24px sans-serif'
      ctx.fillText(r.dynasty || '', 300, 460)

      // 简介（截断）
      ctx.fillStyle = 'rgba(255,255,255,0.7)'
      ctx.font = '18px sans-serif'
      const desc = (r.description || '').slice(0, 50) + (r.description && r.description.length > 50 ? '...' : '')
      ctx.fillText(desc, 300, 510)

      // 底部品牌
      ctx.fillStyle = 'rgba(255,255,255,0.4)'
      ctx.font = '16px sans-serif'
      ctx.fillText('识宝 — AI 博物馆导览伴侣', 300, 730)

      // 导出图片
      wx.canvasToTempFilePath({
        canvas,
        width: 600 * dpr,
        height: 800 * dpr,
        destWidth: 600 * dpr,
        destHeight: 800 * dpr,
        success: (imgRes) => {
          wx.hideLoading()
          // 保存到相册
          wx.saveImageToPhotosAlbum({
            filePath: imgRes.tempFilePath,
            success: () => wx.showToast({ title: '已保存到相册', icon: 'success' }),
            fail: (err) => {
              if (err.errMsg && err.errMsg.includes('deny')) {
                wx.showToast({ title: '请在设置中允许访问相册', icon: 'none' })
              } else {
                wx.showToast({ title: '保存失败', icon: 'none' })
              }
            }
          })
        },
        fail: () => {
          wx.hideLoading()
          wx.showToast({ title: '海报生成失败', icon: 'none' })
        }
      })
    })
  },

  _getIdentifyErrorMessage(err) {
    const rawMessage = err && (err.errMsg || err.message) ? (err.errMsg || err.message) : ''

    if (!rawMessage) {
      return '网络异常，请稍后重试'
    }
    if (rawMessage.includes('cloud.callFunction')) {
      return '识别云函数调用失败，请检查 identify 云函数是否已重新部署'
    }
    if (rawMessage.includes('uploadFile')) {
      return '图片上传失败，请检查云存储与网络连接'
    }
    return rawMessage
  },

  onShareAppMessage() {
    const r = this.data.result
    if (r) {
      return {
        title: `我在博物馆发现了${r.name}（${r.dynasty}）`,
        path: `/pages/identify/identify`
      }
    }
    return { title: '识宝 — AI 博物馆导览伴侣', path: '/pages/identify/identify' }
  }
})
