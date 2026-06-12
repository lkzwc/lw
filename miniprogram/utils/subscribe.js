/**
 * utils/subscribe.js - 订阅消息囤票公共模块
 *
 * 微信订阅消息机制：一次授权 = 一次发送配额（"票"）
 * 用户授权后，服务端可向该用户发一条订阅消息；用完需再次授权
 *
 * 简化策略：所有交互场景统一调用 requestSubscribe()，
 * 一次弹窗同时请求所有模板授权。
 * 微信自身通过"总是保持以上选择，不再询问"管理弹窗频率。
 */

const config = require('./config')
const util = require('./util')

/**
 * 请求订阅授权（囤票）
 * 一次弹窗请求所有已配置的模板，用户勾选"不再询问"后静默处理
 */
function requestSubscribe() {
  const templates = config.subscribeTemplates
  const validTmplIds = Object.values(templates).filter(id => id && id.trim())
  if (validTmplIds.length === 0) return

  wx.requestSubscribeMessage({
    tmplIds: validTmplIds,
    success: (res) => {
      validTmplIds.forEach(tmplId => {
        if (res[tmplId] === 'accept') {
          recordSubscription(tmplId)
        }
      })
    },
    fail: (err) => {
      console.error('[requestSubscribe] 请求订阅授权失败', err)
      // errCode 20004 = 用户关闭了"总是询问"，引导去设置页
      if (err.errCode === 20004) {
        showSubscribeSettingGuide()
      }
    }
  })
}

/**
 * 记录用户订阅授权到 subscriptions 表（用于统计）
 */
async function recordSubscription(templateId) {
  try {
    const db = wx.cloud.database()
    await db.collection('subscriptions').add({
      data: {
        templateId,
        type: 'subscribe',
        acceptTime: db.serverDate(),
        used: false
      }
    })
  } catch (err) {
    console.error('[recordSubscription] 记录失败', err)
  }
}

/**
 * 用户关闭了"总是询问"，引导去设置页重新开启
 */
function showSubscribeSettingGuide() {
  wx.showModal({
    title: '开启消息通知',
    content: '您已关闭通知授权，如需接收评论回复通知，请在设置中开启',
    confirmText: '去设置',
    cancelText: '暂不',
    success: (res) => {
      if (res.confirm) {
        wx.openSetting()
      }
    }
  })
}

/**
 * 发送活动报名通知给发起人
 * @param {object} params
 * @param {string} params.creatorOpenid - 活动发起人 openid
 * @param {string} params.activityId - 活动 ID
 * @param {string} params.activityTitle - 活动标题
 * @param {string} params.joinerName - 报名人昵称
 */
function sendActivityJoinNotification(params) {
  const { creatorOpenid, activityId, activityTitle, joinerName } = params
  const templateId = config.subscribeTemplates.activityJoin
  if (!templateId || !creatorOpenid) return

  wx.cloud.callFunction({
    name: 'sendSubscribeMessage',
    data: {
      openid: creatorOpenid,
      templateId,
      data: {
        thing1: { value: activityTitle },
        thing2: { value: joinerName || '邻居' },
        time3: { value: util.formatTime(new Date()) }
      },
      page: `/pages/activity-detail/activity-detail?id=${activityId}`
    }
  }).catch(err => {
    console.warn('[subscribe] 活动报名通知发送失败', err)
  })
}

module.exports = {
  requestSubscribe,
  recordSubscription,
  showSubscribeSettingGuide,
  sendActivityJoinNotification
}
