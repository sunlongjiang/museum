/**
 * LLM 客户端 — 统一封装多模态 LLM 调用
 *
 * 架构:
 *   调用方 → llm-client → 主模型(通义千问VL) → 失败? → 备选模型(GLM-4V)
 *                       → 成本日志记录
 *                       → 重试逻辑 (指数退避)
 *
 * 数据流:
 *   非流式: callVision/callChat → _request(stream=false) → 完整 JSON → {text, tokens}
 *   流式:   callChatStream → _requestStream → SSE chunks → onChunk 回调
 *           ↓ 连接中断           ↓ 超时
 *           回退到非流式调用       返回已收到的部分内容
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
    apiKey: process.env.ZHIPU_API_KEY || process.env.ZHIPUAI_API_KEY || '',
    maxTokens: 1024
  }
}

/**
 * 调用多模态 LLM (图片+文本) — 非流式
 */
async function callVision({ imageBase64, prompt, systemPrompt }) {
  return _callWithFallback('vision', { imageBase64, prompt, systemPrompt })
}

/**
 * 调用纯文本 LLM (对话) — 非流式
 */
async function callChat({ messages, systemPrompt }) {
  return _callWithFallback('chat', { messages, systemPrompt })
}

/**
 * 调用纯文本 LLM (对话) — 流式
 * @param {Object} opts
 * @param {Array} opts.messages 对话历史
 * @param {string} [opts.systemPrompt]
 * @param {Function} opts.onChunk (deltaText, fullText) => void
 * @returns {Promise<{text: string, model: string, tokens: number}>}
 */
async function callChatStream({ messages, systemPrompt, onChunk }) {
  let lastError = null

  for (const modelKey of ['primary', 'fallback']) {
    const model = MODELS[modelKey]
    if (!model.apiKey) continue

    try {
      const allMessages = _buildMessages({ messages, systemPrompt })
      const result = await _requestStream(model, allMessages, onChunk)
      _logCost(model.name, result.tokens)
      return { ...result, model: model.name }
    } catch (err) {
      lastError = err
      console.warn(`[llm-client] ${model.name} stream failed:`, err.message)
    }
  }

  throw new Error(`All LLM models failed for stream chat. Last error: ${lastError ? lastError.message : 'unknown'}`)
}

// --- 内部实现 ---

async function _callWithFallback(type, opts) {
  let lastError = null

  for (const modelKey of ['primary', 'fallback']) {
    const model = MODELS[modelKey]
    if (!model.apiKey) continue

    try {
      const messages = type === 'vision'
        ? _buildVisionMessages(opts)
        : _buildMessages(opts)
      const result = await _request(model, messages)
      _logCost(model.name, result.tokens)
      return { ...result, model: model.name }
    } catch (err) {
      lastError = err
      console.warn(`[llm-client] ${model.name} ${type} failed:`, err.message)
    }
  }

  throw new Error(`All LLM models failed for ${type}. Last error: ${lastError ? lastError.message : 'unknown'}`)
}

function _buildVisionMessages({ imageBase64, prompt, systemPrompt }) {
  const messages = []
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt })
  messages.push({
    role: 'user',
    content: [
      { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
      { type: 'text', text: prompt }
    ]
  })
  return messages
}

function _buildMessages({ messages, systemPrompt }) {
  const allMessages = []
  if (systemPrompt) allMessages.push({ role: 'system', content: systemPrompt })
  if (messages) allMessages.push(...messages)
  return allMessages
}

/**
 * 非流式请求
 */
async function _request(model, messages, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await axios.post(
        `${model.baseUrl}/chat/completions`,
        { model: model.name, messages, max_tokens: model.maxTokens, stream: false },
        {
          headers: {
            'Authorization': `Bearer ${model.apiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 30000
        }
      )

      const choice = res && res.data && Array.isArray(res.data.choices) && res.data.choices[0]
      if (!choice) throw new Error('Empty response from LLM')

      return {
        text: choice.message.content,
        tokens: (res.data.usage && res.data.usage.total_tokens) || 0
      }
    } catch (err) {
      if (err && err.response && err.response.status === 429) {
        const delay = Math.pow(2, attempt) * 1000
        console.warn(`[llm-client] Rate limited, waiting ${delay}ms...`)
        await new Promise(r => setTimeout(r, delay))
        continue
      }
      if (attempt === retries) throw err
      await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
    }
  }
}

/**
 * 流式请求 — SSE 解析
 *
 * SSE 格式:
 *   data: {"choices":[{"delta":{"content":"你"},"index":0}]}
 *   data: {"choices":[{"delta":{"content":"好"},"index":0}]}
 *   data: [DONE]
 */
async function _requestStream(model, messages, onChunk, retries = 1) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await axios.post(
        `${model.baseUrl}/chat/completions`,
        { model: model.name, messages, max_tokens: model.maxTokens, stream: true },
        {
          headers: {
            'Authorization': `Bearer ${model.apiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 60000,
          responseType: 'stream'
        }
      )

      return await new Promise((resolve, reject) => {
        let fullText = ''
        let buffer = ''
        const stream = res.data

        stream.on('data', (chunk) => {
          buffer += chunk.toString()
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''

          for (const line of lines) {
            const trimmed = line.trim()
            if (!trimmed || !trimmed.startsWith('data:')) continue
            const data = trimmed.slice(5).trim()
            if (data === '[DONE]') continue

            try {
              const parsed = JSON.parse(data)
              const delta = parsed.choices && parsed.choices[0] && parsed.choices[0].delta
              if (delta && delta.content) {
                fullText += delta.content
                if (onChunk) onChunk(delta.content, fullText)
              }
            } catch (e) {
              // 跳过无法解析的 chunk
            }
          }
        })

        stream.on('end', () => {
          resolve({ text: fullText, tokens: 0 })
        })

        stream.on('error', (err) => {
          if (fullText.length > 0) {
            // 已收到部分内容，返回部分结果
            console.warn('[llm-client] Stream interrupted, returning partial:', fullText.length, 'chars')
            resolve({ text: fullText, tokens: 0 })
          } else {
            reject(err)
          }
        })

        // 流超时保护：60秒
        setTimeout(() => {
          stream.destroy()
          if (fullText.length > 0) {
            resolve({ text: fullText, tokens: 0 })
          } else {
            reject(new Error('Stream timeout'))
          }
        }, 60000)
      })
    } catch (err) {
      if (attempt === retries) throw err
      await new Promise(r => setTimeout(r, 1000))
    }
  }
}

function _logCost(modelName, tokens) {
  const estimatedCost = (tokens / 1000) * 0.02
  console.log(`[llm-cost] model=${modelName} tokens=${tokens} cost≈¥${estimatedCost.toFixed(4)}`)
}

module.exports = { callVision, callChat, callChatStream }
