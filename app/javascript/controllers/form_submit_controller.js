import { Controller } from "@hotwired/stimulus"

// Disables submit button on form submission to prevent double-submit
export default class extends Controller {
  static targets = ["button"]

  connect() {
    this.element.addEventListener("turbo:submit-start", this.disable.bind(this))
    this.element.addEventListener("turbo:submit-end",   this.enable.bind(this))
  }

  disconnect() {
    this.element.removeEventListener("turbo:submit-start", this.disable.bind(this))
    this.element.removeEventListener("turbo:submit-end",   this.enable.bind(this))
  }

  disable() {
    this.buttonTargets.forEach(btn => {
      btn.disabled = true
      if (btn.dataset.disableWith) {
        btn.dataset.originalText = btn.value || btn.textContent
        if (btn.tagName === "INPUT") {
          btn.value = btn.dataset.disableWith
        } else {
          btn.textContent = btn.dataset.disableWith
        }
      }
    })
  }

  enable() {
    this.buttonTargets.forEach(btn => {
      btn.disabled = false
      if (btn.dataset.originalText) {
        if (btn.tagName === "INPUT") {
          btn.value = btn.dataset.originalText
        } else {
          btn.textContent = btn.dataset.originalText
        }
      }
    })
  }
}
