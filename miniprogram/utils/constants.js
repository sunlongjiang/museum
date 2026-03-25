// 设计系统 Token
export const COLORS = {
  primary: '#8B6914',
  primaryLight: '#F5EFE0',
  primaryDark: '#6B5010',
  textPrimary: '#1A1A1A',
  textSecondary: '#666666',
  textTertiary: '#999999',
  success: '#07C160',
  warning: '#E6A23C',
  error: '#E34D59',
  bgPage: '#F7F5F0',
  bgCard: '#FFFFFF',
  posterBg: '#1A1A1A'
}

// 匹配度阈值
export const MATCH_THRESHOLDS = {
  HIGH: 0.7,    // 高置信 → 直接展示
  MEDIUM: 0.5,  // 中置信 → "可能是..."
  LOW: 0.0      // 低置信 → "未能识别"
}

// API 限制
export const LIMITS = {
  MAX_IMAGE_SIZE: 1 * 1024 * 1024, // 1MB
  MAX_CHAT_ROUNDS: 10,
  MAX_DAILY_IDENTIFY: 20,
  CHAT_CONTEXT_WINDOW: 5
}

// 云函数名
export const CLOUD_FN = {
  IDENTIFY: 'identify',
  CHAT: 'chat',
  PASSPORT: 'passport'
}
