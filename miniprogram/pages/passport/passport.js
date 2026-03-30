const { CLOUD_FN } = require('../../utils/constants')

Page({
  data: {
    collected: 0,
    total: 100,
    progressPercent: 0,
    museumGroups: [],
    achievements: [],
    hasAchievements: false
  },

  onShow() { this.loadPassport() },

  async loadPassport() {
    try {
      const res = await wx.cloud.callFunction({ name: CLOUD_FN.PASSPORT, data: { action: 'getPassport' } })
      const r = res.result || {}
      const total = this.data.total
      const collected = r.totalStamps || 0

      // 按博物馆分组
      const museumGroups = []
      const byMuseum = r.byMuseum || {}
      for (const [mid, stamps] of Object.entries(byMuseum)) {
        museumGroups.push({
          museum: mid === 'national-museum' ? '中国国家博物馆' : mid,
          stamps: stamps.map(s => ({
            id: s.artifact_id,
            displayName: s.artifact_name,
            stampItemClass: 'stamp-item collected',
            stampIconClass: 'stamp-icon',
            stampIconText: '✓'
          }))
        })
      }

      const achievements = (r.achievements || []).map(item => ({
        ...item,
        achievementClass: item.unlocked ? 'achievement unlocked' : 'achievement locked',
        displayIcon: item.unlocked ? item.icon : '🔒'
      }))

      this.setData({
        collected,
        progressPercent: Math.min(100, (collected / total) * 100),
        museumGroups,
        achievements,
        hasAchievements: achievements.length > 0
      })
    } catch (err) {
      console.error('加载护照失败:', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
  },

  goToIdentify() { wx.switchTab({ url: '/pages/identify/identify' }) },

  // sharePassport 已移除，分享通过 button open-type="share" 触发 onShareAppMessage

  onShareAppMessage() {
    return {
      title: `我已收集了${this.data.collected}件文物印章！`,
      path: '/pages/passport/passport'
    }
  }
})
