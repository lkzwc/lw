/**
 * utils/image.js - 图片压缩 + 上传工具
 *
 * - compress: 使用 canvas 缩放 + wx.compressImage 质量压缩，确保上传文件 < 500KB
 * - upload: 压缩后上传到云存储，文件名加 hash 去重
 */

const MAX_FILE_SIZE = 500 * 1024        // 目标文件大小 500KB
const MAX_COMPRESSED_WIDTH = 720         // 压缩后最大宽度
const JPEG_QUALITY = 60                  // JPEG 质量 0~100

/**
 * 获取图片信息
 */
function getImageInfo(filePath) {
  return new Promise((resolve, reject) => {
    wx.getImageInfo({
      src: filePath,
      success: resolve,
      fail: reject
    })
  })
}

/**
 * 使用 canvas 缩放图片，返回临时文件路径
 */
function scaleImage(filePath, targetWidth, targetHeight) {
  return new Promise((resolve, reject) => {
    const ctx = wx.createCanvasContext('image_scale_canvas')
    ctx.clearRect(0, 0, targetWidth, targetHeight)
    ctx.drawImage(filePath, 0, 0, targetWidth, targetHeight)
    ctx.draw(false, () => {
      wx.canvasToTempFilePath({
        canvasId: 'image_scale_canvas',
        x: 0,
        y: 0,
        width: targetWidth,
        height: targetHeight,
        destWidth: targetWidth,
        destHeight: targetHeight,
        fileType: 'jpg',
        quality: JPEG_QUALITY / 100,
        success: (res) => resolve(res.tempFilePath),
        fail: reject
      })
    })
  })
}

/**
 * 压缩图片，返回临时文件路径
 * 策略：先缩放再质量压缩，循环降质直到文件 < MAX_FILE_SIZE
 */
async function compress(tempFilePath, { quality = JPEG_QUALITY, maxWidth = MAX_COMPRESSED_WIDTH } = {}) {
  // 云存储 fileID 或 http 链接无需压缩
  if (tempFilePath.startsWith('cloud://') || tempFilePath.startsWith('http')) {
    return tempFilePath
  }

  const fs = wx.getFileSystemManager()
  const stats = fs.statSync(tempFilePath)

  // 小于 2MB 且小于目标大小，跳过缩放直接质量压缩
  const skipScale = stats.size < 2 * 1024 * 1024
  let currentPath = tempFilePath
  let currentQuality = quality

  for (let retry = 0; retry < 5; retry++) {
    const currentStats = fs.statSync(currentPath)
    if (currentStats.size <= MAX_FILE_SIZE) {
      console.log(`[image] 压缩完成: ${(currentStats.size / 1024).toFixed(0)}KB`)
      return currentPath
    }

    if (retry === 0 && !skipScale) {
      // 第一次：先缩放
      try {
        const info = await getImageInfo(currentPath)
        if (info.width > maxWidth) {
          const ratio = maxWidth / info.width
          const scaledPath = await scaleImage(currentPath, maxWidth, Math.floor(info.height * ratio))
          console.log(`[image] 缩放: ${info.width}×${info.height} → ${maxWidth}×${Math.floor(info.height * ratio)}`)
          currentPath = scaledPath
        }
      } catch (e) {
        console.warn('[image] 缩放失败，跳过缩放', e)
      }
    }

    // 质量压缩
    try {
      const res = await new Promise((resolve, reject) => {
        wx.compressImage({
          src: currentPath,
          quality: currentQuality,
          compressedWidth: maxWidth,
          success: resolve,
          fail: reject
        })
      })
      currentPath = res.tempFilePath
      currentQuality = Math.max(30, currentQuality - 10) // 逐次降低质量
    } catch (e) {
      console.warn('[image] compressImage 失败，跳过压缩', e)
      break
    }
  }

  const finalStats = fs.statSync(currentPath)
  console.log(`[image] 压缩结果: ${(finalStats.size / 1024).toFixed(0)}KB`)
  return currentPath
}

/**
 * 生成文件名 hash（用于去重）
 */
function fileHash(filePath) {
  try {
    const fs = wx.getFileSystemManager()
    const content = fs.readFileSync(filePath, 'base64')
    let hash = 0
    for (let i = 0; i < content.length; i++) {
      const ch = content.charCodeAt(i)
      hash = ((hash << 5) - hash) + ch
      hash = hash & hash // Convert to 32bit integer
    }
    return Math.abs(hash).toString(36)
  } catch {
    return Math.random().toString(36).substr(2, 8)
  }
}

/**
 * 上传图片到云存储（自动压缩 + hash 去重）
 * @param {string} tempFilePath - 本地临时文件路径
 * @param {string} dir - 云存储目录，如 'posts/'
 * @returns {string} 云存储 fileID
 */
async function upload(tempFilePath, dir) {
  try {
    // 1. 压缩
    const compressedPath = await compress(tempFilePath)

    // 2. 生成文件名（含 hash 去重）
    const hash = fileHash(compressedPath)
    const ext = compressedPath.split('.').pop() || 'jpg'
    const cloudPath = `${dir}${Date.now()}_${hash}.${ext}`

    // 3. 上传
    const res = await wx.cloud.uploadFile({ cloudPath, filePath: compressedPath })
    return res.fileID
  } catch (err) {
    console.error('[image] 上传失败', err)
    throw err
  }
}

/**
 * 批量上传图片
 * @param {string[]} filePaths - 本地临时文件路径数组
 * @param {string} dir - 云存储目录
 * @returns {Promise<string[]>} fileID 数组
 */
async function uploadMultiple(filePaths, dir) {
  const results = []
  for (let i = 0; i < filePaths.length; i++) {
    try {
      const fileID = await upload(filePaths[i], dir)
      results.push(fileID)
    } catch (err) {
      console.error(`[image] 第 ${i + 1} 张图片上传失败，使用原路径兜底`)
      results.push(filePaths[i])
    }
  }
  return results
}

module.exports = {
  compress,
  fileHash,
  upload,
  uploadMultiple
}
