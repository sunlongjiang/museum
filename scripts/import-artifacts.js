/**
 * 藏品数据导入脚本
 * 用法: node scripts/import-artifacts.js
 *
 * 将 data/artifacts.json 中的藏品数据导入微信云数据库 artifacts 集合
 * 需要先安装: npm install wx-server-sdk
 */
const cloud = require('wx-server-sdk')
const fs = require('fs')
const path = require('path')

cloud.init({ env: process.env.CLOUD_ENV || 'your-env-id' })
const db = cloud.database()

async function importArtifacts() {
  const dataPath = path.join(__dirname, '..', 'data', 'artifacts.json')
  const artifacts = JSON.parse(fs.readFileSync(dataPath, 'utf-8'))

  console.log(`Importing ${artifacts.length} artifacts...`)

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
