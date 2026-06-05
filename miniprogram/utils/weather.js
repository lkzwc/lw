// utils/weather.js - 天气查询模块（基于 wttr.in）
const config = require('./config')

// 缓存 key
const CACHE_KEY = 'weather_cache'
// 缓存有效期 30 分钟
const CACHE_TTL = 30 * 60 * 1000

/**
 * weatherCode → { desc: 中文描述, icon: emoji }
 * 基于 WorldWeatherOnline 天气代码映射
 */
const WEATHER_CODE_MAP = {
  113: { desc: '晴', icon: '☀️' },
  116: { desc: '多云', icon: '⛅' },
  119: { desc: '阴', icon: '☁️' },
  122: { desc: '阴', icon: '☁️' },
  143: { desc: '薄雾', icon: '🌫️' },
  176: { desc: '可能有雨', icon: '🌦️' },
  179: { desc: '可能有雪', icon: '🌨️' },
  182: { desc: '雨夹雪', icon: '🌨️' },
  185: { desc: '冻雨', icon: '🌧️' },
  200: { desc: '雷阵雨', icon: '⛈️' },
  227: { desc: '暴风雪', icon: '🌨️' },
  230: { desc: '暴风雪', icon: '🌨️' },
  248: { desc: '雾', icon: '🌫️' },
  260: { desc: '冻雾', icon: '🌫️' },
  263: { desc: '小毛毛雨', icon: '🌦️' },
  266: { desc: '毛毛雨', icon: '🌦️' },
  281: { desc: '冻雨', icon: '🌧️' },
  284: { desc: '冻雨', icon: '🌧️' },
  293: { desc: '小雨', icon: '🌦️' },
  296: { desc: '小雨', icon: '🌧️' },
  299: { desc: '中雨', icon: '🌧️' },
  302: { desc: '中雨', icon: '🌧️' },
  305: { desc: '大雨', icon: '🌧️' },
  308: { desc: '大雨', icon: '🌧️' },
  311: { desc: '冻雨', icon: '🌧️' },
  314: { desc: '冻雨', icon: '🌧️' },
  317: { desc: '雨夹雪', icon: '🌨️' },
  320: { desc: '雨夹雪', icon: '🌨️' },
  323: { desc: '小雪', icon: '🌨️' },
  326: { desc: '小雪', icon: '❄️' },
  329: { desc: '中雪', icon: '❄️' },
  332: { desc: '中雪', icon: '❄️' },
  335: { desc: '大雪', icon: '❄️' },
  338: { desc: '大雪', icon: '❄️' },
  350: { desc: '冰雹', icon: '🧊' },
  353: { desc: '阵雨', icon: '🌦️' },
  356: { desc: '暴雨', icon: '🌧️' },
  359: { desc: '暴雨', icon: '🌧️' },
  362: { desc: '雨夹雪', icon: '🌨️' },
  365: { desc: '雨夹雪', icon: '🌨️' },
  368: { desc: '阵雪', icon: '🌨️' },
  371: { desc: '阵雪', icon: '❄️' },
  386: { desc: '雷阵雨', icon: '⛈️' },
  389: { desc: '雷暴', icon: '⛈️' },
  392: { desc: '雷阵雪', icon: '⛈️' },
  395: { desc: '暴雪', icon: '❄️' }
}

// 夜间图标覆盖（晴天 / 多云夜间用月亮）
const NIGHT_ICON_MAP = {
  '☀️': '🌙',
  '⛅': '☁️'
}

/**
 * 根据天气代码获取描述和图标
 * @param {number|string} code - weatherCode
 * @param {boolean} isNight - 是否夜间
 * @returns {{ desc: string, icon: string }}
 */
function getWeatherInfo(code, isNight) {
  const info = WEATHER_CODE_MAP[code] || { desc: '未知', icon: '🌡️' }
  const icon = (isNight && NIGHT_ICON_MAP[info.icon]) ? NIGHT_ICON_MAP[info.icon] : info.icon
  return { desc: info.desc, icon }
}

/**
 * 判断当前是否夜间（简单判断：19:00 ~ 06:00）
 */
function isNightTime() {
  const hour = new Date().getHours()
  return hour >= 19 || hour < 6
}

/**
 * 读取缓存
 */
function getCache() {
  try {
    const raw = wx.getStorageSync(CACHE_KEY)
    if (!raw) return null
    const cache = JSON.parse(raw)
    if (Date.now() - cache.timestamp < CACHE_TTL) {
      return cache.data
    }
  } catch (e) { /* ignore */ }
  return null
}

/**
 * 写入缓存
 */
function setCache(data) {
  try {
    wx.setStorageSync(CACHE_KEY, JSON.stringify({
      data,
      timestamp: Date.now()
    }))
  } catch (e) { /* ignore */ }
}

/**
 * 获取当前天气
 * @param {object} [opts]
 * @param {boolean} [opts.forceRefresh] - 强制刷新，忽略缓存
 * @returns {Promise<{icon, temp, desc, feelsLike, humidity, wind, windDir, high, low}>}
 */
function getWeather(opts = {}) {
  // 先查缓存
  if (!opts.forceRefresh) {
    const cached = getCache()
    if (cached) {
      console.log('[weather] 使用缓存', cached)
      return Promise.resolve(cached)
    }
  }

  const city = config.weather.city || '西安'

  return new Promise((resolve, reject) => {
    wx.request({
      url: `https://wttr.in/${encodeURIComponent(city)}?format=j1`,
      method: 'GET',
      timeout: 8000,
      success: (res) => {
        if (res.statusCode !== 200 || !res.data || !res.data.current_condition) {
          console.error('[weather] 请求失败', res)
          // 尝试返回过期缓存兜底
          const fallback = getExpiredCache()
          if (fallback) return resolve(fallback)
          return reject(new Error('天气数据获取失败'))
        }

        const cc = res.data.current_condition[0]
        const today = res.data.weather && res.data.weather[0]
        const isNight = isNightTime()
        const { desc, icon } = getWeatherInfo(cc.weatherCode, isNight)

        // 风向中文映射
        const windDirMap = {
          N: '北风', NNE: '北东北风', NE: '东北风', ENE: '东东北风',
          E: '东风', ESE: '东东南风', SE: '东南风', SSE: '南东南风',
          S: '南风', SSW: '南西南风', SW: '西南风', WSW: '西西南风',
          W: '西风', WNW: '西西北风', NW: '西北风', NNW: '北西北风'
        }

        const weather = {
          icon,
          temp: parseInt(cc.temp_C, 10),
          desc,
          feelsLike: parseInt(cc.FeelsLikeC, 10),
          humidity: cc.humidity + '%',
          wind: parseInt(cc.windspeedKmph, 10) + 'km/h',
          windDir: windDirMap[cc.winddir16Point] || cc.winddir16Point,
          high: today ? parseInt(today.maxtempC, 10) : null,
          low: today ? parseInt(today.mintempC, 10) : null
        }

        setCache(weather)
        console.log('[weather] 获取成功', weather)
        resolve(weather)
      },
      fail: (err) => {
        console.error('[weather] 网络请求失败', err)
        // 网络失败时尝试过期缓存兜底
        const fallback = getExpiredCache()
        if (fallback) return resolve(fallback)
        reject(err)
      }
    })
  })
}

/**
 * 获取过期缓存（网络失败时兜底用）
 */
function getExpiredCache() {
  try {
    const raw = wx.getStorageSync(CACHE_KEY)
    if (!raw) return null
    const cache = JSON.parse(raw)
    // 最多容忍 2 小时内的过期数据
    if (Date.now() - cache.timestamp < 2 * 60 * 60 * 1000) {
      console.log('[weather] 使用过期缓存兜底')
      return cache.data
    }
  } catch (e) { /* ignore */ }
  return null
}

module.exports = { getWeather }
