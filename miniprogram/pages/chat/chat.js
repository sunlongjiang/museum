const { LIMITS, CLOUD_FN } = require('../../utils/constants')

const POLL_INTERVAL = 300 // 轮询间隔 ms
const POLL_TIMEOUT = 60000 // 轮询超时 ms

Page({
  data: {
    artifactId: '', artifactName: '', dynasty: '', inputValue: '',
    conversations: [], chatHistory: [], loading: false, pendingQuestion: '', scrollTarget: '',
    suggestedQuestions: [],
    showGuide: true,
    sendBtnClass: 'send-btn',
    streamingText: '' // 流式文本实时显示
  },

  _pollTimer: null,

  onLoad(options) {
    const artifactName = options.artifactName ? decodeURIComponent(options.artifactName) : '未知文物'
    const dynasty = options.dynasty ? decodeURIComponent(options.dynasty) : ''

    // 动态生成推荐问题（根据藏品信息）
    const suggestedQuestions = this._generateSuggestions(artifactName, dynasty, options.category ? decodeURIComponent(options.category) : '')

    this.setData({
      artifactId: options.artifactId || '',
      artifactName,
      dynasty,
      suggestedQuestions
    })
  },

  onUnload() {
    this._stopPolling()
  },

  onInputChange(e) {
    const inputValue = e.detail.value
    this.setData({
      inputValue,
      sendBtnClass: inputValue ? 'send-btn send-btn-active' : 'send-btn'
    })
  },

  onSend() {
    const q = this.data.inputValue.trim()
    if (!q || this.data.loading) return
    this.setData({ inputValue: '', sendBtnClass: 'send-btn' })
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
    this.setData({
      loading: true,
      pendingQuestion: question,
      streamingText: '',
      scrollTarget: 'loading-indicator',
      showGuide: false
    })

    const contextHistory = this.data.chatHistory.slice(-LIMITS.CHAT_CONTEXT_WINDOW * 2)

    try {
      // 尝试流式对话
      const started = await this._startStreamChat(question, contextHistory)
      if (!started) {
        // 流式不可用，回退到普通对话
        await this._normalChat(question, contextHistory)
      }
    } catch (err) {
      console.error('对话请求失败:', err)
      this.setData({ loading: false, pendingQuestion: '', streamingText: '', showGuide: this.data.conversations.length === 0 })
      wx.showToast({ title: '网络异常，请稍后重试', icon: 'none' })
    }
  },

  // --- 流式对话 ---

  async _startStreamChat(question, contextHistory) {
    try {
      const res = await wx.cloud.callFunction({
        name: 'stream-chat',
        data: { question, artifactId: this.data.artifactId, chatHistory: contextHistory }
      })
      const r = res.result || {}

      if (!r.success && r.error === 'input_rejected') {
        this.setData({ loading: false, pendingQuestion: '', showGuide: this.data.conversations.length === 0 })
        wx.showToast({ title: r.message || '输入被拒绝', icon: 'none' })
        return true // 已处理
      }

      if (!r.success || !r.streamId) return false // 流式不可用

      // 开始轮询
      this._pollStreamResult(r.streamId, question)
      return true
    } catch (err) {
      console.warn('流式对话不可用，回退到普通模式:', err.message)
      return false
    }
  },

  _pollStreamResult(streamId, question) {
    const startTime = Date.now()
    let lastContent = ''

    const poll = async () => {
      if (Date.now() - startTime > POLL_TIMEOUT) {
        // 超时，使用已收到的内容
        this._finishConversation(question, lastContent || '回答超时，请重试', 'medium')
        return
      }

      try {
        const res = await wx.cloud.callFunction({
          name: 'stream-chat',
          data: { action: 'poll', streamId }
        })
        const r = res.result || {}

        if (r.success && r.content && r.content !== lastContent) {
          lastContent = r.content
          this.setData({ streamingText: r.content })
          this.setData({ scrollTarget: 'loading-indicator' })
        }

        if (r.status === 'done') {
          this._finishConversation(question, r.content, r.confidence, r.sources)
          return
        }

        if (r.status === 'error') {
          this._finishConversation(question, r.content || '暂时无法回答', 'low')
          return
        }

        // 继续轮询
        this._pollTimer = setTimeout(poll, POLL_INTERVAL)
      } catch (err) {
        // 轮询出错，使用已有内容
        if (lastContent) {
          this._finishConversation(question, lastContent, 'medium')
        } else {
          this._pollTimer = setTimeout(poll, POLL_INTERVAL)
        }
      }
    }

    poll()
  },

  _stopPolling() {
    if (this._pollTimer) {
      clearTimeout(this._pollTimer)
      this._pollTimer = null
    }
  },

  // --- 普通对话（fallback）---

  async _normalChat(question, contextHistory) {
    const res = await wx.cloud.callFunction({
      name: CLOUD_FN.CHAT,
      data: { question, artifactId: this.data.artifactId, chatHistory: contextHistory }
    })
    const r = res.result || {}

    if (!r.success && r.error) {
      const errMsg = r.error === 'input_rejected' ? (r.message || '输入被拒绝') : (r.message || '暂时无法回答，请稍后再试')
      this.setData({ loading: false, pendingQuestion: '', showGuide: this.data.conversations.length === 0 })
      wx.showToast({ title: errMsg, icon: 'none' })
      return
    }

    this._finishConversation(question, r.answer || '抱歉，暂时无法回答。', r.confidence, r.sources)
  },

  // --- 完成对话 ---

  _finishConversation(question, answer, confidence, sources) {
    this._stopPolling()
    confidence = confidence || 'high'
    sources = Array.isArray(sources) ? sources : []

    const conversations = this.data.conversations.concat({
      question,
      answer,
      confidence,
      showConfidenceHint: confidence === 'medium',
      hasSources: sources.length > 0,
      firstSource: sources[0] || ''
    })
    const chatHistory = this.data.chatHistory.concat([
      { role: 'user', content: question },
      { role: 'assistant', content: answer }
    ])

    this.setData({
      conversations,
      chatHistory,
      loading: false,
      pendingQuestion: '',
      streamingText: '',
      showGuide: false
    })
    setTimeout(() => this.setData({ scrollTarget: `entry-${conversations.length - 1}` }), 100)
  },

  // --- 动态推荐问题 ---

  _generateSuggestions(name, dynasty, category) {
    const questions = []

    // 根据品类生成第一个问题
    if (category.includes('青铜')) {
      questions.push('这件青铜器是怎么铸造的？')
    } else if (category.includes('陶') || category.includes('瓷')) {
      questions.push('这件器物的烧制工艺有什么特别？')
    } else if (category.includes('玉')) {
      questions.push('古人为什么喜欢玉器？')
    } else if (category.includes('书画')) {
      questions.push('这幅作品的笔法有什么特点？')
    } else {
      questions.push('这件文物最特别的地方是什么？')
    }

    // 通用问题
    if (dynasty) {
      questions.push(`${dynasty}的人怎么生活？`)
    } else {
      questions.push('这个时期的人怎么生活？')
    }
    questions.push('有没有类似的文物可以对比？')

    return questions
  }
})
