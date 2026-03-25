/**
 * LLM 客户端 — 统一封装多模态 LLM 调用
 *
 * 架构:
 *   调用方 → llm-client → 主模型(通义千问VL) → 失败? → 备选模型(GLM-4V)
 *                       → 成本日志记录
 *                       → 重试逻辑 (指数退避)
 */
const axios = require('axios')

// 模型配置
const MODELS = {
  primary: {
    name: 'qwen-vl-max',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: process.env.DASHSCOPE_API_KEY || '',
    maxTokens: 1024
  },
  fallback: {
    name: 'glm-4v-flash',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKey: process.env.ZHIPU_API_KEY || '',
    maxTokens: 1024
  }
}

/**
 * 调用多模态 LLM (图片+文本)
 * @param {Object} opts
 * @param {string} opts.imageBase64 图片 base64
 * @param {string} opts.prompt 文本提示
 * @param {string} [opts.systemPrompt] 系统提示
 * @param {boolean} [opts.stream] 是否流式返回
 * @returns {Promise<{text: string, model: string, tokens: number}>}
 */
async function callVision({ imageBase64, prompt, systemPrompt, stream = false }) {
  let lastError = null

  for (const modelKey of ['primary', 'fallback']) {
    const model = MODELS[modelKey]
    if (!model.apiKey) continue

    try {
      const result = await _callModel(model, { imageBase64, prompt, systemPrompt, stream })
      // 记录成本
      _logCost(model.name, result.tokens)
      return { ...result, model: model.name }
    } catch (err) {
      lastError = err
      console.warn(`[llm-client] ${model.name} failed:`, err.message)
      if (modelKey === 'primary') {
        console.log('[llm-client] Switching to fallback model...')
      }
    }
  }

  throw new Error(`All LLM models failed. Last error: ${lastError?.message}`)
}

/**
 * 调用纯文本 LLM (对话)
 * @param {Object} opts
 * @param {Array} opts.messages 对话历史 [{role, content}]
 * @param {string} [opts.systemPrompt]
 * @returns {Promise<{text: string, model: string, tokens: number}>}
 */
async function callChat({ messages, systemPrompt }) {
  let lastError = null

  for (const modelKey of ['primary', 'fallback']) {
    const model = MODELS[modelKey]
    if (!model.apiKey) continue

    try {
      const result = await _callChatModel(model, { messages, systemPrompt })
      _logCost(model.name, result.tokens)
      return { ...result, model: model.name }
    } catch (err) {
      lastError = err
      console.warn(`[llm-client] ${model.name} chat failed:`, err.message)
    }
  }

  throw new Error(`All LLM models failed for chat. Last error: ${lastError?.message}`)
}

// --- 内部实现 ---

async function _callModel(model, { imageBase64, prompt, systemPrompt, stream }) {
  const messages = []
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt })
  }
  messages.push({
    role: 'user',
    content: [
      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
      { type: 'text', text: prompt }
    ]
  })

  const response = await _request(model, messages, stream)
  return response
}

async function _callChatModel(model, { messages, systemPrompt }) {
  const allMessages = []
  if (systemPrompt) {
    allMessages.push({ role: 'system', content: systemPrompt })
  }
  allMessages.push(...messages)

  const response = await _request(model, allMessages, false)
  return response
}

async function _request(model, messages, stream, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await axios.post(
        `${model.baseUrl}/chat/completions`,
        {
          model: model.name,
          messages,
          max_tokens: model.maxTokens,
          stream: false // 简化版先不做 SSE
        },
        {
          headers: {
            'Authorization': `Bearer ${model.apiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 30000
        }
      )

      const choice = res.data.choices?.[0]
      if (!choice) throw new Error('Empty response from LLM')

      return {
        text: choice.message.content,
        tokens: res.data.usage?.total_tokens || 0
      }
    } catch (err) {
      if (err.response?.status === 429) {
        // 限流 — 指数退避
        const delay = Math.pow(2, attempt) * 1000
        console.warn(`[llm-client] Rate limited, waiting ${delay}ms...`)
        await new Promise(r => setTimeout(r, delay))
        continue
      }
      if (attempt === retries) throw err
      // 其他错误也重试
      await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
    }
  }
}

function _logCost(modelName, tokens) {
  // 简化版：打印日志。生产环境应写入云数据库
  const estimatedCost = (tokens / 1000) * 0.02 // 大致估算
  console.log(`[llm-cost] model=${modelName} tokens=${tokens} cost≈¥${estimatedCost.toFixed(4)}`)
}

module.exports = { callVision, callChat }
