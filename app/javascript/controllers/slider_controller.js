import { Controller } from "@hotwired/stimulus"

// Syncs a range slider value to a display element
export default class extends Controller {
  static values = { outputSelector: String }

  connect() {
    this.update()
    this.element.addEventListener("input", this.update.bind(this))
  }

  update() {
    const val = parseFloat(this.element.value).toFixed(1)
    if (this.outputSelectorValue) {
      document.querySelectorAll(this.outputSelectorValue).forEach(el => {
        el.textContent = val
      })
    }
  }
}
