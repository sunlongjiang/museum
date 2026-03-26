/**
 * 向量检索模块 — 基于文本相似度匹配藏品
 *
 * MVP 实现: 使用云数据库存储藏品数据 + 简化的文本匹配
 * (生产环境应替换为真正的向量数据库如 Milvus/Chroma)
 *
 * 匹配阈值:
 *   > 0.7  → 高置信 (直接展示)
 *   0.5-0.7 → 中置信 ("可能是...")
 *   < 0.5  → 低置信 ("未能识别")
 */

const cloud = require('wx-server-sdk')

const THRESHOLDS = { HIGH: 0.7, MEDIUM: 0.5 }

/**
 * 根据 LLM 提取的特征搜索匹配的藏品
 * @param {Object} features LLM 提取的结构化特征
 * @param {string} features.type 品类 (如 "青铜器")
 * @param {string} features.material 材质
 * @param {string} features.dynasty 年代特征
 * @param {string} features.decoration 纹饰特征
 * @param {string} features.description 整体描述
 * @param {string} [museumId] 博物馆 ID (缩小搜索范围)
 * @returns {Promise<{matches: Array, topMatch: Object|null, confidence: number}>}
 */
async function searchArtifacts(features, museumId) {
  const db = cloud.database()
  const _ = db.command

  // 构建查询条件
  const conditions = {}
  if (museumId) conditions.museum_id = museumId

  // 分页获取所有藏品 (微信云数据库单次最多 20 条)
  const MAX_LIMIT = 20
  const countResult = await db.collection('artifacts').where(conditions).count()
  const total = countResult.total
  const batchTimes = Math.ceil(total / MAX_LIMIT)
  const tasks = []
  for (let i = 0; i < batchTimes; i++) {
    tasks.push(
      db.collection('artifacts').where(conditions).skip(i * MAX_LIMIT).limit(MAX_LIMIT).get()
    )
  }
  const results = await Promise.all(tasks)
  const artifacts = results.reduce((acc, cur) => acc.concat(cur.data), [])

  if (!artifacts || artifacts.length === 0) {
    return { matches: [], topMatch: null, confidence: 0 }
  }

  // 计算每件藏品的匹配分数
  const scored = artifacts.map(artifact => {
    const score = _calculateScore(features, artifact)
    return { ...artifact, score }
  })

  // 按分数排序
  scored.sort((a, b) => b.score - a.score)

  const topMatch = scored[0]
  const confidence = topMatch.score

  return {
    matches: scored.slice(0, 3), // top-3 候选
    topMatch: confidence >= THRESHOLDS.MEDIUM ? topMatch : null,
    confidence
  }
}

/**
 * 计算藏品与特征的匹配分数
 * MVP: 基于关键词重叠度的简化评分
 * 生产环境: 替换为向量 cosine similarity
 */
function _calculateScore(features, artifact) {
  let score = 0
  let totalWeight = 0

  // 品类匹配 (权重 0.3)
  if (features.type && artifact.category) {
    totalWeight += 0.3
    if (artifact.category.includes(features.type) || features.type.includes(artifact.category)) {
      score += 0.3
    }
  }

  // 材质匹配 (权重 0.15)
  if (features.material && artifact.material) {
    totalWeight += 0.15
    if (artifact.material.includes(features.material) || features.material.includes(artifact.material)) {
      score += 0.15
    }
  }

  // 朝代匹配 (权重 0.25)
  if (features.dynasty && artifact.dynasty) {
    totalWeight += 0.25
    if (artifact.dynasty.includes(features.dynasty) || features.dynasty.includes(artifact.dynasty)) {
      score += 0.25
    }
  }

  // 纹饰匹配 (权重 0.15)
  if (features.decoration && artifact.description) {
    totalWeight += 0.15
    const decoKeywords = features.decoration.split(/[,，、\s]+/)
    const matchCount = decoKeywords.filter(kw =>
      kw.length >= 2 && artifact.description.includes(kw)
    ).length
    if (decoKeywords.length > 0) {
      score += 0.15 * (matchCount / decoKeywords.length)
    }
  }

  // 名称直接匹配 (权重 0.15 — bonus)
  if (features.description && artifact.name) {
    totalWeight += 0.15
    if (features.description.includes(artifact.name)) {
      score += 0.15
    }
  }

  return totalWeight > 0 ? score / Math.max(totalWeight, 1) * 1.0 : 0
}

module.exports = { searchArtifacts, THRESHOLDS }
