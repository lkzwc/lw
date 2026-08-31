// pages/community/community.js - 按设计图重构
const app = getApp()
const api = require('../../utils/api')
const util = require('../../utils/util')
const image = require('../../utils/image')
const subscribe = require('../../utils/subscribe')
const notify = require('../../utils/notify')

const PAGE_SIZE = 20

Page({
  data: {
    statusBarHeight: 20,
    posts: [],
    page: 1,
    hasMore: true,
    loading: true,
    loadingMore: false,
    refreshing: false,
    // 发布弹窗
    showPublishDialog: false,
    submitting: false,
    publishForm: {
      content: '',
      images: []
    },
    // 评论弹窗
    showCommentDialog: false,
    currentPost: {},
    currentComments: [],
    commentLoading: false,
    commentInput: '',
    replyTo: null,
    commentSending: false,
    canSendComment: false,
    keyboardHeight: 0,
    userAvatar: '',
    // 实时识别的标签（输入 # 自动提取，最多3个）
    detectedTags: [],
    // 搜索
    keyword: '',
    searchMode: false,
    searchPosts: [],
    searchPage: 1,
    searchHasMore: true,
    // 标签筛选（从帖子详情页点标签跳入）
    activeTag: '',
    // 计算属性（供 WXML 使用，WXML 不支持三元表达式的 .length 访问）
    currentListEmpty: true,
    currentHasMore: true,
  },

  // 同步计算属性（WXML 不支持三元表达式的属性访问，需预计算）
  _updateComputed: function (extra) {
    const merged = { ...this.data, ...extra }
    const { searchMode, posts, searchPosts, hasMore, searchHasMore } = merged
    const list = searchMode ? searchPosts : posts
    return {
      currentListEmpty: list.length === 0,
      currentHasMore: searchMode ? searchHasMore : hasMore,
      ...extra
    }
  },

  onLoad: function () {
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight })
    this.loadPosts()
    // 获取用户头像
    const userInfo = app.globalData.userInfo
    if (userInfo) {
      this.setData({ userAvatar: userInfo.avatarUrl || '' })
    }
  },

  onShow: function () {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({
        selected: 1
      })
    }
    // 帖子详情页点标签跳入 → 按标签筛选
    const pendingTag = app.globalData.communityTagFilter
    if (pendingTag) {
      app.globalData.communityTagFilter = null
      this.setData(this._updateComputed({
        activeTag: pendingTag,
        keyword: '',
        searchMode: false,
        searchPosts: [],
        searchPage: 1,
        searchHasMore: true
      }))
      this.loadPosts()
    } else if (this.data.posts.length > 0 && (!this._lastLoadTime || Date.now() - this._lastLoadTime > 30000)) {
      // 30 秒内不重复刷新
      this.loadPosts()
    }
    // 更新用户头像
    const userInfo = app.globalData.userInfo
    if (userInfo) {
      this.setData({ userAvatar: userInfo.avatarUrl || '' })
    }
  },

  onPullDownRefresh: function () {
    this.setData({ refreshing: true, page: 1, hasMore: true })
    this.loadPosts().then(() => {
      this.setData({ refreshing: false })
    })
  },

  // 滚动到底部加载更多（scroll-view 绑定）
  onScrollToLower: function () {
    if (this.data.searchMode) {
      if (this.data.searchHasMore && !this.data.loadingMore) {
        this.loadMoreSearch()
      }
    } else {
      if (this.data.hasMore && !this.data.loadingMore) {
        this.loadMore()
      }
    }
  },

  // 加载帖子
  loadPosts: async function () {
    this.setData({ loading: true })

    try {
      const { list, hasMore } = await api.post.getList({
        page: 1,
        pageSize: PAGE_SIZE,
        tag: this.data.activeTag || undefined
      })

      const posts = this.formatPosts(list)

      this.setData(this._updateComputed({
        posts,
        hasMore,
        page: 1
      }))
      this._lastLoadTime = Date.now()
    } catch (err) {
      console.error('加载帖子失败', err)
      // 保留已有列表，避免网络抖动把已加载内容清空成"假空态"
      if (this.data.posts.length === 0) {
        this.setData(this._updateComputed({
          posts: [],
          hasMore: false,
          page: 1
        }))
      } else {
        util.showToast('刷新失败，请稍后重试')
      }
    } finally {
      this.setData({ loading: false })
    }
  },

  // 加载更多
  loadMore: async function () {
    this.setData({ loadingMore: true })

    try {
      const nextPage = this.data.page + 1
      const { list, hasMore } = await api.post.getList({
        page: nextPage,
        pageSize: PAGE_SIZE,
        tag: this.data.activeTag || undefined
      })

      const posts = this.formatPosts(list)

      this.setData(this._updateComputed({
        posts: [...this.data.posts, ...posts],
        hasMore,
        page: nextPage
      }))
    } catch (err) {
      console.error('加载更多失败', err)
      util.showToast('加载失败')
    } finally {
      this.setData({ loadingMore: false })
    }
  },

  // 格式化帖子列表
  formatPosts: function (posts) {
    const openid = app.globalData.openid

    return posts.map(post => ({
      ...post,
      tag: post.tag || (post.tags && post.tags[0]) || '',
      timeStr: util.formatRelativeTime(post.createTime),
      isLiked: openid ? api.post.checkLiked(post, openid) : false
    }))
  },

  // ===== 搜索 =====

  // 搜索输入（300ms 防抖）
  onSearchInput: function (e) {
    const keyword = e.detail.value.trim()
    this.setData({ keyword })
    if (this._searchTimer) clearTimeout(this._searchTimer)
    if (!keyword) {
      this.setData({ searchMode: false, searchPosts: [], currentListEmpty: this.data.posts.length === 0, currentHasMore: this.data.hasMore })
      this._reloadStaleMainList()
      return
    }
    this._searchTimer = setTimeout(() => {
      this.doSearch(keyword)
    }, 300)
  },

  // 聚焦搜索
  onSearchFocus: function () {
    if (this.data.keyword && this.data.searchPosts.length > 0) {
      this.setData({ searchMode: true })
    }
  },

  // 清除搜索
  onSearchClear: function () {
    this.setData({
      keyword: '',
      searchMode: false,
      searchPosts: [],
      searchPage: 1,
      searchHasMore: true,
      currentListEmpty: this.data.posts.length === 0,
      currentHasMore: this.data.hasMore
    })
    this._reloadStaleMainList()
  },

  // 执行搜索
  doSearch: async function (keyword) {
    if (!keyword) return
    // 搜索与标签筛选互斥，搜索优先；若此前有标签筛选，主列表已失效，退出搜索时需重载
    if (this.data.activeTag) {
      this._mainListStale = true
    }
    this.setData({ searchMode: true, loading: true, activeTag: '' })

    try {
      const { list, hasMore } = await api.post.search(keyword, 1)
      // 竞态保护：响应回来时关键词已变更（如被清空），丢弃过期结果
      if (this.data.keyword !== keyword) {
        this.setData({ loading: false })
        return
      }
      const posts = this.formatPosts(list)

      this.setData(this._updateComputed({
        searchPosts: posts,
        searchPage: 1,
        searchHasMore: hasMore,
        loading: false
      }))
    } catch (err) {
      console.error('搜索失败', err)
      this.setData({ loading: false })
    }
  },

  // 主列表（posts）因标签筛选被清空而失效时，退出搜索后重载
  _reloadStaleMainList: function () {
    if (this._mainListStale) {
      this._mainListStale = false
      this.loadPosts()
    }
  },

  // 清除标签筛选
  onClearTagFilter: function () {
    this.setData({ activeTag: '' })
    this.loadPosts()
  },

  // 搜索加载更多
  loadMoreSearch: async function () {
    const { keyword, searchPage, searchPosts, searchHasMore } = this.data
    if (!searchHasMore || !keyword) return

    this.setData({ loadingMore: true })

    try {
      const nextPage = searchPage + 1
      const { list, hasMore } = await api.post.search(keyword, nextPage)
      const posts = this.formatPosts(list)

      this.setData(this._updateComputed({
        searchPosts: [...searchPosts, ...posts],
        searchPage: nextPage,
        searchHasMore: hasMore,
        loadingMore: false
      }))
    } catch (err) {
      console.error('加载更多搜索结果失败', err)
      this.setData({ loadingMore: false })
    }
  },

  // 点击帖子 → 打开评论半屏
  onPostTap: function (e) {
    const id = e.currentTarget.dataset.id
    const index = e.currentTarget.dataset.index
    const isSearch = e.currentTarget.dataset.search
    const list = isSearch ? this.data.searchPosts : this.data.posts
    const post = list[index]
    if (!post) return

    this.setData({
      showCommentDialog: true,
      currentPost: post,
      currentComments: [],
      commentInput: '',
      commentLoading: true
    })

    wx.hideTabBar()
    this.loadComments(id)

    // 囤票：用户进入评论界面，为自己囤「评论回复」票
    subscribe.requestSubscribe(['commentReply'])
  },

  // 点击评论按钮（与点击帖子卡片一样效果，catchtap 避免冒泡）
  onCommentBtnTap: function (e) {
    const id = e.currentTarget.dataset.id
    const index = e.currentTarget.dataset.index
    const isSearch = e.currentTarget.dataset.search
    const list = isSearch ? this.data.searchPosts : this.data.posts
    const post = list[index]
    if (!post) return

    this.setData({
      showCommentDialog: true,
      currentPost: post,
      currentComments: [],
      commentInput: '',
      commentLoading: true
    })

    wx.hideTabBar()
    this.loadComments(id)

    // 囤票：用户进入评论界面，为自己囤「评论回复」票
    subscribe.requestSubscribe(['commentReply'])
  },

  // 加载帖子评论（内嵌在 posts.comments 数组中）
  loadComments: async function (postId) {
    try {
      const list = await api.comment.getList(postId)

      const comments = list.map(item => ({
        _id: item._id,
        _openid: item._openid || '',
        nickName: item.nickName || '邻居',
        avatar: item.avatar || '',
        content: item.content || '',
        timeStr: item.time ? util.formatRelativeTime(new Date(item.time)) : '',
        parentId: item.parentId || null,
        isReply: !!item.parentId,
        replyToName: item.replyToName || ''
      }))

      this.setData({
        currentComments: comments,
        commentLoading: false
      })
    } catch (err) {
      console.error('[loadComments] 加载评论失败', err)
      this.setData({ commentLoading: false })
      wx.showToast({ title: '评论加载失败', icon: 'none' })
    }
  },

  // 关闭评论弹窗
  onCloseCommentDialog: function () {
    // 清理评论防抖定时器，避免弹窗关闭后延迟触发提交
    if (this._commentSendTimer) {
      clearTimeout(this._commentSendTimer)
      this._commentSendTimer = null
    }
    wx.showTabBar()
    this.setData({
      showCommentDialog: false,
      currentPost: {},
      currentComments: [],
      commentInput: '',
      canSendComment: false,
      keyboardHeight: 0,
      replyTo: null
    })
  },

  // 评论输入
  onCommentInput: function (e) {
    this.setData({
      commentInput: e.detail.value,
      canSendComment: !!e.detail.value.trim()
    })
  },

  // 回复评论
  onReplyTap: function (e) {
    const item = e.currentTarget.dataset.item
    this.setData({ replyTo: item })
  },

  onCommentBlur: function () {
    if (!this.data.commentInput.trim()) {
      this.setData({ replyTo: null })
    }
  },

  // 键盘高度变化：整体上移输入区（transform 不影响布局，评论列表高度不变）
  onKeyboardHeightChange: function (e) {
    const h = (e.detail && e.detail.height) || 0
    if (h !== this.data.keyboardHeight) {
      this.setData({ keyboardHeight: h })
    }
  },

  // 发送评论（防抖：多次点击仅最后一次生效，400ms 窗口）
  onSendComment: function (e) {
    const content = this.data.commentInput.trim()
    if (!content) {
      util.showToast('请输入评论内容')
      return
    }

    if (!util.requireLogin('评论')) return

    // 囤票：requestSubscribeMessage 只能由点击手势触发，
    // 防抖延迟后会丢手势，故在本批次首次点击时同步请求。
    // bindconfirm 不是点击手势，调用会报错——仅 tap 来源时请求。
    // 键盘发送的用户在进入评论区时（onPostTap/onCommentBtnTap）已囤过票。
    if (e && e.type === 'tap' && !this._commentSendTimer) {
      subscribe.requestSubscribe(['commentReply'])
    }

    clearTimeout(this._commentSendTimer)
    this._commentSendTimer = setTimeout(() => {
      this._commentSendTimer = null
      this.doSendComment()
    }, 400)
  },

  // 实际发送评论
  doSendComment: async function () {
    const content = this.data.commentInput.trim()
    if (!content) return // 防抖窗口内用户可能已清空输入

    const postId = this.data.currentPost._id
    if (!postId) return

    // commentSending 仅用于按钮禁用态展示
    this.setData({ commentSending: true })

    // 内容安全检测
    const contentSafe = await util.checkContentSecurity(content)
    if (!contentSafe) {
      util.showToast('评论包含敏感信息，请修改后重试')
      this.setData({ commentSending: false })
      return
    }

    // 提取回复目标
    const replyTo = this.data.replyTo

    // 乐观更新
    const newComment = {
      _id: Date.now().toString(),
      nickName: app.globalData.userInfo?.nickName || '我',
      avatar: app.globalData.userInfo?.avatarUrl || '',
      content,
      timeStr: '刚刚',
      isReply: !!replyTo,
      replyToName: replyTo ? replyTo.nickName : '',
      parentId: replyTo ? replyTo._id : null
    }
    const listKey = this.data.searchMode ? 'searchPosts' : 'posts'
    const postIndex = this.data[listKey].findIndex(p => p._id === postId)
    // 用闭包保存旧计数，失败回滚时不受后续操作影响
    const prevCount = this.data.currentPost.commentCount || 0
    const prevListCount = postIndex !== -1 ? (this.data[listKey][postIndex].commentCount || 0) : 0
    const newCount = prevCount + 1

    const updates = {
      currentComments: [...this.data.currentComments, newComment],
      commentInput: '',
      canSendComment: false,
      replyTo: null,
      'currentPost.commentCount': newCount
    }
    if (postIndex !== -1) {
      updates[`${listKey}[${postIndex}].commentCount`] = newCount
    }
    this.setData(updates)

    try {
      const commentData = { postId, content }
      if (replyTo) {
        commentData.parentId = replyTo._id
        commentData.replyToName = replyTo.nickName
      }
      const created = await api.comment.create(commentData)

      // 用服务端返回的真实 _id 替换乐观条目，避免对其回复时写入无效 parentId
      this.setData({
        currentComments: this.data.currentComments.map(c =>
          c._id === newComment._id ? { ...newComment, _id: created._id, _openid: created._openid } : c
        )
      })
      util.showToast('评论成功')

      // 通知帖子作者 + 被回复的评论者（fire-and-forget，notify 内部自动跳过自己）
      const myOpenid = app.globalData.openid
      const myNickName = (app.globalData.userInfo || {}).nickName || '邻居'
      notify.notifyPostAuthorOnComment({
        post: this.data.currentPost,
        postId,
        content,
        myOpenid,
        myNickName
      })
      if (replyTo) {
        notify.notifyCommentAuthorOnReply({
          post: this.data.currentPost,
          postId,
          replyTo,
          content,
          myOpenid,
          myNickName
        })
      }
      this.setData({ commentSending: false })
    } catch (err) {
      console.error('评论失败', err)
      // 回滚（恢复闭包保存的旧计数）
      this.setData({
        'currentPost.commentCount': prevCount,
        currentComments: this.data.currentComments.filter(c => c._id !== newComment._id),
        commentSending: false
      })
      if (postIndex !== -1) {
        this.setData({
          [`${listKey}[${postIndex}].commentCount`]: prevListCount
        })
      }
      util.showToast('评论失败，请重试')
    }
  },

  // 图片预览
  onImageTap: function (e) {
    const { images, current } = e.currentTarget.dataset
    wx.previewImage({
      current,
      urls: images
    })
  },

  // 阻止事件冒泡
  stopPropagation: function () {},

  // 点赞
  onLikeTap: async function (e) {
    if (!util.requireLogin('点赞')) return

    const id = e.currentTarget.dataset.id

    // 防止同一帖子连点
    if (!this._likeLocks) this._likeLocks = {}
    if (this._likeLocks[id]) return
    this._likeLocks[id] = true

    const listKey = this.data.searchMode ? 'searchPosts' : 'posts'
    const posts = this.data[listKey]
    const index = posts.findIndex(p => p._id === id)
    if (index === -1) { this._likeLocks[id] = false; return }

    const post = posts[index]
    const newIsLiked = !post.isLiked
    const newLikeCount = Math.max(0, (post.likeCount || 0) + (newIsLiked ? 1 : -1))
    this.setData({
      [`${listKey}[${index}].isLiked`]: newIsLiked,
      [`${listKey}[${index}].likeCount`]: newLikeCount
    })

    try {
      // 使用服务端返回的真实状态同步
      const result = await api.post.like(id, app.globalData.openid)
      this.setData({
        [`${listKey}[${index}].isLiked`]: result.isLiked,
        [`${listKey}[${index}].likeCount`]: result.likeCount
      })
      // 点赞成功且非自己的帖子 → 通知帖子作者（fire-and-forget，内部去重）
      if (result.isLiked) {
        const userInfo = app.globalData.userInfo || {}
        notify.notifyPostAuthorOnLike({
          post,
          postId: id,
          myOpenid: app.globalData.openid,
          nickName: userInfo.nickName || '邻居'
        })
      }
    } catch (err) {
      console.error('点赞失败', err)
      this.setData({
        [`${listKey}[${index}].isLiked`]: post.isLiked,
        [`${listKey}[${index}].likeCount`]: post.likeCount
      })
      util.showToast('操作失败')
    } finally {
      this._likeLocks[id] = false
    }
  },

  // 打开发布弹窗
  onPublishTap: function () {
    if (!util.requireLogin('发布')) return

    this.setData({
      showPublishDialog: true,
      submitting: false,
      publishForm: {
        content: '',
        images: []
      },
      detectedTags: []
    })
  },

  // 关闭发布弹窗
  onClosePublishDialog: function () {
    this.setData({
      showPublishDialog: false,
      detectedTags: []
    })
  },

  // 添加图片
  onAddImage: function () {
    const count = 6 - this.data.publishForm.images.length
    wx.chooseMedia({
      count,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const images = [...this.data.publishForm.images, ...res.tempFiles.map(f => f.tempFilePath)]
        this.setData({ 'publishForm.images': images })
      }
    })
  },

  // 删除图片
  onDeleteImage: function (e) {
    const index = e.currentTarget.dataset.index
    const images = this.data.publishForm.images.filter((_, i) => i !== index)
    this.setData({ 'publishForm.images': images })
  },

  // 提交帖子 - 写入云数据库
  onSubmitPost: async function () {
    const { content, images } = this.data.publishForm

    if (!content.trim()) {
      util.showToast('请输入帖子内容')
      return
    }

    // 囤票：requestSubscribeMessage 必须由点击动作直接触发（不能在 await 之后），
    // 所以在发布流程开头同步请求；作者囤「点赞+评论」票，后续有人互动时才能收到通知
    subscribe.requestSubscribe(['like', 'comment'])

    this.setData({ submitting: true })
    wx.showLoading({ title: '发布中...' })

    try {
      const trimmed = content.trim()

      // 内容安全检测
      const contentSafe = await util.checkContentSecurity(trimmed)
      if (!contentSafe) {
        wx.hideLoading()
        util.showToast('内容包含敏感信息，请修改后重试')
        this.setData({ submitting: false })
        return
      }

      // 上传图片到云存储
      const { fileIDs: uploadedImages, failedPaths } = await image.uploadMultiple(images, 'posts/')

      // 有图片上传失败时，提示用户选择重试或跳过
      if (failedPaths.length > 0) {
        wx.hideLoading()
        const { confirm } = await wx.showModal({
          title: '图片上传失败',
          content: `${failedPaths.length}张图片上传失败，是否重试？`,
          confirmText: '重试',
          cancelText: '跳过'
        })
        if (confirm) {
          wx.showLoading({ title: '重新上传...' })
          const retryResult = await image.uploadMultiple(failedPaths, 'posts/')
          uploadedImages.push(...retryResult.fileIDs)
          wx.hideLoading()
          if (retryResult.failedPaths.length > 0) {
            util.showToast(`${retryResult.failedPaths.length}张图片仍上传失败，已跳过`)
          }
        } else {
          util.showToast(`${failedPaths.length}张图片已跳过`)
          wx.showLoading({ title: '发布中...' })
        }
      }

      // 从内容中自动提取 # 标签（最多3个）
      const detectedTags = this.extractHashTags(trimmed)

      let autoTag = '闲聊'
      if (detectedTags.length > 0) {
        autoTag = detectedTags[0]
      } else {
        // 兜底：关键词自动识别
        const keyTags = [
          { tag: '求助', keys: ['求助', '帮忙', '请问', '谁知道', '帮帮忙'] },
          { tag: '分享', keys: ['分享', '推荐', '安利', '好物'] },
          { tag: '活动', keys: ['活动', '聚会', '报名', '组织', '一起'] },
          { tag: '拼车', keys: ['拼车', '顺风车', '捎一段', '顺路'] },
          { tag: '闲置', keys: ['闲置', '转让', '二手', '出售', '免费送'] },
          { tag: '邻里', keys: ['邻居', '小区', '物业', '楼道', '电梯'] }
        ]
        for (const item of keyTags) {
          if (item.keys.some(k => trimmed.includes(k))) {
            autoTag = item.tag
            break
          }
        }
      }

      await api.post.create({
        content: trimmed,
        tag: autoTag,
        tags: detectedTags.length > 0 ? detectedTags : [autoTag],
        images: uploadedImages
      })

      wx.hideLoading()
      util.showToast('发布成功')

      this.setData({
        showPublishDialog: false,
        submitting: false,
        detectedTags: []
      })
      this.loadPosts()
    } catch (err) {
      console.error('发布帖子失败', err)
      wx.hideLoading()
      this.setData({ submitting: false })
      util.showToast('发布失败，请重试')
    }
  },

  // ===== # 标签自动识别 =====

  /**
   * 从内容中提取 # 标签（如 #测试 #开发）
   * 返回去重后的标签名数组，最多3个
   */
  extractHashTags: function (content) {
    const tagSet = new Set()
    const regex = /#([^#\s]+)/g
    let match
    while ((match = regex.exec(content)) !== null) {
      if (tagSet.size >= 3) break
      tagSet.add(match[1])
    }
    return Array.from(tagSet)
  },

  /**
   * 内容输入 - 实时识别 # 标签，显示在输入框下方
   */
  onContentInput: function (e) {
    const content = e.detail.value
    const detectedTags = this.extractHashTags(content)

    this.setData({
      'publishForm.content': content,
      detectedTags
    })
  },

  onShareAppMessage: function () {
    return {
      title: '邻里圈 - 社区动态',
      path: '/pages/community/community'
    }
  }
});
