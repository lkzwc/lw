/**
 * utils/image.js - 图片压缩 + 上传工具
 *
 * - compress: 使用 wx.compressImage 缩放 + 质量压缩，确保上传文件 < 500KB
 * - upload: 压缩后上传到云存储，文件名加 hash 去重
 */

const MAX_FILE_SIZE = 500 * 1024        // 目标文件大小 500KB
const MAX_COMPRESSED_WIDTH = 720         // 压缩后最大宽度
const JPEG_QUALITY = 60                  // JPEG 质量 0~100

/**
 * 压缩图片，返回临时文件路径
 * 使用 wx.compressImage 同时处理缩放和质量，循环降质直到文件 < MAX_FILE_SIZE
 */
async function compress(tempFilePath, { quality = JPEG_QUALITY, maxWidth = MAX_COMPRESSED_WIDTH } = {}) {
  // 云存储 fileID 或 http 链接无需压缩
  if (tempFilePath.startsWith('cloud://') || tempFilePath.startsWith('http')) {
    return tempFilePath
  }

  const fs = wx.getFileSystemManager()
  let currentPath = tempFilePath
  let currentQuality = quality

  for (let retry = 0; retry < 5; retry++) {
    const currentStats = fs.statSync(currentPath)
    if (currentStats.size <= MAX_FILE_SIZE) {
      console.log(`[image] 压缩完成: ${(currentStats.size / 1024).toFixed(0)}KB`)
      return currentPath
    }

    // 使用 wx.compressImage 同时处理缩放和质量
    try {
      const res = await new Promise((resolve, reject) => {
        wx.compressImage({
          src: currentPath,
          quality: currentQuality,
          compressedWidth: maxWidth,
          compressHeight: Math.floor(maxWidth * 0.75), // 大致 4:3 比例
          success: resolve,
          fail: reject
        })
      })
      currentPath = res.tempFilePath
      currentQuality = Math.max(30, currentQuality - 10)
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
    return Math.random().toString(36).substring(2, 10)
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
 * 上传单张图片（带自动重试）
 * @param {string} tempFilePath - 本地临时文件路径
 * @param {string} dir - 云存储目录
 * @param {number} maxRetries - 最大重试次数（不含首次）
 * @returns {Promise<string|null>} 成功返回 fileID，失败返回 null
 */
async function uploadWithRetry(tempFilePath, dir, maxRetries = 2) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await upload(tempFilePath, dir)
    } catch (err) {
      console.warn(`[image] 第 ${attempt + 1} 次上传失败`, err)
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, 500 * (attempt + 1)))
      }
    }
  }
  return null
}

/**
 * 批量上传图片（分批并发，最多 3 张同时上传）
 * 每张图自动重试，最终只返回成功上传的 fileID，不使用本地路径兜底
 * @param {string[]} filePaths - 本地临时文件路径数组
 * @param {string} dir - 云存储目录
 * @returns {Promise<{fileIDs: string[], failedPaths: string[]}>} 成功的 fileID 数组 + 失败的本地路径数组
 */
async function uploadMultiple(filePaths, dir) {
  if (!filePaths || filePaths.length === 0) {
    return { fileIDs: [], failedPaths: [] }
  }

  const CONCURRENCY = 3
  const fileIDs = []
  const failedPaths = []

  for (let i = 0; i < filePaths.length; i += CONCURRENCY) {
    const batch = filePaths.slice(i, i + CONCURRENCY)
    const batchResults = await Promise.all(
      batch.map(fp => uploadWithRetry(fp, dir))
    )
    batchResults.forEach((fid, idx) => {
      if (fid) {
        fileIDs.push(fid)
      } else {
        failedPaths.push(batch[idx])
      }
    })
  }

  if (failedPaths.length > 0) {
    console.warn(`[image] ${failedPaths.length}/${filePaths.length} 张图片上传失败（已重试）`)
  }

  return { fileIDs, failedPaths }
}

module.exports = {
  compress,
  fileHash,
  upload,
  uploadWithRetry,
  uploadMultiple
}
