App({
  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 以上的基础库以使用云能力')
      return
    }
    wx.cloud.init({
      env: 'cloudbase-1ge6e1ohc7aaea20',
      traceUser: true
    })
  },

  globalData: {
    // 今日识别记录 (用于时间线)
    todayRecords: [],
    // 当前识别结果 (用于跨页面传递)
    currentArtifact: null
  }
})
