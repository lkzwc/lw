// pages/admin/carpool/carpool.js
const app = getApp()
const api = require('../../../utils/api')
const util = require('../../../utils/util')
const sysLog = require('../../../utils/systemLog')

Page({
  data: {
    statusBarHeight: 20,
    carpools: [],
    totalCount: 0,
    loading: true,
    slideButtons: [{ text: '删除', type: 'warn' }]
  },

  onLoad: async function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    if (!await util.requireAdmin()) return
    this.loadCarpools()
  },

  onPullDownRefresh: function () {
    this.loadCarpools().then(() => {
      wx.stopPullDownRefresh()
    })
  },

  // Load carpool list
  loadCarpools: async function () {
    this.setData({ loading: true })

    try {
      const list = await api.carpool.getAll()
      const total = list.length

      const formattedList = list.map(item => ({
        ...item,
        createTimeStr: util.formatRelativeTime(item.createTime),
        isLongTerm: item.type === 'long'
      }))

      this.setData({
        carpools: formattedList,
        totalCount: total,
        loading: false
      })
    } catch (err) {
      console.error('load carpools failed', err)
      this.setData({ loading: false })
    }
  },

  // Swipe-to-delete
  onSlideButtonTap: function (e) {
    const { index, id } = e.currentTarget.dataset

    wx.showModal({
      title: '确认删除',
      content: '删除后无法恢复，确定要删除这条拼车信息吗？',
      confirmColor: '#FF4D4F',
      success: async (res) => {
        if (res.confirm) {
          try {
            await api.admin.call('deleteCarpool', { carpoolId: id })
            util.showToast('删除成功')
            sysLog.log({ action: 'delete', target: 'carpools', summary: '删除拼车信息' })

            const carpools = this.data.carpools.filter(item => item._id !== id)
            this.setData({
              carpools,
              totalCount: this.data.totalCount - 1
            })
          } catch (err) {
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
