// pages/news/news.js
Page({
  data: {
    url: 'https://newsnow.busiyi.world/'
  },

  onLoad: function (options) {
    // 支持从外部传入 url
    if (options.url) {
      this.setData({ url: decodeURIComponent(options.url) })
    }
  },

  // web-view 消息回调（网页 postMessage 时触发，仅在特定时机回传）
  onMessage: function (e) {
    console.log('[news] web-view message:', e.detail && e.detail.data)
  },

  // web-view 加载失败
  onError: function (e) {
    console.error('[news] web-view 加载失败:', e.detail)
    wx.showToast({ title: '页面加载失败', icon: 'none' })
  },

  onShareAppMessage: function () {
    return {
      title: '新闻资讯 - 邻里圈',
      path: '/pages/news/news'
    }
  }
})
