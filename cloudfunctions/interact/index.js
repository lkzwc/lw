// 云函数：用户互动操作统一入口
// cloudfunctions/interact/index.js
//
// 背景：
//   posts/skills/discussions/activities 等集合权限为「所有人可读、仅创建者可写」，
//   普通用户在客户端直接更新他人文档（点赞 likedBy、评论计数、投票、报名等）
//   会因权限不足失败（-502003 permission denied）。
//   这些互动操作统一收进本云函数，由服务端写库（云函数不受集合权限限制）。
//
// 安全说明：
//   - openid 一律取自 cloud.getWXContext()，客户端传的不作数
//   - 昵称/头像服务端从 users 集合回源，防止伪造他人身份
//   - 所有操作校验目标文档存在且未删除
//
// action 清单：
//   likePost            { postId }                        → { isLiked, likeCount }
//   addComment          { postId, content, parentId?, replyToName? } → { comment }
//   likeSkill           { skillId }                       → { isLiked, likeCount }
//   viewSkill           { skillId }                       → {}
//   sendDiscussMessage  { discussId, msg: { content, replyToName? } } → {}
//   vote                { discussId, type: 'approve'|'reject' } → { voted }
//   joinActivity        { activityId }                    → { joined: true }
//   cancelJoinActivity  { activityId }                    → { joined: false }
//   addTimelineComment  { timelineId, content }           → { comment }

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const _ = db.command

// 从 users 集合回源用户昵称/头像（防伪造）
async function getUserBrief(openid) {
  try {
    const res = await db.collection('users')
      .where({ _openid: openid })
      .field({ nickName: true, avatarUrl: true })
      .limit(1)
      .get()
    const u = res.data[0] || {}
    return { nickName: u.nickName || '邻居', avatar: u.avatarUrl || '' }
  } catch (err) {
    return { nickName: '邻居', avatar: '' }
  }
}

// 服务端封禁校验：封禁用户仅可浏览，禁止一切互动写操作
// （客户端 checkBanned 只是 UI 层拦截，可被绕过，这里兜底）
// 查询失败时放行（不误伤正常用户，宁可漏判不可误判）
async function isUserBanned(openid) {
  try {
    const res = await db.collection('users')
      .where({ _openid: openid })
      .field({ isBanned: true })
      .limit(1)
      .get()
    return !!(res.data[0] && res.data[0].isBanned)
  } catch (err) {
    console.warn('[interact] 封禁校验查询失败，放行', err.message)
    return false
  }
}

// 通用：取文档并校验未删除
async function getActiveDoc(collection, id, errLabel) {
  if (!id || typeof id !== 'string') {
    return { error: `缺少 ${errLabel} ID` }
  }
  const doc = await db.collection(collection).doc(id).get().catch(() => null)
  if (!doc || !doc.data) {
    return { error: `${errLabel}不存在` }
  }
  if (doc.data.status && doc.data.status === 'deleted') {
    return { error: `${errLabel}已删除` }
  }
  return { data: doc.data }
}

// ===== 帖子点赞 / 取消点赞 =====
async function likePost(openid, postId) {
  const { data: post, error } = await getActiveDoc('posts', postId, '帖子')
  if (error) return { success: false, errMsg: error }

  const likedBy = post.likedBy || []
  const liked = likedBy.includes(openid)

  await db.collection('posts').doc(postId).update({
    data: { likedBy: liked ? _.pull(openid) : _.addToSet(openid), updateTime: db.serverDate() }
  })

  // 读取操作后的真实状态
  const updated = await db.collection('posts').doc(postId).field({ likedBy: true }).get()
  const arr = (updated.data && updated.data.likedBy) || []
  return { success: true, isLiked: arr.includes(openid), likeCount: arr.length }
}

// ===== 发布评论（写 comments 集合 + 帖子计数 +1） =====
async function addComment(openid, event) {
  const { postId, parentId = null, replyToName = '' } = event
  const content = (event.content || '').trim()
  if (!content) return { success: false, errMsg: '评论内容不能为空' }
  if (content.length > 1000) return { success: false, errMsg: '评论内容过长' }

  const { error } = await getActiveDoc('posts', postId, '帖子')
  if (error) return { success: false, errMsg: error }

  const user = await getUserBrief(openid)
  const now = Date.now()

  const newComment = {
    postId,
    _openid: openid,
    nickName: user.nickName,
    avatar: user.avatar,
    content,
    parentId,
    replyToName,
    time: now,
    status: 'active',
    createTime: db.serverDate()
  }

  const res = await db.collection('comments').add({ data: newComment })

  // 帖子评论计数 +1（两步非原子，极端情况下容忍计数轻微漂移）
  await db.collection('posts').doc(postId).update({
    data: { commentCount: _.inc(1), updateTime: db.serverDate() }
  })

  return { success: true, comment: { ...newComment, _id: res._id } }
}

// ===== 技能点赞 / 取消点赞 =====
async function likeSkill(openid, skillId) {
  const { data: skill, error } = await getActiveDoc('skills', skillId, '内容')
  if (error) return { success: false, errMsg: error }

  const likedBy = skill.likedBy || []
  const liked = likedBy.includes(openid)

  await db.collection('skills').doc(skillId).update({
    data: { likedBy: liked ? _.pull(openid) : _.addToSet(openid), updateTime: db.serverDate() }
  })

  const updated = await db.collection('skills').doc(skillId).field({ likedBy: true }).get()
  const arr = (updated.data && updated.data.likedBy) || []
  return { success: true, isLiked: arr.includes(openid), likeCount: arr.length }
}

// ===== 技能浏览量 +1（容错，失败不影响主流程） =====
async function viewSkill(skillId) {
  try {
    await db.collection('skills').doc(skillId).update({
      data: { viewCount: _.inc(1) }
    })
  } catch (err) {
    console.warn('[interact.viewSkill] 失败', err.message)
  }
  return { success: true }
}

// ===== 议事厅发消息 =====
async function sendDiscussMessage(openid, event) {
  const { discussId } = event
  const msg = event.msg || {}
  const content = (msg.content || '').trim()
  if (!content) return { success: false, errMsg: '消息内容不能为空' }
  if (content.length > 500) return { success: false, errMsg: '消息内容过长' }

  const { data: topic, error } = await getActiveDoc('discussions', discussId, '议题')
  if (error) return { success: false, errMsg: error }
  // 议题到期拒收（服务端兜底，前端也有拦截）
  if (topic.endDate && topic.endDate > 0 && Date.now() >= topic.endDate) {
    return { success: false, errMsg: '该议题已过期' }
  }

  const user = await getUserBrief(openid)

  const newMsg = {
    time: Date.now(),
    userId: openid,
    nickName: user.nickName,
    avatar: user.avatar,
    content,
    replyToName: (msg.replyToName || '').slice(0, 20)
  }

  await db.collection('discussions').doc(discussId).update({
    data: {
      messages: _.push([newMsg]),
      commentCount: _.inc(1),
      updateTime: db.serverDate()
    }
  })

  return { success: true }
}

// ===== 议事厅投票（原子条件更新，防重复计票） =====
async function vote(openid, event) {
  const { discussId, type } = event
  if (type !== 'approve' && type !== 'reject') {
    return { success: false, errMsg: '投票类型不合法' }
  }

  const { data: topic, error } = await getActiveDoc('discussions', discussId, '议题')
  if (error) return { success: false, errMsg: error }
  if (topic.endDate && topic.endDate > 0 && Date.now() >= topic.endDate) {
    return { success: false, errMsg: '该议题已过期，无法投票' }
  }
  if (topic.vote && topic.vote.deadlineTs && Date.now() >= topic.vote.deadlineTs) {
    return { success: false, errMsg: '投票已截止' }
  }

  const incField = type === 'approve' ? 'voteApprove' : 'voteReject'
  // 仅当 votedUsers 不含该用户时才写入；updated=0 表示已投过
  // （条件带 _id 唯一锁定一条记录，服务端 where 批量更新无影响）
  const res = await db.collection('discussions')
    .where({ _id: discussId, votedUsers: _.nin([openid]) })
    .update({
      data: { [incField]: _.inc(1), votedUsers: _.addToSet(openid), updateTime: db.serverDate() }
    })

  return { success: true, voted: res.stats.updated > 0 }
}

// ===== 活动报名 =====
async function joinActivity(openid, activityId) {
  const { data: activity, error } = await getActiveDoc('activities', activityId, '活动')
  if (error) return { success: false, errMsg: error }

  const joinedBy = activity.joinedBy || []
  if (joinedBy.includes(openid)) return { success: true, joined: false, reason: 'already' }

  // 状态校验：已取消的活动不可报名
  if (activity.status && activity.status !== 'active') {
    return { success: false, errMsg: '活动已取消，无法报名' }
  }

  // 时间校验：已过期的活动不可报名（北京时间）
  const todayStr = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
  if (activity.date && activity.date < todayStr) {
    return { success: false, errMsg: '活动已结束，无法报名' }
  }

  // 人数上限校验
  if (activity.maxCount && (activity.joinCount || 0) >= activity.maxCount) {
    return { success: false, errMsg: '活动名额已满' }
  }

  await db.collection('activities').doc(activityId).update({
    data: { joinedBy: _.addToSet(openid), joinCount: _.inc(1), updateTime: db.serverDate() }
  })

  return { success: true, joined: true }
}

// ===== 取消活动报名 =====
async function cancelJoinActivity(openid, activityId) {
  const { data: activity, error } = await getActiveDoc('activities', activityId, '活动')
  if (error) return { success: false, errMsg: error }

  const joinedBy = activity.joinedBy || []
  if (!joinedBy.includes(openid)) return { success: true, joined: true, reason: 'not_joined' }

  await db.collection('activities').doc(activityId).update({
    data: { joinedBy: _.pull(openid), joinCount: _.inc(-1), updateTime: db.serverDate() }
  })

  return { success: true, joined: false }
}

// ===== 时间线评论（内嵌在 timeline 文档里，可能是他人发布，客户端无权更新） =====
async function addTimelineComment(openid, event) {
  const { timelineId } = event
  const content = (event.content || '').trim()
  if (!content) return { success: false, errMsg: '评论内容不能为空' }
  if (content.length > 1000) return { success: false, errMsg: '评论内容过长' }

  const { error } = await getActiveDoc('timeline', timelineId, '内容')
  if (error) return { success: false, errMsg: error }

  const user = await getUserBrief(openid)
  const now = Date.now()
  const newComment = {
    _id: now.toString() + '_' + Math.random().toString(36).substring(2, 10) + Math.random().toString(36).substring(2, 10),
    _openid: openid,
    nickName: user.nickName,
    avatar: user.avatar,
    content,
    time: now
  }

  await db.collection('timeline').doc(timelineId).update({
    data: {
      comments: _.push([newComment]),
      commentCount: _.inc(1),
      updateTime: db.serverDate()
    }
  })

  return { success: true, comment: newComment }
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) {
    return { success: false, errMsg: '用户未登录' }
  }

  const { action } = event || {}

  // 封禁用户禁止一切互动写操作（viewSkill 是被动浏览计数，不拦截）
  if (action !== 'viewSkill' && await isUserBanned(OPENID)) {
    return { success: false, errMsg: '账号已被限制，无法操作' }
  }

  try {
    switch (action) {
      case 'likePost': return await likePost(OPENID, event.postId)
      case 'addComment': return await addComment(OPENID, event)
      case 'likeSkill': return await likeSkill(OPENID, event.skillId)
      case 'viewSkill': return await viewSkill(event.skillId)
      case 'sendDiscussMessage': return await sendDiscussMessage(OPENID, event)
      case 'vote': return await vote(OPENID, event)
      case 'joinActivity': return await joinActivity(OPENID, event.activityId)
      case 'cancelJoinActivity': return await cancelJoinActivity(OPENID, event.activityId)
      case 'addTimelineComment': return await addTimelineComment(OPENID, event)
      default: return { success: false, errMsg: '未知操作: ' + action }
    }
  } catch (err) {
    console.error(`[interact.${action}] 失败`, err)
    return { success: false, errMsg: err.errMsg || err.message || '操作失败，请重试' }
  }
}
