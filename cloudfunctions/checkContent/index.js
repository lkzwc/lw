// 云函数：内容安全检测
// cloudfunctions/checkContent/index.js
const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

// errCode 87014 = 内容含敏感信息（微信官方定义）
const SENSITIVE_ERR_CODE = 87014

exports.main = async (event, context) => {
  // 输入校验
  if (!event.content || typeof event.content !== 'string') {
    return { errCode: -1, errMsg: '缺少 content 参数或类型不正确' }
  }

  // msgSecCheck 有长度上限，超长内容截断后再检测
  // （此前超长直接返回 errCode:-1，前端会按"服务异常"放行，等于没检测）
  const content = event.content.length > 4500 ? event.content.slice(0, 4500) : event.content

  try {
    const result = await cloud.openapi.security.msgSecCheck({
      content: content
    })

    // errCode === 0 表示内容安全；非 0 表示可能有问题
    if (result.errCode === 0) {
      return { safe: true }
    }
    // 部分 SDK 版本直接返回 87014 而非抛异常
    if (result.errCode === SENSITIVE_ERR_CODE) {
      return { safe: false, sensitive: true }
    }
    // 其他非零 errCode 视为服务异常，放行
    return { safe: true, error: true, errMsg: result.errMsg }
  } catch (err) {
    // SDK 对敏感内容抛异常时，errCode 为 87014
    const code = err.errCode || err.code
    if (code === SENSITIVE_ERR_CODE) {
      return { safe: false, sensitive: true }
    }

    // 其他错误（网络、权限、服务不可用等）→ 放行，避免误报
    console.error('内容安全检测异常（非敏感）:', err.errCode, err.message)
    return { safe: true, error: true, errMsg: err.message || '检测服务异常' }
  }
}