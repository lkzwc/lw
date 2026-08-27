// utils/util.js - 工具函数
const dayjs = require('dayjs')

/**
 * 内部：统一解析各种日期输入 → Date 对象
 * 兼容 Date 对象、云数据库 serverDate 对象（{$date: timestamp}）、时间戳、字符串
 */
const parseDate = (input) => {
  if (!input) return null
  let date
  if (input instanceof Date) {
    date = input
  } else if (typeof input === 'object' && input.$date) {
    date = new Date(input.$date)
  } else {
    date = new Date(input)
  }
  return isNaN(date.getTime()) ? null : date
}

/**
 * 格式化时间 → "2026/06/04 16:25:00"
 */
const formatTime = (input) => {
  const d = parseDate(input)
  return d ? dayjs(d).format('YYYY/MM/DD HH:mm:ss') : ''
}

/**
 * 按模板格式化日期，支持 YYYY MM DD HH mm ss
 */
const formatDate = (date, fmt = 'YYYY-MM-DD') => {
  const d = parseDate(date)
  return d ? dayjs(d).format(fmt) : ''
}

/**
 * 格式化相对时间（中文）
 */
const formatRelativeTime = (input) => {
  const date = parseDate(input)
  if (!date) return ''

  const now = new Date()
  const diff = now - date

  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  const week = 7 * day
  const month = 30 * day

  if (diff < minute) {
    return '刚刚'
  } else if (diff < hour) {
    return `${Math.floor(diff / minute)}分钟前`
  } else if (diff < day) {
    return `${Math.floor(diff / hour)}小时前`
  } else if (diff < week) {
    return `${Math.floor(diff / day)}天前`
  } else if (diff < month) {
    return `${Math.floor(diff / week)}周前`
  } else {
    return dayjs(date).format('M月D日')
  }
}

/**
 * 防抖函数
 */
const debounce = (fn, delay = 500) => {
  let timer = null
  return function (...args) {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      fn.apply(this, args)
    }, delay)
  }
}

/**
 * 内容安全检测
 * @returns {boolean} true = 内容安全（或检测服务异常时放行），false = 确认含敏感信息
 */
const checkContentSecurity = async (content) => {
  try {
    const res = await wx.cloud.callFunction({
      name: 'checkContent',
      data: { content }
    })
    const result = res.result || {}

    // 明确标记为敏感内容
    if (result.sensitive) {
      return false
    }

    // safe === true 或检测服务异常（error）时均放行，避免误报
    return true
  } catch (err) {
    // 云函数调用失败（网络问题等）→ 放行，不阻断用户操作
    console.error('内容安全检测调用失败', err)
    return true
  }
}

/**
 * 显示加载提示
 */
const showLoading = (title = '加载中...') => {
  wx.showLoading({ title, mask: true })
}

/**
 * 隐藏加载提示
 */
const hideLoading = () => {
  wx.hideLoading()
}

/**
 * 显示提示消息
 */
const showToast = (title, icon = 'none') => {
  wx.showToast({ title, icon, duration: 2000 })
}

/**
 * 预览图片
 */
const previewImage = (urls, current = '') => {
  wx.previewImage({
    urls,
    current
  })
}

/**
 * 格式化结束日期时间戳为显示文本
 */
const formatEndDate = (ts) => {
  if (!ts || ts <= 0) return ''
  return dayjs(ts).format('YYYY年MM月DD日')
}

/**
 * 检查当前用户是否被封禁
 * 封禁用户只能浏览，所有写操作被拦截
 * @returns {boolean} true = 已被封禁（调用方应 return 中止操作）
 */
const checkBanned = () => {
  const app = getApp()
  if (app.globalData.isBanned) {
    wx.showModal({
      title: '账号受限',
      content: '您的账号已被管理员限制使用，当前仅可浏览内容，无法发布、评论或参与互动。如有疑问请联系管理员。',
      confirmText: '知道了',
      showCancel: false
    })
    return true
  }
  return false
}

/**
 * 检查登录状态，未登录则弹窗引导
 * 统一替代各页面重复的 "检查登录 → 弹窗 → 跳转" 逻辑
 *
 * @param {string} [action=''] - 操作名称，用于提示文案，如 '点赞'、'评论'
 * @returns {boolean} 是否已登录
 */
const requireLogin = (action = '') => {
  const app = getApp()
  if (app.globalData.isLoggedIn && app.globalData.openid) {
    // 已登录 — 检查是否被封禁
    if (app.globalData.isBanned) {
      wx.showModal({
        title: '账号受限',
        content: '您的账号已被管理员限制使用，当前仅可浏览内容，无法发布、评论或参与互动。如有疑问请联系管理员。',
        confirmText: '知道了',
        showCancel: false
      })
      return false
    }
    return true
  }

  const content = action ? `请先登录后再${action}` : '请先登录'
  wx.showModal({
    title: '提示',
    content,
    confirmText: '去登录',
    success: (res) => {
      if (res.confirm) {
        wx.switchTab({ url: '/pages/mine/mine' })
      }
    }
  })
  return false
}

/**
 * 校验当前用户是否为管理员（管理后台页面级守卫）
 * globalData.isAdmin 可能因异步回源尚未就绪，这里回源 users 集合确认
 * @returns {Promise<boolean>} true = 是管理员；false = 已提示并跳回首页（调用方应 return）
 */
const requireAdmin = async () => {
  const app = getApp()

  if (app.globalData.isLoggedIn && app.globalData.isAdmin) {
    return true
  }

  try {
    const openid = app.globalData.openid || wx.getStorageSync('openid')
    if (openid) {
      const db = wx.cloud.database()
      const res = await db.collection('users')
        .where({ _openid: openid })
        .field({ isAdmin: true })
        .get()
      if (res.data.length > 0 && res.data[0].isAdmin) {
        app.globalData.isAdmin = true
        wx.setStorageSync('isAdmin', true)
        return true
      }
    }
  } catch (err) {
    console.warn('校验管理员身份失败', err)
  }

  wx.showToast({ title: '无权限访问', icon: 'none' })
  setTimeout(() => {
    wx.switchTab({ url: '/pages/index/index' })
  }, 800)
  return false
}

module.exports = {
  formatTime,
  formatDate,
  formatRelativeTime,
  formatEndDate,
  debounce,
  checkContentSecurity,
  checkBanned,
  requireLogin,
  requireAdmin,
  showLoading,
  hideLoading,
  showToast,
  previewImage
}
