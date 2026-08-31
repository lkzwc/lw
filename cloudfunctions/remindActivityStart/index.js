// 云函数：活动开始提醒（定时触发）
// cloudfunctions/remindActivityStart/index.js
//
// 触发方式：定时触发器，每天 08:00（北京时间）执行一次
//
// 逻辑：
//   1. 查询 date = 今天 且 status = 'active' 且未提醒过（reminderSent != true）的活动
//   2. 对每个活动复用 notifyActivityUsers 云函数，向所有报名用户（joinedBy）推送提醒
//      —— 票据查询、发送、used 标记全部由 notifyActivityUsers 处理
//   3. 推送后给活动标记 reminderSent: true，保证同一天不重复提醒
//
// 注意：活动只有日期粒度（无具体时分），因此采用"当天早上提醒"策略
//
// ⚠️ TEMPLATE_ID 必须与 miniprogram/utils/config.js 中
//    subscribeTemplates.activityReminder 保持一致

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const _ = db.command

// 活动开始提醒模板 ID（与 config.js subscribeTemplates.activityReminder 一致）
const TEMPLATE_ID = 'EDz2mEuqrk8K95WNtJXngqI5_7LHv3G9wNqWk3ypG44'

// thing 类型字段截断（微信限制 20 字符）
function truncate(str, maxLen = 20) {
  if (!str) return ''
  const s = String(str)
  return s.length > maxLen ? s.slice(0, maxLen - 1) + '…' : s
}

// 北京时间今日日期串 YYYY-MM-DD（容器时区不确定，显式 +8 兜底）
function todayStr() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

exports.main = async () => {
  if (!TEMPLATE_ID) {
    return { success: false, errMsg: '未配置活动提醒模板 ID' }
  }

  const today = todayStr()
  console.log(`[remindActivityStart] 扫描 ${today} 的活动`)

  try {
    // 1. 查今天的进行中且未提醒的活动（单次最多 100 条，社区场景够用）
    const res = await db.collection('activities')
      .where({
        date: today,
        status: 'active',
        reminderSent: _.neq(true)
      })
      .limit(100)
      .get()

    const activities = res.data || []
    console.log(`[remindActivityStart] 找到 ${activities.length} 个待提醒活动`)

    if (activities.length === 0) {
      return { success: true, date: today, total: 0, results: [] }
    }

    // 2. 逐个活动复用 notifyActivityUsers 推送（串行，避免并发打满配额）
    const results = []
    for (const activity of activities) {
      try {
        // 查发起人昵称（主理人字段）
        let creatorName = '活动发起人'
        try {
          const u = await db.collection('users')
            .where({ _openid: activity._openid })
            .field({ nickName: true })
            .limit(1)
            .get()
          if (u.data[0] && u.data[0].nickName) creatorName = u.data[0].nickName
        } catch (e) { /* 查不到用默认 */ }

        const pushRes = await cloud.callFunction({
          name: 'notifyActivityUsers',
          data: {
            activityId: activity._id,
            templateId: TEMPLATE_ID,
            // 活动开始模板：活动名称 thing1 / 开始时间 date5 / 结束时间 date6 / 活动地点 thing8 / 主理人 thing10
            // （活动只有日期粒度，结束时间用同日兜底）
            data: {
              thing1: { value: truncate(activity.title) },
              date5: { value: activity.date || today },
              date6: { value: activity.date || today },
              thing8: { value: truncate(activity.location || '详见活动页') },
              thing10: { value: truncate(creatorName, 10) }
            },
            page: `/pages/activity-detail/activity-detail?id=${activity._id}`
          }
        })

        const r = pushRes.result || {}
        results.push({
          activityId: activity._id,
          title: activity.title,
          total: r.total || 0,
          sent: r.sent || 0,
          failed: r.failed || 0
        })
        console.log(`[remindActivityStart] 「${activity.title}」推送完成: ${r.sent || 0}/${r.total || 0}`)

        // 3. 标记已提醒（无论推送结果如何，当天不再重复提醒）
        await db.collection('activities').doc(activity._id).update({
          data: { reminderSent: true }
        })
      } catch (err) {
        console.error(`[remindActivityStart] 活动 ${activity._id} 提醒失败:`, err.message)
        results.push({ activityId: activity._id, title: activity.title, error: err.message })
      }
    }

    const totalSent = results.reduce((sum, r) => sum + (r.sent || 0), 0)
    console.log(`[remindActivityStart] 完成: ${activities.length} 个活动，共发送 ${totalSent} 条`)

    return { success: true, date: today, total: activities.length, totalSent, results }
  } catch (err) {
    console.error('[remindActivityStart] 执行失败', err)
    return { success: false, errMsg: err.message || err.errMsg }
  }
}
