import request from '@/utils/request'
import { apiUrl } from '@/utils/apiBase'

// 证书管理
export function certificatePage(params) {
  return request({ url: '/admin/certificate/page', method: 'get', params })
}
export function certificateDetail(id) {
  return request({ url: '/admin/certificate/' + id, method: 'get' })
}
export function addCertificate(data) {
  return request({ url: '/admin/certificate', method: 'post', data })
}
export function updateCertificate(data) {
  return request({ url: '/admin/certificate', method: 'put', data })
}
export function deleteCertificate(ids) {
  return request({ url: '/admin/certificate', method: 'delete', data: ids })
}
export function importCertificate(file) {
  return request({
    url: '/admin/certificate/import',
    method: 'post',
    data: file,
    headers: { 'Content-Type': 'multipart/form-data' }
  })
}
export function switchExamQr(data) {
  return request({ url: '/admin/certificate/exam-qr/switch', method: 'post', data })
}
// 批量生成证书:
// - PDF: 后端把多张证书合并到同一个 PDF(多页),直接返回 .pdf 文件
// - 图片: 返回 zip 压缩包
// - 数量 < 20: 后端 /batch 同步流式返回
// - 数量 >= 20: 后端 /batch 返回 { taskId, async: true },前端打开进度弹窗轮询
export function generateCertificateBatch(data) {
  return request({ url: '/admin/certificate/generate/batch', method: 'post', data })
}

// 按用户发证书(选学员 -> 一键生成 cert 记录)
export function issueCertificates(data) {
  return request({ url: '/admin/certificate/issue', method: 'post', data })
}

// 批量绑定证书类型(只写证书类型字段, 不会自动绑定模板; certType 传空表示清空)
export function batchUpdateCertType(data) {
  return request({ url: '/admin/certificate/batch-cert-type', method: 'post', data })
}

/** 文件下载:返回 {blob, fileName},自动带 JWT 鉴权 */
/**
 * 通用文件下载助手
 * @param {string} url - 接口 URL(不带 baseApi)
 * @param {object} [opts] - { method, params, data, headers, token }
 * @returns {Promise<Blob>}
 */
export function downloadFile(url, opts) {
  opts = opts || {}
  // 使用 apiUrl 统一处理 base path,避免 .env 没加载时拼出 "undefined/xxx"
  const fullUrl = apiUrl(url)
  const headers = Object.assign({ Accept: '*/*' }, opts.headers || {})
  // 注入 JWT:
  // 1) 调用方显式传入的 opts.token 优先
  // 2) 其次用 Vuex 内存中的 token(从 @/store 取,避免依赖 vuex persistedstate)
  // 3) 兜底从 localStorage.admin_token 取(项目里 store/modules/admin.js 自己写的持久化)
  // 4) 最后从 localStorage.vuex / sessionStorage.vuex 取(兼容未来装 vuex-persistedstate)
  if (opts.token) {
    headers['Authorization'] = 'Bearer ' + opts.token
  } else {
    let token = ''
    try {
      // 1) 内存里的 store(避免循环 import,延迟取)
      // 2) 项目自带的 localStorage 键 admin_token
      token = localStorage.getItem('admin_token') || ''
      // 3) 兼容未来装 vuex-persistedstate 后的键
      if (!token) {
        const raw = localStorage.getItem('vuex') || sessionStorage.getItem('vuex') || ''
        if (raw) {
          const state = JSON.parse(raw)
          token = state.token || (state.auth && state.auth.token) || ''
        }
      }
    } catch (ignore) { /* 取不到就当没 token */ }
    if (token) headers['Authorization'] = 'Bearer ' + token
  }
  return fetch(fullUrl, {
    method: opts.method || 'get',
    headers,
    credentials: 'include'
  }).then(r => {
    const ct = r.headers.get('Content-Type') || ''
    // 后端返回 JSON(通常是业务错误,如"结果文件不存在或已过期"),解析并抛出明确错误
    // 注意: 后端 BusinessException 走 GlobalExceptionHandler 返回 HTTP 200 + JSON,
    // 不能只看 r.ok,否则会把错误 JSON 当文件下载,表现为"点了下载没有文件出来"
    if (ct.includes('application/json')) {
      return r.json().then(j => {
        const msg = (j && j.message) || '下载失败'
        const err = new Error(msg)
        err.code = j && j.code
        throw err
      })
    }
    if (!r.ok) throw new Error('HTTP ' + r.status + (r.status === 401 ? ' (未登录)' : ''))
    const cd = r.headers.get('Content-Disposition') || ''
    return r.blob().then(blob => ({ blob, fileName: parseFileName(cd) }))
  })
}
function parseFileName(cd) {
  if (!cd) return ''
  const m = cd.match(/filename\*=utf-8''([^;]+)/)
  if (m) return decodeURIComponent(m[1])
  const m2 = cd.match(/filename="?([^";]+)"?/)
  if (m2) return m2[1]
  return ''
}
/** 触发浏览器下载 Blob */
export function triggerDownload(blob, fileName) {
  if (!blob || blob.size === 0) {
    console.warn('[triggerDownload] blob 为空, 无法触发下载, size:', blob ? blob.size : 'null')
    return
  }
  const a = document.createElement('a')
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = fileName || 'download'
  // display:none 会导致某些浏览器不触发下载,改用离屏定位
  a.style.position = 'fixed'
  a.style.left = '-9999px'
  a.style.top = '-9999px'
  a.style.opacity = '0'
  document.body.appendChild(a)
  // 用 setTimeout 确保元素已挂载到 DOM 后再 click
  setTimeout(() => {
    a.click()
    // 延迟清理,给浏览器足够时间处理下载(特别是大文件)
    setTimeout(() => {
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    }, 1000)
  }, 0)
}

/**
 * 单张证书下载(后台) - GET /admin/certificate/generate/single/{id}
 * @param {number} id 证书记录 ID
 * @param {string} format 'image' | 'pdf'
 * @returns {Promise<{ fileName: string, blob: Blob }>}
 */
export async function downloadSingleCertificate(id, format) {
  var fmt = format === 'pdf' ? 'pdf' : 'image'
  var fullUrl = apiUrl('/admin/certificate/generate/single/' + id + '?format=' + fmt)
  var headers = { Accept: '*/*' }
  // 与 downloadCertificateBatch 一致的 token 获取方式
  var token = ''
  try {
    token = localStorage.getItem('admin_token') || ''
    if (!token) {
      var raw = localStorage.getItem('vuex') || sessionStorage.getItem('vuex') || ''
      if (raw) {
        var state = JSON.parse(raw)
        token = state.token || (state.auth && state.auth.token) || ''
      }
    }
  } catch (e) { /* ignore */ }
  if (token) {
    headers['Authorization'] = 'Bearer ' + token
    headers['Admin-Token'] = token
  }
  var resp = await fetch(fullUrl, { method: 'get', headers: headers, credentials: 'include' })
  if (!resp.ok) {
    var msg = '下载失败'
    try {
      var data = await resp.json()
      if (data && data.message) msg = data.message
    } catch (_e) { /* ignore */ }
    throw new Error(msg + ' (HTTP ' + resp.status + ')')
  }
  var fileName = 'certificate_' + id + '.' + (fmt === 'pdf' ? 'pdf' : 'png')
  var cd = resp.headers.get('Content-Disposition') || ''
  var m = cd.match(/filename\*?=(?:UTF-8'')?["']?([^;"']+)/i)
  if (m) fileName = decodeURIComponent(m[1])
  var blob = await resp.blob()
  return { fileName: fileName, blob: blob }
}

/**
 * 批量下载证书(后台) - 一个人可有多张证书,选中多条打包下载。
 * POST /admin/certificate/generate/batch
 * - forceAsync=true: 强制异步(用于"批量下载全部")
 * - < 20 张 且非强制: 后端同步返回文件(pdf 为合并的单 PDF,image 为 zip),直接触发浏览器下载
 * - >= 20 张 或 forceAsync: 后端返回 { taskId, async: true },前端打开进度弹窗轮询
 *
 * @param {number[]} ids 证书ID列表
 * @param {string} format 'image' | 'pdf'
 * @param {boolean} [forceAsync] 强制异步(用于全部下载)
 * @returns {Promise<{async?:boolean, taskId?:string, message?:string, blob?:Blob, fileName?:string}>}
 */
export function downloadCertificateBatch(ids, format, forceAsync) {
  const fullUrl = apiUrl('/admin/certificate/generate/batch')
  const headers = { Accept: '*/*', 'Content-Type': 'application/json' }
  let token = ''
  try {
    token = localStorage.getItem('admin_token') || ''
    if (!token) {
      const raw = localStorage.getItem('vuex') || sessionStorage.getItem('vuex') || ''
      if (raw) {
        const state = JSON.parse(raw)
        token = state.token || (state.auth && state.auth.token) || ''
      }
    }
  } catch (e) { /* ignore */ }
  if (token) headers['Authorization'] = 'Bearer ' + token
  const body = { ids, format }
  if (forceAsync) body.forceAsync = true
  return fetch(fullUrl, {
    method: 'post',
    headers,
    credentials: 'include',
    body: JSON.stringify(body)
  }).then(r => {
    if (!r.ok) throw new Error('HTTP ' + r.status + (r.status === 401 ? ' (未登录)' : ''))
    const ct = r.headers.get('Content-Type') || ''
    const cd = r.headers.get('Content-Disposition') || ''
    // 异步任务: 后端返回 JSON { code, message, data:{taskId, async:true} }
    if (ct.indexOf('application/json') >= 0) {
      return r.json().then(data => ({
        async: true,
        taskId: data && data.data && data.data.taskId,
        message: data && data.message
      }))
    }
    // 同步: ZIP 二进制流
    return r.blob().then(blob => ({ blob, fileName: parseFileName(cd) }))
  })
}

// 学员照片
/**
 * 批量导入照片(支持多文件)
 * - files: FormData 中可重复的 'files' 字段
 * - 后端按文件名解析身份证号
 */
export function importPhotoBatch(data) {
  return request({
    url: '/admin/certificate/photo/batch-import',
    method: 'post',
    data,
    // 图片批量上传较耗时,单独放宽超时(nginx 与后端上限均为 300 秒)
    timeout: 300000,
    headers: {
      'Content-Type': 'multipart/form-data'
    }
  })
}

export function photoPage(params) {
  return request({ url: '/admin/certificate/photo/page', method: 'get', params })
}

export function addPhoto(data) {
  return request({ url: '/admin/certificate/photo', method: 'post', data })
}

/** 为指定证书记录上传照片(支持同一个人不同证书设置不同照片) */
export function uploadPhotoForCertificate(data) {
  return request({
    url: '/admin/certificate/photo/upload-for-certificate',
    method: 'post',
    data
    // 不手动设置 Content-Type,让浏览器自动设置 multipart/form-data + boundary
  })
}

/** 查询某个身份证号下的所有证书记录(用于选择关联证书) */
export function getCertificatesByIdCard(idCard) {
  return request({ url: '/admin/certificate/photo/certs-by-idcard', method: 'get', params: { idCard } })
}

export function deletePhoto(data) {
  return request({ url: '/admin/certificate/photo', method: 'delete', data })
}

// 编号配置
export function getNumberConfig() {
  return request({ url: '/admin/certificate/number-config', method: 'get' })
}
export function updateNumberConfig(data) {
  return request({ url: '/admin/certificate/number-config', method: 'put', data })
}

// 按列表筛选条件获取所有已绑定模板的证书 ID(用于"下载全部证书")
export function certificateAllIds(params) {
  return request({ url: '/admin/certificate/all-ids', method: 'get', params })
}

// URL 配置(证书二维码生成规则)
export function getUrlConfig() {
  return request({ url: '/admin/certificate/url-config', method: 'get' })
}
export function updateUrlConfig(data) {
  return request({ url: '/admin/certificate/url-config', method: 'put', data })
}

// ============ 证书用户管理 ============
export function certificateUserPage(params) {
  return request({ url: '/admin/certificate/user/page', method: 'get', params })
}

export function certificateUserSync(certType) {
  const params = certType ? { certType } : {}
  return request({ url: '/admin/certificate/user/sync', method: 'post', params })
}

export function addCertificateUser(data) {
  return request({ url: '/admin/certificate/user', method: 'post', data })
}

export function updateCertificateUser(data) {
  return request({ url: '/admin/certificate/user', method: 'put', data })
}

export function deleteCertificateUser(id) {
  return request({ url: '/admin/certificate/user/' + id, method: 'delete' })
}

/**
 * 导出证书数据(Excel,按证书绑定的模板自动分组导出)
 * 多个模板时后端返回ZIP(一个模板一个Excel文件),单个模板返回Excel
 * @param {object} params - { name, idCard, agency, profession, issueDateStart, issueDateEnd, ids, certType }
 *   ids 为空时按筛选条件导出全部;ids 非空时导出选中数据
 *   certType 证书类型(用于文件命名)
 * @returns {Promise<{blob:Blob, fileName:string}>}
 */
export async function exportCertificates(params) {
  const fullUrl = apiUrl('/admin/certificate/export')
  const headers = { Accept: '*/*' }
  let token = ''
  try {
    token = localStorage.getItem('admin_token') || ''
  } catch (e) { /* ignore */ }
  if (token) headers['Authorization'] = 'Bearer ' + token

  // 构造 query string
  const queryParts = []
  if (params.name) queryParts.push('name=' + encodeURIComponent(params.name))
  if (params.idCard) queryParts.push('idCard=' + encodeURIComponent(params.idCard))
  if (params.agency) queryParts.push('agency=' + encodeURIComponent(params.agency))
  if (params.profession) queryParts.push('profession=' + encodeURIComponent(params.profession))
  if (params.issueDateStart) queryParts.push('issueDateStart=' + encodeURIComponent(params.issueDateStart))
  if (params.issueDateEnd) queryParts.push('issueDateEnd=' + encodeURIComponent(params.issueDateEnd))
  if (params.certType) queryParts.push('certType=' + encodeURIComponent(params.certType))
  if (params.ids && params.ids.length > 0) {
    params.ids.forEach(id => queryParts.push('ids=' + id))
  }
  const qs = queryParts.length > 0 ? '?' + queryParts.join('&') : ''

  const resp = await fetch(fullUrl + qs, { method: 'get', headers, credentials: 'include' })
  if (!resp.ok) throw new Error('导出失败 (HTTP ' + resp.status + ')')
  const cd = resp.headers.get('Content-Disposition') || ''
  const blob = await resp.blob()
  // 根据Content-Type判断文件类型,设置默认文件名
  const contentType = resp.headers.get('Content-Type') || ''
  let defaultName = '证书数据导出.xlsx'
  if (contentType.includes('zip')) {
    defaultName = '证书数据导出.zip'
  }
  return { blob, fileName: parseFileName(cd) || defaultName }
}

/**
 * 异步导出证书数据(全部)
 * POST /admin/certificate/export/async
 * 返回 { taskId, async: true },前端轮询 /admin/task/{taskId} 查询进度
 * @param {object} params - { name, idCard, agency, profession, importTimeStart, importTimeEnd, certType }
 * @returns {Promise<{taskId:string, async:boolean, message:string}>}
 */
export function exportCertificatesAsync(params) {
  return request({
    url: '/admin/certificate/export/async',
    method: 'post',
    data: params
  })
}
