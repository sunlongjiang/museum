/**
 * 护照云函数 — 文化护照集章 + 成就系统
 *
 * 功能:
 *   addStamp — 识别成功后添加印章 (幂等: 同一藏品不重复盖章)
 *   getPassport — 获取护照数据 (印章列表 + 进度 + 成就)
 *   getTimeline — 获取今日时间线
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

// 分页获取所有记录 (微信云数据库单次 .get() 最多返回 20 条)
async function getAll(collection, where, orderBy) {
  const MAX_LIMIT = 20
  const countResult = await collection.where(where).count()
  const total = countResult.total
  const batchTimes = Math.ceil(total / MAX_LIMIT)
  const tasks = []
  for (let i = 0; i < batchTimes; i++) {
    let query = collection.where(where).skip(i * MAX_LIMIT).limit(MAX_LIMIT)
    if (orderBy) query = query.orderBy(orderBy.field, orderBy.order)
    tasks.push(query.get())
  }
  const results = await Promise.all(tasks)
  return results.reduce((acc, cur) => acc.concat(cur.data), [])
}

// 成就定义
const ACHIEVEMENTS = [
  { id: 'first_discovery', name: '初次探索', desc: '识别第一件藏品', condition: stamps => stamps.length >= 1, icon: '🔍' },
  { id: 'curious_10', name: '好奇宝宝', desc: '识别10件藏品', condition: stamps => stamps.length >= 10, icon: '🧐' },
  { id: 'bronze_master', name: '青铜器大师', desc: '识别10件青铜器', condition: stamps => stamps.filter(s => s.category?.includes('青铜器')).length >= 10, icon: '🏆' },
  { id: 'time_traveler', name: '时空旅行者', desc: '识别跨越3个朝代的藏品', condition: stamps => new Set(stamps.map(s => s.dynasty)).size >= 3, icon: '⏳' },
  { id: 'museum_50', name: '半百收藏家', desc: '识别50件藏品', condition: stamps => stamps.length >= 50, icon: '👑' },
  { id: 'complete_museum', name: '博物馆通关', desc: '集齐一个博物馆的所有藏品', condition: (stamps, total) => total > 0 && stamps.length >= total, icon: '🎖️' }
]

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const { action } = event

  switch (action) {
    case 'addStamp':
      return addStamp(openid, event)
    case 'getPassport':
      return getPassport(openid)
    case 'getTimeline':
      return getTimeline(openid, event.date)
    default:
      return { success: false, error: 'invalid_action' }
  }
}

async function addStamp(openid, { artifactId, artifactName, dynasty, category, museumId }) {
  // 幂等检查: 同一用户+同一藏品不重复
  const existing = await db.collection('passport_stamps')
    .where({ openid, artifact_id: artifactId })
    .count()

  if (existing.total > 0) {
    return { success: true, duplicate: true, message: '这件藏品已经在你的护照中了' }
  }

  // 添加印章
  await db.collection('passport_stamps').add({
    data: {
      openid,
      artifact_id: artifactId,
      artifact_name: artifactName,
      dynasty: dynasty || '',
      category: category || '',
      museum_id: museumId || '',
      timestamp: new Date()
    }
  })

  // 检查新解锁的成就
  const allStamps = await getAll(
    db.collection('passport_stamps'),
    { openid }
  )

  const newAchievements = await _checkNewAchievements(openid, allStamps)

  return {
    success: true,
    duplicate: false,
    totalStamps: allStamps.length,
    newAchievements
  }
}

async function getPassport(openid) {
  // 获取所有印章 (分页)
  const stamps = await getAll(
    db.collection('passport_stamps'),
    { openid },
    { field: 'timestamp', order: 'desc' }
  )

  // 按博物馆分组
  const byMuseum = {}
  for (const stamp of stamps) {
    const mid = stamp.museum_id || 'unknown'
    if (!byMuseum[mid]) byMuseum[mid] = []
    byMuseum[mid].push({
      artifact_id: stamp.artifact_id,
      artifact_name: stamp.artifact_name,
      dynasty: stamp.dynasty,
      timestamp: stamp.timestamp
    })
  }

  // 查询各博物馆实际藏品数量
  const museumIds = [...new Set(stamps.map(s => s.museum_id).filter(Boolean))]
  const museumTotals = {}
  for (const mid of museumIds) {
    const countRes = await db.collection('artifacts').where({ museum_id: mid }).count()
    museumTotals[mid] = countRes.total
  }

  // 计算成就 (使用实际博物馆藏品数)
  const achievements = await _evaluateAchievements(stamps, museumTotals)

  return {
    success: true,
    totalStamps: stamps.length,
    byMuseum,
    achievements
  }
}

async function getTimeline(openid, date) {
  const targetDate = date || new Date().toISOString().slice(0, 10)

  const records = await getAll(
    db.collection('identification_history'),
    { openid, date: targetDate },
    { field: 'timestamp', order: 'asc' }
  )

  // 按朝代排序 (从古到今)
  const dynastyOrder = [
    '新石器时代', '夏', '商', '西周', '春秋', '战国',
    '秦', '西汉', '东汉', '三国', '西晋', '东晋',
    '南北朝', '隋', '唐', '五代', '北宋', '南宋',
    '元', '明', '清', '近代', '现代'
  ]

  const sorted = records.sort((a, b) => {
    const aIdx = dynastyOrder.findIndex(d => (a.dynasty || '').includes(d))
    const bIdx = dynastyOrder.findIndex(d => (b.dynasty || '').includes(d))
    return (aIdx === -1 ? 999 : aIdx) - (bIdx === -1 ? 999 : bIdx)
  })

  // 计算时间跨度
  let timeSpan = ''
  if (sorted.length >= 2) {
    const first = sorted[0].dynasty || ''
    const last = sorted[sorted.length - 1].dynasty || ''
    if (first !== last) {
      timeSpan = `今天你穿越了从${first}到${last}的历史`
    }
  }

  return {
    success: true,
    date: targetDate,
    records: sorted,
    count: sorted.length,
    timeSpan
  }
}

async function _checkNewAchievements(openid, stamps) {
  // 获取已解锁的成就
  const existingAchievements = await getAll(
    db.collection('user_achievements'),
    { openid }
  )
  const unlockedIds = new Set(existingAchievements.map(a => a.achievement_id))

  // 查询博物馆藏品总数 (用于 complete_museum)
  const museumIds = [...new Set(stamps.map(s => s.museum_id).filter(Boolean))]
  const museumTotals = {}
  for (const mid of museumIds) {
    const countRes = await db.collection('artifacts').where({ museum_id: mid }).count()
    museumTotals[mid] = countRes.total
  }

  // 检查每个成就
  const newlyUnlocked = []
  for (const a of ACHIEVEMENTS) {
    if (unlockedIds.has(a.id)) continue // 已解锁，跳过

    const isUnlocked = a.id === 'complete_museum'
      ? _checkCompleteMuseum(stamps, museumTotals)
      : a.condition(stamps, 0)

    if (isUnlocked) {
      newlyUnlocked.push({ id: a.id, name: a.name, icon: a.icon })
      // 记录到数据库
      db.collection('user_achievements').add({
        data: { openid, achievement_id: a.id, unlocked_at: new Date() }
      }).catch(err => console.warn('[passport] Failed to save achievement:', err.message))
    }
  }
  return newlyUnlocked
}

function _checkCompleteMuseum(stamps, museumTotals) {
  // 按博物馆分组，检查是否有一个博物馆的藏品被全部收集
  const byMuseum = {}
  for (const s of stamps) {
    const mid = s.museum_id
    if (!mid) continue
    if (!byMuseum[mid]) byMuseum[mid] = new Set()
    byMuseum[mid].add(s.artifact_id)
  }
  for (const [mid, collected] of Object.entries(byMuseum)) {
    const total = museumTotals[mid] || 0
    if (total > 0 && collected.size >= total) return true
  }
  return false
}

async function _evaluateAchievements(stamps, museumTotals) {
  return ACHIEVEMENTS.map(a => {
    const unlocked = a.id === 'complete_museum'
      ? _checkCompleteMuseum(stamps, museumTotals)
      : a.condition(stamps, 0)
    return { id: a.id, name: a.name, desc: a.desc, icon: a.icon, unlocked }
  })
}
