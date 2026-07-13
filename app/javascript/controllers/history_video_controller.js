import { Controller } from "@hotwired/stimulus"
import { deleteVideoHistoryHandle, getVideoHistoryHandle } from "services/video_history_store"

export default class extends Controller {
  static targets = [
    "status",
    "resultBody"
  ]

  histories = []

  connect() {
    this.loadHistory()
  }

  async loadHistory() {
    try {
      this.statusTarget.textContent = "Loading history..."
      const response = await fetch("/history_videos.json", {
        headers: { "Accept": "application/json" }
      })
      if (!response.ok) throw new Error(await response.text())

      this.histories = await response.json()
      this.renderHistory()
      this.statusTarget.textContent = `Loaded ${this.histories.length} history videos.`
    } catch (error) {
      this.statusTarget.textContent = `Load failed: ${error.message}`
    }
  }

  async deleteHistory(event) {
    const history = this.historyFromEvent(event)
    if (!history) return

    const ok = window.confirm(`Bạn chắc chắn muốn xoá source video "${history.source_filename}"? File trong source folder cũng sẽ bị xoá.`)
    if (!ok) return

    try {
      this.statusTarget.textContent = `Deleting source video: ${history.source_filename}...`
      const storedHandle = await getVideoHistoryHandle(history.id)
      if (!storedHandle?.directoryHandle) {
        throw new Error("Không tìm thấy folder handle trong IndexedDB. Hãy copy lại video hoặc chọn lại source folder trong workflow mới.")
      }

      const hasPermission = await this.verifyPermission(storedHandle.directoryHandle, "readwrite")
      if (!hasPermission) throw new Error("Không có quyền xoá file trong source folder.")

      await storedHandle.directoryHandle.removeEntry(storedHandle.sourceFilename || history.source_filename)
      await this.deleteSqlHistory(history.id)
      await deleteVideoHistoryHandle(history.id)

      this.histories = this.histories.filter(item => item.id !== history.id)
      this.renderHistory()
      this.statusTarget.textContent = `Deleted source video and history: ${history.source_filename}`
    } catch (error) {
      this.statusTarget.textContent = `Delete failed: ${error.message}`
    }
  }

  async deleteSqlHistory(id) {
    const response = await fetch(`/history_videos/${id}`, {
      method: "DELETE",
      headers: {
        "X-CSRF-Token": this.csrfToken(),
        "Accept": "application/json"
      }
    })

    if (!response.ok) throw new Error(await response.text())
  }

  renderHistory() {
    if (this.histories.length === 0) {
      this.resultBodyTarget.innerHTML = `
        <tr>
          <td colspan="7" class="text-muted">No history videos.</td>
        </tr>
      `
      return
    }

    this.resultBodyTarget.innerHTML = this.histories.map((history, index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${this.escapeHtml(history.source_filename)}</td>
        <td>${this.escapeHtml(history.source_folder_name || "")}</td>
        <td>${this.escapeHtml(history.output_filename || "")}</td>
        <td>${this.escapeHtml(history.keyword || "")}</td>
        <td>${this.escapeHtml(this.formatDate(history.copied_at))}</td>
        <td>
          <button type="button"
                  class="btn btn-outline btn-sm"
                  data-history-video-id="${history.id}"
                  data-action="click->history-video#deleteHistory">
            Delete
          </button>
        </td>
      </tr>
    `).join("")
  }

  historyFromEvent(event) {
    const id = Number.parseInt(event.currentTarget.dataset.historyVideoId, 10)
    return this.histories.find(history => history.id === id)
  }

  async verifyPermission(handle, mode) {
    const options = { mode }
    if ((await handle.queryPermission(options)) === "granted") return true
    return (await handle.requestPermission(options)) === "granted"
  }

  formatDate(value) {
    if (!value) return ""
    return new Date(value).toLocaleString()
  }

  csrfToken() {
    return document.querySelector("meta[name='csrf-token']")?.content
  }

  escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  }
}
