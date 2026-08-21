// 云函数：内容安全检测
// cloudfunctions/checkContent/index.js
//
// 策略：优先使用微信内容安全 v2 接口（官方推荐，返回 suggest 风险等级），
//       v2 不可用（如老 appid 未开通）时自动回退 v1 接口。
//       两版接口都异常 → 放行（fail-open，避免服务抖动阻断用户发布）。
//
// 返回约定（前端 util.checkContentSecurity 依赖）：
//   { safe: true }                    → 内容安全
//   { safe: false, sensitive: true }  → 确认违规，拦截
//   { safe: true, error: true, ... }  → 检测服务异常，放行

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

// errCode 87014 = 内容含敏感信息（v1 接口定义）
const SENSITIVE_ERR_CODE = 87014

// v2 场景值：1=资料 2=评论 3=论坛/社区 4=社交日志
// 本项目为社区发帖/评论/留言混合场景，统一用 3（论坛）
const V2_SCENE = 3

/**
 * v2 检测：返回 result.suggest = 'pass' | 'review' | 'risky'
 * 仅 'risky' 拦截；'review'（建议人工复审）当前无复审流程，放行并记日志
 */
async function checkV2(content, openid) {
  const res = await cloud.openapi.security.msgSecCheck({
    version: 2,
    openid: openid,
    scene: V2_SCENE,
    content: content
  })

  const result = res.result || {}
  const suggest = result.suggest || 'pass'

  if (suggest === 'risky') {
    console.warn('[checkContent v2] 命中违规, label:', result.label)
    return { safe: false, sensitive: true, version: 2, label: result.label }
  }

  if (suggest === 'review') {
    console.warn('[checkContent v2] 建议复审（放行）, label:', result.label)
  }

  return { safe: true, version: 2, suggest, label: result.label }
}

/**
 * v1 检测（旧接口，兜底用）
 */
async function checkV1(content) {
  try {
    const result = await cloud.openapi.security.msgSecCheck({
      content: content
    })

    if (result.errCode === 0) {
      return { safe: true, version: 1 }
    }
    if (result.errCode === SENSITIVE_ERR_CODE) {
      return { safe: false, sensitive: true, version: 1 }
    }
    // 其他非零 errCode 视为服务异常，放行
    return { safe: true, version: 1, error: true, errMsg: result.errMsg }
  } catch (err) {
    const code = err.errCode || err.code
    if (code === SENSITIVE_ERR_CODE) {
      return { safe: false, sensitive: true, version: 1 }
    }
    throw err
  }
}

exports.main = async (event, context) => {
  // 输入校验
  if (!event.content || typeof event.content !== 'string') {
    return { errCode: -1, errMsg: '缺少 content 参数或类型不正确' }
  }

  // msgSecCheck 有长度上限，超长内容截断后再检测
  const content = event.content.length > 4500 ? event.content.slice(0, 4500) : event.content

  const { OPENID } = cloud.getWXContext()

  // 优先 v2
  try {
    return await checkV2(content, OPENID)
  } catch (err) {
    console.warn('[checkContent] v2 调用失败，尝试回退 v1:', err.errCode, err.message)
  }

  // 回退 v1
  try {
    return await checkV1(content)
  } catch (err) {
    console.error('[checkContent] v1/v2 均不可用，放行:', err.errCode, err.message)
    return { safe: true, error: true, errMsg: err.message || '检测服务异常' }
  }
}
