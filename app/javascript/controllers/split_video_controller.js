import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = [
    "unsupportedMessage",
    "videoStatus",
    "secondsInput",
    "splitButton",
    "status",
    "resultPanel",
    "resultText"
  ]

  videoFileHandle = null

  connect() {
    if (!this.supportsFileAccess()) {
      this.unsupportedMessageTarget.style.display = ""
      this.splitButtonTarget.disabled = true
    }
  }

  async chooseVideo() {
    if (!this.supportsFileAccess()) return

    try {
      const [fileHandle] = await window.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: "Video files",
            accept: {
              "video/mp4": [".mp4"],
              "video/quicktime": [".mov"]
            }
          }
        ]
      })

      const hasPermission = await this.verifyPermission(fileHandle, "readwrite")
      if (!hasPermission) throw new Error("Không có quyền đọc/ghi file video")

      const file = await fileHandle.getFile()
      if (!this.isSupportedVideo(file.name)) throw new Error("Chỉ hỗ trợ file .mp4 hoặc .mov")

      this.videoFileHandle = fileHandle
      this.videoStatusTarget.textContent = `Selected video: ${file.name} (${this.formatBytes(file.size)})`
      this.splitButtonTarget.disabled = false
      this.statusTarget.textContent = ""
      this.hideResult()
    } catch (error) {
      if (error.name === "AbortError") return
      this.videoStatusTarget.textContent = `Không thể chọn video: ${error.message}`
      this.videoFileHandle = null
      this.splitButtonTarget.disabled = true
      this.hideResult()
    }
  }

  async splitVideo() {
    try {
      this.validateInputs()

      this.splitButtonTarget.disabled = true
      const seconds = this.splitSeconds()
      const sourceFile = await this.videoFileHandle.getFile()
      this.statusTarget.textContent = `Uploading and splitting ${sourceFile.name}...`

      const splitBlob = await this.processOnBackend(sourceFile, seconds)
      this.statusTarget.textContent = `Writing split video back to ${sourceFile.name}...`
      await this.overwriteSourceFile(splitBlob)

      this.statusTarget.textContent = "Completed."
      this.showResult(`Đã split và ghi đè file: ${sourceFile.name}`)
    } catch (error) {
      this.statusTarget.textContent = `Split failed: ${error.message}`
    } finally {
      this.splitButtonTarget.disabled = !this.videoFileHandle
    }
  }

  validateInputs() {
    if (!this.videoFileHandle) throw new Error("Please choose a video.")
    this.splitSeconds()
  }

  async processOnBackend(sourceFile, seconds) {
    const formData = new FormData()
    formData.append("video", sourceFile, sourceFile.name)
    formData.append("seconds", seconds.toString())

    const response = await fetch("/split_video", {
      method: "POST",
      headers: {
        "X-CSRF-Token": this.csrfToken(),
        "Accept": "application/octet-stream"
      },
      body: formData
    })

    if (!response.ok) {
      throw new Error((await response.text()) || "Backend split failed")
    }

    return response.blob()
  }

  async overwriteSourceFile(blob) {
    const writable = await this.videoFileHandle.createWritable()
    await writable.write(blob)
    await writable.close()
  }

  async verifyPermission(fileHandle, mode) {
    const options = { mode }
    if ((await fileHandle.queryPermission(options)) === "granted") return true
    return (await fileHandle.requestPermission(options)) === "granted"
  }

  splitSeconds() {
    const seconds = Number.parseFloat(this.secondsInputTarget.value)
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 3600) {
      throw new Error("Số giây cần split phải nằm trong khoảng 1 đến 3600.")
    }
    return seconds
  }

  supportsFileAccess() {
    return "showOpenFilePicker" in window
  }

  isSupportedVideo(filename) {
    return /\.(mp4|mov)$/i.test(filename)
  }

  showResult(text) {
    this.resultTextTarget.textContent = text
    this.resultPanelTarget.style.display = ""
  }

  hideResult() {
    this.resultTextTarget.textContent = ""
    this.resultPanelTarget.style.display = "none"
  }

  formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  }

  csrfToken() {
    return document.querySelector("meta[name='csrf-token']")?.content
  }
}
