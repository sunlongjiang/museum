const { LIMITS, CLOUD_FN } = require('../../utils/constants')

Page({
  data: {
    artifactId: '', artifactName: '', dynasty: '', inputValue: '',
    conversations: [], chatHistory: [], loading: false, pendingQuestion: '', scrollTarget: '',
    suggestedQuestions: ['铭文说了什么？', '同时期有哪些类似的？', '这个时期的人怎么生活？']
  },

  onLoad(options) {
    this.setData({
      artifactId: options.artifactId || '',
      artifactName: options.artifactName ? decodeURIComponent(options.artifactName) : '未知文物',
      dynasty: options.dynasty ? decodeURIComponent(options.dynasty) : ''
    })
  },

  onInputChange(e) { this.setData({ inputValue: e.detail.value }) },

  onSend() {
    const q = this.data.inputValue.trim()
    if (!q || this.data.loading) return
    this.setData({ inputValue: '' })
    this.sendMessage(q)
  },

  onSuggestedTap(e) {
    const q = e.currentTarget.dataset.question
    if (!q || this.data.loading) return
    this.sendMessage(q)
  },

  async sendMessage(question) {
    if (this.data.conversations.length >= LIMITS.MAX_CHAT_ROUNDS) {
      wx.showToast({ title: '已达对话上限', icon: 'none' })
      return
    }
    this.setData({ loading: true, pendingQuestion: question, scrollTarget: 'loading-indicator' })

    const contextHistory = this.data.chatHistory.slice(-LIMITS.CHAT_CONTEXT_WINDOW * 2)

    try {
      const res = await wx.cloud.callFunction({
        name: CLOUD_FN.CHAT,
        data: { question, artifactId: this.data.artifactId, chatHistory: contextHistory }
      })
      const r = res.result || {}
      const conversations = this.data.conversations.concat({
        question, answer: r.answer || '抱歉，暂时无法回答。',
        confidence: r.confidence || 'high', sources: r.sources || []
      })
      const chatHistory = this.data.chatHistory.concat([
        { role: 'user', content: question },
        { role: 'assistant', content: r.answer || '' }
      ])
      this.setData({ conversations, chatHistory, loading: false, pendingQuestion: '' })
      setTimeout(() => this.setData({ scrollTarget: `entry-${conversations.length - 1}` }), 100)
    } catch (err) {
      console.error('对话请求失败:', err)
      this.setData({ loading: false, pendingQuestion: '' })
      wx.showToast({ title: '网络异常，请稍后重试', icon: 'none' })
    }
  }
})
