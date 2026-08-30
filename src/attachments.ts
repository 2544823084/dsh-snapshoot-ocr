export interface AttachmentRecord {
  bytes: Uint8Array
  mime: string
}

export interface AttachmentStore {
  get(id: string): Promise<AttachmentRecord | undefined>
}
