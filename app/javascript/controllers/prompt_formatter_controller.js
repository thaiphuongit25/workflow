import { Controller } from "@hotwired/stimulus"

const BREAK_TAG = '<break time="4.0s" />'

export default class extends Controller {
  static targets = ["input", "output", "count", "status"]

  connect() {
    this.format()
  }

  format() {
    const prompts = this.promptLines()
    this.countTarget.textContent = `Prompt count: ${prompts.length}`
    this.outputTarget.value = prompts.join(`\n\n${BREAK_TAG}\n\n`)
    this.statusTarget.textContent = ""
  }

  async copy() {
    if (this.outputTarget.value.trim() === "") return

    await navigator.clipboard.writeText(this.outputTarget.value)
    this.statusTarget.textContent = "Đã copy."
  }

  promptLines() {
    return this.inputTarget.value.split("\n").map(line => line.trim()).filter(Boolean)
  }
}
