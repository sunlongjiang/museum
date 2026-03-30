/**
 * 流式对话云函数 — 通过云数据库中转实现伪流式
 *
 * 流程:
 *   前端发起对话 → 云函数创建 stream_buffer 记录 → 流式调用 LLM
 *   → 每收到 token 就更新 stream_buffer → 前端轮询读取 → 最终结果
 *
 * 数据流:
 *   wx.cloud.callFunction(stream-chat)
 *     ├── 创建 stream_buffer 记录 (status: 'streaming')
 *     ├── callChatStream(onChunk: 更新 buffer)
 *     ├── 完成后更新 status: 'done'
 *     └── 返回 streamId 给前端
 *
 *   前端轮询 stream-chat (action: 'poll', streamId)
 *     └── 读取 stream_buffer → 返回 content + status
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const { callChatStream, callChat } = require('./shared/llm-client')
const { filterInput, checkOutput, buildSystemPrompt } = require('./shared/guardrail')

const MAX_CONTEXT_ROUNDS = 5
const BUFFER_UPDATE_INTERVAL = 3 // 每 3 个 chunk 更新一次数据库

exports.main = async (event) => {
  const { action } = event

  if (action === 'poll') return _pollStream(event)
  return _startStream(event)
}

/**
 * 发起流式对话
 */
async function _startStream(event) {
  const { question, artifactId, chatHistory = [] } = event
  const db = cloud.database()

  try {
    // 1. 输入过滤
    const inputCheck = await filterInput(question, cloud)
    if (!inputCheck.safe) {
      return { success: false, error: 'input_rejected', message: inputCheck.reason }
    }

    // 2. 获取藏品数据
    let artifactData = null
    if (artifactId) {
      const { data } = await db.collection('artifacts')
        .where({ artifact_id: artifactId })
        .limit(1).get()
      artifactData = data[0] || null
    }

    // 3. 构建系统提示词
    const systemPrompt = buildSystemPrompt(artifactData)

    // 4. 构建对话历史
    const recentHistory = chatHistory.slice(-MAX_CONTEXT_ROUNDS * 2)
    const messages = [
      ...recentHistory.map(msg => ({ role: msg.role, content: msg.content })),
      { role: 'user', content: question }
    ]

    // 5. 创建 stream buffer 记录
    const streamDoc = await db.collection('stream_buffer').add({
      data: {
        status: 'streaming',
        content: '',
        created_at: db.serverDate(),
        expires_at: new Date(Date.now() + 5 * 60 * 1000) // 5 分钟过期
      }
    })
    const streamId = streamDoc._id

    // 6. 流式调用 LLM（异步，不等待完成）
    _streamInBackground(db, streamId, messages, systemPrompt, artifactData)

    // 7. 立即返回 streamId，前端开始轮询
    return { success: true, streamId }

  } catch (err) {
    console.error('[stream-chat] Error:', err)
    return { success: false, error: 'server_error', message: '服务异常，请稍后重试' }
  }
}

/**
 * 后台流式处理（不阻塞响应）
 */
async function _streamInBackground(db, streamId, messages, systemPrompt, artifactData) {
  let chunkCount = 0
  let lastUpdate = ''

  try {
    const result = await callChatStream({
      messages,
      systemPrompt,
      onChunk: (delta, fullText) => {
        chunkCount++
        // 每 BUFFER_UPDATE_INTERVAL 个 chunk 更新一次数据库，减少写入频率
        if (chunkCount % BUFFER_UPDATE_INTERVAL === 0) {
          lastUpdate = fullText
          db.collection('stream_buffer').doc(streamId).update({
            data: { content: fullText }
          }).catch(() => {})
        }
      }
    })

    // 输出核查
    const checked = checkOutput(result.text, artifactData)

    // 标记完成
    await db.collection('stream_buffer').doc(streamId).update({
      data: {
        status: 'done',
        content: checked.text,
        confidence: checked.confidence,
        sources: checked.sources,
        model: result.model
      }
    })
  } catch (err) {
    console.error('[stream-chat] Stream failed:', err.message)
    // 尝试回退到非流式
    try {
      const fallbackResult = await callChat({ messages, systemPrompt })
      const checked = checkOutput(fallbackResult.text, artifactData)
      await db.collection('stream_buffer').doc(streamId).update({
        data: {
          status: 'done',
          content: checked.text,
          confidence: checked.confidence,
          sources: checked.sources,
          model: fallbackResult.model
        }
      })
    } catch (fallbackErr) {
      await db.collection('stream_buffer').doc(streamId).update({
        data: { status: 'error', content: '暂时无法回答，请稍后再试' }
      }).catch(() => {})
    }
  }
}

/**
 * 轮询读取流式内容
 */
async function _pollStream(event) {
  const { streamId } = event
  if (!streamId) return { success: false, error: 'missing_stream_id' }

  const db = cloud.database()
  try {
    const { data } = await db.collection('stream_buffer').doc(streamId).get()
    return {
      success: true,
      status: data.status,
      content: data.content || '',
      confidence: data.confidence,
      sources: data.sources,
      model: data.model
    }
  } catch (err) {
    return { success: false, error: 'stream_not_found' }
  }
}
