import { Controller } from "@hotwired/stimulus"

const VIDEO_EXTENSIONS = [".mp4", ".mov"]
const AUDIO_EXTENSIONS = [".mp3", ".wav"]

export default class extends Controller {
  static targets = [
    "unsupportedMessage",
    "sourceType",
    "folderStatus",
    "status",
    "resultPanel",
    "resultBody"
  ]

  directoryHandle = null
  files = []
  activeVideoPreview = null
  previewAudio = null
  previewAudioUrl = null

  connect() {
    if (!this.supportsFolderAccess()) {
      this.unsupportedMessageTarget.style.display = ""
    }
  }

  disconnect() {
    this.closePreviewResources()
  }

  sourceTypeChanged() {
    this.closePreviewResources()
    this.files = []
    this.directoryHandle = null
    this.folderStatusTarget.textContent = "Chưa chọn folder."
    this.clearResults()
  }

  async chooseFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.closePreviewResources()
      this.directoryHandle = await window.showDirectoryPicker({ mode: "readwrite" })
      const hasPermission = await this.verifyPermission(this.directoryHandle, "readwrite")
      if (!hasPermission) throw new Error("Không có quyền đọc/ghi folder")

      this.files = await this.listFiles()
      this.folderStatusTarget.textContent = `Selected folder: ${this.directoryHandle.name} (${this.files.length} ${this.sourceTypeTarget.value} files)`
      this.statusTarget.textContent = ""
      this.renderFiles()
    } catch (error) {
      if (error.name === "AbortError") return
      this.folderStatusTarget.textContent = `Không thể chọn folder: ${error.message}`
      this.clearResults()
    }
  }

  async previewVideo(event) {
    const fileRecord = this.fileFromEvent(event)
    if (!fileRecord) return

    try {
      this.closeVideoPreview()
      const file = await fileRecord.handle.getFile()
      this.activeVideoPreview = {
        url: URL.createObjectURL(file),
        filename: fileRecord.name
      }
      this.renderFiles()
    } catch (error) {
      this.statusTarget.textContent = `Preview video failed: ${error.message}`
    }
  }

  closeVideoPreview(event = null) {
    if (event && event.target !== event.currentTarget && event.currentTarget.dataset.closeOnBackdrop === "true") return

    if (this.activeVideoPreview?.url) {
      URL.revokeObjectURL(this.activeVideoPreview.url)
    }
    this.activeVideoPreview = null
    if (event) this.renderFiles()
  }

  async runAudio(event) {
    const fileRecord = this.fileFromEvent(event)
    if (!fileRecord) return

    try {
      this.stopAudioPreview()
      const file = await fileRecord.handle.getFile()
      this.previewAudioUrl = URL.createObjectURL(file)
      this.previewAudio = new Audio(this.previewAudioUrl)
      this.previewAudio.addEventListener("ended", () => this.stopAudioPreview(), { once: true })
      await this.previewAudio.play()
      this.statusTarget.textContent = `Playing: ${fileRecord.name}`
    } catch (error) {
      this.statusTarget.textContent = `Preview audio failed: ${error.message}`
    }
  }

  pauseAudio() {
    this.stopAudioPreview()
    this.statusTarget.textContent = "Audio preview stopped."
  }

  async renameFile(event) {
    const fileRecord = this.fileFromEvent(event)
    if (!fileRecord) return

    try {
      if (!this.directoryHandle) throw new Error("Please choose a folder.")

      const input = this.resultBodyTarget.querySelector(`[data-rename-source-input-index="${fileRecord.index}"]`)
      const newFilename = this.normalizedFilename(input?.value, fileRecord.name)
      if (newFilename === fileRecord.name) throw new Error("Tên mới giống tên hiện tại.")

      if (await this.fileExists(newFilename)) {
        throw new Error(`File đã tồn tại: ${newFilename}`)
      }

      this.statusTarget.textContent = `Renaming ${fileRecord.name} -> ${newFilename}...`
      const sourceFile = await fileRecord.handle.getFile()
      const outputHandle = await this.directoryHandle.getFileHandle(newFilename, { create: true })
      const writable = await outputHandle.createWritable()
      await writable.write(sourceFile)
      await writable.close()
      await this.directoryHandle.removeEntry(fileRecord.name)

      fileRecord.name = newFilename
      fileRecord.handle = outputHandle
      fileRecord.baseName = this.baseName(newFilename)
      fileRecord.newName = fileRecord.baseName
      this.statusTarget.textContent = `Renamed: ${newFilename}`
      this.renderFiles()
    } catch (error) {
      this.statusTarget.textContent = `Rename failed: ${error.message}`
    }
  }

  async deleteFile(event) {
    const fileRecord = this.fileFromEvent(event)
    if (!fileRecord) return

    const ok = window.confirm(`Bạn chắc chắn muốn xoá file "${fileRecord.name}"?`)
    if (!ok) return

    try {
      if (!this.directoryHandle) throw new Error("Please choose a folder.")

      this.statusTarget.textContent = `Deleting ${fileRecord.name}...`
      await this.directoryHandle.removeEntry(fileRecord.name)
      this.files = this.files
        .filter(file => file.index !== fileRecord.index)
        .map((file, index) => ({ ...file, index: index + 1 }))
      this.statusTarget.textContent = `Deleted: ${fileRecord.name}`
      this.renderFiles()
    } catch (error) {
      this.statusTarget.textContent = `Delete failed: ${error.message}`
    }
  }

  async listFiles() {
    const files = []
    const supportedExtensions = this.sourceTypeTarget.value === "video" ? VIDEO_EXTENSIONS : AUDIO_EXTENSIONS

    for await (const [name, handle] of this.directoryHandle.entries()) {
      if (handle.kind !== "file") continue
      if (!supportedExtensions.some(extension => name.toLowerCase().endsWith(extension))) continue

      files.push({
        index: files.length + 1,
        name,
        handle,
        baseName: this.baseName(name),
        newName: this.baseName(name)
      })
    }

    return files.sort((a, b) => a.name.localeCompare(b.name)).map((file, index) => ({ ...file, index: index + 1 }))
  }

  renderFiles() {
    this.resultPanelTarget.style.display = ""
    this.resultBodyTarget.innerHTML = `
      ${this.files.map(fileRecord => this.renderFileRow(fileRecord)).join("")}
      ${this.renderVideoModal()}
    `
  }

  renderFileRow(fileRecord) {
    return `
      <tr>
        <td>${fileRecord.index}</td>
        <td>${this.renderPreviewControls(fileRecord)}</td>
        <td>${this.escapeHtml(fileRecord.name)}</td>
        <td>
          <input type="text"
                 class="form-control rename-source-input"
                 value="${this.escapeHtml(fileRecord.newName)}"
                 data-rename-source-input-index="${fileRecord.index}">
        </td>
        <td>
          <div class="source-audio-row-actions">
            <button type="button"
                    class="btn btn-success btn-sm"
                    data-rename-source-index="${fileRecord.index}"
                    data-action="click->rename-source#renameFile">
              Submit
            </button>
            <button type="button"
                    class="btn btn-outline btn-sm"
                    data-rename-source-index="${fileRecord.index}"
                    data-action="click->rename-source#deleteFile">
              Delete
            </button>
          </div>
        </td>
      </tr>
    `
  }

  renderPreviewControls(fileRecord) {
    if (this.sourceTypeTarget.value === "video") {
      return `
        <button type="button"
                class="btn btn-outline btn-sm"
                data-rename-source-index="${fileRecord.index}"
                data-action="click->rename-source#previewVideo">
          Preview
        </button>
      `
    }

    return `
      <div class="source-audio-row-actions">
        <button type="button"
                class="btn btn-outline btn-sm"
                data-rename-source-index="${fileRecord.index}"
                data-action="click->rename-source#runAudio">
          Run
        </button>
        <button type="button"
                class="btn btn-outline btn-sm"
                data-action="click->rename-source#pauseAudio">
          Pause
        </button>
      </div>
    `
  }

  renderVideoModal() {
    if (!this.activeVideoPreview) return ""

    return `
      <tr class="source-video-preview-modal-row">
        <td colspan="5">
          <div class="source-video-preview-modal"
               data-close-on-backdrop="true"
               data-action="click->rename-source#closeVideoPreview">
            <div class="source-video-preview-dialog">
              <button type="button"
                      class="source-video-preview-close"
                      data-action="click->rename-source#closeVideoPreview">
                Close
              </button>
              <video class="source-video-preview-large"
                     src="${this.escapeHtml(this.activeVideoPreview.url)}"
                     controls
                     autoplay
                     playsinline>
              </video>
              <div class="source-video-preview-caption">${this.escapeHtml(this.activeVideoPreview.filename)}</div>
            </div>
          </div>
        </td>
      </tr>
    `
  }

  normalizedFilename(inputValue, currentFilename) {
    const base = this.sanitizeBaseName(inputValue)
    if (!base) throw new Error("Tên mới không được để trống.")
    return `${base}${this.extension(currentFilename)}`
  }

  sanitizeBaseName(value) {
    return String(value || "")
      .replace(/\.[^.]+$/, "")
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  }

  baseName(filename) {
    return filename.replace(/\.[^.]+$/, "")
  }

  extension(filename) {
    const match = filename.match(/\.[^.]+$/)
    return match ? match[0] : ""
  }

  async fileExists(filename) {
    try {
      await this.directoryHandle.getFileHandle(filename)
      return true
    } catch (error) {
      if (error.name === "NotFoundError") return false
      throw error
    }
  }

  fileFromEvent(event) {
    const index = Number.parseInt(event.currentTarget.dataset.renameSourceIndex, 10)
    return this.files.find(file => file.index === index)
  }

  clearResults() {
    this.files = []
    this.statusTarget.textContent = ""
    this.resultPanelTarget.style.display = "none"
    this.resultBodyTarget.innerHTML = ""
  }

  closePreviewResources() {
    this.closeVideoPreview()
    this.stopAudioPreview()
  }

  stopAudioPreview() {
    if (this.previewAudio) {
      this.previewAudio.pause()
      this.previewAudio.removeAttribute("src")
      this.previewAudio.load()
      this.previewAudio = null
    }

    if (this.previewAudioUrl) {
      URL.revokeObjectURL(this.previewAudioUrl)
      this.previewAudioUrl = null
    }
  }

  async verifyPermission(handle, mode) {
    const options = { mode }
    if ((await handle.queryPermission(options)) === "granted") return true
    return (await handle.requestPermission(options)) === "granted"
  }

  supportsFolderAccess() {
    return "showDirectoryPicker" in window
  }

  escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  }
}
