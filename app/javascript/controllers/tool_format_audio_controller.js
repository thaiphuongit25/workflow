import { Controller } from "@hotwired/stimulus"
import {
  copyBlobToOutput,
  formatAudioFile,
  listAudioFiles,
  outputFilenameFor,
  verifyPermission
} from "services/tool_format_audio_utils"

export default class extends Controller {
  static targets = [
    "unsupportedMessage",
    "sourceStatus",
    "outputStatus",
    "secondsInput",
    "formatButton",
    "status",
    "resultPanel",
    "resultBody"
  ]

  sourceDirectoryHandle = null
  outputDirectoryHandle = null
  sourceAudios = []

  connect() {
    if (!this.supportsFolderAccess()) {
      this.unsupportedMessageTarget.style.display = ""
      this.formatButtonTarget.disabled = true
    }
  }

  async chooseSourceFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.sourceDirectoryHandle = await window.showDirectoryPicker({ mode: "read" })
      const hasPermission = await verifyPermission(this.sourceDirectoryHandle, "read")
      if (!hasPermission) throw new Error("Không có quyền đọc folder nguồn")

      this.sourceAudios = await listAudioFiles(this.sourceDirectoryHandle)
      this.sourceStatusTarget.textContent = `Selected source folder: ${this.sourceDirectoryHandle.name} (${this.sourceAudios.length} mp3/wav audios)`
      this.updateFormatButton()
      this.clearResult()
    } catch (error) {
      if (error.name === "AbortError") return
      this.sourceStatusTarget.textContent = `Không thể chọn folder nguồn: ${error.message}`
      this.sourceAudios = []
      this.updateFormatButton()
    }
  }

  async chooseOutputFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.outputDirectoryHandle = await window.showDirectoryPicker({ mode: "readwrite" })
      const hasPermission = await verifyPermission(this.outputDirectoryHandle, "readwrite")
      if (!hasPermission) throw new Error("Không có quyền ghi folder đích")

      this.outputStatusTarget.textContent = `Selected output folder: ${this.outputDirectoryHandle.name}`
      this.updateFormatButton()
      this.clearResult()
    } catch (error) {
      if (error.name === "AbortError") return
      this.outputStatusTarget.textContent = `Không thể chọn folder đích: ${error.message}`
      this.outputDirectoryHandle = null
      this.updateFormatButton()
    }
  }

  async formatAudios() {
    try {
      this.validateInputs()
      this.formatButtonTarget.disabled = true
      this.clearResult()

      const seconds = this.targetSeconds()
      const results = []

      for (let index = 0; index < this.sourceAudios.length; index++) {
        const sourceAudio = this.sourceAudios[index]
        const outputFilename = outputFilenameFor(sourceAudio.name)
        this.statusTarget.textContent = `Formatting ${index + 1}/${this.sourceAudios.length}: ${sourceAudio.name}...`

        const formatted = await formatAudioFile(sourceAudio.handle, seconds)
        await copyBlobToOutput(formatted.blob, this.outputDirectoryHandle, outputFilename)

        results.push({
          sourceFilename: sourceAudio.name,
          outputFilename,
          action: this.actionLabel(formatted.action, formatted.sourceDuration, seconds)
        })
        this.renderResults(results)
      }

      this.statusTarget.textContent = `Completed. Formatted ${results.length} audios.`
    } catch (error) {
      this.statusTarget.textContent = `Format failed: ${error.message}`
    } finally {
      this.updateFormatButton()
    }
  }

  validateInputs() {
    if (!this.sourceDirectoryHandle) throw new Error("Please choose source audio folder.")
    if (!this.outputDirectoryHandle) throw new Error("Please choose output folder.")
    if (this.sourceAudios.length === 0) throw new Error("No mp3 or wav audios found in source folder.")
    this.targetSeconds()
  }

  targetSeconds() {
    const seconds = Number.parseFloat(this.secondsInputTarget.value)
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 3600) {
      throw new Error("Số giây cần cắt phải nằm trong khoảng 1 đến 3600.")
    }
    return seconds
  }

  updateFormatButton() {
    this.formatButtonTarget.disabled = !this.sourceDirectoryHandle || !this.outputDirectoryHandle || this.sourceAudios.length === 0
  }

  renderResults(results) {
    this.resultPanelTarget.style.display = ""
    this.resultBodyTarget.innerHTML = results.map(result => `
      <tr>
        <td>${this.escapeHtml(result.sourceFilename)}</td>
        <td>${this.escapeHtml(result.outputFilename)}</td>
        <td>${this.escapeHtml(result.action)}</td>
      </tr>
    `).join("")
  }

  clearResult() {
    this.resultPanelTarget.style.display = "none"
    this.resultBodyTarget.innerHTML = ""
    this.statusTarget.textContent = ""
  }

  actionLabel(action, sourceDuration, targetSeconds) {
    const duration = sourceDuration.toFixed(2)
    if (action === "cut") return `Cut ${duration}s to ${targetSeconds}s`
    return `Duplicate ${duration}s to ${targetSeconds}s`
  }

  supportsFolderAccess() {
    return "showDirectoryPicker" in window
  }

  escapeHtml(value) {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  }
}
