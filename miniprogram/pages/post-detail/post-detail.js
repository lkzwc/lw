// pages/post-detail/post-detail.js
const app = getApp()
const api = require('../../utils/api')
const util = require('../../utils/util')
const subscribe = require('../../utils/subscribe') // 订阅消息囤票模块
const notify = require('../../utils/notify') // 互动通知共享模块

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
    canSend: false,
    keyboardHeight: 0,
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

  onUnload: function () {
    // 清理评论防抖定时器，避免页面销毁后延迟触发提交
    if (this._sendTimer) {
      clearTimeout(this._sendTimer)
      this._sendTimer = null
    }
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
    this.setData({
      commentContent: e.detail.value,
      canSend: !!e.detail.value.trim()
    })
  },

  // 键盘高度变化：手动顶起输入栏（adjust-position=false 避免整页被推走）
  onKeyboardHeightChange: function (e) {
    const h = (e.detail && e.detail.height) || 0
    if (h !== this.data.keyboardHeight) {
      this.setData({ keyboardHeight: h })
    }
  },

  // 输入框失焦兜底复位
  onCommentBlur: function () {
    if (this.data.keyboardHeight) {
      this.setData({ keyboardHeight: 0 })
    }
  },

  // 回复评论
  onReplyTap: function (e) {
    const comment = e.currentTarget.dataset.comment
    this.setData({ replyTo: comment })
  },

  // 提交评论（防抖：多次点击仅最后一次生效，400ms 窗口）
  onSubmitComment: function () {
    if (!util.requireLogin('发表评论')) return

    // 囤票：必须在点击手势的同步上下文里调用（防抖延迟后会丢手势）；
    // 同一批连点只在首次请求，避免授权弹窗重复排队
    if (!this._sendTimer) {
      subscribe.requestSubscribe(['commentReply'])
    }

    clearTimeout(this._sendTimer)
    this._sendTimer = setTimeout(() => {
      this._sendTimer = null
      this.doSubmitComment()
    }, 400)
  },

  // 实际提交评论
  doSubmitComment: async function () {
    const content = this.data.commentContent.trim()
    if (!content) {
      util.showToast('请输入评论内容')
      return
    }

    // submitting 仅用于按钮禁用态展示；发送期间有 loading 遮罩拦截点击
    this.setData({ submitting: true })

    // 内容安全检测
    const contentSafe = await util.checkContentSecurity(content)
    if (!contentSafe) {
      util.showToast('评论包含敏感信息，请修改后重试')
      this.setData({ submitting: false })
      return
    }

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
        canSend: false,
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

  // ===== 通知（统一委托 utils/notify.js 共享模块，社区页评论弹窗也用同一套） =====

  // 发送评论通知给帖子作者
  sendReplyNotification: function (commentContent) {
    const userInfo = app.globalData.userInfo || {}
    notify.notifyPostAuthorOnComment({
      post: this.data.post,
      postId: this.data.postId,
      content: commentContent,
      myOpenid: app.globalData.openid,
      myNickName: userInfo.nickName || '邻居'
    })
  },

  // 发送回复通知给被回复的评论者
  sendReplyToCommentNotification: function (commentContent) {
    const userInfo = app.globalData.userInfo || {}
    notify.notifyCommentAuthorOnReply({
      post: this.data.post,
      postId: this.data.postId,
      replyTo: this.data.replyTo,
      content: commentContent,
      myOpenid: app.globalData.openid,
      myNickName: userInfo.nickName || '邻居'
    })
  },

  // 发送点赞通知给帖子作者
  sendLikeNotification: function () {
    const userInfo = app.globalData.userInfo || {}
    notify.notifyPostAuthorOnLike({
      post: this.data.post,
      postId: this.data.postId,
      myOpenid: app.globalData.openid,
      nickName: userInfo.nickName || '邻居'
    })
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
