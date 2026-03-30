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

// 成就定义
const ACHIEVEMENTS = [
  { id: 'first_discovery', name: '初次探索', desc: '识别第一件藏品', condition: stamps => stamps.length >= 1, icon: '🔍' },
  { id: 'curious_10', name: '好奇宝宝', desc: '识别10件藏品', condition: stamps => stamps.length >= 10, icon: '🧐' },
  { id: 'bronze_master', name: '青铜器大师', desc: '识别10件青铜器', condition: stamps => stamps.filter(s => s && s.category && s.category.includes('青铜器')).length >= 10, icon: '🏆' },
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
  const { data: allStamps } = await db.collection('passport_stamps')
    .where({ openid })
    .get()

  const newAchievements = _checkNewAchievements(openid, allStamps)

  return {
    success: true,
    duplicate: false,
    totalStamps: allStamps.length,
    newAchievements
  }
}

async function getPassport(openid) {
  // 获取所有印章
  const { data: stamps } = await db.collection('passport_stamps')
    .where({ openid })
    .orderBy('timestamp', 'desc')
    .get()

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

  // 计算成就
  const achievements = ACHIEVEMENTS.map(a => ({
    id: a.id,
    name: a.name,
    desc: a.desc,
    icon: a.icon,
    unlocked: a.condition(stamps, 100) // 假设每馆 100 件
  }))

  return {
    success: true,
    totalStamps: stamps.length,
    byMuseum,
    achievements
  }
}

async function getTimeline(openid, date) {
  const targetDate = date || new Date().toISOString().slice(0, 10)

  const { data: records } = await db.collection('identification_history')
    .where({ openid, date: targetDate })
    .orderBy('timestamp', 'asc')
    .get()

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

function _checkNewAchievements(openid, stamps) {
  const newlyUnlocked = []
  for (const a of ACHIEVEMENTS) {
    if (a.condition(stamps, 100)) {
      newlyUnlocked.push({ id: a.id, name: a.name, icon: a.icon })
    }
  }
  return newlyUnlocked
}
