/**
 * Tests for vector-search.js — artifact matching score calculation
 */

// Mock wx-server-sdk
jest.mock('wx-server-sdk', () => {
  const mockDb = {
    collection: jest.fn(),
    command: {}
  }
  return {
    init: jest.fn(),
    database: jest.fn(() => mockDb),
    DYNAMIC_CURRENT_ENV: 'test-env',
    _mockDb: mockDb
  }
})

const cloud = require('wx-server-sdk')
const { searchArtifacts, THRESHOLDS } = require('../shared/vector-search')

describe('THRESHOLDS', () => {
  test('HIGH is 0.7', () => {
    expect(THRESHOLDS.HIGH).toBe(0.7)
  })

  test('MEDIUM is 0.5', () => {
    expect(THRESHOLDS.MEDIUM).toBe(0.5)
  })
})

describe('searchArtifacts', () => {
  const sampleArtifacts = [
    {
      artifact_id: 'ngb-001',
      name: '后母戊鼎',
      dynasty: '商代晚期',
      category: '青铜器/礼器',
      material: '青铜',
      description: '世界上最重的青铜器，重达832.84公斤。鼎身有兽面纹装饰。'
    },
    {
      artifact_id: 'ngb-005',
      name: '人面鱼纹彩陶盆',
      dynasty: '新石器时代',
      category: '陶器/彩陶',
      material: '陶',
      description: '距今约6000年的仰韶文化彩陶。盆内壁绘有人面鱼纹图案。'
    }
  ]

  function setupMockDb(artifacts) {
    const mockCollection = {
      where: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      count: jest.fn().mockResolvedValue({ total: artifacts.length }),
      get: jest.fn().mockResolvedValue({ data: artifacts })
    }
    cloud._mockDb.collection.mockReturnValue(mockCollection)
    return mockCollection
  }

  test('returns empty result for empty collection', async () => {
    setupMockDb([])
    const result = await searchArtifacts({ type: '青铜器' })
    expect(result.matches).toEqual([])
    expect(result.topMatch).toBeNull()
    expect(result.confidence).toBe(0)
  })

  test('matches artifact by type + dynasty + material', async () => {
    setupMockDb(sampleArtifacts)
    const result = await searchArtifacts({
      type: '青铜器',
      dynasty: '商代',
      material: '青铜',
      decoration: '兽面纹',
      description: ''
    })
    expect(result.topMatch).not.toBeNull()
    expect(result.topMatch.artifact_id).toBe('ngb-001')
    expect(result.confidence).toBeGreaterThanOrEqual(THRESHOLDS.HIGH)
  })

  test('returns top-3 candidates', async () => {
    setupMockDb(sampleArtifacts)
    const result = await searchArtifacts({ type: '器' })
    expect(result.matches.length).toBeLessThanOrEqual(3)
  })

  test('returns null topMatch for low confidence', async () => {
    setupMockDb(sampleArtifacts)
    const result = await searchArtifacts({
      type: '玉器',
      dynasty: '清代',
      material: '白玉'
    })
    // Neither artifact matches well
    if (result.confidence < THRESHOLDS.MEDIUM) {
      expect(result.topMatch).toBeNull()
    }
  })

  test('filters by museumId when provided', async () => {
    const mockCollection = setupMockDb(sampleArtifacts)
    await searchArtifacts({ type: '青铜器' }, 'national-museum')
    expect(mockCollection.where).toHaveBeenCalledWith(
      expect.objectContaining({ museum_id: 'national-museum' })
    )
  })

  test('handles missing feature fields gracefully', async () => {
    setupMockDb(sampleArtifacts)
    // Partial features — should not throw
    const result = await searchArtifacts({ type: '陶器' })
    expect(result).toHaveProperty('matches')
    expect(result).toHaveProperty('confidence')
  })
})
