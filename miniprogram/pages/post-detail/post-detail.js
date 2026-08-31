// pages/post-detail/post-detail.js
const app = getApp()
const api = require('../../utils/api')
const util = require('../../utils/util')
const config = require('../../utils/config')
const subscribe = require('../../utils/subscribe') // 订阅消息囤票模块

Page({
  data: {
    statusBarHeight: 20,
    postId: '',
    post: null,
    comments: [],
    isLiked: false,
    isOwner: false,
    loading: true,
    // 评论相关
    commentContent: '',
    replyTo: null,
    submitting: false,
    // 操作菜单
    showActionSheet: false,
    actions: [
      { name: '删除帖子', color: '#FF6B6B' },
      { name: '取消', color: '#999' }
    ]
  },

  onLoad: function (options) {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight, postId: options.id })
    this.loadPostDetail()
    this.loadComments()
  },

  // 加载帖子详情
  loadPostDetail: async function () {
    try {
      const post = await api.post.getDetail(this.data.postId)

      // 已删除/已取消的内容不再展示，直接退出详情页
      if (!post || (post.status && post.status !== 'active')) {
        util.showToast('内容已删除')
        setTimeout(() => this.goBack(), 800)
        return
      }

      // 格式化时间
      post.createTimeStr = util.formatRelativeTime(post.createTime)

      // 检查是否是作者
      const isOwner = post._openid === app.globalData.openid

      // 检查是否已点赞（直接从 likedBy 数组判断）
      const isLiked = api.post.checkLiked(post, app.globalData.openid)

      this.setData({
        post,
        isOwner,
        isLiked,
        loading: false
      })

      // 帖子作者的「点赞+评论」票在发帖成功时已囤（发帖是点击动作）；
      // 此处 onLoad 非用户点击手势，调 requestSubscribeMessage 必定失败，不重复请求
    } catch (err) {
      console.error('加载帖子详情失败', err)
      util.showToast('加载失败')
      this.goBack()
    }
  },

  // 返回上一页（无上一页时兜底回社区）
  goBack: function () {
    wx.navigateBack({
      delta: 1,
      fail: () => {
        wx.switchTab({ url: '/pages/community/community' })
      }
    })
  },

  // 加载评论（内嵌在 posts.comments）
  loadComments: async function () {
    try {
      const comments = await api.comment.getList(this.data.postId)
      
      const formattedComments = comments.map(item => ({
        ...item,
        createTimeStr: item.time ? util.formatRelativeTime(new Date(item.time)) : ''
      }))
      
      this.setData({ comments: formattedComments })
    } catch (err) {
      console.error('加载评论失败', err)
    }
  },

  // 预览图片
  onPreviewImage: function (e) {
    const url = e.currentTarget.dataset.url
    util.previewImage(this.data.post.images, url)
  },

  // 点击标签 → 回社区页并按该标签筛选（tabBar 页面只能用 switchTab，通过 globalData 传参）
  onTagTap: function (e) {
    const tag = e.currentTarget.dataset.tag
    if (tag) {
      app.globalData.communityTagFilter = tag
    }
    wx.switchTab({
      url: '/pages/community/community'
    })
  },

  // 下载文件
  onDownloadFile: function (e) {
    const file = e.currentTarget.dataset.file
    util.showLoading('下载中...')
    
    wx.cloud.downloadFile({
      fileID: file.fileID,
      success: (res) => {
        wx.openDocument({
          filePath: res.tempFilePath,
          fail: (err) => {
            console.error('打开文件失败', err)
            util.showToast('打开失败')
          }
        })
      },
      fail: (err) => {
        console.error('下载文件失败', err)
        util.showToast('下载失败')
      },
      complete: () => {
        util.hideLoading()
      }
    })
  },

  // 点赞
  onLikeTap: async function () {
    if (!util.requireLogin('点赞')) return

    // 防止连点
    if (this._liking) return
    this._liking = true
    
    try {
      // API 返回 { isLiked, likeCount } 为操作后的真实状态
      const result = await api.post.like(this.data.postId, app.globalData.openid)
      
      this.setData({
        isLiked: result.isLiked,
        'post.likeCount': result.likeCount
      })
      // 点赞成功且非自己的帖子 → 通知帖子作者
      if (result.isLiked && !this.data.isOwner) {
        this.sendLikeNotification()
      }
      // 点赞不产生给自己的通知，无需囤票
    } catch (err) {
      console.error('点赞失败', err)
      util.showToast('操作失败')
    } finally {
      this._liking = false
    }
  },

  // 点击评论
  onCommentTap: function () {
    wx.pageScrollTo({
      selector: '.comments-section',
      duration: 300
    })
  },

  // 更多操作
  onMoreTap: function () {
    this.setData({ showActionSheet: true })
  },

  // 操作菜单点击
  onActionTap: async function (e) {
    const index = e.detail.index
    
    if (index === 0) {
      wx.showModal({
        title: '确认删除',
        content: '删除后无法恢复，确定要删除吗？',
        success: async (res) => {
          if (res.confirm) {
            util.showLoading('删除中...')
            try {
              await api.post.delete(this.data.postId)
              util.hideLoading()
              util.showToast('已删除')
              setTimeout(() => {
                this.goBack()
              }, 1500)
            } catch (err) {
              console.error('删除失败', err)
              util.hideLoading()
              util.showToast('删除失败')
            }
          }
        }
      })
    }
    
    this.setData({ showActionSheet: false })
  },

  // 取消操作菜单
  onCancelAction: function () {
    this.setData({ showActionSheet: false })
  },

  // 评论输入
  onCommentInput: function (e) {
    this.setData({ commentContent: e.detail.value })
  },

  // 回复评论
  onReplyTap: function (e) {
    const comment = e.currentTarget.dataset.comment
    this.setData({ replyTo: comment })
  },

  // 提交评论
  onSubmitComment: async function () {
    if (!util.requireLogin('发表评论')) return

    // 囤票：必须在点击上下文里同步调用（await 之后会丢失手势），
    // 评论者囤「评论回复」票，别人回复时才能收到通知
    subscribe.requestSubscribe(['commentReply'])

    const content = this.data.commentContent.trim()
    if (!content) {
      util.showToast('请输入评论内容')
      return
    }

    // 内容安全检测
    const contentSafe = await util.checkContentSecurity(content)
    if (!contentSafe) {
      util.showToast('评论包含敏感信息，请修改后重试')
      return
    }

    if (this.data.submitting) return

    this.setData({ submitting: true })
    util.showLoading('发送中...')
    
    try {
      const options = {}
      if (this.data.replyTo) {
        options.parentId = this.data.replyTo._id
        options.replyToName = this.data.replyTo.nickName || (this.data.replyTo.userInfo && this.data.replyTo.userInfo.nickName)
      }

      await api.comment.create({ 
        postId: this.data.postId, 
        content,
        ...options
      })

      util.hideLoading()
      util.showToast('发送成功')

      // 发送订阅消息通知帖子作者（非自己评论自己时）
      if (!this.data.isOwner) {
        this.sendReplyNotification(content)
      }

      // 如果是回复某条评论，也通知被回复的人
      if (this.data.replyTo && this.data.replyTo._openid && this.data.replyTo._openid !== app.globalData.openid) {
        this.sendReplyToCommentNotification(content)
      }

      // 清空输入
      this.setData({
        commentContent: '',
        replyTo: null,
        submitting: false,
        'post.commentCount': (this.data.post?.commentCount || 0) + 1
      })

      // 刷新评论列表
      this.loadComments()
    } catch (err) {
      console.error('评论失败', err)
      util.hideLoading()

      let errMsg = '发送失败'
      if (err.errMsg && err.errMsg.includes('collection not exists')) {
        errMsg = '评论功能尚未开通，请联系管理员'
      } else if (err.message) {
        errMsg = err.message
      }

      util.showToast(errMsg)
      this.setData({ submitting: false })
    }
  },

  // 发送评论通知给帖子作者
  sendReplyNotification: async function (commentContent) {
    const post = this.data.post
    if (!post || !post._openid) return

    // 优先用「评论」模板，未配置时回退到「评论回复」模板
    const templateId = config.subscribeTemplates.comment || config.subscribeTemplates.commentReply
    if (!templateId) return

    // 通知去重：检查是否已对该帖子发送过首条评论通知
    try {
      const db = wx.cloud.database()
      const dedupRes = await db.collection('notifications')
        .where({
          postId: this.data.postId,
          type: 'first_reply',
          toOpenid: post._openid
        })
        .count()

      // 简化方案：30分钟内不重复通知同一用户（只统计发送成功的，失败不占用配额）
      const recentNotifs = await db.collection('notifications')
        .where({
          postId: this.data.postId,
          toOpenid: post._openid,
          type: 'first_reply',
          createTime: db.command.gte(new Date(Date.now() - 30 * 60 * 1000))
        })
        .count()

      if (recentNotifs.total > 0) {
        return // 30分钟内已通知过，不重复发送
      }
    } catch (err) {
      // notifications 表可能不存在，跳过去重直接发送
    }

    try {
      const result = await wx.cloud.callFunction({
        name: 'sendSubscribeMessage',
        data: {
          openid: post._openid,
          templateId: templateId,
          data: {
            thing1: { value: this.getPostTitle(post.content) },
            thing2: { value: this.truncateField(commentContent, 20) },
            time3: { value: util.formatTime(new Date()) }
          },
          page: `/pages/post-detail/post-detail?id=${this.data.postId}`,
          miniprogramState: subscribe.getMiniprogramState()
        }
      })

      // 记录通知（去重用）；失败也落库，管理端可查 errCode 排障
      if (result.result && result.result.success) {
        this.recordNotification(this.data.postId, 'first_reply', post._openid, '', { templateId })
      } else {
        const r = result.result || {}
        this.recordNotification(this.data.postId, 'first_reply_failed', post._openid, '', {
          templateId, errCode: r.errCode || 0, errMsg: r.errMsg || 'unknown'
        })
      }
    } catch (err) {
      console.error('发送回复通知失败', err)
      // callFunction 本身失败（如 sendSubscribeMessage 未部署 FUNCTION_NOT_FOUND）
      this.recordNotification(this.data.postId, 'first_reply_failed', post._openid, '', {
        templateId, errCode: err.errCode || -1, errMsg: err.errMsg || err.message || 'callFunction fail'
      })
    }
  },

  // 发送回复通知给被回复的评论者
  sendReplyToCommentNotification: async function (commentContent) {
    const replyTo = this.data.replyTo
    if (!replyTo || !replyTo._openid) return

    const templateId = config.subscribeTemplates.commentReply
    if (!templateId) return

    try {
      const result = await wx.cloud.callFunction({
        name: 'sendSubscribeMessage',
        data: {
          openid: replyTo._openid,
          templateId: templateId,
          data: {
            thing1: { value: this.getPostTitle(this.data.post?.content) },
            thing2: { value: this.truncateField(commentContent, 20) },
            time3: { value: util.formatTime(new Date()) }
          },
          page: `/pages/post-detail/post-detail?id=${this.data.postId}`,
          miniprogramState: subscribe.getMiniprogramState()
        }
      })
      if (!(result.result && result.result.success)) {
        const r = result.result || {}
        this.recordNotification(this.data.postId, 'reply_failed', replyTo._openid, '', {
          templateId, errCode: r.errCode || 0, errMsg: r.errMsg || 'unknown'
        })
      }
    } catch (err) {
      console.error('发送回复评论通知失败', err)
      this.recordNotification(this.data.postId, 'reply_failed', replyTo._openid, '', {
        templateId, errCode: err.errCode || -1, errMsg: err.errMsg || err.message || 'callFunction fail'
      })
    }
  },

  // 发送点赞通知给帖子作者
  sendLikeNotification: async function () {
    const post = this.data.post
    if (!post || !post._openid) return

    const templateId = config.subscribeTemplates.like
    if (!templateId) return

    const db = wx.cloud.database()
    const myOpenid = app.globalData.openid

    // 去重：同一点赞者对同一帖子 24 小时内只通知一次（防止反复点赞刷屏）
    try {
      const recent = await db.collection('notifications')
        .where({
          postId: this.data.postId,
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

    try {
      const userInfo = app.globalData.userInfo || {}
      const result = await wx.cloud.callFunction({
        name: 'sendSubscribeMessage',
        data: {
          openid: post._openid,
          templateId: templateId,
          data: {
            thing1: { value: this.getPostTitle(post.content) },
            thing2: { value: this.truncateField(userInfo.nickName || '邻居', 20) },
            time3: { value: util.formatTime(new Date()) }
          },
          page: `/pages/post-detail/post-detail?id=${this.data.postId}`,
          miniprogramState: subscribe.getMiniprogramState()
        }
      })

      // 记录通知（去重用）；失败也落库，管理端可查 errCode 排障
      if (result.result && result.result.success) {
        this.recordNotification(this.data.postId, 'like', post._openid, myOpenid, { templateId })
      } else {
        const r = result.result || {}
        this.recordNotification(this.data.postId, 'like_failed', post._openid, myOpenid, {
          templateId, errCode: r.errCode || 0, errMsg: r.errMsg || 'unknown'
        })
      }
    } catch (err) {
      console.error('发送点赞通知失败', err)
      this.recordNotification(this.data.postId, 'like_failed', post._openid, myOpenid, {
        templateId, errCode: err.errCode || -1, errMsg: err.errMsg || err.message || 'callFunction fail'
      })
    }
  },

  // 记录通知发送结果（成功用于去重；失败带 errCode/errMsg 便于排障）
  recordNotification: async function (postId, type, toOpenid, fromOpenid, extra = {}) {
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
      console.error('[recordNotification] 写入失败', err.errCode, err.errMsg || err.message)
    }
  },

  // 获取帖子标题（取前20字，thing 类型限制 20 字符）
  getPostTitle: function (content) {
    if (!content) return '帖子'
    const cleaned = content.replace(/#[^\s#]+/g, '').trim()
    return this.truncateField(cleaned, 20) || '帖子'
  },

  // thing 类型字段截断（微信限制 20 字符，中文字符算 1 个）
  truncateField: function (str, maxLen) {
    if (!str) return ''
    if (str.length <= maxLen) return str
    return str.slice(0, maxLen - 1) + '…'
  },

  // 分享
  onShareAppMessage: function () {
    return {
      title: this.data.post ? this.data.post.content.slice(0, 50) : '邻里圈动态',
      path: `/pages/post-detail/post-detail?id=${this.data.postId}`,
      imageUrl: this.data.post && this.data.post.images && this.data.post.images[0]
    }
  },

  // 返回上一页
  onBackTap: function () {
    this.goBack()
  }
})
