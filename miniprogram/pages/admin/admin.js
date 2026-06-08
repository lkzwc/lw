// pages/admin/admin.js
const app = getApp()
const api = require('../../utils/api')
const dayjs = require('dayjs')
const db = wx.cloud.database()
const _ = db.command

Page({
  data: {
    statusBarHeight: 20,
    totalPosts: 0,
    totalSkills: 0,
    totalComments: 0,
    totalUsers: 0,
    todayOnline: 0,
    totalCarpools: 0,
    totalActivities: 0
  },

  onLoad: function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    this.loadStats()
  },

  onShow: function () {
    this.loadStats()
  },

  // 加载统计数据
  loadStats: async function () {
    try {
      const today = dayjs().startOf('day').toDate()

      const [postsRes, skillsRes, usersRes, todayUsersRes, carpoolsRes, activitiesRes] = await Promise.all([
        db.collection('posts').where({ status: _.neq('deleted') }).count(),
        db.collection('skills').where({ status: _.neq('deleted') }).count(),
        db.collection('users').count(),
        db.collection('users').where({ updateTime: _.gte(today) }).count(),
        db.collection('carpools').where({ status: _.neq('deleted') }).count(),
        db.collection('activities').where({ status: _.neq('deleted') }).count()
      ])

      // 评论总数：汇总所有帖子的 commentCount
      const postsWithComments = await db.collection('posts')
        .where({ status: _.neq('deleted') })
        .field({ commentCount: true })
        .get()
      const totalComments = postsWithComments.data.reduce((sum, p) => sum + (p.commentCount || 0), 0)

      this.setData({
        totalPosts: postsRes.total || 0,
        totalSkills: skillsRes.total || 0,
        totalComments,
        totalUsers: usersRes.total || 0,
        todayOnline: todayUsersRes.total || 0,
        totalCarpools: carpoolsRes.total || 0,
        totalActivities: activitiesRes.total || 0
      })
    } catch (err) {
      console.error('加载统计失败', err)
    }
  },

  onNoticeManage: function () {
    wx.navigateTo({ url: '/pages/admin/notice/notice' })
  },
  onPostManage: function () {
    wx.navigateTo({ url: '/pages/admin/post/post' })
  },
  onSkillManage: function () {
    wx.navigateTo({ url: '/pages/admin/skill/skill' })
  },
  onCarpoolManage: function () {
    wx.navigateTo({ url: '/pages/admin/carpool/carpool' })
  },
  onActivityManage: function () {
    wx.navigateTo({ url: '/pages/admin/activity/activity' })
  },
  onUserManage: function () {
    wx.navigateTo({ url: '/pages/admin/user/user' })
  },
  onSystemLog: function () {
    wx.navigateTo({ url: '/pages/admin/system/system' })
  },

  onBackTap: function () {
    wx.navigateBack({
      delta: 1,
      fail: () => {
        wx.switchTab({ url: '/pages/index/index' })
      }
    })
  }
})
