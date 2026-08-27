/**
 * utils/subscribe.js - 订阅消息囤票公共模块
 *
 * 微信订阅消息机制：一次授权 = 一次发送配额（"票"）
 * 用户授权后，服务端可向该用户发一条订阅消息；用完需再次授权
 *
 * 简化策略：分场景按需调用 requestSubscribe(keys)，
 * 每个场景只请求后续自己用得上的模板，避免骚扰。
 */

const config = require('./config')
const util = require('./util')

/**
 * 请求订阅授权（囤票）—— 分场景按需请求
 *
 * 微信规则：wx.requestSubscribeMessage 一次最多 3 个模板 ID，超限整批失败不弹窗。
 * 注意：wx.requestSubscribeMessage 只能由用户点击动作直接触发，
 * 放在 await 之后或 onLoad/onShow 里调用都会失败（can only be invoked by user TAP gesture）。
 * 因此所有囤票调用都必须放在 tap 处理函数的同步开头。
 *
 * 场景映射：
 *   发帖成功（点击发布时）      → ['like', 'comment']               作者收点赞/评论通知
 *   发表评论（点击发送时）      → ['commentReply']                  评论者收回复通知
 *   点击首页公告               → ['noticePublish']                 收社区公告
 *   发布活动（点击提交时）      → ['activityJoin']                  发起人收报名通知
 *   活动报名（点击报名时）      → ['activityReminder', 'activityCancel']  报名者收提醒/取消通知
 *
 * @param {string[]} keys - config.subscribeTemplates 里的模板 key
 */
function requestSubscribe(keys) {
  const templates = config.subscribeTemplates
  const validTmplIds = (Array.isArray(keys) ? keys : [])
    .map(k => templates[k])
    .filter(id => id && id.trim())
  if (validTmplIds.length === 0) return

  // 按 3 个一组切分（微信限制 tmplIds 最多 3 个）
  const chunks = []
  for (let i = 0; i < validTmplIds.length; i += 3) {
    chunks.push(validTmplIds.slice(i, i + 3))
  }

  // 一组完成后再请求下一组，避免并发调用被系统丢弃
  const requestChunk = (index) => {
    if (index >= chunks.length) return
    const tmplIds = chunks[index]

    wx.requestSubscribeMessage({
      tmplIds,
      success: (res) => {
        tmplIds.forEach(tmplId => {
          if (res[tmplId] === 'accept') {
            recordSubscription(tmplId)
          } else if (res[tmplId] === 'reject') {
            console.warn('[requestSubscribe] 用户拒绝了模板', tmplId)
          }
        })
      },
      fail: (err) => {
        // 常见 errCode：
        // 20001 = 模板 ID 无效（模板未添加到该小程序，或 ID 不属于当前 appid）
        // 20004 = 用户关闭了"总是询问"总开关
        console.error('[requestSubscribe] 请求失败 errCode=' + err.errCode, err.errMsg, 'tmplIds=', tmplIds)
        if (err.errCode === 20004) {
          showSubscribeSettingGuide()
        }
      },
      complete: () => {
        requestChunk(index + 1)
      }
    })
  }

  requestChunk(0)
}

/**
 * 获取当前小程序版本对应的 miniprogramState
 * 订阅消息跳转版本必须与接收者使用的版本一致，否则可能收不到/打不开
 * develop → developer（开发版）  trial → trial（体验版）  release → formal（正式版）
 */
function getMiniprogramState() {
  try {
    const envVersion = wx.getAccountInfoSync().miniProgram.envVersion
    if (envVersion === 'develop') return 'developer'
    if (envVersion === 'trial') return 'trial'
    return 'formal'
  } catch (err) {
    return 'formal'
  }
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
      page: `/pages/activity-detail/activity-detail?id=${activityId}`,
      miniprogramState: getMiniprogramState()
    }
  }).catch(err => {
    console.warn('[subscribe] 活动报名通知发送失败', err)
  })
}

module.exports = {
  requestSubscribe,
  recordSubscription,
  showSubscribeSettingGuide,
  getMiniprogramState,
  sendActivityJoinNotification
}
