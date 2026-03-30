# Design System — 识宝

## Product Context
- **What this is:** AI 博物馆导览伴侣，拍照识别文物 + AI 对话探索
- **Who it's for:** 博物馆观众，特别是带娃家长、学生、文化爱好者
- **Space/industry:** 博物馆智慧导览 / 文化科技
- **Project type:** WeChat Mini Program (移动端原生)

## Aesthetic Direction
- **Direction:** Luxury/Refined + 东方文化气质
- **Decoration level:** Intentional — 金色线条和暖色背景区分层次，留白为主
- **Mood:** 像在一个灯光温暖的展厅里，有一位懂行的朋友在身边。高级但不冷淡，专业但不学术。
- **Anti-patterns:** 不用通用 SaaS 蓝色调，不用紫色渐变，不用 3 列卡片网格

## Typography
- **Display/Hero:** System Bold (PingFang SC / 思源黑体) — 40rpx, font-weight: 700
- **Section title:** System SemiBold — 32rpx / 28rpx, font-weight: 600
- **Body:** System Regular — 28rpx, line-height: 1.8
- **Secondary:** 26rpx, color: #666666
- **Caption/Label:** 24rpx / 22rpx, color: #999999
- **Loading:** 系统字体，无需加载。微信小程序不支持自定义字体引入。
- **Scale:** 22 → 24 → 26 → 28 → 32 → 40 (rpx)

## Color
- **Approach:** Restrained — 金色为唯一强调色，其余全部是中性色
- **Primary:** #8B6914 (古铜金) — 品牌色，按钮、标签、强调
- **Primary Light:** #F5EFE0 — 推荐标签背景、hover 态
- **Primary Dark:** #6B5010 — pressed 态
- **Background Page:** #F7F5F0 (暖米色) — 页面底色
- **Background Card:** #FFFFFF — 卡片、气泡、弹窗
- **Text Primary:** #1A1A1A — 标题、正文
- **Text Secondary:** #666666 — 辅助说明
- **Text Tertiary:** #999999 — 提示、标注
- **Border:** #F0EDE6 — 分割线、卡片边框
- **Success:** #07C160 — 微信绿，操作成功
- **Warning:** #E6A23C — AI 推测标注、低匹配度
- **Error:** #E34D59 — 错误提示
- **Poster Background:** #1A1A1A — 海报深色模式

## Spacing
- **Base unit:** 8rpx
- **Density:** Comfortable
- **Scale:**
  - 2xs: 4rpx (紧凑间隙)
  - xs: 8rpx (图标与文字间距)
  - sm: 16rpx (元素内间距)
  - md: 24rpx (段落间距)
  - lg: 32rpx (区块内边距)
  - xl: 48rpx (区块间距)
  - 2xl: 80rpx (页面级留白)

## Layout
- **Approach:** Grid-disciplined — 单列为主，750rpx 宽度
- **Content padding:** 32rpx (左右)
- **Card padding:** 32rpx (内边距)
- **Border radius:**
  - sm: 6rpx (标签、小按钮)
  - md: 8rpx (卡片、推荐条)
  - lg: 16rpx (对话气泡、结果区)
  - xl: 32rpx (圆角标签)
  - full: 50% (头像、图标)
- **Bottom bar:** 固定定位，80rpx 高，safe-area-inset-bottom 适配
- **Image area:** 500rpx 高，全宽，aspectFill

## Motion
- **Approach:** Intentional — 只用有意义的动画
- **Transitions:**
  - 识别过程步骤淡入: opacity 0→1, 400ms ease-in
  - 结果卡片滑入: translateY 300ms ease-out
  - 光标闪烁: blink 800ms step-end infinite
  - 加载脉冲: stepPulse 1.5s ease-in-out infinite
  - 引导遮罩: 3s 自动序列，点击消失
- **Feedback:**
  - 识别成功: wx.vibrateShort({ type: 'medium' })
  - 按钮点击: opacity 0.7 (active 态)

## Component Patterns
- **Action bar:** 固定底部，flex 布局，均分按钮
- **Result card:** 白色背景 + 圆角 16rpx，包含标题/标签/内容
- **Chat bubble:** 用户右对齐 #ECEAE4 背景，AI 左对齐白色背景
- **Tag:** 金色文字 + 浅金背景 + 圆角 32rpx
- **Loading:** 分步文字序列（非旋转图标），金色圆点脉冲
- **Empty state:** 居中图标 + 引导文字 + CTA 按钮
- **Recommend card:** 200rpx 宽，横滑，浅金背景 + 边框

## Decisions Log
| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-03-30 | 初始设计系统创建 | 基于已有代码的博物馆金色调设计语言，由 /design-consultation 系统化 |
| 2026-03-30 | 匹配阈值更新为 0.85/0.60 | 配合向量搜索的 cosine similarity 评分范围 |
| 2026-03-30 | 深色海报模式 #1A1A1A | 分享海报需要高级感，区别于日常浅色 UI |
| 2026-03-30 | 分步过程可视化 | 将等待焦虑转化为"观看 AI 思考"，核心体验差异点 |
