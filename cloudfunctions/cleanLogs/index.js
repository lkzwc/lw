// 云函数：定期清理过期的系统日志和已使用的订阅票据
// cloudfunctions/cleanLogs/index.js

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const _ = db.command

/**
 * 清理过期数据
 *
 * @param {number} [retentionDays=180] - 保留天数，默认 180 天（6 个月）
 *
 * 清理范围：
 *   1. system_logs 中超过保留期的记录
 *   2. subscriptions 中已使用且超过保留期的票据
 *
 * 注意：云数据库单次 remove 最多删 100 条，需要循环清理
 */
exports.main = async (event) => {
  // 权限校验：仅管理员可手动触发清理（参考 initDatabase 的鉴权模式）
  const { OPENID } = cloud.getWXContext()
  try {
    const userCountRes = await db.collection('users').count()
    if (userCountRes.total > 0) {
      const adminRes = await db.collection('users')
        .where({ _openid: OPENID, isAdmin: true })
        .count()
      if (adminRes.total === 0) {
        return { success: false, errMsg: '仅管理员可执行日志清理' }
      }
    }
  } catch (e) {
    // users 集合不存在（全新环境）→ 放行，清理空集合无副作用
  }

  const retentionDays = event.retentionDays || 180
  const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)

  console.log(`[cleanLogs] 开始清理，保留 ${retentionDays} 天，截止日期: ${cutoffDate.toISOString()}`)

  let logsRemoved = 0
  let subsRemoved = 0

  try {
    // 1. 清理过期的系统日志
    logsRemoved = await batchRemove('system_logs', {
      createTime: _.lt(cutoffDate)
    }, 'system_logs')

    // 2. 清理已使用且过期的订阅票据（未使用的不删，即使很老）
    subsRemoved = await batchRemove('subscriptions', {
      used: true,
      usedTime: _.lt(cutoffDate)
    }, 'subscriptions')

    const result = {
      success: true,
      retentionDays,
      cutoffDate: cutoffDate.toISOString(),
      logsRemoved,
      subsRemoved,
      totalRemoved: logsRemoved + subsRemoved
    }

    console.log(`[cleanLogs] 清理完成: 日志 ${logsRemoved} 条, 票据 ${subsRemoved} 条`)
    return result
  } catch (err) {
    console.error('[cleanLogs] 清理失败', err)
    return { success: false, errMsg: err.message || err.errMsg, logsRemoved, subsRemoved }
  }
}

/**
 * 批量删除满足条件的记录（每次最多 100 条，循环直到没有匹配）
 */
async function batchRemove(collection, condition, label) {
  let total = 0
  const MAX_BATCH = 100

  while (true) {
    const res = await db.collection(collection)
      .where(condition)
      .limit(MAX_BATCH)
      .get()

    if (res.data.length === 0) break

    const ids = res.data.map(doc => doc._id)
    // 逐条删除（云数据库不支持批量 remove by ids）
    const results = await Promise.allSettled(
      ids.map(id => db.collection(collection).doc(id).remove())
    )

    const removed = results.filter(r => r.status === 'fulfilled').length
    total += removed

    console.log(`[cleanLogs] ${label}: 本批删除 ${removed}/${ids.length}，累计 ${total}`)

    // 单批一条都没删掉（权限/配额异常等），继续循环会死循环，直接中断
    if (removed === 0) {
      console.warn(`[cleanLogs] ${label}: 本批删除全部失败，中断清理`)
      break
    }

    if (res.data.length < MAX_BATCH) break
  }

  return total
}
