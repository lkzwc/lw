// pages/news/news.js
// 每天60秒读懂世界 - 原生渲染版（数据由 getDailyNews 云函数服务端抓取）
Page({
  data: {
    statusBarHeight: 20,
    loading: true,
    loadFailed: false,
    newsInfo: null // { date, dayOfWeek, lunarDate, news[], tip, cover }
  },

  onLoad: function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    this.loadNews()
  },

  onPullDownRefresh: function () {
    this.loadNews().then(() => wx.stopPullDownRefresh())
  },

  // 加载新闻（云函数实例级缓存 10 分钟，下拉刷新开销很小）
  loadNews: async function () {
    this.setData({ loading: true, loadFailed: false })
    try {
      const res = await wx.cloud.callFunction({
        name: 'getDailyNews',
        data: {}
      })
      const result = res.result || {}
      if (!result.success || !result.data || !Array.isArray(result.data.news) || result.data.news.length === 0) {
        throw new Error(result.errMsg || '新闻数据为空')
      }
      this.setData({ newsInfo: result.data, loading: false })
    } catch (err) {
      console.error('加载新闻失败', err)
      this.setData({ loading: false, loadFailed: true })
    }
  },

  // 头图加载失败时隐藏（封面来自第三方 CDN，可能失效）
  onCoverError: function () {
    this.setData({ 'newsInfo.cover': '' })
  },

  onRetry: function () {
    this.loadNews()
  },

  onBackTap: function () {
    wx.navigateBack({
      delta: 1,
      fail: () => {
        wx.switchTab({ url: '/pages/index/index' })
      }
    })
  },

  onShareAppMessage: function () {
    return {
      title: '每天60秒读懂世界 - 邻里圈',
      path: '/pages/news/news'
    }
  }
})
