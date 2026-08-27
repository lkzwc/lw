// pages/admin/activity/activity.js
const app = getApp()
const api = require('../../../utils/api')
const util = require('../../../utils/util')
const sysLog = require('../../../utils/systemLog')
const dayjs = require('dayjs')

Page({
  data: {
    statusBarHeight: 20,
    activities: [],
    totalCount: 0,
    ongoingCount: 0,
    loading: true,
    slideButtons: [{ text: '删除', type: 'warn' }]
  },

  onLoad: async function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    if (!await util.requireAdmin()) return
    this.loadActivities()
  },

  onPullDownRefresh: function () {
    this.loadActivities().then(() => {
      wx.stopPullDownRefresh()
    })
  },

  // Load activity list
  loadActivities: async function () {
    this.setData({ loading: true })

    try {
      const list = await api.activity.getAll()
      const total = list.length
      const today = dayjs().format('YYYY-MM-DD')

      let ongoingCount = 0
      const formattedList = list.map(item => {
        // 基于日期动态计算状态
        let status, statusLabel, statusClass
        if (item.date === today) {
          status = 'ongoing'
          statusLabel = '进行中'
          statusClass = 'status-active'
          ongoingCount++
        } else if (item.date < today) {
          status = 'ended'
          statusLabel = '已结束'
          statusClass = 'status-ended'
        } else {
          status = 'upcoming'
          statusLabel = '即将开始'
          statusClass = 'status-upcoming'
        }

        // 格式化日期显示
        const dateDisplay = item.date
          ? dayjs(item.date).format('YYYY/MM/DD')
          : ''

        // 星期几
        const weekDays = ['日', '一', '二', '三', '四', '五', '六']
        const dayOfWeek = item.date
          ? '周' + weekDays[dayjs(item.date).day()]
          : ''

        return {
          ...item,
          dateDisplay,
          dayOfWeek,
          joinCount: item.joinCount || 0,
          statusLabel,
          statusClass,
          status
        }
      })

      this.setData({
        activities: formattedList,
        totalCount: total,
        ongoingCount,
        loading: false
      })
    } catch (err) {
      console.error('load activities failed', err)
      this.setData({ loading: false })
    }
  },

  // Swipe-to-delete (soft delete via database)
  onSlideButtonTap: function (e) {
    const { index, id } = e.currentTarget.dataset

    wx.showModal({
      title: '确认删除',
      content: '删除后无法恢复，确定要删除这条活动吗？',
      confirmColor: '#FF4D4F',
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '删除中...' })
          try {
            await api.admin.call('deleteActivity', { activityId: id })
            wx.hideLoading()
            util.showToast('删除成功')
            sysLog.log({ action: 'delete', target: 'activities', summary: '删除活动' })

            const activities = this.data.activities.filter(item => item._id !== id)
            this.setData({
              activities,
              totalCount: this.data.totalCount - 1
            })
          } catch (err) {
            wx.hideLoading()
            console.error('delete failed', err)
            util.showToast('删除失败')
          }
        }
      }
    })
  },

  // Navigate back
  onBackTap: function () {
    wx.navigateBack({
      delta: 1,
      fail: () => {
        wx.switchTab({ url: '/pages/index/index' })
      }
    })
  }
})
