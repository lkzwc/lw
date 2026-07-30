// 云函数：统一的管理操作入口
// cloudfunctions/adminOperation/index.js
//
// 为什么需要它：
//   小程序前端代码运行在用户手机上，可以被抓包/篡改，前端的 isAdmin 判断
//   只能用来"藏入口"，不能当安全屏障。云函数运行在微信服务器上，这里的
//   OPENID 由微信认证、无法伪造，所以所有"需要确认管理员身份"的写操作
//   都必须在这里做服务端鉴权。
//
// 调用方式：
//   wx.cloud.callFunction({
//     name: 'adminOperation',
//     data: { action: 'deletePost', payload: { postId: 'xxx' } }
//   })
//
// 返回格式：{ success: true, ... } 或 { success: false, errMsg: '原因' }

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()

// ========== 权限校验 ==========

// 校验调用者是管理员（users 集合 isAdmin 标记，首个注册用户自动是管理员）
async function requireAdmin(openid) {
  const res = await db.collection('users')
    .where({ _openid: openid, isAdmin: true })
    .count()
  if (res.total === 0) {
    throw new Error('无权限：仅管理员可执行此操作')
  }
}

// 校验调用者是管理员 或 指定集合记录的创建者（用于时间线状态流转）
async function requireAdminOrCreator(openid, collection, docId) {
  const doc = await db.collection(collection).doc(docId).get()
  if (doc.data._openid === openid) return // 创建者本人，放行
  await requireAdmin(openid) // 否则必须是管理员
}

// ========== 各操作实现（payload 来自前端，全部当作不可信输入处理） ==========

const ACTIONS = {
  // 删除帖子（软删除）
  deletePost: async ({ postId }) => {
    if (!postId) throw new Error('缺少 postId')
    await db.collection('posts').doc(postId).update({
      data: { status: 'deleted', updateTime: db.serverDate() }
    })
    return {}
  },

  // 删除技能（软删除）
  deleteSkill: async ({ skillId }) => {
    if (!skillId) throw new Error('缺少 skillId')
    await db.collection('skills').doc(skillId).update({
      data: { status: 'deleted', updateTime: db.serverDate() }
    })
    return {}
  },

  // 编辑技能（字段白名单，防止越权写入其他字段）
  updateSkill: async ({ skillId, data }) => {
    if (!skillId || !data) throw new Error('缺少参数')
    const allowed = ['title', 'category', 'price', 'unit', 'description', 'phone', 'showHome']
    const safeData = {}
    allowed.forEach(k => { if (data[k] !== undefined) safeData[k] = data[k] })
    safeData.updateTime = db.serverDate()
    await db.collection('skills').doc(skillId).update({ data: safeData })
    return {}
  },

  // 删除拼车（软删除）
  deleteCarpool: async ({ carpoolId }) => {
    if (!carpoolId) throw new Error('缺少 carpoolId')
    await db.collection('carpools').doc(carpoolId).update({
      data: { status: 'deleted', updateTime: db.serverDate() }
    })
    return {}
  },

  // 删除活动（软删除）
  deleteActivity: async ({ activityId }) => {
    if (!activityId) throw new Error('缺少 activityId')
    await db.collection('activities').doc(activityId).update({
      data: { status: 'deleted', updateTime: db.serverDate() }
    })
    return {}
  },

  // 封禁/解封用户
  banUser: async ({ userId, isBanned }, openid) => {
    if (!userId) throw new Error('缺少 userId')
    // 防止管理员误封自己导致失去管理入口
    const target = await db.collection('users').doc(userId).get()
    if (target.data._openid === openid && isBanned) {
      throw new Error('不能封禁自己')
    }
    await db.collection('users').doc(userId).update({
      data: { isBanned: !!isBanned, updateTime: db.serverDate() }
    })
    return {}
  },

  // 新增公告
  createNotice: async ({ title, content, status }) => {
    if (!title || !title.trim()) throw new Error('缺少标题')
    if (!content || !content.trim()) throw new Error('缺少内容')
    const res = await db.collection('notices').add({
      data: {
        title: title.trim(),
        content: content.trim(),
        status: status === 'active' ? 'active' : 'draft',
        createTime: db.serverDate(),
        updateTime: db.serverDate()
      }
    })
    return { noticeId: res._id }
  },

  // 编辑公告（字段白名单）
  updateNotice: async ({ noticeId, data }) => {
    if (!noticeId || !data) throw new Error('缺少参数')
    const safeData = {}
    if (data.title !== undefined) safeData.title = String(data.title).trim()
    if (data.content !== undefined) safeData.content = String(data.content).trim()
    if (data.status !== undefined) safeData.status = data.status === 'active' ? 'active' : 'draft'
    safeData.updateTime = db.serverDate()
    await db.collection('notices').doc(noticeId).update({ data: safeData })
    return {}
  },

  // 删除公告（软删除）
  deleteNotice: async ({ noticeId }) => {
    if (!noticeId) throw new Error('缺少 noticeId')
    await db.collection('notices').doc(noticeId).update({
      data: { status: 'deleted', updateTime: db.serverDate() }
    })
    return {}
  },

  // 时间线状态流转（管理员 或 反馈人本人，在 main 里单独鉴权）
  updateTimelineStatus: async ({ timelineId, status }) => {
    if (!timelineId) throw new Error('缺少 timelineId')
    const allowed = ['pending', 'processing', 'resolved']
    if (!allowed.includes(status)) throw new Error('非法状态值')
    await db.collection('timeline').doc(timelineId).update({
      data: { status, updateTime: db.serverDate() }
    })
    return {}
  }
}

// 不需要"仅管理员"鉴权的 action（改用 管理员或创建者 校验）
const CREATOR_ALLOWED = {
  updateTimelineStatus: (p) => ['timeline', p.timelineId]
}

// ========== 入口 ==========

exports.main = async (event) => {
  const { action, payload = {} } = event
  const { OPENID } = cloud.getWXContext()

  if (!action || !ACTIONS[action]) {
    return { success: false, errMsg: '未知操作: ' + action }
  }

  try {
    // 服务端鉴权（核心：这个判断在用户够不着的服务器上执行）
    if (CREATOR_ALLOWED[action]) {
      const [collection, docId] = CREATOR_ALLOWED[action](payload)
      if (!docId) throw new Error('缺少记录 ID')
      await requireAdminOrCreator(OPENID, collection, docId)
    } else {
      await requireAdmin(OPENID)
    }

    const result = await ACTIONS[action](payload, OPENID)
    console.log(`[adminOperation] ${action} by ${OPENID} 成功`)
    return { success: true, ...result }
  } catch (err) {
    console.warn(`[adminOperation] ${action} by ${OPENID} 失败:`, err.message)
    return { success: false, errMsg: err.message || '操作失败' }
  }
}
