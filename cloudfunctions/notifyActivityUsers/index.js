// 云函数：活动取消时批量通知已报名用户
// cloudfunctions/notifyActivityUsers/index.js

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()

/**
 * 通知已报名用户（活动取消等场景）
 *
 * @param {string} activityId - 活动 ID（必填）
 * @param {string} templateId - 消息模板 ID（必填）
 * @param {object} data - 模板数据（必填）
 * @param {string} page - 跳转页面路径（可选）
 *
 * 流程：
 *   1. 查询活动的 joinedBy 列表（已报名用户 openid）
 *   2. 查询这些用户持有的该模板未使用票据
 *   3. 并行发送订阅消息
 *   4. 推送成功的标记票据 used=true
 *   5. 返回推送统计
 */
exports.main = async (event, context) => {
  const { activityId, templateId, data, page } = event

  // 参数校验
  if (!activityId || typeof activityId !== 'string') {
    return { success: false, errMsg: '缺少 activityId 参数' }
  }
  if (!templateId || typeof templateId !== 'string') {
    return { success: false, errMsg: '缺少 templateId 参数' }
  }
  if (!data || typeof data !== 'object') {
    return { success: false, errMsg: '缺少 data 参数' }
  }

  // 字段长度保护：thing 限 20 字符，name 限 10 字符
  for (const key of Object.keys(data)) {
    if (!data[key] || typeof data[key].value !== 'string') continue
    if (key.startsWith('thing') && data[key].value.length > 20) {
      data[key].value = data[key].value.slice(0, 19) + '…'
    }
    if (key.startsWith('name') && data[key].value.length > 10) {
      data[key].value = data[key].value.slice(0, 9) + '…'
    }
  }

  const jumpPage = page || `/pages/activity-detail/activity-detail?id=${activityId}`

  try {
    // 1. 查询活动的报名用户列表
    const activityRes = await db.collection('activities').doc(activityId).get()
    const joinedBy = activityRes.data.joinedBy || []

    if (joinedBy.length === 0) {
      return { success: true, total: 0, sent: 0, failed: 0, msg: '无报名用户' }
    }

    // 2. 查询这些用户持有的该模板未使用票据
    const ticketRes = await db.collection('subscriptions')
      .where({
        templateId: templateId,
        used: db.command.neq(true),
        _openid: db.command.in(joinedBy)
      })
      .get()

    if (ticketRes.data.length === 0) {
      return { success: true, total: 0, sent: 0, failed: 0, msg: '报名用户无可用订阅票据' }
    }

    // 按用户去重：同一用户可能囤有多张票，一次通知只发一条
    const seenOpenids = new Set()
    const tickets = ticketRes.data.filter(t => {
      if (seenOpenids.has(t._openid)) return false
      seenOpenids.add(t._openid)
      return true
    })

    // 3. 并行推送（每批最多 20 条并发）
    const CONCURRENT = 20
    let sent = 0
    let failed = 0

    for (let i = 0; i < tickets.length; i += CONCURRENT) {
      const batch = tickets.slice(i, i + CONCURRENT)

      const results = await Promise.allSettled(
        batch.map(ticket =>
          cloud.openapi.subscribeMessage.send({
            touser: ticket._openid,
            templateId: templateId,
            page: jumpPage,
            data: data,
            miniprogramState: 'formal'
          }).then(() => ({ ticketId: ticket._id, ok: true }))
            .catch(err => ({ ticketId: ticket._id, ok: false, errCode: err.errCode, errMsg: err.errMsg }))
        )
      )

      // 收集票据状态更新，统一 await 避免云函数提前终止
      const markUsedPromises = []
      for (const result of results) {
        const info = result.status === 'fulfilled' ? result.value : { ok: false, errMsg: result.reason }

        if (info.ok) {
          sent++
          markUsedPromises.push(
            db.collection('subscriptions').doc(info.ticketId).update({
              data: { used: true, usedTime: db.serverDate(), usedFor: activityId }
            }).catch(() => {})
          )
        } else {
          failed++
          // 43101 = 用户未授权/已撤销：票据永久不可用，标记失效避免反复重试死票
          if (info.errCode === 43101) {
            markUsedPromises.push(
              db.collection('subscriptions').doc(info.ticketId).update({
                data: { used: true, usedTime: db.serverDate(), usedFor: 'invalid_43101' }
              }).catch(() => {})
            )
          }
        }
      }
      await Promise.all(markUsedPromises)
    }

    console.log(`[notifyActivityUsers] 活动 ${activityId} 推送完成: 报名 ${joinedBy.length} 人, 有票 ${tickets.length} 张, 成功 ${sent}, 失败 ${failed}`)

    return {
      success: true,
      joinedCount: joinedBy.length,
      total: tickets.length,
      sent,
      failed
    }
  } catch (err) {
    console.error('[notifyActivityUsers] 执行失败', err)
    return { success: false, errMsg: err.message || err.errMsg }
  }
}
