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
    confidence: 0,
    uncertain: false,
    candidates: [],
    tempImagePath: '',
    error: null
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
      tempImagePath: filePath
    })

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
        this.setData({
          identifying: false,
          hasResult: true,
          result: data.artifact,
          confidence: data.confidence,
          uncertain: data.uncertain || false,
          candidates: data.candidates || []
        })

        // 存入全局数据 + 添加护照印章
        app.globalData.currentArtifact = data.artifact
        this._addToPassport(data.artifact)
        this._addToTodayRecords(data.artifact)
      } else {
        // 未匹配
        this.setData({
          identifying: false,
          noMatch: true,
          noMatchMessage: data.message || '未能识别此藏品',
          aiDescription: data.aiDescription || ''
        })
      }
    } catch (err) {
      console.error('识别流程出错:', err)
      this.setData({
        identifying: false,
        error: '网络异常，请稍后重试'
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
      url: `/pages/chat/chat?artifactId=${r.artifact_id}&artifactName=${encodeURIComponent(r.name)}&dynasty=${encodeURIComponent(r.dynasty || '')}`
    })
  },

  shareArtifact() {
    // 使用 poster.js 生成海报
    const r = this.data.result
    if (!r) return
    // 简化版: 直接分享小程序卡片
    // 完整版应该用 Canvas 生成海报图片
    wx.showShareMenu({ withShareTicket: true })
  },

  retake() {
    this.setData({
      hasResult: false,
      noMatch: false,
      result: null,
      confidence: 0,
      uncertain: false,
      candidates: [],
      tempImagePath: '',
      error: null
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
