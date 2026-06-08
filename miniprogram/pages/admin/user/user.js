// pages/admin/user/user.js
const app = getApp()
const util = require('../../../utils/util')
const sysLog = require('../../../utils/systemLog')
const db = wx.cloud.database()
const _ = db.command

Page({
  data: {
    statusBarHeight: 20,
    users: [],
    filteredUsers: [],
    totalCount: 0,
    bannedCount: 0,
    loading: true,
    keyword: ''
  },

  onLoad: function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    this.loadUsers()
  },

  onPullDownRefresh: function () {
    this.loadUsers().then(() => {
      wx.stopPullDownRefresh()
    })
  },

  // 加载用户列表
  loadUsers: async function () {
    this.setData({ loading: true })

    try {
      // 分批拉取（单次最多 100 条）
      const countRes = await db.collection('users').count()
      const total = countRes.total
      let allUsers = []

      for (let skip = 0; skip < total; skip += 100) {
        const res = await db.collection('users')
          .orderBy('createTime', 'desc')
          .skip(skip)
          .limit(100)
          .get()
        allUsers = allUsers.concat(res.data)
      }

      // 格式化
      const users = allUsers.map(u => ({
        _id: u._id,
        _openid: u._openid,
        nickName: u.nickName || '邻居',
        avatarUrl: u.avatarUrl || '',
        phase: u.phase || '',
        building: u.building || '',
        isBanned: !!u.isBanned,
        createTimeStr: util.formatRelativeTime(u.createTime),
        location: [u.phase, u.building].filter(Boolean).join(' ') || '未填写'
      }))

      const bannedCount = users.filter(u => u.isBanned).length

      this.setData({
        users,
        filteredUsers: users,
        totalCount: users.length,
        bannedCount,
        loading: false
      })
    } catch (err) {
      console.error('加载用户失败', err)
      this.setData({ loading: false })
    }
  },

  // 搜索过滤
  onSearchInput: function (e) {
    const keyword = e.detail.value.trim().toLowerCase()
    this.setData({ keyword })

    if (!keyword) {
      this.setData({ filteredUsers: this.data.users })
      return
    }

    const filtered = this.data.users.filter(u =>
      u.nickName.toLowerCase().includes(keyword) ||
      u.location.toLowerCase().includes(keyword)
    )
    this.setData({ filteredUsers: filtered })
  },

  // 清除搜索
  onSearchClear: function () {
    this.setData({
      keyword: '',
      filteredUsers: this.data.users
    })
  },

  // 切换封禁状态
  onToggleBan: async function (e) {
    const { id, index } = e.currentTarget.dataset
    const user = this.data.filteredUsers[index]
    if (!user) return

    const newBanned = !user.isBanned
    const action = newBanned ? '封禁' : '解封'

    wx.showModal({
      title: `确认${action}`,
      content: newBanned
        ? `封禁后该用户只能浏览内容，无法发帖、评论或参与互动。确定要封禁「${user.nickName}」吗？`
        : `确定要解封「${user.nickName}」吗？解封后用户将恢复正常权限。`,
      confirmText: action,
      confirmColor: newBanned ? '#FF4D4F' : '#4A90D9',
      success: async (res) => {
        if (res.confirm) {
          try {
            await db.collection('users').doc(id).update({
              data: {
                isBanned: newBanned,
                updateTime: db.serverDate()
              }
            })

            // 更新本地数据
            const users = this.data.users.map(u =>
              u._id === id ? { ...u, isBanned: newBanned } : u
            )
            const filteredUsers = this.data.filteredUsers.map((u, i) =>
              i === index ? { ...u, isBanned: newBanned } : u
            )
            const bannedCount = users.filter(u => u.isBanned).length

            this.setData({ users, filteredUsers, bannedCount })
            util.showToast(newBanned ? '已封禁' : '已解封')
            sysLog.log({ action: newBanned ? 'delete' : 'update', target: 'users', summary: (newBanned ? '封禁' : '解封') + '用户「' + user.nickName + '」' })
          } catch (err) {
            console.error('操作失败', err)
            util.showToast('操作失败')
          }
        }
      }
    })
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
