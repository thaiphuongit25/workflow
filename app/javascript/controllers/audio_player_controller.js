import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["player"]

  play() {
    this.playerTarget.play()
  }

  pause() {
    this.playerTarget.pause()
  }

  toggle() {
    if (this.playerTarget.paused) {
      this.playerTarget.play()
    } else {
      this.playerTarget.pause()
    }
  }
}
