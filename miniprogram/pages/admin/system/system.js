// pages/admin/system/system.js
const app = getApp()
const systemLog = require('../../../utils/systemLog')
const util = require('../../../utils/util')

// 操作类型配色（与管理后台统一风格）
const ACTION_CONFIG = {
  create:  { label: '新增', icon: '＋', color: '#43A047', bg: 'rgba(67,160,71,0.10)' },
  update:  { label: '编辑', icon: '✎', color: '#1E88E5', bg: 'rgba(30,136,229,0.10)' },
  delete:  { label: '删除', icon: '✕', color: '#E53935', bg: 'rgba(229,57,53,0.10)' },
  publish: { label: '发布', icon: '◉', color: '#FF9800', bg: 'rgba(255,152,0,0.10)' },
  toggle:  { label: '切换', icon: '⇄', color: '#7E57C2', bg: 'rgba(126,87,194,0.10)' }
}

Page({
  data: {
    statusBarHeight: 20,
    // 统计看板
    statsTotal: 0,
    statsCards: [],
    // 订阅统计
    subTotal: 0,
    subAvailable: 0,
    subUsed: 0,
    pushHistory: [],
    // 筛选 Tab
    tabs: [
      { key: '', label: '全部' },
      { key: 'create', label: '新增' },
      { key: 'update', label: '编辑' },
      { key: 'delete', label: '删除' },
      { key: 'publish', label: '发布' },
      { key: 'toggle', label: '切换' }
    ],
    activeTab: '',
    // 日志列表
    logs: [],
    loading: true,
    hasMore: true,
    total: 0,
    page: 1,
    // 清理
    cleaning: false,
    // 初始化
    initializing: false
  },

  onLoad: async function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    if (!await util.requireAdmin()) return
    this.loadStats()
    this.loadSubscriptionStats()
    this.loadLogs()
  },

  onPullDownRefresh: function () {
    this.setData({ page: 1, logs: [], hasMore: true })
    Promise.all([this.loadStats(), this.loadSubscriptionStats(), this.loadLogs()]).then(() => {
      wx.stopPullDownRefresh()
    })
  },

  onReachBottom: function () {
    if (this.data.hasMore && !this.data.loading) {
      this.onLoadMore()
    }
  },

  // 加载统计看板
  loadStats: async function () {
    try {
      const { total, stats } = await systemLog.getStats()
      const cards = Object.keys(ACTION_CONFIG).map(key => ({
        key,
        label: ACTION_CONFIG[key].label,
        count: stats[key] || 0,
        color: ACTION_CONFIG[key].color
      }))
      this.setData({ statsTotal: total, statsCards: cards })
    } catch (err) {
      console.error('加载统计失败', err)
    }
  },

  // 加载订阅 & 推送统计
  loadSubscriptionStats: async function () {
    try {
      const res = await systemLog.getSubscriptionStats()
      const pushHistory = (res.pushHistory || []).map(item => ({
        ...item,
        timeStr: util.formatRelativeTime(item.createTime),
        stats: item.extra || {}
      }))
      this.setData({
        subTotal: res.total,
        subAvailable: res.available,
        subUsed: res.used,
        pushHistory
      })
    } catch (err) {
      console.error('加载订阅统计失败', err)
    }
  },

  // 加载日志列表
  loadLogs: async function () {
    if (this.data.loading && this.data.page > 1) return
    this.setData({ loading: true })

    try {
      const res = await systemLog.getList(this.data.page, 20, this.data.activeTab)

      const newLogs = res.list.map(item => {
        const cfg = ACTION_CONFIG[item.action] || { label: item.action, icon: '·', color: '#999', bg: '#f5f5f5' }
        return {
          ...item,
          actionLabel: cfg.label,
          actionIcon: cfg.icon,
          actionColor: cfg.color,
          actionBg: cfg.bg,
          timeStr: util.formatTime(item.createTime),
          relativeTime: util.formatRelativeTime(item.createTime)
        }
      })

      this.setData({
        logs: this.data.page === 1 ? newLogs : [...this.data.logs, ...newLogs],
        hasMore: res.hasMore,
        total: res.total,
        loading: false
      })
    } catch (err) {
      console.error('加载系统日志失败', err)
      this.setData({ loading: false })
    }
  },

  // Tab 切换筛选
  onTabTap: function (e) {
    const key = e.currentTarget.dataset.key
    if (key === this.data.activeTab) return
    this.setData({
      activeTab: key,
      page: 1,
      logs: [],
      hasMore: true
    })
    this.loadLogs()
  },

  // 加载更多
  onLoadMore: function () {
    if (!this.data.hasMore || this.data.loading) return
    // 只翻页，loading 由 loadLogs 自己管理（否则会触发其守卫直接 return 卡死）
    this.setData({ page: this.data.page + 1 })
    this.loadLogs()
  },

  // 清理过期日志
  onCleanLogs: function () {
    wx.showModal({
      title: '清理过期数据',
      content: '将删除 6 个月前的操作日志和已使用的订阅票据，不可恢复。确定要清理吗？',
      confirmText: '清理',
      confirmColor: '#E53935',
      success: async (res) => {
        if (!res.confirm) return
        this.setData({ cleaning: true })
        try {
          const result = await wx.cloud.callFunction({
            name: 'cleanLogs',
            data: { retentionDays: 180 }
          })
          const r = result.result || {}
          if (r.success) {
            util.showToast(`已清理 ${r.totalRemoved || 0} 条`)
            // 刷新统计
            this.loadStats()
            this.loadSubscriptionStats()
            this.setData({ page: 1, logs: [], hasMore: true })
            this.loadLogs()
          } else {
            util.showToast(r.errMsg || '清理失败')
          }
        } catch (err) {
          console.error('清理失败', err)
          util.showToast('清理失败')
        }
        this.setData({ cleaning: false })
      }
    })
  },

  // 一键初始化数据库
  onInitDatabase: function () {
    if (this.data.initializing) return
    wx.showModal({
      title: '初始化数据库',
      content: '将创建全部数据库集合，并写入「通用 + 一至四期」电话本基础数据。已存在的集合和数据会自动跳过，不会覆盖。确定要继续吗？',
      confirmText: '初始化',
      success: async (res) => {
        if (!res.confirm) return
        this.setData({ initializing: true })
        wx.showLoading({ title: '初始化中...', mask: true })
        try {
          const result = await wx.cloud.callFunction({ name: 'initDatabase' })
          const r = result.result || {}
          wx.hideLoading()
          if (r.success) {
            const created = r.createdCount || 0
            const added = (r.phonebooks && r.phonebooks.added || []).join('、') || '无'
            wx.showModal({
              title: '初始化完成',
              content: `新建集合 ${created} 个（其余已存在）\n新增电话本：${added}`,
              showCancel: false
            })
          } else {
            wx.showModal({ title: '初始化失败', content: r.errMsg || '未知错误', showCancel: false })
          }
        } catch (err) {
          wx.hideLoading()
          console.error('初始化数据库失败', err)
          util.showToast('初始化失败，请确认云函数已部署')
        }
        this.setData({ initializing: false })
      }
    })
  },

  onBackTap: function () {
    wx.navigateBack({
      delta: 1,
      fail: () => { wx.switchTab({ url: '/pages/index/index' }) }
    })
  }
})
