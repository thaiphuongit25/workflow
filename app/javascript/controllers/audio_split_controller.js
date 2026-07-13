import { Controller } from "@hotwired/stimulus"

const DB_NAME = "workflow_audio_split"
const STORE_NAME = "handles"
const OUTPUT_FOLDER_KEY = "latest_output_folder"

export default class extends Controller {
  static targets = [
    "promptText",
    "promptCount",
    "sourceAudio",
    "folderStatus",
    "submitButton",
    "status",
    "outputList",
    "downloadZip",
    "writeStatus",
    "fallback"
  ]

  static values = {
    outputsUrl: String
  }

  hasWrittenOutputs = false
  pollTimer = null

  connect() {
    if (this.hasPromptTextTarget) this.updatePromptCount()
    if (this.hasFolderStatusTarget) this.renderFolderSupport()
    if (this.hasOutputsUrlValue) this.startPolling()
  }

  disconnect() {
    if (this.pollTimer) clearInterval(this.pollTimer)
  }

  updatePromptCount() {
    const count = this.promptLines().length
    this.promptCountTarget.textContent = `Prompt count: ${count}`
  }

  async chooseFolder() {
    if (!("showDirectoryPicker" in window)) {
      this.folderStatusTarget.textContent = "Browser không hỗ trợ chọn folder output. Hệ thống sẽ dùng Download ZIP."
      return
    }

    try {
      const handle = await window.showDirectoryPicker({ mode: "readwrite" })
      await this.saveHandle(handle)
      this.folderStatusTarget.textContent = `Selected output folder: ${handle.name}`
    } catch (error) {
      this.folderStatusTarget.textContent = `Không thể chọn folder: ${error.message}`
    }
  }

  async validateBeforeSubmit(event) {
    const sourceFiles = Array.from(this.sourceAudioTarget.files)
    if (sourceFiles.length === 0 || sourceFiles.some(file => !this.validAudioFile(file))) {
      event.preventDefault()
      alert("Vui lòng chọn các file .mp3 hoặc .wav hợp lệ")
      return
    }

    if ("showDirectoryPicker" in window && !(await this.loadHandle())) {
      event.preventDefault()
      alert("Vui lòng chọn output folder trước khi submit")
    }
  }

  async startPolling() {
    await this.refreshOutputs()
    this.pollTimer = setInterval(() => this.refreshOutputs(), 2000)
  }

  async refreshOutputs() {
    const response = await fetch(this.outputsUrlValue, { headers: { Accept: "application/json" } })
    if (!response.ok) return

    const payload = await response.json()
    this.renderStatus(payload)

    if (payload.status === "completed") {
      if (this.pollTimer) clearInterval(this.pollTimer)
      this.renderOutputList(payload.files)
      this.configureZip(payload.zip_url)
      if (!this.hasWrittenOutputs) await this.writeOutputs(payload)
    } else if (payload.status === "failed") {
      if (this.pollTimer) clearInterval(this.pollTimer)
      this.writeStatusTarget.textContent = payload.error_message || "Xử lý thất bại."
      this.showFallback(payload.zip_url)
    }
  }

  renderStatus(payload) {
    if (this.hasStatusTarget) this.statusTarget.textContent = this.titleize(payload.status)

    const progress = this.element.querySelector(".split-progress .progress-bar")
    const progressText = this.element.querySelector(".split-progress .progress-text")
    if (progress) progress.style.width = `${payload.progress_percent}%`
    if (progressText) progressText.textContent = `${payload.progress_percent}%`
  }

  renderOutputList(files) {
    if (!this.hasOutputListTarget) return

    this.outputListTarget.innerHTML = files.map(file => `
      <div class="split-output-row">
        <span class="join-file-order">${file.position}</span>
        <span class="join-file-name">${this.escapeHtml(file.filename)}</span>
        <a class="btn btn-sm btn-outline" href="${file.url}" download="${this.escapeHtml(file.filename)}">Download</a>
      </div>
    `).join("")
  }

  async writeOutputs(payload) {
    this.hasWrittenOutputs = true

    if (!("showDirectoryPicker" in window)) {
      this.writeStatusTarget.textContent = "Browser không hỗ trợ ghi folder. Dùng Download ZIP."
      this.showFallback(payload.zip_url)
      return
    }

    const handle = await this.loadHandle()
    if (!handle) {
      this.writeStatusTarget.textContent = "Không tìm thấy output folder đã chọn. Dùng Download ZIP."
      this.showFallback(payload.zip_url)
      return
    }

    try {
      const permission = await this.verifyPermission(handle)
      if (!permission) throw new Error("Folder permission bị từ chối")

      for (const file of payload.files) {
        this.writeStatusTarget.textContent = `Đang ghi ${file.filename}...`
        const blob = await fetch(file.url).then(response => response.blob())
        const writableFile = await handle.getFileHandle(file.filename, { create: true })
        const writable = await writableFile.createWritable()
        await writable.write(blob)
        await writable.close()
      }

      this.writeStatusTarget.textContent = `Đã ghi ${payload.files.length} file vào folder output.`
    } catch (error) {
      this.writeStatusTarget.textContent = `Không thể ghi folder: ${error.message}`
      this.showFallback(payload.zip_url)
    }
  }

  showFallback(zipUrl) {
    if (!this.hasFallbackTarget) return

    this.configureZip(zipUrl)
    this.fallbackTarget.style.display = ""
  }

  configureZip(zipUrl) {
    if (!this.hasDownloadZipTarget || !zipUrl) return

    this.downloadZipTarget.href = zipUrl
  }

  promptLines() {
    return this.promptTextTarget.value.split("\n").map(line => line.trim()).filter(Boolean)
  }

  validAudioFile(file) {
    const name = file.name.toLowerCase()
    const validExtension = name.endsWith(".mp3") || name.endsWith(".wav")
    const validType = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/wave", "audio/x-wav", "audio/vnd.wave"].includes(file.type)
    return validExtension && validType
  }

  renderFolderSupport() {
    if ("showDirectoryPicker" in window) {
      this.loadHandle().then(handle => {
        if (handle) this.folderStatusTarget.textContent = `Selected output folder: ${handle.name}`
      })
    } else {
      this.folderStatusTarget.textContent = "Browser không hỗ trợ folder picker. Sau khi xử lý xong có thể Download ZIP."
    }
  }

  async verifyPermission(handle) {
    const options = { mode: "readwrite" }
    if ((await handle.queryPermission(options)) === "granted") return true
    return (await handle.requestPermission(options)) === "granted"
  }

  async saveHandle(handle) {
    const db = await this.openDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite")
      tx.objectStore(STORE_NAME).put(handle, OUTPUT_FOLDER_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }

  async loadHandle() {
    const db = await this.openDb()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly")
      const request = tx.objectStore(STORE_NAME).get(OUTPUT_FOLDER_KEY)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  titleize(value) {
    return value.charAt(0).toUpperCase() + value.slice(1)
  }

  escapeHtml(str) {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  }
}
