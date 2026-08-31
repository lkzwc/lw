// 云函数：发布类操作统一入口
// cloudfunctions/publish/index.js
//
// 背景：
//   帖子/技能/拼车/活动/议题/时间线的创建此前由客户端直写数据库。
//   集合权限「仅创建者可写」意味着任何登录用户都能 add 新文档，
//   客户端的封禁拦截和内容检测都可被绕过（改包/开发者工具直调 SDK）。
//   创建操作统一收进本云函数，服务端强制：封禁校验 → 内容安全检测 → 白名单入库。
//
// 安全说明：
//   - openid 一律取自 cloud.getWXContext()，客户端传的不作数
//   - 昵称/头像服务端从 users 集合回源，防止伪造身份
//   - 字段白名单入库，客户端传的多余字段（如 likeCount、status）直接丢弃
//   - 图片仅接受 cloud:// 开头的云存储 fileID
//
// action 清单：
//   createPost        { content, tag?, tags?, images? }                    → { id }
//   createSkill       { title, category, description?, price?, phone, images? } → { id }
//   createCarpool     { type, start, end, timeStr?, schedule?, seats?, phone }  → { id }
//   createActivity    { title, date, time?, location, desc, maxCount?, images? } → { id }
//   createDiscussion  { title, description, endDate? }                     → { id }
//   createTimeline    { type, phase?, desc, images? }                      → { id }

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()

// ===== 通用工具 =====

// 服务端封禁校验：封禁用户禁止一切发布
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
    console.warn('[publish] 封禁校验查询失败，放行', err.message)
    return false
  }
}

// 从 users 集合回源用户昵称/头像（防伪造）
async function getUserBrief(openid) {
  try {
    const res = await db.collection('users')
      .where({ _openid: openid })
      .field({ nickName: true, avatarUrl: true })
      .limit(1)
      .get()
    const u = res.data[0] || {}
    return { nickName: u.nickName || '邻居', avatarUrl: u.avatarUrl || '' }
  } catch (err) {
    return { nickName: '邻居', avatarUrl: '' }
  }
}

// ===== 服务端内容安全检测（与 checkContent 云函数同策略：v2 优先，v1 兜底，故障放行） =====

const SENSITIVE_ERR_CODE = 87014 // v1 接口定义的违规错误码
const V2_SCENE = 3 // 论坛/社区场景

async function checkContentSafe(content, openid) {
  if (!content) return true
  // msgSecCheck 有长度上限，超长截断
  const text = content.length > 4500 ? content.slice(0, 4500) : content

  // 优先 v2
  try {
    const res = await cloud.openapi.security.msgSecCheck({
      version: 2,
      openid,
      scene: V2_SCENE,
      content: text
    })
    const result = res.result || {}
    if ((result.suggest || 'pass') === 'risky') {
      console.warn('[publish] v2 命中违规, label:', result.label)
      return false
    }
    return true
  } catch (err) {
    console.warn('[publish] v2 调用失败，尝试回退 v1:', err.errCode, err.message)
  }

  // 回退 v1
  try {
    const result = await cloud.openapi.security.msgSecCheck({ content: text })
    if (result.errCode === SENSITIVE_ERR_CODE) return false
    return true
  } catch (err) {
    const code = err.errCode || err.code
    if (code === SENSITIVE_ERR_CODE) return false
    console.error('[publish] v1/v2 均不可用，放行:', err.errCode, err.message)
    return true // 检测服务故障放行，不阻断用户发布
  }
}

// ===== 字段工具 =====

// 字符串字段：转字符串 + trim + 限长
function str(v, maxLen = 2000) {
  if (v === undefined || v === null) return ''
  return String(v).trim().slice(0, maxLen)
}

// 图片字段：仅接受 cloud:// 开头的云存储 fileID 数组，最多 9 张
function images(v) {
  if (!Array.isArray(v)) return []
  return v.filter(i => typeof i === 'string' && i.startsWith('cloud://')).slice(0, 9)
}

// 正整数字段（如人数上限/座位数），非法值返回 0（0 在业务上表示不限）
function positiveInt(v, max = 999) {
  const n = parseInt(v, 10)
  if (isNaN(n) || n <= 0) return 0
  return Math.min(n, max)
}

// ===== 各业务创建 =====

// 发布帖子
async function createPost(openid, event) {
  const content = str(event.content)
  if (!content) return { success: false, errMsg: '内容不能为空' }

  const user = await getUserBrief(openid)
  const tag = str(event.tag, 20) || '邻里'
  const tags = Array.isArray(event.tags)
    ? event.tags.map(t => str(t, 20)).filter(Boolean).slice(0, 3)
    : [tag]

  const res = await db.collection('posts').add({
    data: {
      _openid: openid,
      content,
      tag,
      tags: tags.length > 0 ? tags : [tag],
      images: images(event.images),
      userInfo: { nickName: user.nickName, avatarUrl: user.avatarUrl },
      status: 'active',
      likeCount: 0,
      likedBy: [],
      commentCount: 0,
      shareCount: 0,
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    }
  })
  return { success: true, id: res._id }
}

// 发布技能
async function createSkill(openid, event) {
  const title = str(event.title, 50)
  const phone = str(event.phone, 20)
  if (!title) return { success: false, errMsg: '标题不能为空' }
  if (!phone) return { success: false, errMsg: '联系方式不能为空' }

  const user = await getUserBrief(openid)

  const res = await db.collection('skills').add({
    data: {
      _openid: openid,
      title,
      category: str(event.category, 20),
      description: str(event.description),
      price: str(event.price, 50),
      phone,
      images: images(event.images),
      userInfo: { nickName: user.nickName, avatarUrl: user.avatarUrl },
      status: 'active',
      viewCount: 0,
      likeCount: 0,
      likedBy: [],
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    }
  })
  return { success: true, id: res._id }
}

// 发布拼车
async function createCarpool(openid, event) {
  const start = str(event.start, 50)
  const end = str(event.end, 50)
  const phone = str(event.phone, 20)
  const type = event.type === 'once' ? 'once' : 'long'
  if (!start || !end) return { success: false, errMsg: '起点和终点不能为空' }
  if (!phone) return { success: false, errMsg: '联系方式不能为空' }

  const res = await db.collection('carpools').add({
    data: {
      _openid: openid,
      type,
      start,
      end,
      timeStr: str(event.timeStr, 50),
      schedule: str(event.schedule, 100),
      seats: positiveInt(event.seats, 9),
      phone,
      status: 'active',
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    }
  })
  return { success: true, id: res._id }
}

// 发起活动
async function createActivity(openid, event) {
  const title = str(event.title, 50)
  const date = str(event.date, 20)
  const desc = str(event.desc)
  if (!title) return { success: false, errMsg: '活动标题不能为空' }
  if (!date) return { success: false, errMsg: '活动日期不能为空' }
  if (!desc) return { success: false, errMsg: '活动描述不能为空' }

  const res = await db.collection('activities').add({
    data: {
      _openid: openid,
      title,
      date,
      time: str(event.time, 20) || date,
      location: str(event.location, 100),
      desc,
      maxCount: positiveInt(event.maxCount, 999),
      images: images(event.images),
      status: 'active',
      statusLabel: '未开始',
      joinCount: 0,
      joinAvatars: [],
      joinedBy: [],
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    }
  })
  return { success: true, id: res._id }
}

// 发起议题
async function createDiscussion(openid, event) {
  const description = str(event.description)
  if (!description) return { success: false, errMsg: '议题内容不能为空' }

  const user = await getUserBrief(openid)
  const endDate = Number(event.endDate) > 0 ? Number(event.endDate) : 0

  const res = await db.collection('discussions').add({
    data: {
      _openid: openid,
      title: str(event.title, 50) || description.substring(0, 50),
      description,
      endDate,
      author: user.nickName,
      avatarUrl: user.avatarUrl,
      status: 'discussing',
      statusText: '讨论中',
      commentCount: 0,
      messages: [],
      voteApprove: 0,
      voteReject: 0,
      votedUsers: [],
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    }
  })
  return { success: true, id: res._id }
}

// 发布小区动态/问题上报
async function createTimeline(openid, event) {
  const desc = str(event.desc)
  if (!desc) return { success: false, errMsg: '描述不能为空' }

  const user = await getUserBrief(openid)
  const type = ['issue', 'progress', 'news'].includes(event.type) ? event.type : 'issue'

  const res = await db.collection('timeline').add({
    data: {
      _openid: openid,
      type,
      phase: str(event.phase, 20),
      desc,
      images: images(event.images),
      userInfo: { nickName: user.nickName, avatarUrl: user.avatarUrl },
      status: 'pending',
      comments: [],
      commentCount: 0,
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    }
  })
  return { success: true, id: res._id }
}

// ===== 各 action 需要检测的文本 =====
function contentToCheck(action, event) {
  switch (action) {
    case 'createPost': return str(event.content)
    case 'createSkill': return str(event.title, 50) + ' ' + str(event.description)
    case 'createCarpool': return str(event.start, 50) + ' ' + str(event.end, 50)
    case 'createActivity': return str(event.title, 50) + ' ' + str(event.desc)
    case 'createDiscussion': return str(event.description)
    case 'createTimeline': return str(event.desc)
    default: return ''
  }
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) {
    return { success: false, errMsg: '用户未登录' }
  }

  const { action } = event || {}
  const handlers = {
    createPost,
    createSkill,
    createCarpool,
    createActivity,
    createDiscussion,
    createTimeline
  }
  const handler = handlers[action]
  if (!handler) {
    return { success: false, errMsg: '未知操作: ' + action }
  }

  // 1. 封禁校验：封禁用户仅可浏览，禁止发布
  if (await isUserBanned(OPENID)) {
    return { success: false, errMsg: '账号已被限制，无法发布' }
  }

  // 2. 服务端内容安全检测（客户端的检测可被绕过，这里兜底）
  const text = contentToCheck(action, event)
  if (!await checkContentSafe(text, OPENID)) {
    return { success: false, errMsg: '内容包含敏感信息，请修改后重试' }
  }

  // 3. 白名单创建
  try {
    return await handler(OPENID, event)
  } catch (err) {
    console.error(`[publish.${action}] 失败`, err)
    return { success: false, errMsg: err.errMsg || err.message || '发布失败，请重试' }
  }
}
