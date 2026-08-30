export const ERROR_EXACTLY_ONE_LOCATOR = '必须恰好提供 path 或 attachment_id 其中一个定位符'
export const ERROR_PATH_MISSING = '路径不存在或不是文件'
export const ERROR_TYPE_NOT_ALLOWED = '类型不允许：仅支持 png、jpeg/jpg、webp、gif、bmp'
export const ERROR_ATTACHMENT_EXPIRED = '附件无效或已过期，请改用 path 或重新上传'
export const ERROR_ENGINE_NOT_READY = '引擎未就绪 / 模型未安装'
export const ERROR_IMAGE_PIXELS_EXCEEDED = '图片像素超过上限，已拒绝解码'
export const ERROR_DECODE_FAILED = '无法解码图片'
export const ERROR_TIMEOUT = '分析超时'
export const ERROR_CANCELLED = '分析已取消'
export const OCR_NO_TEXT = '未识别到文字'
export const MARK_CAPTION_FAILED = '描述失败'
export const MARK_OCR_FAILED = 'OCR 失败'
export const MARK_TRUNCATED = '（已截断）'
export const CAPTION_EN_PREFIX = '画面描述：'

export function errorOversized(maxFileBytes: number): string {
  return `图片超过大小上限 ${maxFileBytes} 字节`
}

export class EngineNotReadyError extends Error {
  readonly code = 'ENGINE_NOT_READY'
  constructor(message = ERROR_ENGINE_NOT_READY) {
    super(message)
    this.name = 'EngineNotReadyError'
  }
}
