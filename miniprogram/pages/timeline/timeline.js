const { CLOUD_FN } = require('../../utils/constants')

Page({
  data: { today: '', records: [], timelineData: [], timeSpan: '' },

  onShow() {
    const now = new Date()
    const today = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`
    this.setData({ today })
    this.loadTimeline()
  },

  async loadTimeline() {
    try {
      const res = await wx.cloud.callFunction({
        name: CLOUD_FN.PASSPORT,
        data: { action: 'getTimeline', date: new Date().toISOString().slice(0, 10) }
      })
      const r = res.result || {}
      const sorted = r.records || []

      // 生成时间线数据
      const timelineData = []
      let currentDynasty = ''
      for (const record of sorted) {
        const d = record.dynasty || '未知'
        if (d !== currentDynasty) {
          currentDynasty = d
          timelineData.push({ type: 'dynasty', dynasty: d })
        }
        timelineData.push({ type: 'artifact', name: record.artifact_name, category: record.category || '文物' })
      }

      this.setData({
        records: sorted,
        timelineData,
        timeSpan: r.timeSpan || ''
      })
    } catch (err) {
      console.error('加载时间线失败:', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
  },

  goToIdentify() { wx.switchTab({ url: '/pages/identify/identify' }) },

  shareTimeline() {
    wx.showShareMenu({ withShareTicket: true })
  },

  onShareAppMessage() {
    return {
      title: this.data.timeSpan || `今日识别了${this.data.records.length}件藏品`,
      path: '/pages/timeline/timeline'
    }
  }
})
