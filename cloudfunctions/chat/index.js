/**
 * 对话云函数 — 基于藏品上下文的对话式探索
 *
 * 流程:
 *   用户问题 → 输入过滤(护栏) → 构建上下文 → LLM 对话 → 输出核查(护栏) → 标注后的回答
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const { callChat } = require('../shared/llm-client')
const { filterInput, checkOutput, buildSystemPrompt } = require('../shared/guardrail')

const MAX_CONTEXT_ROUNDS = 5

exports.main = async (event, context) => {
  const { question, artifactId, chatHistory = [] } = event

  try {
    // 1. 输入过滤
    const inputCheck = await filterInput(question, cloud)
    if (!inputCheck.safe) {
      return {
        success: false,
        error: 'input_rejected',
        message: inputCheck.reason
      }
    }

    // 2. 获取藏品数据
    let artifactData = null
    if (artifactId) {
      const db = cloud.database()
      const { data } = await db.collection('artifacts')
        .where({ artifact_id: artifactId })
        .limit(1)
        .get()
      artifactData = data[0] || null
    }

    // 3. 构建系统提示词 (含护栏规则)
    const systemPrompt = buildSystemPrompt(artifactData)

    // 4. 构建对话历史 (限制上下文窗口)
    const recentHistory = chatHistory.slice(-MAX_CONTEXT_ROUNDS * 2)
    const messages = [
      ...recentHistory.map(msg => ({
        role: msg.role,
        content: msg.content
      })),
      { role: 'user', content: question }
    ]

    // 5. 调用 LLM
    let llmResult
    try {
      llmResult = await callChat({ messages, systemPrompt })
    } catch (err) {
      console.error('[chat] LLM call failed:', err.message)
      return {
        success: false,
        error: 'chat_failed',
        message: '暂时无法回答，请稍后再试'
      }
    }

    // 6. 输出核查 (护栏)
    const checkedOutput = checkOutput(llmResult.text, artifactData)

    return {
      success: true,
      answer: checkedOutput.text,
      confidence: checkedOutput.confidence,
      sources: checkedOutput.sources,
      model: llmResult.model,
      tokens: llmResult.tokens
    }
  } catch (err) {
    console.error('[chat] Unexpected error:', err)
    return {
      success: false,
      error: 'server_error',
      message: '服务异常，请稍后重试'
    }
  }
}
