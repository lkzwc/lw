// 云函数：公告发布 - 批量推送订阅消息
// cloudfunctions/sendBatchNotice/index.js

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const _ = db.command

/**
 * 公告发布时批量推送订阅消息
 *
 * @param {string} templateId - 公告通知模板 ID（必填）
 * @param {string} noticeId - 公告 ID（必填，用于消息跳转）
 * @param {object} data - 模板数据（必填），如：
 *   { thing1: { value: '公告标题' }, thing2: { value: '公告摘要' }, time3: { value: '2024-01-01 12:00' } }
 * @param {string} page - 跳转页面路径（可选，默认跳公告详情页）
 *
 * 流程：
 *   1. 查询 subscriptions 中持有该模板且未使用的票据
 *   2. 并行调用 subscribeMessage.send 逐个推送
 *   3. 推送成功的标记 used=true
 *   4. 返回推送统计
 */
exports.main = async (event, context) => {
  const { templateId, noticeId, data, page } = event

  // 参数校验
  if (!templateId) {
    return { success: false, errMsg: '缺少 templateId' }
  }
  if (!noticeId) {
    return { success: false, errMsg: '缺少 noticeId' }
  }
  if (!data || typeof data !== 'object') {
    return { success: false, errMsg: '缺少 data' }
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

  const jumpPage = page || `/pages/notice-detail/notice-detail?id=${noticeId}`

  try {
    // 1. 查询所有持有该模板票据且未使用的订阅记录
    //    分批拉取（get 限制单次 100 条）
    const allTickets = []
    const BATCH = 100
    let hasMore = true

    while (hasMore) {
      const res = await db.collection('subscriptions')
        .where({
          templateId: templateId,
          used: _.neq(true)
        })
        .skip(allTickets.length)
        .limit(BATCH)
        .get()

      allTickets.push(...res.data)
      hasMore = res.data.length === BATCH
    }

    if (allTickets.length === 0) {
      return { success: true, total: 0, sent: 0, failed: 0, msg: '无订阅用户，跳过推送' }
    }

    // 按用户去重：同一用户对同一模板可能囤有多张票，
    // 每条公告只给每个用户发一条（取一张票），避免重复打扰
    const seenOpenids = new Set()
    const tickets = allTickets.filter(t => {
      if (seenOpenids.has(t._openid)) return false
      seenOpenids.add(t._openid)
      return true
    })

    // 2. 并行推送（每批最多 20 条并发，避免触发云函数并发限制）
    const CONCURRENT = 20
    let sent = 0
    let failed = 0
    const failedDetails = []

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
          }).then(() => ({ ticketId: ticket._id, openid: ticket._openid, ok: true }))
            .catch(err => ({ ticketId: ticket._id, openid: ticket._openid, ok: false, errCode: err.errCode, errMsg: err.errMsg }))
        )
      )

      for (const result of results) {
        const info = result.status === 'fulfilled' ? result.value : { ok: false, errMsg: result.reason }

        if (info.ok) {
          sent++
          // 3. 标记票据已使用
          db.collection('subscriptions').doc(info.ticketId).update({
            data: { used: true, usedTime: db.serverDate(), usedFor: noticeId }
          }).catch(() => {}) // 静默失败，不影响推送统计
        } else {
          failed++
          // 43101 = 用户未授权/已撤销授权：票据永久不可用，
          // 标记失效，避免每次推送都重试同一批"死票"
          if (info.errCode === 43101) {
            db.collection('subscriptions').doc(info.ticketId).update({
              data: { used: true, usedTime: db.serverDate(), usedFor: 'invalid_43101' }
            }).catch(() => {})
          } else {
            failedDetails.push({ openid: info.openid, errCode: info.errCode, errMsg: info.errMsg })
          }
        }
      }
    }

    console.log(`[sendBatchNotice] 公告 ${noticeId} 推送完成: 总计 ${allTickets.length}, 成功 ${sent}, 失败 ${failed}`)

    return {
      success: true,
      total: allTickets.length,
      sent,
      failed,
      failedDetails: failedDetails.slice(0, 10) // 只返回前 10 条失败详情
    }
  } catch (err) {
    console.error('[sendBatchNotice] 执行失败', err)
    return { success: false, errMsg: err.message || err.errMsg }
  }
}
