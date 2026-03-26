/**
 * Tests for identify cloud function — JSON parsing + result assembly
 */

// Mock wx-server-sdk
jest.mock('wx-server-sdk', () => {
  const mockDb = {
    collection: jest.fn(() => ({
      add: jest.fn().mockResolvedValue({ _id: 'test' }),
      where: jest.fn().mockReturnThis(),
      count: jest.fn().mockResolvedValue({ total: 0 })
    }))
  }
  return {
    init: jest.fn(),
    DYNAMIC_CURRENT_ENV: 'test-env',
    database: jest.fn(() => mockDb),
    getWXContext: jest.fn(() => ({ OPENID: 'test-openid' })),
    downloadFile: jest.fn().mockResolvedValue({
      fileContent: Buffer.from('fake-image-data')
    }),
    deleteFile: jest.fn().mockResolvedValue({})
  }
})

// Mock shared modules
jest.mock('../identify/shared/llm-client', () => ({
  callVision: jest.fn()
}))
jest.mock('../identify/shared/vector-search', () => ({
  searchArtifacts: jest.fn(),
  THRESHOLDS: { HIGH: 0.7, MEDIUM: 0.5 }
}))

const { main } = require('../identify/index')
const { callVision } = require('../identify/shared/llm-client')
const { searchArtifacts } = require('../identify/shared/vector-search')

describe('identify cloud function', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('returns high-confidence match', async () => {
    callVision.mockResolvedValue({
      text: '{"type":"青铜器","material":"青铜","dynasty":"商代","decoration":"兽面纹","shape":"鼎","description":"大型青铜鼎"}'
    })
    searchArtifacts.mockResolvedValue({
      topMatch: {
        artifact_id: 'ngb-001', name: '后母戊鼎', dynasty: '商代晚期',
        category: '青铜器/礼器', material: '青铜', description: '最重的青铜器'
      },
      confidence: 0.85,
      matches: []
    })

    const result = await main({ fileID: 'cloud://test/img.jpg' }, {})
    expect(result.success).toBe(true)
    expect(result.matched).toBe(true)
    expect(result.confidence).toBe(0.85)
    expect(result.artifact.name).toBe('后母戊鼎')
  })

  test('returns uncertain match for medium confidence', async () => {
    callVision.mockResolvedValue({
      text: '{"type":"青铜器","material":"青铜","dynasty":"商代","decoration":"","shape":"","description":"青铜器物"}'
    })
    searchArtifacts.mockResolvedValue({
      topMatch: { artifact_id: 'ngb-001', name: '后母戊鼎', dynasty: '商代晚期', category: '青铜器/礼器' },
      confidence: 0.6,
      matches: [
        { artifact_id: 'ngb-001', name: '后母戊鼎', dynasty: '商代晚期', score: 0.6 },
        { artifact_id: 'ngb-002', name: '四羊方尊', dynasty: '商代晚期', score: 0.55 }
      ]
    })

    const result = await main({ fileID: 'cloud://test/img.jpg' }, {})
    expect(result.success).toBe(true)
    expect(result.uncertain).toBe(true)
    expect(result.candidates).toHaveLength(2)
  })

  test('returns no-match for low confidence', async () => {
    callVision.mockResolvedValue({
      text: '{"type":"玉器","material":"白玉","dynasty":"清代","decoration":"","shape":"","description":"白玉饰品"}'
    })
    searchArtifacts.mockResolvedValue({
      topMatch: null,
      confidence: 0.3,
      matches: []
    })

    const result = await main({ fileID: 'cloud://test/img.jpg' }, {})
    expect(result.success).toBe(true)
    expect(result.matched).toBe(false)
  })

  test('handles LLM failure gracefully', async () => {
    callVision.mockRejectedValue(new Error('API timeout'))

    const result = await main({ fileID: 'cloud://test/img.jpg' }, {})
    expect(result.success).toBe(false)
    expect(result.error).toBe('identify_failed')
  })

  test('handles non-artifact image (type=unknown)', async () => {
    callVision.mockResolvedValue({
      text: '{"type":"unknown","description":"无法识别为文物"}'
    })

    const result = await main({ fileID: 'cloud://test/img.jpg' }, {})
    expect(result.success).toBe(true)
    expect(result.matched).toBe(false)
    expect(result.message).toContain('未能识别')
  })

  test('handles malformed JSON from LLM', async () => {
    callVision.mockResolvedValue({
      text: 'This is not JSON at all, just text about artifacts.'
    })

    const result = await main({ fileID: 'cloud://test/img.jpg' }, {})
    expect(result.success).toBe(true)
    expect(result.matched).toBe(false)
  })

  test('handles JSON embedded in text', async () => {
    callVision.mockResolvedValue({
      text: '根据分析，这件文物的特征如下：\n{"type":"青铜器","material":"青铜","dynasty":"西周","decoration":"窃曲纹","shape":"簋","description":"西周青铜簋"}\n以上是我的分析结果。'
    })
    searchArtifacts.mockResolvedValue({
      topMatch: { artifact_id: 'ngb-003', name: '颂簋', dynasty: '西周晚期', category: '青铜器/礼器' },
      confidence: 0.75,
      matches: []
    })

    const result = await main({ fileID: 'cloud://test/img.jpg' }, {})
    expect(result.success).toBe(true)
    expect(result.matched).toBe(true)
    expect(result.features.type).toBe('青铜器')
  })
})
