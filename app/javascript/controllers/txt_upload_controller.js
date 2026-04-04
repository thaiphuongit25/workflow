import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["fileInput", "textarea", "zone", "hint", "lineCount"]

  triggerInput() {
    this.fileInputTarget.click()
  }

  fileSelected(event) {
    const file = event.target.files[0]
    if (file) this.readFile(file)
  }

  dragover(event) {
    event.preventDefault()
    this.zoneTarget.classList.add("drag-over")
  }

  dragleave() {
    this.zoneTarget.classList.remove("drag-over")
  }

  drop(event) {
    event.preventDefault()
    this.zoneTarget.classList.remove("drag-over")
    const file = event.dataTransfer.files[0]
    if (file && file.name.endsWith(".txt")) {
      this.readFile(file)
    } else {
      this.hintTarget.textContent = "⚠ Chỉ chấp nhận file .txt"
    }
  }

  readFile(file) {
    if (!file.name.endsWith(".txt")) {
      this.hintTarget.textContent = "⚠ Chỉ chấp nhận file .txt"
      return
    }

    const reader = new FileReader()
    reader.onload = (e) => {
      const content = e.target.result.trim()
      this.textareaTarget.value = content
      this.updateLineCount()
      this.hintTarget.textContent = `✓ Đã tải: ${file.name}`
    }
    reader.readAsText(file, "UTF-8")
  }

  // Called on textarea input to update line count
  updateLineCount() {
    if (!this.hasLineCountTarget) return
    const lines = this.textareaTarget.value
      .split("\n")
      .map(l => l.trim())
      .filter(l => l.length > 0)
    this.lineCountTarget.textContent = `${lines.length} dòng`
  }
}
