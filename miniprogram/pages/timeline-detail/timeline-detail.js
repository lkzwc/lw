// pages/timeline-detail/timeline-detail.js
const app = getApp()
const util = require('../../utils/util')
const api = require('../../utils/api')
const config = require('../../utils/config')

Page({
  data: {
    statusBarHeight: 20,
    id: '',
    detail: null,
    comments: [],
    commentInput: '',
    loading: true,
    isCreator: false,
    isAdmin: false
  },

  onLoad: function (options) {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })

    const id = options.id
    if (id) {
      this.setData({ id })
      this.loadDetail(id)
    } else {
      this.loadMockData()
    }
  },

  // 加载详情
  loadDetail: async function (id) {
    this.setData({ loading: true })
    
    try {
      const raw = await api.timeline.getDetail(id)

      const typeMap = {
        issue: '问题反馈',
        notice: '小区通知',
        improve: '建议改进'
      }
      const statusMap = {
        pending: '待处理',
        active: '待处理',   // 兼容旧数据
        processing: '处理中',
        resolved: '已解决'
      }
      const detail = {
        ...raw,
        userName: (raw.userInfo && raw.userInfo.nickName) || raw.userName || '邻居',
        avatar: (raw.userInfo && raw.userInfo.avatarUrl) || raw.avatar || '',
        title: raw.title || typeMap[raw.type] || '时间线详情',
        desc: raw.desc || '',
        typeLabel: typeMap[raw.type] || '',
        statusText: statusMap[raw.status] || '',
        status: raw.status === 'active' ? 'pending' : (raw.status || 'pending'),
        timeStr: util.formatRelativeTime(raw.createTime),
        images: raw.images || []
      }
      
      const commentList = await api.timeline.getComments(id)

      const comments = (commentList || []).map(item => ({
        _id: item._id,
        nickName: item.nickName || '邻居',
        avatar: item.avatar || '',
        content: item.content || '',
        timeStr: item.time ? util.formatRelativeTime(new Date(item.time)) : ''
      }))

      const openid = app.globalData.openid || ''
      const isAdmin = app.globalData.isAdmin || false

      this.setData({
        detail,
        comments,
        isCreator: raw._openid === openid,
        isAdmin,
        loading: false
      })
    } catch (err) {
      console.error('加载失败', err)
      this.setData({ loading: false })
      wx.showModal({
        title: '加载失败',
        content: '数据加载失败，请返回重试',
        showCancel: false,
        confirmText: '返回',
        success: () => {
          wx.navigateBack({ delta: 1, fail: () => wx.switchTab({ url: '/pages/index/index' }) })
        }
      })
    }
  },

  // 加载模拟数据（无ID时使用）
  loadMockData: function () {
    this.setData({
      loading: false,
      detail: {
        title: '小区动态',
        content: '暂无详细信息'
      }
    })
  },

  // 输入评论
  onCommentInput: function (e) {
    this.setData({ commentInput: e.detail.value })
  },

  // 发送评论
  onSendComment: async function () {
    const content = this.data.commentInput.trim()
    if (!content) {
      util.showToast('请输入评论内容')
      return
    }

    if (!util.requireLogin('评论')) return

    // 内容安全检测
    const safe = await util.checkContentSecurity(content)
    if (!safe) {
      util.showToast('内容包含敏感信息，请修改后重试')
      return
    }

    // 检查期数匹配
    const userPhase = app.globalData.userInfo?.phase
    const timelinePhase = this.data.detail?.phase
    if (userPhase && timelinePhase && config.phaseMap[userPhase] !== timelinePhase) {
      util.showToast('仅可参与所在期的讨论')
      return
    }
    if (!userPhase) {
      util.showToast('请先在"我的"设置期号')
      return
    }

    try {
      await api.timeline.addComment(this.data.id, content)

      const newComment = {
        _id: Date.now().toString(),
        nickName: app.globalData.userInfo?.nickName || '我',
        avatar: app.globalData.userInfo?.avatarUrl || '',
        content,
        timeStr: '刚刚'
      }
      
      this.setData({
        comments: [...this.data.comments, newComment],
        commentInput: ''
      })
      
      util.showToast('评论成功')
    } catch (err) {
      console.error('评论失败', err)
      util.showToast('评论失败，请重试')
    }
  },

  // 预览图片
  onImageTap: function (e) {
    const { images, current } = e.currentTarget.dataset
    wx.previewImage({
      current,
      urls: images
    })
  },

  // 修改状态
  onChangeStatus: function () {
    const detail = this.data.detail
    if (!detail) return

    const statusOptions = ['待处理', '处理中', '已解决']
    const statusValues = ['pending', 'processing', 'resolved']

    wx.showActionSheet({
      itemList: statusOptions,
      success: async (res) => {
        const newStatus = statusValues[res.tapIndex]
        if (newStatus === detail.status) return

        try {
          wx.showLoading({ title: '更新中...' })
          await api.admin.call('updateTimelineStatus', { timelineId: this.data.id, status: newStatus })
          wx.hideLoading()

          const statusMap = { pending: '待处理', processing: '处理中', resolved: '已解决' }
          this.setData({
            'detail.status': newStatus,
            'detail.statusText': statusMap[newStatus]
          })
          util.showToast('状态已更新')
        } catch (err) {
          wx.hideLoading()
          console.error('更新状态失败', err)
          util.showToast('更新失败')
        }
      }
    })
  },

  onShareAppMessage: function () {
    const detail = this.data.detail
    return {
      title: detail ? detail.title : '小区动态',
      path: `/pages/timeline-detail/timeline-detail?id=${this.data.id}`
    }
  },

  // 返回上一页
  onBackTap: function () {
    wx.navigateBack({
      delta: 1,
      fail: () => {
        wx.switchTab({ url: '/pages/index/index' })
      }
    })
  }
})
