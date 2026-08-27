// pages/admin/notice/notice.js
const app = getApp()
const api = require('../../../utils/api')
const util = require('../../../utils/util')
const config = require('../../../utils/config')
const sysLog = require('../../../utils/systemLog')

Page({
  data: {
    statusBarHeight: 20,
    notices: [],
    totalCount: 0,
    loading: true,
    showModal: false,
    editId: '',
    slideButtons: [{ text: '删除', type: 'warn' }],
    formData: {
      title: '',
      content: '',
      status: 'draft'
    }
  },

  onLoad: async function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    if (!await util.requireAdmin()) return
    this.loadNotices()
  },

  onPullDownRefresh: function () {
    this.loadNotices().then(() => {
      wx.stopPullDownRefresh()
    })
  },

  // 加载公告列表
  loadNotices: async function () {
    this.setData({ loading: true })
    
    try {
      const notices = await api.notice.getAll()
      
      const formattedNotices = notices.map(item => ({
        ...item,
        createTimeStr: util.formatRelativeTime(item.createTime)
      }))
      
      this.setData({
        notices: formattedNotices,
        totalCount: notices.length,
        loading: false
      })
    } catch (err) {
      console.error('加载公告失败', err)
      this.setData({ loading: false })
    }
  },

  // 新增公告
  onAddNotice: function () {
    this.setData({
      showModal: true,
      editId: '',
      formData: {
        title: '',
        content: '',
        status: 'draft'
      }
    })
  },

  // 编辑公告
  onEditNotice: function (e) {
    const id = e.currentTarget.dataset.id
    const notice = this.data.notices.find(item => item._id === id)
    
    if (notice) {
      this.setData({
        showModal: true,
        editId: id,
        formData: {
          title: notice.title,
          content: notice.content || '',
          status: notice.status || 'draft'
        }
      })
    }
  },

  // 左滑删除
  onSlideButtonTap: function (e) {
    const { index, id } = e.currentTarget.dataset

    wx.showModal({
      title: '确认删除',
      content: '删除后无法恢复，确定要删除这条公告吗？',
      confirmColor: '#FF4D4F',
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '删除中...' })
          try {
            await api.admin.call('deleteNotice', { noticeId: id })
            wx.hideLoading()
            util.showToast('删除成功')
            sysLog.log({ action: 'delete', target: 'notices', summary: '删除公告「' + (this.data.notices.find(n => n._id === id) || {}).title + '」' })
            const notices = this.data.notices.filter(item => item._id !== id)
            this.setData({ notices, totalCount: notices.length })
          } catch (err) {
            wx.hideLoading()
            console.error('删除失败', err)
            util.showToast('删除失败')
          }
        }
      }
    })
  },

  // 关闭弹窗
  onCloseModal: function () {
    this.setData({ showModal: false })
  },

  // 输入标题
  onTitleInput: function (e) {
    this.setData({ 'formData.title': e.detail.value })
  },

  // 输入内容
  onContentInput: function (e) {
    this.setData({ 'formData.content': e.detail.value })
  },

  // 切换状态
  onStatusChange: function (e) {
    this.setData({
      'formData.status': e.detail.value ? 'active' : 'draft'
    })
  },

  // 保存公告
  onSaveNotice: async function () {
    const { title, content, status } = this.data.formData
    
    if (!title.trim()) {
      util.showToast('请输入标题')
      return
    }
    
    if (!content.trim()) {
      util.showToast('请输入内容')
      return
    }
    
    util.showLoading('保存中...')
    
    try {
      const data = {
        title: title.trim(),
        content: content.trim(),
        status
      }

      // 判断是否需要触发推送：新建且为 active，或从非 active 改为 active
      const prevNotice = this.data.editId
        ? this.data.notices.find(n => n._id === this.data.editId)
        : null
      const wasActive = prevNotice && prevNotice.status === 'active'
      const shouldPush = status === 'active' && !wasActive

      let noticeId = this.data.editId

      if (this.data.editId) {
        await api.admin.call('updateNotice', { noticeId: this.data.editId, data })
      } else {
        const r = await api.admin.call('createNotice', data)
        noticeId = r.noticeId
      }
      
      // 公告首次发布 → 异步调用云函数批量推送订阅消息
      if (shouldPush && config.subscribeTemplates.noticePublish) {
        const now = new Date()
        const timeStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

        wx.cloud.callFunction({
          name: 'sendBatchNotice',
          data: {
            templateId: config.subscribeTemplates.noticePublish,
            noticeId: noticeId,
            data: {
              thing1: { value: title.trim() },
              thing2: { value: content.trim().slice(0, 20) },
              time3: { value: timeStr }
            }
          }
        }).then(res => {
          const r = res.result || {}
          console.log('[sendBatchNotice] 推送完成', r)
          // 推送统计写入系统日志
          sysLog.log({
            action: 'publish',
            target: 'subscriptions',
            summary: `公告推送完成：订阅 ${r.total || 0} 人，成功 ${r.sent || 0}，失败 ${r.failed || 0}`,
            extra: { type: 'push_stats', noticeId, total: r.total, sent: r.sent, failed: r.failed }
          })
        }).catch(err => {
          console.error('[sendBatchNotice] 推送失败', err)
          sysLog.log({
            action: 'publish',
            target: 'subscriptions',
            summary: '公告推送失败：' + (err.errMsg || err.message || '未知错误'),
            extra: { type: 'push_error', noticeId }
          })
        })
      }

      util.hideLoading()
      util.showToast('保存成功')
      sysLog.log({
        action: this.data.editId ? 'update' : (status === 'active' ? 'publish' : 'create'),
        target: 'notices',
        summary: (this.data.editId ? '编辑' : '新增') + '公告「' + title.trim() + '」'
      })
      this.onCloseModal()
      this.loadNotices()
    } catch (err) {
      console.error('保存失败', err)
      util.hideLoading()
      
      // 更详细的错误提示
      let msg = '保存失败'
      if (err.errMsg && err.errMsg.includes('collection')) {
        msg = '请先在云开发控制台创建 notices 集合'
      }
      util.showToast(msg)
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
