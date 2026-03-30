const app = getApp()

Page({
  data: { today: '', records: [], timelineData: [], timeSpan: '', hasRecords: false, recordCount: 0 },

  onShow() {
    const now = new Date()
    const today = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`
    const records = app.globalData.todayRecords || []

    // 按朝代排序
    const dynastyOrder = ['新石器时代','夏','商','西周','春秋','战国','秦','西汉','东汉','三国','南北朝','隋','唐','五代','北宋','南宋','元','明','清']
    const sorted = [...records].sort((a, b) => {
      const ai = dynastyOrder.findIndex(d => (a.dynasty || '').includes(d))
      const bi = dynastyOrder.findIndex(d => (b.dynasty || '').includes(d))
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi)
    })

    // 生成时间线数据
    const timelineData = []
    let currentDynasty = ''
    for (const r of sorted) {
      const d = r.dynasty || '未知'
      if (d !== currentDynasty) {
        currentDynasty = d
        timelineData.push({ type: 'dynasty', dynasty: d, isDynasty: true, isArtifact: false })
      }
      timelineData.push({ type: 'artifact', name: r.name, category: r.category || '文物', isDynasty: false, isArtifact: true })
    }

    let timeSpan = ''
    if (sorted.length >= 2) {
      const first = sorted[0].dynasty || ''
      const last = sorted[sorted.length - 1].dynasty || ''
      if (first !== last) timeSpan = `今天你穿越了从${first}到${last}的历史`
    }

    this.setData({
      today,
      records: sorted,
      timelineData,
      timeSpan,
      hasRecords: sorted.length > 0,
      recordCount: sorted.length
    })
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
