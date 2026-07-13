import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = [
    "ttsTab", "joinTab",
    "ttsPanel", "joinPanel",
    "fileInput", "fileList",
    "progress", "progressText",
    "result", "submitBtn"
  ]

  files = []

  // ── Tab switching ────────────────────────────────────────────

  showTts() {
    this.ttsPanelTarget.style.display = ""
    this.joinPanelTarget.style.display = "none"
    this.ttsTabTarget.classList.add("active")
    this.joinTabTarget.classList.remove("active")
  }

  showJoin() {
    this.ttsPanelTarget.style.display = "none"
    this.joinPanelTarget.style.display = ""
    this.ttsTabTarget.classList.remove("active")
    this.joinTabTarget.classList.add("active")
  }

  // ── File handling ────────────────────────────────────────────

  triggerInput() {
    this.fileInputTarget.click()
  }

  filesSelected(event) {
    const newFiles = Array.from(event.target.files)
    this.files.push(...newFiles)
    this.renderFileList()
    event.target.value = ""
    this.resultTarget.style.display = "none"
  }

  dragover(event) {
    event.preventDefault()
    event.currentTarget.classList.add("dragover")
  }

  dragleave(event) {
    event.currentTarget.classList.remove("dragover")
  }

  drop(event) {
    event.preventDefault()
    event.currentTarget.classList.remove("dragover")
    const newFiles = Array.from(event.dataTransfer.files).filter(f => f.type.startsWith("audio/"))
    if (newFiles.length === 0) return
    this.files.push(...newFiles)
    this.renderFileList()
    this.resultTarget.style.display = "none"
  }

  reload() {
    this.files = []
    this.fileInputTarget.value = ""
    this.renderFileList()
    this.resultTarget.style.display = "none"
    this.progressTarget.style.display = "none"
  }

  removeFile(event) {
    const idx = parseInt(event.currentTarget.dataset.index)
    this.files.splice(idx, 1)
    this.renderFileList()
  }

  renderFileList() {
    if (this.files.length === 0) {
      this.fileListTarget.innerHTML = '<p class="empty-hint">Chưa có file nào được chọn.</p>'
      return
    }

    this.fileListTarget.innerHTML = this.files.map((file, idx) => `
      <div class="join-file-row" data-index="${idx}">
        <span class="join-file-order">${idx + 1}</span>
        <span class="join-file-name" title="${this.escapeHtml(file.name)}">${this.escapeHtml(file.name)}</span>
        <div class="join-file-controls">
          <label class="join-duration-label">Thời gian:</label>
          <select class="select-duration join-duration-select">
            <option value="6">6s</option>
            <option value="8" selected>8s</option>
            <option value="10">10s</option>
          </select>
          <button class="btn btn-sm btn-danger join-remove-btn"
                  data-index="${idx}"
                  data-action="click->audio-join#removeFile">✕</button>
        </div>
      </div>
    `).join("")
  }

  // ── Merge ────────────────────────────────────────────────────

  async merge() {
    if (this.files.length === 0) {
      alert("Vui lòng chọn ít nhất một file audio")
      return
    }

    const rows = this.fileListTarget.querySelectorAll(".join-file-row")
    const items = Array.from(rows).map(row => ({
      file: this.files[parseInt(row.dataset.index)],
      duration: parseInt(row.querySelector(".join-duration-select").value)
    }))

    this.submitBtnTarget.disabled = true
    this.progressTarget.style.display = ""
    this.resultTarget.style.display = "none"

    try {
      const sampleRate = 44100
      const allData = []

      for (let i = 0; i < items.length; i++) {
        const { file, duration } = items[i]
        this.setProgress(`Xử lý file ${i + 1}/${items.length}: ${file.name}`)

        const arrayBuffer = await file.arrayBuffer()
        const targetFrames = Math.round(duration * sampleRate)
        const offlineCtx = new OfflineAudioContext(1, targetFrames, sampleRate)

        let decoded
        try {
          decoded = await offlineCtx.decodeAudioData(arrayBuffer)
        } catch (e) {
          throw new Error(`Không thể đọc "${file.name}": định dạng không được hỗ trợ`)
        }

        // Source starts at 0; OfflineAudioContext renders exactly targetFrames samples.
        // If audio < duration → silence is padded automatically (buffer zeroed).
        // If audio > duration → rendering stops at targetFrames (trimmed).
        const source = offlineCtx.createBufferSource()
        source.buffer = decoded
        source.connect(offlineCtx.destination)
        source.start(0)

        const rendered = await offlineCtx.startRendering()
        allData.push(rendered.getChannelData(0).slice())
      }

      this.setProgress("Đang ghép audio...")

      const totalSamples = allData.reduce((s, d) => s + d.length, 0)
      const merged = new Float32Array(totalSamples)
      let offset = 0
      for (const data of allData) {
        merged.set(data, offset)
        offset += data.length
      }

      this.setProgress("Đang tạo file WAV...")
      const wavBlob = this.encodeWav(merged, sampleRate)
      const url = URL.createObjectURL(wavBlob)
      const totalDuration = this.formatDuration(totalSamples / sampleRate)

      this.progressTarget.style.display = "none"
      this.resultTarget.style.display = ""
      this.resultTarget.innerHTML = `
        <div class="merge-result">
          <span class="merge-icon">🎵</span>
          <span class="merge-label">Đã nối xong — ${items.length} file, ${totalDuration}:</span>
          <audio controls preload="none" class="merge-audio">
            <source src="${url}" type="audio/wav">
          </audio>
          <a href="${url}" download="merged_audio.wav" class="btn btn-sm btn-primary">⬇ Tải về</a>
        </div>
      `
    } catch (e) {
      this.setProgress(`⚠ Lỗi: ${e.message}`)
    } finally {
      this.submitBtnTarget.disabled = false
    }
  }

  // ── Helpers ──────────────────────────────────────────────────

  setProgress(msg) {
    this.progressTextTarget.textContent = msg
  }

  formatDuration(secs) {
    const m = Math.floor(secs / 60)
    const s = Math.round(secs % 60)
    return m > 0 ? `${m}:${s.toString().padStart(2, "0")}` : `${s}s`
  }

  escapeHtml(str) {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  }

  encodeWav(samples, sampleRate) {
    const buffer = new ArrayBuffer(44 + samples.length * 2)
    const view = new DataView(buffer)
    const write = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i))
    }
    write(0, "RIFF")
    view.setUint32(4, 36 + samples.length * 2, true)
    write(8, "WAVE")
    write(12, "fmt ")
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)  // PCM
    view.setUint16(22, 1, true)  // mono
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    write(36, "data")
    view.setUint32(40, samples.length * 2, true)
    let off = 44
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]))
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true)
      off += 2
    }
    return new Blob([buffer], { type: "audio/wav" })
  }
}
