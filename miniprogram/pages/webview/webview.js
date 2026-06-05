// pages/webview/webview.js
const ALLOWED_DOMAINS = ['mp.weixin.qq.com', 'weixin.qq.com']

Page({
  data: {
    url: ''
  },

  onLoad: function (options) {
    const url = decodeURIComponent(options.url || '')

    // 域名白名单校验
    try {
      const parsed = new URL(url)
      if (!ALLOWED_DOMAINS.includes(parsed.hostname)) {
        wx.showToast({ title: '不支持访问该链接', icon: 'none', duration: 2000 })
        setTimeout(() => { wx.navigateBack() }, 1500)
        return
      }
    } catch (e) {
      wx.showToast({ title: '链接格式无效', icon: 'none', duration: 2000 })
      setTimeout(() => { wx.navigateBack() }, 1500)
      return
    }

    this.setData({ url })
  }
})