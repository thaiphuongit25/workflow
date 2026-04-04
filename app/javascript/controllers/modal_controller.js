import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["box"]

  connect() {
    this.element.classList.add("is-open")
    document.body.style.overflow = "hidden"
  }

  disconnect() {
    document.body.style.overflow = ""
  }

  close() {
    this.element.remove()
  }

  closeOnBackdrop(event) {
    if (event.target === this.element) {
      this.close()
    }
  }

  // Open modal by injecting HTML from a Turbo Frame or inline content
  static open(htmlContent) {
    const existing = document.getElementById("modal_container")
    if (existing) existing.remove()

    const container = document.createElement("div")
    container.id = "modal_container"
    container.innerHTML = htmlContent
    document.body.appendChild(container)
  }
}
