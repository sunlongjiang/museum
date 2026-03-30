/**
 * 藏品数据导入脚本
 * 用法: node scripts/import-artifacts.js
 *
 * 将 data/artifacts.json 中的藏品数据导入微信云数据库 artifacts 集合
 * 需要先安装: npm install
 */
let cloud
try {
  cloud = require('wx-server-sdk')
} catch (err) {
  console.error('缺少依赖 wx-server-sdk。请先在项目根目录运行: npm install')
  process.exit(1)
}
const fs = require('fs')
const path = require('path')

const env = resolveCloudEnv()
cloud.init({ env })
const db = cloud.database()

function resolveCloudEnv() {
  if (process.env.CLOUD_ENV) {
    return process.env.CLOUD_ENV
  }

  const appJsPath = path.join(__dirname, '..', 'miniprogram', 'app.js')
  const content = fs.readFileSync(appJsPath, 'utf-8')
  const match = content.match(/env:\s*['"]([^'"]+)['"]/)

  if (match && match[1]) {
    return match[1]
  }

  throw new Error('未找到云开发环境 ID。请先在 miniprogram/app.js 中配置 env，或设置 CLOUD_ENV 环境变量。')
}

async function verifyDatabaseAccess() {
  try {
    await db.collection('artifacts')
      .where({ artifact_id: '__preflight__' })
      .count()
  } catch (err) {
    const message = err && err.message ? err.message : String(err)

    if (message.includes('missing secretId or secretKey of tencent cloud')) {
      throw new Error([
        '未检测到腾讯云访问凭据，无法从本地 Node 脚本连接云数据库。',
        '请先在当前终端设置 TENCENTCLOUD_SECRETID、TENCENTCLOUD_SECRETKEY，并在有临时令牌时一并设置 TENCENTCLOUD_SESSIONTOKEN，然后重新执行：',
        'node scripts/import-artifacts.js'
      ].join('\n'))
    }

    throw err
  }
}

async function importArtifacts() {
  const dataPath = path.join(__dirname, '..', 'data', 'artifacts.json')
  const artifacts = JSON.parse(fs.readFileSync(dataPath, 'utf-8'))

  console.log(`Using cloud env: ${env}`)
  console.log(`Importing ${artifacts.length} artifacts...`)

  await verifyDatabaseAccess()

  let success = 0
  let skipped = 0

  for (const artifact of artifacts) {
    try {
      // 检查是否已存在
      const existing = await db.collection('artifacts')
        .where({ artifact_id: artifact.artifact_id })
        .count()

      if (existing.total > 0) {
        console.log(`  [SKIP] ${artifact.name} (already exists)`)
        skipped++
        continue
      }

      await db.collection('artifacts').add({ data: artifact })
      console.log(`  [OK] ${artifact.name}`)
      success++
    } catch (err) {
      console.error(`  [FAIL] ${artifact.name}: ${err.message}`)
    }
  }

  console.log(`\nDone: ${success} imported, ${skipped} skipped, ${artifacts.length - success - skipped} failed`)
}

importArtifacts().catch(console.error)
