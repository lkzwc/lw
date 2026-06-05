// components/post-card/post-card.js
const app = getApp()
const api = require('../../utils/api')
const util = require('../../utils/util')

Component({
  properties: {
    post: {
      type: Object,
      value: {}
    }
  },

  data: {
    isLiked: false
  },

  lifetimes: {
    attached: function () {
      // 检查是否已点赞（直接从 likedBy 数组判断）
      if (app.globalData.isLoggedIn && this.properties.post._id) {
        const isLiked = api.post.checkLiked(this.properties.post, app.globalData.openid)
        this.setData({ isLiked })
      }
    }
  },

  methods: {
    // 阻止事件冒泡
    stopPropagation: function () {},

    // 点击卡片进入详情
    onTap: function (e) {
      const id = e.currentTarget.dataset.id
      wx.navigateTo({
        url: `/pages/post-detail/post-detail?id=${id}`
      })
    },

    // 预览图片
    onPreviewImage: function (e) {
      const url = e.currentTarget.dataset.url
      const urls = e.currentTarget.dataset.urls
      util.previewImage(urls, url)
    },

    // 点赞
    onLike: async function () {
      if (!app.globalData.isLoggedIn) {
        wx.showModal({
          title: '提示',
          content: '请先登录后再点赞',
          confirmText: '去登录',
          success: (res) => {
            if (res.confirm) {
              wx.switchTab({
                url: '/pages/mine/mine'
              })
            }
          }
        })
        return
      }

      // 防止连点
      if (this._liking) return
      this._liking = true

      try {
        // API 返回 { isLiked, likeCount } 为操作后的真实状态
        const result = await api.post.like(
          this.properties.post._id,
          app.globalData.openid
        )
        
        this.setData({ isLiked: result.isLiked })
        
        // 使用服务端返回的真实 likeCount，不客户端计算，避免负数和竞态
        const updatedPost = Object.assign({}, this.properties.post, { likeCount: result.likeCount })
        this.triggerEvent('update', { post: updatedPost })
      } catch (err) {
        console.error('点赞失败', err)
        util.showToast('操作失败')
      } finally {
        this._liking = false
      }
    },

    // 评论
    onComment: function () {
      // 直接跳转到详情页
      wx.navigateTo({
        url: `/pages/post-detail/post-detail?id=${this.properties.post._id}`
      })
    }
  }
})