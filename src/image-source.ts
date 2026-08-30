import { stat, readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import type { AttachmentStore } from './attachments.ts'
import {
  ERROR_ATTACHMENT_EXPIRED,
  ERROR_EXACTLY_ONE_LOCATOR,
  ERROR_PATH_MISSING,
  ERROR_TYPE_NOT_ALLOWED,
  errorOversized,
} from './errors.ts'

export type AllowedMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif'
  | 'image/bmp'

export interface ImageLocator {
  path?: string
  attachment_id?: string
}

export interface ResolvedImage {
  bytes: Uint8Array
  mime: AllowedMime
  id: string
}

export interface ResolveImageDeps {
  attachments: AttachmentStore
  maxFileBytes: number
}

export type ResolveImageResult =
  | { ok: true; image: ResolvedImage }
  | { ok: false; error: string }

const EXT_TO_MIME: Record<string, AllowedMime> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
}

const MIME_ALLOW: ReadonlySet<string> = new Set(Object.values(EXT_TO_MIME))

export function mimeFromName(name: string): AllowedMime | undefined {
  return EXT_TO_MIME[extname(name).toLowerCase()]
}

export function isAllowedMime(mime: string): mime is AllowedMime {
  return MIME_ALLOW.has(mime)
}

export async function resolveImage(
  locator: ImageLocator,
  deps: ResolveImageDeps,
): Promise<ResolveImageResult> {
  const hasPath = locator.path !== undefined && locator.path !== ''
  const hasAttachment = locator.attachment_id !== undefined && locator.attachment_id !== ''
  if (hasPath === hasAttachment) {
    return { ok: false, error: ERROR_EXACTLY_ONE_LOCATOR }
  }

  if (hasPath) {
    return readPath(locator.path as string, deps.maxFileBytes)
  }

  return readAttachment(locator.attachment_id as string, deps)
}

async function readPath(path: string, maxFileBytes: number): Promise<ResolveImageResult> {
  let info
  try {
    info = await stat(path)
  } catch {
    return { ok: false, error: ERROR_PATH_MISSING }
  }
  if (!info.isFile()) {
    return { ok: false, error: ERROR_PATH_MISSING }
  }
  const mime = mimeFromName(path)
  if (!mime) {
    return { ok: false, error: ERROR_TYPE_NOT_ALLOWED }
  }
  if (info.size > maxFileBytes) {
    return { ok: false, error: errorOversized(maxFileBytes) }
  }
  const buf = await readFile(path)
  if (buf.byteLength > maxFileBytes) {
    return { ok: false, error: errorOversized(maxFileBytes) }
  }
  return {
    ok: true,
    image: { bytes: new Uint8Array(buf), mime, id: path },
  }
}

async function readAttachment(
  attachmentId: string,
  deps: ResolveImageDeps,
): Promise<ResolveImageResult> {
  const record = await deps.attachments.get(attachmentId)
  if (!record) {
    return { ok: false, error: ERROR_ATTACHMENT_EXPIRED }
  }
  if (!isAllowedMime(record.mime)) {
    return { ok: false, error: ERROR_TYPE_NOT_ALLOWED }
  }
  if (record.bytes.byteLength > deps.maxFileBytes) {
    return { ok: false, error: errorOversized(deps.maxFileBytes) }
  }
  return {
    ok: true,
    image: {
      bytes: record.bytes,
      mime: record.mime,
      id: attachmentId,
    },
  }
}
