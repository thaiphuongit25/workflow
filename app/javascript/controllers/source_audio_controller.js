import { Controller } from "@hotwired/stimulus"
import { matchAudios, parseKeywords } from "services/audio_matcher"
import { copyBlobToOutput, listSourceAudioFiles, outputFileExists, prepareAudioForCopy, verifyPermission } from "services/audio_file_utils"

export default class extends Controller {
  static targets = [
    "unsupportedMessage",
    "sourceStatus",
    "outputStatus",
    "durationSelect",
    "keywordText",
    "keywordCount",
    "previewButton",
    "copyButton",
    "status",
    "resultPanel",
    "resultBody"
  ]

  sourceDirectoryHandle = null
  outputDirectoryHandle = null
  sourceAudios = []
  mappings = []
  previewAudio = null
  previewAudioUrl = null

  connect() {
    this.durationSelectTarget.value = "6"
    this.updateKeywordCount()
    if (!this.supportsFolderAccess()) {
      this.unsupportedMessageTarget.style.display = ""
      this.previewButtonTarget.disabled = true
      this.copyButtonTarget.disabled = true
    }
  }

  disconnect() {
    this.stopPreviewAudio()
  }

  async chooseSourceFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.sourceDirectoryHandle = await window.showDirectoryPicker({ mode: "read" })
      const hasPermission = await verifyPermission(this.sourceDirectoryHandle, "read")
      if (!hasPermission) throw new Error("Không có quyền đọc source folder")

      this.sourceAudios = await listSourceAudioFiles(this.sourceDirectoryHandle)
      this.sourceStatusTarget.textContent = `Selected source folder: ${this.sourceDirectoryHandle.name} (${this.sourceAudios.length} mp3/wav audios)`
      this.clearPreview()
    } catch (error) {
      this.sourceStatusTarget.textContent = `Không thể chọn source folder: ${error.message}`
    }
  }

  async chooseOutputFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.outputDirectoryHandle = await window.showDirectoryPicker({ mode: "readwrite" })
      const hasPermission = await verifyPermission(this.outputDirectoryHandle, "readwrite")
      if (!hasPermission) throw new Error("Không có quyền ghi output folder")

      this.outputStatusTarget.textContent = `Selected output folder: ${this.outputDirectoryHandle.name}`
      this.clearPreview()
    } catch (error) {
      this.outputStatusTarget.textContent = `Không thể chọn output folder: ${error.message}`
    }
  }

  updateKeywordCount() {
    this.keywordCountTarget.textContent = `Audio output count: ${this.keywords().length}`
  }

  durationChanged() {
    this.clearPreview()
    this.statusTarget.textContent = ""
  }

  async preview() {
    try {
      this.statusTarget.textContent = ""
      this.copyButtonTarget.disabled = true
      this.validateInputs()

      this.mappings = matchAudios(this.keywords(), this.sourceAudios)
      this.renderMappings(this.mappings)
      this.copyButtonTarget.disabled = false
      this.statusTarget.textContent = "Preview ready. Kiểm tra mapping rồi bấm Copy Audios."
    } catch (error) {
      this.statusTarget.textContent = error.message
      this.clearPreview()
    }
  }

  async copyAudios() {
    if (this.mappings.length === 0) return

    try {
      this.copyButtonTarget.disabled = true
      const targetSeconds = this.targetSeconds()
      debugger
      this.statusTarget.textContent = `Preparing ${targetSeconds}s audio files...`
      const copyPlans = await this.buildCopyPlans()
      const conflicts = []
      for (const plan of copyPlans) {
        if (await outputFileExists(this.outputDirectoryHandle, plan.outputFilename)) {
          conflicts.push(plan.outputFilename)
        }
      }

      if (conflicts.length > 0) {
        const ok = window.confirm(`Output folder already contains: ${conflicts.join(", ")}. Overwrite?`)
        if (!ok) {
          this.statusTarget.textContent = "Copy cancelled."
          this.copyButtonTarget.disabled = false
          return
        }
      }

      for (const plan of copyPlans) {
        this.statusTarget.textContent = `Processing ${plan.targetSeconds}s and copying ${plan.outputFilename}...`
        await copyBlobToOutput(plan.blob, this.outputDirectoryHandle, plan.outputFilename)
        plan.mapping.output_filename = plan.outputFilename
      }

      this.statusTarget.textContent = `Completed. Copied ${this.mappings.length} audios.`
      this.renderMappings(this.mappings, { completed: true })
    } catch (error) {
      this.statusTarget.textContent = `Copy failed: ${error.message}`
      this.copyButtonTarget.disabled = false
    }
  }

  async runAudio(event) {
    const mapping = this.mappingFromEvent(event)
    if (!mapping) return

    try {
      this.stopPreviewAudio()
      const file = await mapping.sourceFileHandle.getFile()
      this.previewAudioUrl = URL.createObjectURL(file)
      this.previewAudio = new Audio(this.previewAudioUrl)
      this.previewAudio.addEventListener("ended", () => this.stopPreviewAudio(), { once: true })
      await this.previewAudio.play()
      this.statusTarget.textContent = `Playing: ${mapping.source_filename}`
    } catch (error) {
      this.statusTarget.textContent = `Preview failed: ${error.message}`
    }
  }

  changeAudio(event) {
    const mapping = this.mappingFromEvent(event)
    if (!mapping) return

    mapping.change_open = !mapping.change_open
    mapping.change_query ||= ""
    this.renderMappings(this.mappings)
    this.statusTarget.textContent = mapping.change_open
      ? `Select another source audio for #${mapping.index}.`
      : ""
  }

  filterAudioOptions(event) {
    const mapping = this.mappingFromEvent(event)
    if (!mapping) return

    mapping.change_query = event.currentTarget.value
    mapping.change_open = true
    this.renderMappings(this.mappings)
    const searchInput = this.resultBodyTarget.querySelector(`[data-source-audio-search-index="${mapping.index}"]`)
    if (searchInput) {
      searchInput.focus()
      searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length)
    }
  }

  selectAudio(event) {
    const mapping = this.mappingFromEvent(event)
    if (!mapping) return

    const selectedAudio = this.sourceAudios.find(audio => audio.name === event.currentTarget.value)
    if (!selectedAudio) {
      this.statusTarget.textContent = "Selected audio was not found in Source folder."
      return
    }

    mapping.source_filename = selectedAudio.name
    mapping.sourceFileHandle = selectedAudio.handle
    mapping.score = "manual"
    mapping.match_type = "manual"
    mapping.change_open = false
    mapping.change_query = ""
    this.renderMappings(this.mappings)
    this.copyButtonTarget.disabled = false
    this.statusTarget.textContent = `Changed source audio for #${mapping.index}: ${selectedAudio.name}`
  }

  pauseAudio() {
    this.stopPreviewAudio()
    this.statusTarget.textContent = "Audio preview stopped."
  }

  validateInputs() {
    if (!this.sourceDirectoryHandle) throw new Error("Please choose a source folder.")
    if (!this.outputDirectoryHandle) throw new Error("Please choose an output folder.")

    const keywords = this.keywords()
    if (keywords.length === 0) throw new Error("Please enter at least one keyword.")
    if (this.sourceAudios.length === 0) throw new Error("No mp3 or wav audios found in the selected source folder.")
  }

  async buildCopyPlans() {
    const preparedBySource = new Map()
    const plans = []
    const targetSeconds = this.targetSeconds()

    for (const mapping of this.mappings) {
      const cacheKey = `${mapping.index}:${mapping.source_filename}:${targetSeconds}`
      if (!preparedBySource.has(cacheKey)) {
        preparedBySource.set(cacheKey, await prepareAudioForCopy(mapping.sourceFileHandle, targetSeconds))
      }

      const prepared = preparedBySource.get(cacheKey)
      plans.push({
        mapping,
        blob: prepared.blob,
        processed: prepared.processed,
        targetSeconds,
        outputFilename: `${mapping.index}${prepared.extension}`
      })
    }

    return plans
  }

  renderMappings(mappings, { completed = false } = {}) {
    this.resultPanelTarget.style.display = ""
    this.resultBodyTarget.innerHTML = mappings.map(mapping => `
      <tr class="${mapping.match_type === "fallback" ? "source-video-fallback" : ""}">
        <td>${mapping.index}</td>
        <td>${this.escapeHtml(mapping.keyword)}</td>
        <td>${this.escapeHtml(mapping.source_filename)}</td>
        <td>${this.escapeHtml(mapping.output_filename)}</td>
        <td>${mapping.score}</td>
        <td>
          ${this.escapeHtml(mapping.match_type)}
          ${mapping.match_type === "fallback" ? '<div class="text-muted text-sm">No strong filename match was found, so an unused fallback audio was selected.</div>' : ""}
        </td>
        <td>
          <div class="source-audio-row-actions">
            <button type="button"
                    class="btn btn-outline btn-sm"
                    data-source-audio-index="${mapping.index}"
                    data-action="click->source-audio#runAudio">
              Run
            </button>
            <button type="button"
                    class="btn btn-outline btn-sm"
                    data-action="click->source-audio#pauseAudio">
              Pause
            </button>
            <button type="button"
                    class="btn btn-outline btn-sm"
                    data-source-audio-index="${mapping.index}"
                    data-action="click->source-audio#changeAudio">
              Change
            </button>
          </div>
          ${mapping.change_open ? this.renderAudioSelect(mapping) : ""}
        </td>
      </tr>
    `).join("")

    if (completed) {
      this.resultPanelTarget.scrollIntoView({ behavior: "smooth", block: "start" })
    }
  }

  clearPreview() {
    this.stopPreviewAudio()
    this.mappings = []
    this.copyButtonTarget.disabled = true
    this.resultPanelTarget.style.display = "none"
    this.resultBodyTarget.innerHTML = ""
  }

  keywords() {
    return parseKeywords(this.keywordTextTarget.value)
  }

  targetSeconds() {
    const value = Number.parseInt(this.durationSelectTarget.value, 10)
    return [6, 7, 8, 10].includes(value) ? value : 6
  }

  supportsFolderAccess() {
    return "showDirectoryPicker" in window
  }

  mappingFromEvent(event) {
    const index = Number.parseInt(event.currentTarget.dataset.sourceAudioIndex, 10)
    return this.mappings.find(mapping => mapping.index === index)
  }

  renderAudioSelect(mapping) {
    const query = (mapping.change_query || "").trim().toLowerCase()
    const filteredAudios = query
      ? this.sourceAudios.filter(audio => audio.name.toLowerCase().includes(query))
      : this.sourceAudios
    const options = filteredAudios.map(audio => {
      const selected = audio.name === mapping.source_filename ? " selected" : ""
      return `<option value="${this.escapeHtml(audio.name)}"${selected}>${this.escapeHtml(audio.name)}</option>`
    }).join("")

    return `
      <div class="source-audio-change-panel">
        <input type="search"
               class="form-control source-audio-change-search"
               value="${this.escapeHtml(mapping.change_query || "")}"
               placeholder="Search"
               data-source-audio-index="${mapping.index}"
               data-source-audio-search-index="${mapping.index}"
               data-action="input->source-audio#filterAudioOptions">
      <select class="form-control source-audio-change-select"
              data-source-audio-index="${mapping.index}"
              data-action="change->source-audio#selectAudio"
              ${filteredAudios.length === 0 ? "disabled" : ""}>
        ${filteredAudios.length > 0 ? options : '<option>No matching audio</option>'}
      </select>
      </div>
    `
  }

  stopPreviewAudio() {
    if (this.previewAudio) {
      this.previewAudio.pause()
      this.previewAudio.removeAttribute("src")
      this.previewAudio.load()
      this.previewAudio = null
    }

    if (this.previewAudioUrl) {
      URL.revokeObjectURL(this.previewAudioUrl)
      this.previewAudioUrl = null
    }
  }

  escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  }
}
