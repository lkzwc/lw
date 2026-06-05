// pages/notice-detail/notice-detail.js - 公告详情（Markdown渲染）
const app = getApp()
const api = require('../../utils/api')
const util = require('../../utils/util')

Page({
  data: {
    statusBarHeight: 20,
    id: '',
    notice: null,
    renderedContent: [],
    loading: true
  },

  onLoad: function (options) {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })

    if (options.id) {
      this.setData({ id: options.id })
      this.loadNotice(options.id)
    }
  },

  // 加载公告
  loadNotice: async function (id) {
    this.setData({ loading: true })
    try {
      const notice = await api.notice.getDetail(id)
      notice.dateStr = util.formatDate(notice.createTime, 'YYYY-MM-DD')

      // 渲染Markdown内容
      const renderedContent = this.renderMarkdown(notice.content || '')

      this.setData({
        notice,
        renderedContent,
        loading: false
      })
    } catch (err) {
      console.error('加载公告失败', err)
      util.showToast('加载失败')
      wx.navigateBack()
    }
  },

  // Markdown渲染器 - 支持 H1-H3、加粗、斜体、行内代码、代码块、有序/无序列表、引用、链接、图片、分割线
  renderMarkdown: function (md) {
    if (!md) return []
    const lines = md.split('\n')
    const result = []
    let i = 0

    while (i < lines.length) {
      let line = lines[i]

      // 空行跳过
      if (!line.trim()) { i++; continue }

      // 代码块 ```
      if (/^```/.test(line.trim())) {
        const codeLines = []
        i++
        while (i < lines.length && !/^```/.test(lines[i].trim())) {
          codeLines.push(lines[i])
          i++
        }
        i++ // 跳过结束的 ```
        result.push({ type: 'codeblock', text: codeLines.join('\n') })
        continue
      }

      // 分割线 ---
      if (/^---+$/.test(line.trim())) {
        result.push({ type: 'hr' })
        i++
        continue
      }

      // H1
      if (line.startsWith('# ') && !line.startsWith('## ')) {
        result.push({ type: 'h1', text: line.replace(/^# /, '') })
        i++
        continue
      }

      // H2
      if (line.startsWith('## ')) {
        result.push({ type: 'h2', text: line.replace(/^## /, '') })
        i++
        continue
      }

      // H3
      if (line.startsWith('### ')) {
        result.push({ type: 'h3', text: line.replace(/^### /, '') })
        i++
        continue
      }

      // 引用块 >（合并连续引用行）
      if (/^>\s?/.test(line)) {
        const quoteLines = []
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^>\s?/, ''))
          i++
        }
        result.push({ type: 'blockquote', text: quoteLines.join('\n'), segments: this.parseInline(quoteLines.join(' ')) })
        continue
      }

      // 无序列表
      if (/^[-*]\s/.test(line.trim())) {
        result.push({ type: 'li', segments: this.parseInline(line.trim().replace(/^[-*]\s/, '')) })
        i++
        continue
      }

      // 有序列表 1. 2. 等
      const olMatch = line.trim().match(/^(\d+)\.\s+(.*)$/)
      if (olMatch) {
        result.push({ type: 'oli', index: olMatch[1], segments: this.parseInline(olMatch[2]) })
        i++
        continue
      }

      // 图片（独占一行）
      const imgMatch = line.match(/!\[.*?\]\((.*?)\)/)
      if (imgMatch) {
        result.push({ type: 'image', src: imgMatch[1] })
        i++
        continue
      }

      // 段落（收集连续非空行合并为同一段落）
      const paraLines = [line]
      i++
      while (i < lines.length && lines[i].trim() &&
        !/^(#{1,3}\s|[-*]\s|\d+\.\s|>\s?|```|---+$|!\[)/.test(lines[i])) {
        paraLines.push(lines[i])
        i++
      }
      const paraText = paraLines.join(' ')
      result.push({ type: 'p', segments: this.parseInline(paraText) })
    }

    return result
  },

  // 解析行内格式：加粗、斜体、行内代码、链接
  parseInline: function (text) {
    if (!text) return [{ text: '', bold: false, italic: false, code: false, link: false }]
    const segments = []
    // 匹配顺序：行内代码 > 加粗 > 斜体 > 链接
    const regex = /(`[^`]+`)|\*\*(.+?)\*\*|\*(.+?)\*|_([^_]+?)_|\[([^\]]+)\]\(([^)]+)\)/g
    let lastIndex = 0
    let match

    while ((match = regex.exec(text)) !== null) {
      // 前置普通文本
      if (match.index > lastIndex) {
        segments.push({ text: text.slice(lastIndex, match.index), bold: false, italic: false, code: false, link: false })
      }

      if (match[1]) {
        // 行内代码 `code`
        segments.push({ text: match[1].slice(1, -1), bold: false, italic: false, code: true, link: false })
      } else if (match[2]) {
        // 加粗 **text**
        segments.push({ text: match[2], bold: true, italic: false, code: false, link: false })
      } else if (match[3] || match[4]) {
        // 斜体 *text* 或 _text_
        segments.push({ text: match[3] || match[4], bold: false, italic: true, code: false, link: false })
      } else if (match[5] && match[6]) {
        // 链接 [text](url)
        segments.push({ text: match[5], bold: false, italic: false, code: false, link: true, url: match[6] })
      }

      lastIndex = regex.lastIndex
    }

    if (lastIndex < text.length) {
      segments.push({ text: text.slice(lastIndex), bold: false, italic: false, code: false, link: false })
    }

    return segments.length > 0 ? segments : [{ text, bold: false, italic: false, code: false, link: false }]
  },

  // 图片预览
  onImageTap: function (e) {
    const src = e.currentTarget.dataset.src
    wx.previewImage({ current: src, urls: [src] })
  },

  // 链接点击（复制到剪贴板）
  onLinkTap: function (e) {
    const url = e.currentTarget.dataset.url
    if (!url) return
    wx.setClipboardData({
      data: url,
      success: () => { util.showToast('链接已复制') }
    })
  },

  // 返回
  onBackTap: function () {
    wx.navigateBack({
      delta: 1,
      fail: () => { wx.switchTab({ url: '/pages/index/index' }) }
    })
  },

  onShareAppMessage: function () {
    const notice = this.data.notice
    return {
      title: notice ? notice.title : '社区公告',
      path: `/pages/notice-detail/notice-detail?id=${this.data.id}`
    }
  }
})
