/**
 * utils/notify.js - 帖子互动订阅消息通知（共享模块）
 *
 * 背景：评论/点赞通知最初只挂在 post-detail 详情页，社区页评论弹窗
 * （主入口）发评论不触发任何通知。抽取为共享模块，两个页面统一调用。
 *
 * 特性：
 * - 自己评论/点赞/回复自己时不通知
 * - 去重：评论通知同帖同人 30 分钟一次；点赞通知同帖同点赞人 24 小时一次
 * - 发送结果（含失败 errCode/errMsg）落库 notifications 集合，管理端可排障
 * - 全部 fire-and-forget：通知失败不影响主流程
 */

const config = require('./config')
const util = require('./util')
const subscribe = require('./subscribe')

// ===== 内部工具 =====

// thing 类型字段截断（微信限制 20 字符，中文字符算 1 个）
function truncateField(str, maxLen) {
  if (!str) return ''
  if (str.length <= maxLen) return str
  return str.slice(0, maxLen - 1) + '…'
}

// 帖子标题（取前 20 字，去掉 #标签）
function getPostTitle(content) {
  if (!content) return '帖子'
  const cleaned = content.replace(/#[^\s#]+/g, '').trim()
  return truncateField(cleaned, 20) || '帖子'
}

// 按模板字段映射构造 data（字段名以公众平台模板详情为准，在 config.subscribeTemplateFields 配置）
function buildTemplateData(templateKey, values) {
  const fields = (config.subscribeTemplateFields || {})[templateKey] || ['thing1', 'thing2', 'time3']
  const data = {}
  fields.forEach((field, i) => {
    if (values[i] !== undefined && values[i] !== null) {
      data[field] = { value: String(values[i]) }
    }
  })
  return data
}

// 发送结果落库（成功用于去重；失败带 errCode/errMsg 便于排障）
async function recordNotification(postId, type, toOpenid, fromOpenid, extra = {}) {
  try {
    const db = wx.cloud.database()
    await db.collection('notifications').add({
      data: {
        postId,
        type,
        toOpenid,
        fromOpenid: fromOpenid || '',
        templateId: extra.templateId || '',
        errCode: extra.errCode || 0,
        errMsg: extra.errMsg || '',
        createTime: db.serverDate()
      }
    })
  } catch (err) {
    // 表不存在或权限不足时记录会失败，输出日志便于排障
    console.error('[notify.record] 写入失败', err.errCode, err.errMsg || err.message)
  }
}

// 统一发送入口：成功/失败都落库
async function sendAndRecord({ postId, type, toOpenid, fromOpenid, templateId, data, page }) {
  try {
    const result = await wx.cloud.callFunction({
      name: 'sendSubscribeMessage',
      data: {
        openid: toOpenid,
        templateId,
        data,
        page,
        miniprogramState: subscribe.getMiniprogramState()
      }
    })

    if (result.result && result.result.success) {
      recordNotification(postId, type, toOpenid, fromOpenid, { templateId })
    } else {
      const r = result.result || {}
      console.warn(`[notify.${type}] 发送失败`, r.errCode, r.errMsg)
      recordNotification(postId, type + '_failed', toOpenid, fromOpenid, {
        templateId, errCode: r.errCode || 0, errMsg: r.errMsg || 'unknown'
      })
    }
  } catch (err) {
    // callFunction 本身失败（如 sendSubscribeMessage 未部署 FUNCTION_NOT_FOUND）
    console.error(`[notify.${type}] 调用失败`, err.errCode, err.errMsg || err.message)
    recordNotification(postId, type + '_failed', toOpenid, fromOpenid, {
      templateId, errCode: err.errCode || -1, errMsg: err.errMsg || err.message || 'callFunction fail'
    })
  }
}

// ===== 对外接口 =====

/**
 * 有人评论帖子 → 通知帖子作者
 * 去重：同帖同作者 30 分钟内只通知一次（只统计发送成功的）
 */
async function notifyPostAuthorOnComment({ post, postId, content, myOpenid }) {
  console.log('[notify] 触发评论通知', { postId, to: post && post._openid, from: myOpenid })
  if (!post || !post._openid) {
    console.warn('[notify] 跳过：帖子缺少 _openid', post && Object.keys(post))
    return
  }
  if (post._openid === myOpenid) {
    console.log('[notify] 跳过：自己评论自己不通知')
    return
  }

  const templateId = config.subscribeTemplates.comment || config.subscribeTemplates.commentReply
  if (!templateId) return

  // 去重：30 分钟内已通知过则跳过
  try {
    const db = wx.cloud.database()
    const recent = await db.collection('notifications')
      .where({
        postId,
        toOpenid: post._openid,
        type: 'first_reply',
        createTime: db.command.gte(new Date(Date.now() - 30 * 60 * 1000))
      })
      .count()
    if (recent.total > 0) {
      console.log('[notify] 跳过：30 分钟内已通知过该作者')
      return
    }
  } catch (err) {
    // notifications 表可能不存在或无权限，跳过去重直接发送
    console.warn('[notify] 去重查询失败，直接发送', err.errCode, err.errMsg || err.message)
  }

  await sendAndRecord({
    postId,
    type: 'first_reply',
    toOpenid: post._openid,
    fromOpenid: myOpenid || '',
    templateId,
    data: buildTemplateData('comment', [
      getPostTitle(post.content),
      truncateField(content, 20),
      util.formatTime(new Date())
    ]),
    page: `/pages/post-detail/post-detail?id=${postId}`
  })
}

/**
 * 有人回复某条评论 → 通知被回复的评论者
 */
async function notifyCommentAuthorOnReply({ post, postId, replyTo, content, myOpenid }) {
  if (!replyTo || !replyTo._openid) return
  if (replyTo._openid === myOpenid) return // 自己回复自己不通知

  const templateId = config.subscribeTemplates.commentReply
  if (!templateId) return

  await sendAndRecord({
    postId,
    type: 'reply',
    toOpenid: replyTo._openid,
    fromOpenid: myOpenid || '',
    templateId,
    data: buildTemplateData('commentReply', [
      getPostTitle(post && post.content),
      truncateField(content, 20),
      util.formatTime(new Date())
    ]),
    page: `/pages/post-detail/post-detail?id=${postId}`
  })
}

/**
 * 有人点赞帖子 → 通知帖子作者
 * 去重：同一点赞者对同一帖子 24 小时内只通知一次
 */
async function notifyPostAuthorOnLike({ post, postId, myOpenid, nickName }) {
  if (!post || !post._openid) return
  if (post._openid === myOpenid) return // 自己点赞自己不通知

  const templateId = config.subscribeTemplates.like
  if (!templateId) return

  try {
    const db = wx.cloud.database()
    const recent = await db.collection('notifications')
      .where({
        postId,
        type: 'like',
        toOpenid: post._openid,
        fromOpenid: myOpenid,
        createTime: db.command.gte(new Date(Date.now() - 24 * 60 * 60 * 1000))
      })
      .count()
    if (recent.total > 0) return
  } catch (err) {
    // notifications 表可能不存在，跳过去重直接发送
  }

  await sendAndRecord({
    postId,
    type: 'like',
    toOpenid: post._openid,
    fromOpenid: myOpenid,
    templateId,
    // 点赞模板字段语义：name1=点赞人昵称 thing2=被赞内容 time3=点赞时间
    data: buildTemplateData('like', [
      truncateField(nickName || '邻居', 10),
      getPostTitle(post.content),
      util.formatTime(new Date())
    ]),
    page: `/pages/post-detail/post-detail?id=${postId}`
  })
}

module.exports = {
  notifyPostAuthorOnComment,
  notifyCommentAuthorOnReply,
  notifyPostAuthorOnLike
}
