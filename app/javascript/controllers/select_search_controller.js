import { Controller } from "@hotwired/stimulus"

const LS_KEY = "audio_selected_voice"

export default class extends Controller {
  static targets = ["search", "select", "language", "ownership", "status", "loadBtn", "hiddenVoice", "selectedDisplay"]
  static values  = { voicesUrl: String }

  allOptions = []

  connect() {
    // Restore saved voice from localStorage on load
    const saved = this.#loadFromStorage()
    if (saved) {
      this.#applyLanguage(saved.languageCode)
      this.#applyOwnership(saved.ownershipCode)
      this.loadVoices().then(() => {
        this.#selectVoiceCode(saved.voiceCode)
      })
    }
  }

  onLanguageChange() { this.loadVoices() }
  onOwnershipChange() { this.loadVoices() }

  // When user picks from the native select
  onVoiceChange() {
    const code = this.selectTarget.value
    if (!code) return
    this.#syncHidden(code)
    this.#showSelected(code)
    this.#saveToStorage(code)
  }

  searchByCode() {
    const code = this.hasSearchTarget ? this.searchTarget.value.trim() : ""
    this.loadVoices({ code: code || undefined })
  }

  async loadVoices({ code } = {}) {
    const url = this.voicesUrlValue
    if (!url) return

    const languageCode   = this.hasLanguageTarget  ? this.languageTarget.value  : "vi-VN"
    const voiceOwnership = this.hasOwnershipTarget ? this.ownershipTarget.value : "VBEE"

    this.setStatus("loading", "Đang tải...")
    if (this.hasLoadBtnTarget) this.loadBtnTarget.disabled = true

    try {
      const params = new URLSearchParams({ voice_ownership: voiceOwnership, language_code: languageCode })
      if (code) params.set("code", code)
      const response = await fetch(`${url}?${params}`, { headers: { Accept: "application/json" } })

      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        this.setStatus("error", err.error || "Không thể tải giọng")
        return
      }

      const voices = await response.json()
      this.allOptions = voices
      this.renderOptions(voices)
      this.setStatus("success", `${voices.length} giọng`)
    } catch (e) {
      this.setStatus("error", "Lỗi kết nối: " + e.message)
    } finally {
      if (this.hasLoadBtnTarget) this.loadBtnTarget.disabled = false
    }
  }

  renderOptions(voices) {
    const select      = this.selectTarget
    const currentCode = select.value

    select.innerHTML = '<option value="">-- Chọn giọng --</option>'
    voices.forEach(voice => {
      const code = voice.voice_code || voice.voiceCode || voice.code || ""
      const name = voice.name || code
      const opt  = document.createElement("option")
      opt.value       = code
      opt.textContent = name !== code ? `${name} (${code})` : code
      if (code === currentCode) opt.selected = true
      select.appendChild(opt)
    })
  }

  filter() {
    const query    = this.searchTarget.value.toLowerCase().trim()
    const filtered = query
      ? this.allOptions.filter(v => {
          const code = (v.voice_code || v.voiceCode || v.code || "").toLowerCase()
          const name = (v.name || "").toLowerCase()
          return code.includes(query) || name.includes(query)
        })
      : this.allOptions
    this.renderOptions(filtered)
  }

  clearVoice() {
    this.selectTarget.value = ""
    this.#syncHidden("")
    this.#showSelected(null)
    localStorage.removeItem(LS_KEY)
    if (this.hasSearchTarget) this.searchTarget.value = ""
  }

  openFavoriteModal() {
    const voiceCode = this.selectTarget.value
    if (!voiceCode) {
      alert("Vui lòng chọn giọng trước")
      return
    }
    const modal = document.getElementById("favorite_modal")
    if (!modal) return

    const vcField = modal.querySelector('[name="favorite_voice[voice_code]"]')
    if (vcField) vcField.value = voiceCode

    const readonlyInput = modal.querySelector('input[readonly]')
    if (readonlyInput) readonlyInput.value = voiceCode

    modal.style.display = ""
    modal.classList.add("is-open")
  }

  setStatus(type, text) {
    if (!this.hasStatusTarget) return
    const el = this.statusTarget
    el.textContent = text
    el.className   = `voice-load-status status-${type}`
  }

  // ── Private ──────────────────────────────────────────────

  #syncHidden(code) {
    if (this.hasHiddenVoiceTarget) this.hiddenVoiceTarget.value = code
    // also sync the form hidden field by name
    const formHidden = document.querySelector('[name="voice_code"]')
    if (formHidden) formHidden.value = code
  }

  #showSelected(code) {
    if (!this.hasSelectedDisplayTarget) return
    const el = this.selectedDisplayTarget
    if (code) {
      el.innerHTML = `
        <span class="selected-voice-badge">
          <span class="selected-voice-icon">🎙</span>
          <span class="selected-voice-code">${code}</span>
          <button type="button" class="selected-voice-clear"
                  data-action="click->select-search#clearVoice">✕</button>
        </span>`
      el.style.display = ""
    } else {
      el.innerHTML = ""
      el.style.display = "none"
    }
  }

  #saveToStorage(voiceCode) {
    const data = {
      voiceCode,
      languageCode:  this.hasLanguageTarget  ? this.languageTarget.value  : "vi-VN",
      ownershipCode: this.hasOwnershipTarget ? this.ownershipTarget.value : "VBEE"
    }
    localStorage.setItem(LS_KEY, JSON.stringify(data))
  }

  #loadFromStorage() {
    try {
      const raw = localStorage.getItem(LS_KEY)
      return raw ? JSON.parse(raw) : null
    } catch { return null }
  }

  #applyLanguage(code) {
    if (!this.hasLanguageTarget || !code) return
    const opt = [...this.languageTarget.options].find(o => o.value === code)
    if (opt) this.languageTarget.value = code
  }

  #applyOwnership(code) {
    if (!this.hasOwnershipTarget || !code) return
    const opt = [...this.ownershipTarget.options].find(o => o.value === code)
    if (opt) this.ownershipTarget.value = code
  }

  #selectVoiceCode(code) {
    if (!code) return
    this.selectTarget.value = code
    this.#syncHidden(code)
    this.#showSelected(code)
  }
}
