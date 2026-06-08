// utils/systemLog.js - 管理后台操作日志
// 将管理员操作记录到 system_logs 集合，供系统日志页展示

const db = wx.cloud.database()
const _ = db.command

/**
 * 记录一条操作日志
 * @param {object} params
 * @param {string} params.action   - 操作类型：create / update / delete / publish / toggle / login
 * @param {string} params.target   - 目标集合名，如 notices / skills / posts
 * @param {string} params.summary  - 可读摘要，如 "发布公告「小区停水通知」"
 * @param {object} [params.extra]  - 附加信息（可选）
 */
function log(params) {
  const { action, target, summary, extra } = params
  if (!action || !summary) return

  const app = getApp()
  const userInfo = app.globalData.userInfo || {}

  db.collection('system_logs').add({
    data: {
      action,
      target: target || '',
      summary,
      extra: extra || null,
      operator: userInfo.nickName || '管理员',
      operatorOpenid: app.globalData.openid || '',
      createTime: db.serverDate()
    }
  }).catch(err => {
    // 日志写入失败不阻断主流程
    console.warn('[systemLog] 写入失败', err)
  })
}

/**
 * 查询操作日志
 * @param {number} [page=1]
 * @param {number} [pageSize=20]
 * @param {string} [action] - 按操作类型筛选
 * @returns {Promise<{list: Array, total: number, hasMore: boolean}>}
 */
async function getList(page = 1, pageSize = 20, action = '') {
  const skip = (page - 1) * pageSize
  let query = db.collection('system_logs')

  if (action) {
    query = query.where({ action })
  }

  const [countRes, listRes] = await Promise.all([
    query.count(),
    query.orderBy('createTime', 'desc').skip(skip).limit(pageSize).get()
  ])

  return {
    list: listRes.data,
    total: countRes.total,
    hasMore: skip + listRes.data.length < countRes.total
  }
}

/**
 * 查询各操作类型的统计数量
 * @returns {Promise<{total: number, stats: Object}>}
 */
async function getStats() {
  const types = ['create', 'update', 'delete', 'publish', 'toggle']
  const results = await Promise.all(
    types.map(action =>
      db.collection('system_logs').where({ action }).count()
        .then(res => ({ action, count: res.total }))
        .catch(() => ({ action, count: 0 }))
    )
  )
  const stats = {}
  let total = 0
  results.forEach(r => { stats[r.action] = r.count; total += r.count })
  return { total, stats }
}

/**
 * 查询订阅消息统计
 * @returns {Promise<{total, available, used, pushHistory}>}
 */
async function getSubscriptionStats() {
  const [totalRes, usedRes, availableRes] = await Promise.all([
    db.collection('subscriptions').count(),
    db.collection('subscriptions').where({ used: true }).count(),
    db.collection('subscriptions').where({ used: _.neq(true) }).count()
  ])

  // 最近推送记录（从 system_logs 中取 target=subscriptions 的 publish 日志）
  const historyRes = await db.collection('system_logs')
    .where({ action: 'publish', target: 'subscriptions' })
    .orderBy('createTime', 'desc')
    .limit(3)
    .get()

  return {
    total: totalRes.total,
    used: usedRes.total,
    available: availableRes.total,
    pushHistory: historyRes.data
  }
}

// 操作类型 → 中文标签
const ACTION_LABELS = {
  create: '新增',
  update: '编辑',
  delete: '删除',
  publish: '发布',
  toggle: '切换',
  login: '登录'
}

module.exports = {
  log,
  getList,
  getStats,
  getSubscriptionStats,
  ACTION_LABELS
}
