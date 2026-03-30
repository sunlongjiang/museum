/**
 * 向量检索模块 — cosine similarity 匹配藏品
 *
 * 架构:
 *   VL 描述文本 → embedding API → 特征向量
 *                                    ↓
 *   预计算的藏品向量（内存缓存）→ cosine similarity → top-5
 *                                    ↓
 *   ┌─ score > 0.85 → confidence: high
 *   ├─ score 0.60-0.85 → confidence: medium
 *   └─ score < 0.60 → confidence: low (VL 原始描述作为回答)
 *
 * 降级路径:
 *   embedding API 不可用 → 回退到关键词匹配 (_keywordFallback)
 */
const axios = require('axios')
const cloud = require('wx-server-sdk')

const THRESHOLDS = { HIGH: 0.85, MEDIUM: 0.60 }

// 内存缓存：藏品向量
let _embeddingCache = null
let _cacheLoadTime = 0
const CACHE_TTL = 10 * 60 * 1000 // 10 分钟

/**
 * 根据 LLM 提取的特征搜索匹配的藏品
 * @param {Object} features LLM 提取的结构化特征
 * @param {string} [museumId] 博物馆 ID
 * @returns {Promise<{matches: Array, topMatch: Object|null, confidence: number}>}
 */
async function searchArtifacts(features, museumId) {
  const db = cloud.database()

  // 获取所有藏品
  const conditions = {}
  if (museumId) conditions.museum_id = museumId

  const { data: artifacts } = await db.collection('artifacts')
    .where(conditions)
    .limit(500)
    .get()

  if (!artifacts || artifacts.length === 0) {
    return { matches: [], topMatch: null, confidence: 0 }
  }

  // 构建查询文本
  const queryText = _buildQueryText(features)

  // 尝试向量搜索
  try {
    const queryEmbedding = await _getEmbedding(queryText)
    const artifactEmbeddings = await _loadArtifactEmbeddings(db)

    if (queryEmbedding && artifactEmbeddings && artifactEmbeddings.length > 0) {
      return _vectorSearch(artifacts, artifactEmbeddings, queryEmbedding)
    }
  } catch (err) {
    console.warn('[vector-search] Embedding search failed, falling back to keyword:', err.message)
  }

  // 降级：关键词匹配
  return _keywordFallback(features, artifacts)
}

/**
 * 向量搜索：cosine similarity
 */
function _vectorSearch(artifacts, artifactEmbeddings, queryEmbedding) {
  // 构建 artifact_id → embedding 映射
  const embMap = {}
  for (const ae of artifactEmbeddings) {
    embMap[ae.artifact_id] = ae.embedding
  }

  const scored = artifacts.map(artifact => {
    const artEmb = embMap[artifact.artifact_id]
    const score = artEmb ? _cosineSimilarity(queryEmbedding, artEmb) : 0
    return { ...artifact, score }
  })

  scored.sort((a, b) => b.score - a.score)

  const topMatch = scored[0]
  return {
    matches: scored.slice(0, 5),
    topMatch: topMatch && topMatch.score >= THRESHOLDS.MEDIUM ? topMatch : null,
    confidence: topMatch ? topMatch.score : 0
  }
}

/**
 * 关键词匹配降级
 */
function _keywordFallback(features, artifacts) {
  const scored = artifacts.map(artifact => {
    const score = _keywordScore(features, artifact)
    return { ...artifact, score }
  })

  scored.sort((a, b) => b.score - a.score)
  const topMatch = scored[0]

  return {
    matches: scored.slice(0, 3),
    topMatch: topMatch && topMatch.score >= THRESHOLDS.MEDIUM ? topMatch : null,
    confidence: topMatch ? topMatch.score : 0
  }
}

/**
 * 调用 embedding API
 */
async function _getEmbedding(text) {
  const apiKey = process.env.DASHSCOPE_API_KEY
  if (!apiKey) return null

  const res = await axios.post(
    'https://dashscope.aliyuncs.com/compatible-mode/v1/embeddings',
    {
      model: 'text-embedding-v3',
      input: text,
      dimensions: 1024
    },
    {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      timeout: 10000
    }
  )

  const data = res && res.data && res.data.data
  return data && data[0] && data[0].embedding ? data[0].embedding : null
}

/**
 * 从数据库加载藏品 embedding 向量（带内存缓存）
 */
async function _loadArtifactEmbeddings(db) {
  const now = Date.now()
  if (_embeddingCache && (now - _cacheLoadTime) < CACHE_TTL) {
    return _embeddingCache
  }

  try {
    const { data } = await db.collection('artifact_embeddings')
      .limit(500)
      .get()

    if (data && data.length > 0) {
      _embeddingCache = data
      _cacheLoadTime = now
      return data
    }
  } catch (err) {
    console.warn('[vector-search] Failed to load embeddings:', err.message)
  }

  return null
}

/**
 * Cosine similarity
 */
function _cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0
  let dotProduct = 0, normA = 0, normB = 0
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  const denominator = Math.sqrt(normA) * Math.sqrt(normB)
  return denominator === 0 ? 0 : dotProduct / denominator
}

/**
 * 构建查询文本
 */
function _buildQueryText(features) {
  const parts = []
  if (features.type) parts.push(features.type)
  if (features.material) parts.push(features.material)
  if (features.dynasty) parts.push(features.dynasty)
  if (features.decoration) parts.push(features.decoration)
  if (features.shape) parts.push(features.shape)
  if (features.description) parts.push(features.description)
  return parts.join('，')
}

/**
 * 关键词评分（降级方案）
 */
function _keywordScore(features, artifact) {
  let score = 0

  // 品类匹配 (0.3)
  if (features.type && artifact.category &&
      (artifact.category.includes(features.type) || features.type.includes(artifact.category))) {
    score += 0.3
  }

  // 材质匹配 (0.15)
  if (features.material && artifact.material &&
      (artifact.material.includes(features.material) || features.material.includes(artifact.material))) {
    score += 0.15
  }

  // 朝代匹配 (0.25)
  if (features.dynasty && artifact.dynasty &&
      (artifact.dynasty.includes(features.dynasty) || features.dynasty.includes(artifact.dynasty))) {
    score += 0.25
  }

  // 纹饰匹配 (0.15)
  if (features.decoration && artifact.description) {
    const decoKeywords = features.decoration.split(/[,，、\s]+/).filter(k => k.length >= 2)
    if (decoKeywords.length > 0) {
      const matchCount = decoKeywords.filter(kw => artifact.description.includes(kw)).length
      score += 0.15 * (matchCount / decoKeywords.length)
    }
  }

  // 名称匹配 (0.15)
  if (features.description && artifact.name && features.description.includes(artifact.name)) {
    score += 0.15
  }

  return score
}

module.exports = { searchArtifacts, THRESHOLDS }
