// utils/api.js - 云数据库操作封装

const db = wx.cloud.database()
const _ = db.command

// 批量补充用户信息（公共工具，消除重复代码）
async function enrichWithUserInfo(items, key = '_openid') {
  const openids = [...new Set(items.map(item => item[key]).filter(Boolean))]
  if (openids.length === 0) return items

  // 分批查询（_.in 限制 20 个）
  const userMap = {}
  const BATCH_SIZE = 20
  for (let i = 0; i < openids.length; i += BATCH_SIZE) {
    const batch = openids.slice(i, i + BATCH_SIZE)
    const usersRes = await db.collection('users')
      .where({ [key]: _.in(batch) })
      .field({ [key]: true, nickName: true, avatarUrl: true })
      .get()
    usersRes.data.forEach(user => {
      userMap[user[key]] = { nickName: user.nickName, avatarUrl: user.avatarUrl }
    })
  }

  return items.map(item => ({
    ...item,
    userInfo: userMap[item[key]] || item.userInfo || {}
  }))
}

// 转义正则特殊字符
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// 通用：分批并行拉取全部匹配记录
// 小程序端单次 get 硬上限 20 条，管理后台/日历等场景需要全量数据时使用
async function fetchAll(collection, condition, orderField = 'createTime', order = 'desc') {
  const countRes = await db.collection(collection).where(condition).count()
  const total = countRes.total
  if (total === 0) return []

  const batchSize = 20
  const tasks = []
  for (let skip = 0; skip < total; skip += batchSize) {
    tasks.push(
      db.collection(collection).where(condition)
        .orderBy(orderField, order)
        .skip(skip)
        .limit(batchSize)
        .get()
    )
  }
  const results = await Promise.all(tasks)
  return results.reduce((acc, res) => acc.concat(res.data), [])
}

/**
 * 帖子相关操作
 */
const postApi = {
  // 获取帖子列表
  getList: async (params = {}) => {
    try {
      const { page = 1, pageSize = 10, tag } = params
      const skip = (page - 1) * pageSize

      const condition = {
        status: _.neq('deleted')
      }

      if (tag) {
        condition.tags = tag
      }

      const query = db.collection('posts').where(condition)

      const [countRes, listRes] = await Promise.all([
        query.count(),
        // 列表不拉回旧数据的内嵌评论字段（新数据已无此字段，此处为兼容兜底）
        query.orderBy('createTime', 'desc').field({ comments: false }).skip(skip).limit(pageSize).get()
      ])

      listRes.data = listRes.data.map(post => ({
        ...post,
        tag: post.tag || (post.tags && post.tags[0]) || '',
        // 点赞数以 likedBy 数组实时长度为准（likeCount 字段是发帖快照，不维护）
        likeCount: (post.likedBy || []).length
      }))

      listRes.data = await enrichWithUserInfo(listRes.data)

      return {
        list: listRes.data,
        total: countRes.total,
        hasMore: skip + listRes.data.length < countRes.total
      }
    } catch (err) {
      console.error('[api.postApi.getList]', err)
      throw err
    }
  },

  // 拉取全部帖子（管理后台用，分批并行突破客户端 20 条上限）
  getAll: async () => {
    const list = await fetchAll('posts', { status: _.neq('deleted') })
    const mapped = list.map(post => ({
      ...post,
      tag: post.tag || (post.tags && post.tags[0]) || '',
      likeCount: (post.likedBy || []).length
    }))
    return await enrichWithUserInfo(mapped)
  },

  // 获取帖子详情
  getDetail: async (postId) => {
    try {
      const res = await db.collection('posts').doc(postId).get()
      const post = res.data

      // 从 likedBy 数组计算真实点赞数
      post.likeCount = (post.likedBy || []).length

      // 获取作者最新用户信息
      const enriched = await enrichWithUserInfo([post])
      return enriched[0]
    } catch (err) {
      console.error('[api.postApi.getDetail]', err)
      throw err
    }
  },

  // 发布帖子
  create: async (data) => {
    try {
      // 获取当前用户信息
      const app = getApp()
      const userInfo = app.globalData.userInfo || {}

      const res = await db.collection('posts').add({
        data: {
          ...data,
          userInfo: {
            nickName: userInfo.nickName || '邻居',
            avatarUrl: userInfo.avatarUrl || ''
          },
          status: 'active',
          likeCount: 0,
          likedBy: [],
          commentCount: 0,
          shareCount: 0,
          createTime: db.serverDate(),
          updateTime: db.serverDate()
        }
      })
      return res._id
    } catch (err) {
      console.error('[api.postApi.create]', err)
      throw err
    }
  },

  // 删除帖子
  delete: async (postId) => {
    try {
      await db.collection('posts').doc(postId).update({
        data: {
          status: 'deleted',
          updateTime: db.serverDate()
        }
      })
    } catch (err) {
      console.error('[api.postApi.delete]', err)
      throw err
    }
  },

  // 点赞帖子（likedBy 数组方式，原子操作后读取实际状态）
  like: async (postId, openid) => {
    try {
      const doc = await db.collection('posts').doc(postId).get()
      const likedBy = doc.data.likedBy || []
      const isCurrentlyLiked = likedBy.includes(openid)

      if (isCurrentlyLiked) {
        await db.collection('posts').doc(postId).update({
          data: { likedBy: _.pull(openid) }
        })
      } else {
        await db.collection('posts').doc(postId).update({
          data: { likedBy: _.addToSet(openid) }
        })
      }

      // 读取操作后的实际状态
      const updated = await db.collection('posts').doc(postId)
        .field({ likedBy: true }).get()
      const newLikedBy = (updated.data && updated.data.likedBy) || []
      return { isLiked: newLikedBy.includes(openid), likeCount: newLikedBy.length }
    } catch (err) {
      console.error('[api.postApi.like]', err)
      throw err
    }
  },

  // 检查是否已点赞（直接从文档 likedBy 数组判断，无需额外查询）
  checkLiked: (post, openid) => {
    const likedBy = post.likedBy || []
    return likedBy.includes(openid)
  },

  // 搜索帖子（模糊匹配 content）
  search: async (keyword, page = 1, pageSize = 10) => {
    try {
      const skip = (page - 1) * pageSize

      const condition = {
        status: _.neq('deleted'),
        content: db.RegExp({ regexp: escapeRegExp(keyword), options: 'i' })
      }

      const query = db.collection('posts').where(condition)
      const [countRes, listRes] = await Promise.all([
        query.count(),
        query.orderBy('createTime', 'desc').field({ comments: false }).skip(skip).limit(pageSize).get()
      ])

      // 补充 tag 字段（兼容旧数据）
      listRes.data = listRes.data.map(post => ({
        ...post,
        tag: post.tag || (post.tags && post.tags[0]) || '',
        // 点赞数以 likedBy 数组实时长度为准（likeCount 字段是发帖快照，不维护）
        likeCount: (post.likedBy || []).length
      }))

      listRes.data = await enrichWithUserInfo(listRes.data)

      return {
        list: listRes.data,
        total: countRes.total,
        hasMore: skip + listRes.data.length < countRes.total
      }
    } catch (err) {
      console.error('[api.postApi.search]', err)
      throw err
    }
  },

  // ===== 评论（独立 comments 集合，不再内嵌 posts 文档） =====
  // 解决三个隐患：单文档 1MB 上限、列表查询流量膨胀、删评论读-改-写丢数据

  // 获取帖子的评论列表（分批并行拉取，突破客户端单次 20 条上限）
  getComments: async (postId) => {
    const condition = { postId, status: _.neq('deleted') }
    const countRes = await db.collection('comments').where(condition).count()
    const total = countRes.total
    if (total === 0) return []

    const batchSize = 20 // 小程序端单次 get 硬上限
    const tasks = []
    for (let skip = 0; skip < total; skip += batchSize) {
      tasks.push(
        db.collection('comments').where(condition)
          .orderBy('time', 'asc')
          .skip(skip)
          .limit(batchSize)
          .get()
      )
    }
    const results = await Promise.all(tasks)
    return results.reduce((acc, res) => acc.concat(res.data), [])
  },

  // 添加评论
  addComment: async (postId, content, options = {}) => {
    try {
      const app = getApp()
      const userInfo = app.globalData.userInfo || {}
      const now = Date.now()

      const newComment = {
        postId,
        _openid: app.globalData.openid || '',
        nickName: userInfo.nickName || '邻居',
        avatar: userInfo.avatarUrl || '',
        content,
        parentId: options.parentId || null,
        replyToName: options.replyToName || '',
        time: now,
        status: 'active',
        createTime: db.serverDate()
      }

      const res = await db.collection('comments').add({ data: newComment })

      // 帖子评论计数 +1（两步非原子，极端情况下容忍计数轻微漂移）
      await db.collection('posts').doc(postId).update({
        data: { commentCount: _.inc(1), updateTime: db.serverDate() }
      })

      return { ...newComment, _id: res._id }
    } catch (err) {
      console.error('[api.postApi.addComment]', err)
      throw err
    }
  }
}

/**
 * 评论操作（独立 comments 集合，委托给 postApi）
 */
const commentApi = {
  getList: async (postId) => {
    return await postApi.getComments(postId)
  },

  create: async (data) => {
    return await postApi.addComment(data.postId, data.content, {
      parentId: data.parentId || null,
      replyToName: data.replyToName || ''
    })
  }
}

/**
 * 技能墙相关操作
 */
const skillApi = {
  // 获取技能列表
  getList: async (params = {}) => {
    try {
      const { page = 1, pageSize = 10, category, keyword, showHome } = params
      const skip = (page - 1) * pageSize

      const condition = {
        status: _.neq('deleted')
      }

      if (category) {
        condition.category = category
      }

      if (keyword) {
        condition.title = db.RegExp({
          regexp: escapeRegExp(keyword),
          options: 'i'
        })
      }

      if (showHome) {
        condition.showHome = true
      }

      const query = db.collection('skills').where(condition)

      const [countRes, listRes] = await Promise.all([
        query.count(),
        query.orderBy('createTime', 'desc').skip(skip).limit(pageSize).get()
      ])

      listRes.data = await enrichWithUserInfo(listRes.data)

      // 从 likedBy 数组计算真实点赞数
      listRes.data = listRes.data.map(item => ({
        ...item,
        likeCount: (item.likedBy || []).length
      }))

      return {
        list: listRes.data,
        total: countRes.total,
        hasMore: skip + listRes.data.length < countRes.total
      }
    } catch (err) {
      console.error('[api.skillApi.getList]', err)
      throw err
    }
  },

  // 拉取全部技能（管理后台用，分批并行突破客户端 20 条上限）
  getAll: async () => {
    const list = await fetchAll('skills', { status: _.neq('deleted') })
    return await enrichWithUserInfo(list)
  },

  // 获取技能详情
  getDetail: async (skillId) => {
    try {
      const res = await db.collection('skills').doc(skillId).get()
      const skill = res.data

      // 从 likedBy 数组计算真实点赞数（不依赖 likeCount 字段）
      skill.likeCount = (skill.likedBy || []).length

      // 获取作者最新用户信息
      const enriched = await enrichWithUserInfo([skill])
      return enriched[0]
    } catch (err) {
      console.error('[api.skillApi.getDetail]', err)
      throw err
    }
  },

  // 点赞 / 取消点赞（原子操作后读取实际状态）
  like: async (skillId, openid) => {
    try {
      const doc = await db.collection('skills').doc(skillId).get()
      const likedBy = doc.data.likedBy || []
      const isCurrentlyLiked = likedBy.includes(openid)

      if (isCurrentlyLiked) {
        await db.collection('skills').doc(skillId).update({
          data: { likedBy: _.pull(openid) }
        })
      } else {
        await db.collection('skills').doc(skillId).update({
          data: { likedBy: _.addToSet(openid) }
        })
      }

      // 读取操作后的实际状态
      const updated = await db.collection('skills').doc(skillId)
        .field({ likedBy: true }).get()
      const newLikedBy = (updated.data && updated.data.likedBy) || []
      return { isLiked: newLikedBy.includes(openid), likeCount: newLikedBy.length }
    } catch (err) {
      console.error('[api.skillApi.like]', err)
      throw err
    }
  },

  // 检查是否已点赞（直接从文档 likedBy 数组判断）
  checkLiked: (skill, openid) => {
    const likedBy = skill.likedBy || []
    return likedBy.includes(openid)
  },

  // 发布技能
  create: async (data) => {
    try {
      // 获取当前用户信息
      const app = getApp()
      const userInfo = app.globalData.userInfo || {}


      const res = await db.collection('skills').add({
        data: {
          ...data,
          userInfo: {
            nickName: userInfo.nickName || '邻居',
            avatarUrl: userInfo.avatarUrl || ''
          },
          status: 'active',
          viewCount: 0,
          likeCount: 0,
          likedBy: [],
          createTime: db.serverDate(),
          updateTime: db.serverDate()
        }
      })
      return res._id
    } catch (err) {
      console.error('[api.skillApi.create]', err)
      throw err
    }
  },

  // 更新技能（仅允许白名单字段）
  update: async (skillId, data) => {
    try {
      const allowedFields = ['title', 'category', 'price', 'unit', 'description', 'phone', 'showHome', 'images']
      const updateData = {}
      allowedFields.forEach(key => {
        if (key in data) {
          updateData[key] = data[key]
        }
      })

      await db.collection('skills').doc(skillId).update({
        data: {
          ...updateData,
          updateTime: db.serverDate()
        }
      })
    } catch (err) {
      console.error('[api.skillApi.update]', err)
      throw err
    }
  },

  // 删除技能
  delete: async (skillId) => {
    try {
      await db.collection('skills').doc(skillId).update({
        data: {
          status: 'deleted',
          updateTime: db.serverDate()
        }
      })
    } catch (err) {
      console.error('[api.skillApi.delete]', err)
      throw err
    }
  },

  // 增加浏览量
  addView: async (skillId) => {
    try {
      await db.collection('skills').doc(skillId).update({
        data: {
          viewCount: _.inc(1)
        }
      })
    } catch (err) {
      console.error('[api.skillApi.addView]', err)
      throw err
    }
  }
}

/**
 * 用户相关操作
 */
const userApi = {
  // 获取我的帖子
  getMyPosts: async (openid, page = 1, pageSize = 10) => {
    const skip = (page - 1) * pageSize

    const res = await db.collection('posts')
      .where({
        _openid: openid,
        status: _.neq('deleted')
      })
      .orderBy('createTime', 'desc')
      .skip(skip)
      .limit(pageSize)
      .get()

    return await enrichWithUserInfo(res.data)
  },

  // 获取我的技能
  getMySkills: async (openid, page = 1, pageSize = 10) => {
    const skip = (page - 1) * pageSize

    const res = await db.collection('skills')
      .where({
        _openid: openid,
        status: _.neq('deleted')
      })
      .orderBy('createTime', 'desc')
      .skip(skip)
      .limit(pageSize)
      .get()

    return await enrichWithUserInfo(res.data)
  },

  // 获取我的点赞（从 posts 的 likedBy 数组查找）
  getMyLikes: async (openid, page = 1, pageSize = 10) => {
    const skip = (page - 1) * pageSize

    const res = await db.collection('posts')
      .where({
        likedBy: openid,
        status: _.neq('deleted')
      })
      .orderBy('createTime', 'desc')
      .skip(skip)
      .limit(pageSize)
      .get()

    return await enrichWithUserInfo(res.data)
  },

  // 获取我的拼车
  getMyCarpools: async (openid, page = 1, pageSize = 10) => {
    const skip = (page - 1) * pageSize

    const res = await db.collection('carpools')
      .where({
        _openid: openid,
        status: _.neq('deleted')
      })
      .orderBy('createTime', 'desc')
      .skip(skip)
      .limit(pageSize)
      .get()

    return res.data
  },

  // 获取我的统计数据
  getMyStats: async (openid) => {
    const [postsRes, skillsRes, likesRes, carpoolsRes] = await Promise.all([
      db.collection('posts').where({ _openid: openid, status: _.neq('deleted') }).count(),
      db.collection('skills').where({ _openid: openid, status: _.neq('deleted') }).count(),
      db.collection('posts').where({ likedBy: openid, status: _.neq('deleted') }).count(),
      db.collection('carpools').where({ _openid: openid, status: _.neq('deleted') }).count()
    ])
    return { postCount: postsRes.total, skillCount: skillsRes.total, likeCount: likesRes.total, carpoolCount: carpoolsRes.total }
  }
}

/**
 * 公告相关操作
 */
const noticeApi = {
  // 获取公告列表
  getList: async (limit = 5, includeAll = false) => {
    try {
      let query = db.collection('notices')

      if (!includeAll) {
        query = query.where({ status: 'active' })
      } else {
        query = query.where({ status: _.neq('deleted') })
      }

      const res = await query.orderBy('createTime', 'desc').limit(limit).get()
      return res.data
    } catch (err) {
      console.error('[api.noticeApi.getList]', err)
      throw err
    }
  },

  // 拉取全部公告（管理后台用，含草稿、不含已删除，分批并行突破 20 条上限）
  getAll: async () => {
    return await fetchAll('notices', { status: _.neq('deleted') })
  },

  // 获取公告详情
  getDetail: async (noticeId) => {
    try {
      const res = await db.collection('notices').doc(noticeId).get()
      return res.data
    } catch (err) {
      console.error('[api.noticeApi.getDetail]', err)
      throw err
    }
  }
}

/**
 * 电话本（phonebooks）
 */
const phonebookApi = {
  getList: async (phases = []) => {
    const condition = {
      status: _.neq('deleted')
    }

    if (phases.length > 0) {
      condition.phase = _.in(phases)
    }

    const res = await db.collection('phonebooks')
      .where(condition)
      .orderBy('sort', 'asc')
      .get()

    return res.data
  }
}

/**
 * 议事厅（discussions）
 */
const discussApi = {
  getList: async (page = 1, pageSize = 10) => {
    const skip = (page - 1) * pageSize
    const query = db.collection('discussions').where({ status: _.neq('deleted') })
    const [countRes, res] = await Promise.all([
      query.count(),
      query.orderBy('createTime', 'desc').skip(skip).limit(pageSize).get()
    ])
    return { list: res.data, total: countRes.total, hasMore: skip + res.data.length < countRes.total }
  },

  getDetail: async (id) => {
    const res = await db.collection('discussions').doc(id).get()
    return res.data
  },

  create: async (data) => {
    try {
      const app = getApp()
      const userInfo = app.globalData.userInfo || {}
      const res = await db.collection('discussions').add({
        data: {
          ...data,
          author: userInfo.nickName || '邻居',
          avatarUrl: userInfo.avatarUrl || '',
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
      return res._id
    } catch (err) {
      console.error('[api.discussApi.create]', err)
      throw err
    }
  },

  // 发送消息（push 到 messages 数组）
  sendMessage: async (discussId, msg) => {
    try {
      await db.collection('discussions').doc(discussId).update({
        data: {
          messages: _.push([msg]),
          commentCount: _.inc(1),
          updateTime: db.serverDate()
        }
      })
    } catch (err) {
      console.error('[api.discussApi.sendMessage]', err)
      throw err
    }
  },

  // 投票
  createVote: async (discussId, voteData) => {
    try {
      await db.collection('discussions').doc(discussId).update({
        data: { vote: _.set(voteData), voteApprove: 0, voteReject: 0, votedUsers: [], updateTime: db.serverDate() }
      })
    } catch (err) {
      console.error('[api.discussApi.createVote]', err)
      throw err
    }
  },

  doVote: async (discussId, openid, type) => {
    try {
      const incField = type === 'approve' ? 'voteApprove' : 'voteReject'
      // 原子条件更新：仅当 votedUsers 不含该用户时才写入
      // 并发下两个请求只有一个能匹配到记录，杜绝重复计票
      // （小程序端 where().update() 最多更新一条匹配记录，updated=0 表示已投过）
      const res = await db.collection('discussions')
        .where({ _id: discussId, votedUsers: _.nin([openid]) })
        .update({
          data: { [incField]: _.inc(1), votedUsers: _.addToSet(openid), updateTime: db.serverDate() }
        })
      return res.stats.updated > 0
    } catch (err) {
      console.error('[api.discussApi.doVote]', err)
      throw err
    }
  }
}

/**
 * 拼车（carpools）
 */
const carpoolApi = {
  getList: async (params = {}) => {
    const { page = 1, pageSize = 10 } = params
    const skip = (page - 1) * pageSize
    const query = db.collection('carpools').where({ status: _.neq('deleted') })
    const [countRes, res] = await Promise.all([
      query.count(),
      query.orderBy('createTime', 'desc').skip(skip).limit(pageSize).get()
    ])
    res.data = await enrichWithUserInfo(res.data)
    return { list: res.data, total: countRes.total, hasMore: skip + res.data.length < countRes.total }
  },

  // 拉取全部拼车（管理后台用，分批并行突破客户端 20 条上限）
  getAll: async () => {
    const list = await fetchAll('carpools', { status: _.neq('deleted') })
    return await enrichWithUserInfo(list)
  },

  create: async (data) => {
    try {
      const res = await db.collection('carpools').add({
        data: {
          ...data,
          status: 'active',
          createTime: db.serverDate(),
          updateTime: db.serverDate()
        }
      })
      return res._id
    } catch (err) {
      console.error('[api.carpoolApi.create]', err)
      throw err
    }
  },

  delete: async (id) => {
    try {
      await db.collection('carpools').doc(id).update({ data: { status: 'deleted', updateTime: db.serverDate() } })
    } catch (err) {
      console.error('[api.carpoolApi.delete]', err)
      throw err
    }
  }
}

/**
 * 活动（activities）
 */
const activityApi = {
  getList: async (params = {}) => {
    const { page = 1, pageSize = 10 } = params
    const skip = (page - 1) * pageSize
    const query = db.collection('activities').where({ status: _.neq('deleted') })
    const [countRes, res] = await Promise.all([
      query.count(),
      query.orderBy('createTime', 'desc').skip(skip).limit(pageSize).get()
    ])
    return { list: res.data, total: countRes.total, hasMore: skip + res.data.length < countRes.total }
  },

  // 拉取全部活动（分批并行，突破客户端单次 20 条上限；日历打点用）
  getAll: async () => {
    const condition = { status: _.neq('deleted') }
    const countRes = await db.collection('activities').where(condition).count()
    const total = countRes.total
    if (total === 0) return []

    const batchSize = 20 // 小程序端单次 get 硬上限
    const tasks = []
    for (let skip = 0; skip < total; skip += batchSize) {
      tasks.push(
        db.collection('activities').where(condition)
          .orderBy('date', 'desc')
          .skip(skip)
          .limit(batchSize)
          .get()
      )
    }
    const results = await Promise.all(tasks)
    return results.reduce((acc, res) => acc.concat(res.data), [])
  },

  getDetail: async (id) => {
    const res = await db.collection('activities').doc(id).get()
    return res.data
  },

  create: async (data) => {
    try {
      const res = await db.collection('activities').add({
        data: { ...data, status: 'active', joinCount: 0, joinedBy: [], createTime: db.serverDate(), updateTime: db.serverDate() }
      })
      return res._id
    } catch (err) {
      console.error('[api.activityApi.create]', err)
      throw err
    }
  },

  join: async (activityId, openid) => {
    try {
      // 先检查是否已报名，避免重复
      const doc = await db.collection('activities').doc(activityId).get()
      const activity = doc.data
      const joinedBy = activity.joinedBy || []
      if (joinedBy.includes(openid)) return false

      // 状态校验：已取消/已删除的活动不可报名
      if (activity.status && activity.status !== 'active') {
        throw new Error('活动已取消，无法报名')
      }

      // 时间校验：已过期的活动不可报名
      const now = new Date()
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      if (activity.date && activity.date < todayStr) {
        throw new Error('活动已结束，无法报名')
      }

      // 人数上限校验
      if (activity.maxCount && (activity.joinCount || 0) >= activity.maxCount) {
        throw new Error('活动名额已满')
      }

      await db.collection('activities').doc(activityId).update({
        data: { joinedBy: _.addToSet(openid), joinCount: _.inc(1), updateTime: db.serverDate() }
      })
      return true
    } catch (err) {
      console.error('[api.activityApi.join]', err)
      throw err
    }
  },

  cancelJoin: async (activityId, openid) => {
    try {
      // 先检查是否已报名，避免未报名时误减计数
      const doc = await db.collection('activities').doc(activityId).get()
      const joinedBy = doc.data.joinedBy || []
      if (!joinedBy.includes(openid)) return false
      await db.collection('activities').doc(activityId).update({
        data: { joinedBy: _.pull(openid), joinCount: _.inc(-1), updateTime: db.serverDate() }
      })
      return true
    } catch (err) {
      console.error('[api.activityApi.cancelJoin]', err)
      throw err
    }
  },

  // 更新活动（创建者编辑）
  update: async (activityId, data) => {
    try {
      const allowedFields = ['title', 'date', 'time', 'location', 'desc', 'maxCount', 'images']
      const updateData = {}
      allowedFields.forEach(key => {
        if (key in data) {
          updateData[key] = data[key]
        }
      })
      await db.collection('activities').doc(activityId).update({
        data: { ...updateData, updateTime: db.serverDate() }
      })
    } catch (err) {
      console.error('[api.activityApi.update]', err)
      throw err
    }
  },

  // 取消活动（创建者操作）
  cancel: async (activityId) => {
    try {
      await db.collection('activities').doc(activityId).update({
        data: { status: 'cancelled', updateTime: db.serverDate() }
      })
    } catch (err) {
      console.error('[api.activityApi.cancel]', err)
      throw err
    }
  },

  // 查询活动报名用户 openid 列表（用于取消时发通知）
  getJoinedUsers: async (activityId) => {
    try {
      const res = await db.collection('activities').doc(activityId).get()
      return res.data.joinedBy || []
    } catch (err) {
      console.error('[api.activityApi.getJoinedUsers]', err)
      return []
    }
  }
}

/**
 * 时间线（timeline）
 */
const timelineApi = {
  getList: async (page = 1, pageSize = 10, phase) => {
    const skip = (page - 1) * pageSize
    const condition = { status: _.neq('deleted') }
    if (phase) condition.phase = phase
    const query = db.collection('timeline').where(condition)
    const [countRes, res] = await Promise.all([
      query.count(),
      query.orderBy('createTime', 'desc').skip(skip).limit(pageSize).get()
    ])
    return { list: res.data, total: countRes.total, hasMore: skip + res.data.length < countRes.total }
  },

  // 按期号拉取全部（分批并行，突破客户端单次 20 条上限）
  getAll: async (phase) => {
    const condition = { status: _.neq('deleted') }
    if (phase) condition.phase = phase
    const countRes = await db.collection('timeline').where(condition).count()
    const total = countRes.total
    if (total === 0) return []

    const batchSize = 20 // 小程序端单次 get 硬上限
    const tasks = []
    for (let skip = 0; skip < total; skip += batchSize) {
      tasks.push(
        db.collection('timeline').where(condition)
          .orderBy('createTime', 'desc')
          .skip(skip)
          .limit(batchSize)
          .get()
      )
    }
    const results = await Promise.all(tasks)
    return results.reduce((acc, res) => acc.concat(res.data), [])
  },

  getDetail: async (id) => {
    const res = await db.collection('timeline').doc(id).get()
    return res.data
  },

  create: async (data) => {
    try {
      const app = getApp()
      const userInfo = app.globalData.userInfo || {}
      const res = await db.collection('timeline').add({
        data: {
          ...data,
          userInfo: { nickName: userInfo.nickName || '邻居', avatarUrl: userInfo.avatarUrl || '' },
          status: 'pending',
          comments: [],
          commentCount: 0,
          createTime: db.serverDate(),
          updateTime: db.serverDate()
        }
      })
      return res._id
    } catch (err) {
      console.error('[api.timelineApi.create]', err)
      throw err
    }
  },

  // 内嵌评论
  getComments: async (timelineId) => {
    const res = await db.collection('timeline').doc(timelineId).field({ comments: true }).get()
    return (res.data && res.data.comments) || []
  },

  addComment: async (timelineId, content) => {
    try {
      const app = getApp()
      const userInfo = app.globalData.userInfo || {}
      const now = Date.now()
      const newComment = {
        _id: now.toString() + '_' + Math.random().toString(36).substring(2, 10) + Math.random().toString(36).substring(2, 10),
        _openid: app.globalData.openid || '',
        nickName: userInfo.nickName || '邻居',
        avatar: userInfo.avatarUrl || '',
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
      return newComment
    } catch (err) {
      console.error('[api.timelineApi.addComment]', err)
      throw err
    }
  }
}

/**
 * 管理操作（统一走 adminOperation 云函数，服务端鉴权）
 * 前端 isAdmin 只用于控制入口显示，真正的权限判断在云函数里
 */
const adminApi = {
  call: async (action, payload = {}) => {
    try {
      const res = await wx.cloud.callFunction({
        name: 'adminOperation',
        data: { action, payload }
      })
      const r = res.result || {}
      if (!r.success) throw new Error(r.errMsg || '操作失败')
      return r
    } catch (err) {
      console.error(`[api.adminApi.${action}]`, err)
      throw err
    }
  }
}

module.exports = {
  post: postApi,
  comment: commentApi,
  skill: skillApi,
  user: userApi,
  notice: noticeApi,
  phonebook: phonebookApi,
  discuss: discussApi,
  carpool: carpoolApi,
  activity: activityApi,
  timeline: timelineApi,
  admin: adminApi
}
