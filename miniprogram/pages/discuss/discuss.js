// pages/discuss/discuss.js - 业主议事厅列表版
const app = getApp()
const util = require('../../utils/util')
const api = require('../../utils/api')
const dayjs = require('dayjs')

Page({
  data: {
    topics: [],
    loading: true,
    statusBarHeight: 20,
    todayStr: '',
    endDateText: '',

    // 发布弹窗
    showPublishDialog: false,
    submitting: false,
    canSubmit: false,
    publishForm: {
      content: '',
      endDate: 0
    }
  },

  onLoad: function () {
    const sysInfo = wx.getSystemInfoSync()
    const todayStr = dayjs().format('YYYY-MM-DD')
    this.setData({ statusBarHeight: sysInfo.statusBarHeight, todayStr })
    this.loadTopics()
  },

  onPullDownRefresh: function () {
    this.loadTopics().then(() => {
      wx.stopPullDownRefresh()
    })
  },

  // 加载议题列表
  loadTopics: async function () {
    this.setData({ loading: true })

    try {
      const res = await api.discuss.getList()
      this.setData({ topics: this.formatTopics(res.list) })
    } catch (err) {
      console.error('加载议题失败', err)
    } finally {
      this.setData({ loading: false })
    }
  },

  // 格式化议题展示字段
  formatTopics: function (topics) {
    const now = Date.now()
    const statusMap = {
      discussing: '讨论中',
      voting: '投票中',
      resolved: '已解决',
      expired: '已过期'
    }

    return topics.map(item => {
      // 判断是否过期：endDate 是毫秒时间戳
      const isExpired = item.endDate && item.endDate > 0 && now >= item.endDate
      const endDateText = item.endDate > 0 ? util.formatEndDate(item.endDate) : ''
      return {
        ...item,
        title: item.title || '',
        description: item.description || item.desc || '',
        statusText: isExpired ? '已过期' : (item.statusText || statusMap[item.status] || '讨论中'),
        status: isExpired ? 'expired' : (item.status || 'discussing'),
        author: item.author || item.userName || '邻居',
        avatar: item.avatar || item.avatarUrl || '',
        createTime: item.createTime ? util.formatDate(item.createTime, 'MM-DD HH:mm') : '',
        commentCount: item.commentCount || 0,
        endDate: item.endDate || 0,
        endDateText,
        isExpired
      }
    })
  },

  // 点击议题 → 跳转详情
  onTopicTap: function (e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({
      url: `/pages/discuss-detail/discuss-detail?id=${id}`
    })
  },

  // 打开发布弹窗
  onPublishTap: function () {
    if (!util.requireLogin('发起议题')) return

    this.setData({
      showPublishDialog: true,
      publishForm: { content: '', endDate: 0 },
      endDateText: '',
      canSubmit: false
    })
  },

  // 关闭发布弹窗
  onClosePublishDialog: function () {
    this.setData({ showPublishDialog: false })
  },

  // 检查是否可以提交
  checkCanSubmit: function () {
    this.setData({ canSubmit: !!this.data.publishForm.content.trim() })
  },

  // 输入内容
  onContentInput: function (e) {
    this.setData({ 'publishForm.content': e.detail.value }, this.checkCanSubmit)
  },

  // 选择结束日期
  onEndDateChange: function (e) {
    const dateStr = e.detail.value  // "2026-06-10"
    const endDate = dayjs(dateStr).endOf('day').valueOf()
    // 格式化显示：2026年06月10日
    const display = dateStr.replace(/-/g, '月').replace(/^(\d{4})月/, '$1年') + '日'
    this.setData({
      'publishForm.endDate': endDate,
      endDateText: display
    })
  },

  // 提交发布
  onSubmit: async function () {
    if (!this.data.canSubmit || this.data.submitting) return
    this.setData({ submitting: true })

    try {
      const { publishForm } = this.data
      const topicContent = publishForm.content.trim()

      // 内容安全检测
      const safe = await util.checkContentSecurity(topicContent)
      if (!safe) {
        util.showToast('内容包含敏感信息，请修改后重试')
        return
      }

      await api.discuss.create({
        title: publishForm.content.trim().substring(0, 50),
        description: publishForm.content.trim(),
        endDate: publishForm.endDate || 0
      })

      util.showToast('发起成功')
      this.setData({
        showPublishDialog: false,
        publishForm: { content: '', endDate: 0 },
        endDateText: '',
        canSubmit: false
      })
      this.loadTopics()
    } catch (err) {
      console.error('发布失败', err)
      util.showToast(err.errMsg || err.message || '发起失败')
    } finally {
      this.setData({ submitting: false })
    }
  },

  onShareAppMessage: function () {
    return {
      title: '业主议事厅 - 共商共议，共建美好家园',
      path: '/pages/discuss/discuss'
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
