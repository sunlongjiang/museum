/**
 * 识别云函数 — 拍照 → LLM 识别 → 知识库匹配 → 返回藏品详情
 *
 * 流程:
 *   图片 base64 → 通义千问 VL 提取特征 → 向量搜索匹配 → 组装结果
 *   失败 → 重试 → 备选模型 → 错误提示
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const { callVision } = require('./shared/llm-client')
const { searchArtifacts, THRESHOLDS } = require('./shared/vector-search')

const MAX_DAILY_IDENTIFY = 20

// LLM 提取藏品特征的 prompt
const IDENTIFY_PROMPT = `你是一位博物馆文物鉴定专家。请仔细观察这张图片中的文物/藏品，提取以下结构化特征。
必须返回严格的 JSON 格式，不要有任何其他文字:

{
  "type": "品类 (如: 青铜器、陶器、瓷器、玉器、书画、漆器等)",
  "material": "材质 (如: 青铜、陶、瓷、玉、绢、纸等)",
  "dynasty": "推测的年代 (如: 商代、西周、东汉、唐代、宋代等)",
  "decoration": "纹饰特征 (如: 兽面纹、窃曲纹、缠枝莲纹等，多个用逗号分隔)",
  "shape": "器型描述 (如: 鼎、簋、壶、盘、碗等)",
  "description": "整体描述，100字以内"
}

如果无法识别为文物，返回: {"type": "unknown", "description": "无法识别为文物"}`

exports.main = async (event, context) => {
  const { fileID, museumId } = event
  const wxContext = cloud.getWXContext()

  try {
    // 0. 每日频率限制
    const db = cloud.database()
    const today = new Date().toISOString().slice(0, 10)
    const dailyCount = await db.collection('identification_history')
      .where({ openid: wxContext.OPENID, date: today })
      .count()
    if (dailyCount.total >= MAX_DAILY_IDENTIFY) {
      return {
        success: false,
        error: 'rate_limited',
        message: `今日识别次数已达上限（${MAX_DAILY_IDENTIFY}次），明天再来吧`
      }
    }

    // 1. 从云存储读取图片
    const fileRes = await cloud.downloadFile({ fileID })
    const imageBase64 = fileRes.fileContent.toString('base64')

    // 清理云存储中的临时图片 (异步，不阻塞)
    cloud.deleteFile({ fileList: [fileID] }).catch(err => {
      console.warn('[identify] Failed to delete temp file:', err.message)
    })

    // 2. 调用多模态 LLM 提取特征
    let features
    try {
      const llmResult = await callVision({
        imageBase64,
        prompt: IDENTIFY_PROMPT
      })

      // 解析 JSON
      features = _parseFeatures(llmResult.text)
    } catch (err) {
      console.error('[identify] LLM call failed:', err.message)
      return {
        success: false,
        error: 'identify_failed',
        message: '识别服务暂时繁忙，请稍后重试'
      }
    }

    // 3. 特征提取失败或非文物
    if (!features || features.type === 'unknown') {
      return {
        success: true,
        matched: false,
        message: '未能识别为文物藏品，请对准藏品重新拍照'
      }
    }

    // 4. 在知识库中搜索匹配
    const searchResult = await searchArtifacts(features, museumId)

    // 5. 组装结果
    if (searchResult.topMatch && searchResult.confidence >= THRESHOLDS.HIGH) {
      // 高匹配
      const artifact = searchResult.topMatch
      _recordIdentification(wxContext.OPENID, artifact)

      return {
        success: true,
        matched: true,
        confidence: searchResult.confidence,
        artifact: _formatArtifact(artifact),
        features
      }
    } else if (searchResult.topMatch && searchResult.confidence >= THRESHOLDS.MEDIUM) {
      // 中匹配 — "可能是..."
      return {
        success: true,
        matched: true,
        confidence: searchResult.confidence,
        uncertain: true,
        artifact: _formatArtifact(searchResult.topMatch),
        candidates: searchResult.matches.slice(0, 3).map(m => ({
          name: m.name,
          dynasty: m.dynasty,
          score: m.score,
          artifact_id: m.artifact_id
        })),
        features
      }
    } else {
      // 低匹配 — 知识库未收录
      return {
        success: true,
        matched: false,
        message: '知识库暂未收录此藏品',
        aiDescription: features.description,
        features
      }
    }
  } catch (err) {
    console.error('[identify] Unexpected error:', err)
    return {
      success: false,
      error: 'server_error',
      message: '服务异常，请稍后重试'
    }
  }
}

/**
 * 解析 LLM 返回的特征 JSON
 */
function _parseFeatures(text) {
  try {
    // 尝试从文本中提取 JSON
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0])
    }
  } catch (e) {
    console.warn('[identify] Failed to parse features JSON:', e.message)
  }
  return null
}

/**
 * 格式化藏品数据返回给客户端
 */
function _formatArtifact(artifact) {
  return {
    artifact_id: artifact.artifact_id,
    name: artifact.name,
    dynasty: artifact.dynasty,
    category: artifact.category,
    material: artifact.material,
    dimensions: artifact.dimensions,
    description: artifact.description,
    highlights: artifact.highlights || [],
    tags: artifact.tags || [],
    fun_fact: artifact.fun_fact || null,
    image_url: artifact.image_url || '',
    museum_id: artifact.museum_id,
    source: artifact.source
  }
}

/**
 * 记录识别到用户历史 (异步，不阻塞响应)
 */
function _recordIdentification(openid, artifact) {
  const db = cloud.database()
  db.collection('identification_history').add({
    data: {
      openid,
      artifact_id: artifact.artifact_id,
      artifact_name: artifact.name,
      dynasty: artifact.dynasty,
      timestamp: new Date(),
      date: new Date().toISOString().slice(0, 10)
    }
  }).catch(err => {
    console.warn('[identify] Failed to record history:', err.message)
  })
}
