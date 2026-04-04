import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  connect() {
    // Auto-dismiss after 4 seconds
    this.timeout = setTimeout(() => this.dismiss(), 4000)
    // Animate in
    requestAnimationFrame(() => this.element.classList.add("is-visible"))
  }

  disconnect() {
    clearTimeout(this.timeout)
  }

  dismiss() {
    this.element.classList.remove("is-visible")
    this.element.classList.add("is-hiding")
    setTimeout(() => this.element.remove(), 300)
  }
}
