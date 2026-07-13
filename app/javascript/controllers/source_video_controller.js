import { Controller } from "@hotwired/stimulus"
import { matchVideos, parseKeywords } from "services/video_matcher"
import { copyBlobToOutput, listSourceVideoFiles, outputFileExists, processVideoClipWithFfmpeg, verifyPermission } from "services/video_file_utils"

export default class extends Controller {
  static targets = [
    "unsupportedMessage",
    "sourceStatus",
    "outputStatus",
    "keywordText",
    "keywordCount",
    "clipMode",
    "duplicateMode",
    "previewButton",
    "copyButton",
    "status",
    "resultPanel",
    "resultBody"
  ]

  sourceDirectoryHandle = null
  outputDirectoryHandle = null
  sourceVideos = []
  mappings = []
  thumbnailCache = new Map()
  activePreview = null

  connect() {
    this.updateKeywordCount()
    if (!this.supportsFolderAccess()) {
      this.unsupportedMessageTarget.style.display = ""
      this.previewButtonTarget.disabled = true
      this.copyButtonTarget.disabled = true
    }
  }

  async chooseSourceFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.sourceDirectoryHandle = await window.showDirectoryPicker({ mode: "read" })
      const hasPermission = await verifyPermission(this.sourceDirectoryHandle, "read")
      if (!hasPermission) throw new Error("Không có quyền đọc source folder")

      this.sourceVideos = await listSourceVideoFiles(this.sourceDirectoryHandle)
      this.sourceStatusTarget.textContent = `Selected source folder: ${this.sourceDirectoryHandle.name} (${this.sourceVideos.length} mp4/mov videos)`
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
    this.keywordCountTarget.textContent = `Video output count: ${this.keywords().length}`
  }

  duplicateModeChanged() {
    this.clearPreview()
    this.statusTarget.textContent = ""
  }

  async openImagePreview(event) {
    const mapping = this.mappingFromEvent(event)
    if (!mapping || !mapping.thumbnail_url) return

    try {
      this.revokeActivePreviewUrl()
      const file = await mapping.sourceFileHandle.getFile()
      this.activePreview = {
        imageUrl: mapping.thumbnail_url,
        videoUrl: URL.createObjectURL(file),
        filename: mapping.source_filename
      }
      this.renderMappings(this.mappings)
    } catch (error) {
      this.statusTarget.textContent = `Preview failed: ${error.message}`
    }
  }

  closeImagePreview(event) {
    if (event.target !== event.currentTarget && event.currentTarget.dataset.closeOnBackdrop === "true") return

    this.revokeActivePreviewUrl()
    this.activePreview = null
    this.renderMappings(this.mappings)
  }

  async preview() {
    try {
      this.statusTarget.textContent = ""
      this.copyButtonTarget.disabled = true
      this.validateInputs()

      this.mappings = matchVideos(this.keywords(), this.sourceVideos, { allowDuplicate: this.allowDuplicateVideos() })
      await this.ensureThumbnails(this.mappings)
      this.renderMappings(this.mappings)
      this.copyButtonTarget.disabled = false
      this.statusTarget.textContent = "Preview ready. Kiểm tra mapping rồi bấm Copy Videos."
    } catch (error) {
      this.statusTarget.textContent = error.message
      this.clearPreview()
    }
  }

  async copyVideos() {
    if (this.mappings.length === 0) return

    try {
      this.copyButtonTarget.disabled = true
      this.statusTarget.textContent = this.clipModeTarget.value === "keep" ? "Preparing video files..." : "Processing video clips with ffmpeg..."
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
        this.statusTarget.textContent = plan.processed
          ? `Trimming and copying ${plan.outputFilename}...`
          : `Copying ${plan.outputFilename}...`
        await copyBlobToOutput(plan.blob, this.outputDirectoryHandle, plan.outputFilename)
        plan.mapping.output_filename = plan.outputFilename
      }

      const fallbackCount = copyPlans.filter(plan => plan.fallbackReason).length
      this.statusTarget.textContent = fallbackCount > 0
        ? `Completed. Copied ${this.mappings.length} videos. ${fallbackCount} video(s) could not be trimmed and were copied unchanged.`
        : `Completed. Copied ${this.mappings.length} videos.`
      this.renderMappings(this.mappings, { completed: true })
    } catch (error) {
      this.statusTarget.textContent = `Copy failed: ${error.message}`
      this.copyButtonTarget.disabled = false
    }
  }

  changeVideo(event) {
    const mapping = this.mappingFromEvent(event)
    if (!mapping) return

    mapping.change_open = !mapping.change_open
    mapping.change_query ||= ""
    this.renderMappings(this.mappings)
    this.statusTarget.textContent = mapping.change_open
      ? `Select another source video for #${mapping.index}.`
      : ""
  }

  filterVideoOptions(event) {
    const mapping = this.mappingFromEvent(event)
    if (!mapping) return

    mapping.change_query = event.currentTarget.value
    mapping.change_open = true
    this.renderMappings(this.mappings)
    const searchInput = this.resultBodyTarget.querySelector(`[data-source-video-search-index="${mapping.index}"]`)
    if (searchInput) {
      searchInput.focus()
      searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length)
    }
  }

  async selectVideo(event) {
    const mapping = this.mappingFromEvent(event)
    if (!mapping) return

    const selectedVideo = this.sourceVideos.find(video => video.name === event.currentTarget.value)
    if (!selectedVideo) {
      this.statusTarget.textContent = "Selected video was not found in Source folder."
      return
    }

    try {
      mapping.source_filename = selectedVideo.name
      mapping.sourceFileHandle = selectedVideo.handle
      mapping.score = "manual"
      mapping.match_type = "manual"
      mapping.change_open = false
      mapping.change_query = ""
      mapping.thumbnail_url = await this.thumbnailForVideo(selectedVideo.handle, selectedVideo.name)
      this.renderMappings(this.mappings)
      this.copyButtonTarget.disabled = false
      this.statusTarget.textContent = `Changed source video for #${mapping.index}: ${selectedVideo.name}`
    } catch (error) {
      this.statusTarget.textContent = `Change video failed: ${error.message}`
    }
  }

  validateInputs() {
    if (!this.sourceDirectoryHandle) throw new Error("Please choose a source folder.")
    if (!this.outputDirectoryHandle) throw new Error("Please choose an output folder.")

    const keywords = this.keywords()
    if (keywords.length === 0) throw new Error("Please enter at least one keyword.")
    if (this.sourceVideos.length === 0) throw new Error("No mp4 or mov videos found in the selected source folder.")
    if (!this.allowDuplicateVideos() && keywords.length > this.sourceVideos.length) {
      throw new Error(`Not enough videos. You entered ${keywords.length} keywords but only ${this.sourceVideos.length} mp4/mov videos were found.`)
    }
  }

  async buildCopyPlans() {
    const preparedBySource = new Map()
    const plans = []
    const clipMode = this.clipModeTarget.value

    for (const mapping of this.mappings) {
      const cacheKey = `${mapping.index}:${mapping.source_filename}:${clipMode}`
      if (!preparedBySource.has(cacheKey)) {
        preparedBySource.set(cacheKey, await this.prepareVideo(mapping.sourceFileHandle, clipMode))
      }

      const prepared = preparedBySource.get(cacheKey)
      plans.push({
        mapping,
        blob: prepared.blob,
        processed: prepared.processed,
        fallbackReason: prepared.fallbackReason,
        outputFilename: `${mapping.index}${prepared.extension}`
      })
    }

    return plans
  }

  async prepareVideo(sourceFileHandle, clipMode) {
    const sourceFile = await sourceFileHandle.getFile()

    if (clipMode === "keep") {
      return {
        blob: sourceFile,
        extension: sourceFile.name.toLowerCase().endsWith(".mov") ? ".mov" : ".mp4",
        processed: false
      }
    }

    return processVideoClipWithFfmpeg(sourceFileHandle, clipMode, this.csrfToken())
  }

  renderMappings(mappings, { completed = false } = {}) {
    this.resultPanelTarget.style.display = ""
    this.resultBodyTarget.innerHTML = `
      ${mappings.map(mapping => `
      <tr class="${mapping.match_type === "fallback" ? "source-video-fallback" : ""}">
        <td>${mapping.index}</td>
        <td>${this.escapeHtml(mapping.keyword)}</td>
        <td>${this.renderVideoThumbnail(mapping)}</td>
        <td>${this.escapeHtml(mapping.source_filename)}</td>
        <td>${this.escapeHtml(mapping.output_filename)}</td>
        <td>${mapping.score}</td>
        <td>
          ${this.escapeHtml(mapping.match_type)}
          ${mapping.match_type === "fallback" ? '<div class="text-muted text-sm">No strong filename match was found, so an unused fallback video was selected.</div>' : ""}
        </td>
        <td>
          <div class="source-audio-row-actions">
            <button type="button"
                    class="btn btn-outline btn-sm"
                    data-source-video-index="${mapping.index}"
                    data-action="click->source-video#changeVideo">
              Change
            </button>
          </div>
          ${mapping.change_open ? this.renderVideoSelect(mapping) : ""}
        </td>
      </tr>
    `).join("")}
      ${this.renderImagePreviewModal()}
    `

    if (completed) {
      this.resultPanelTarget.scrollIntoView({ behavior: "smooth", block: "start" })
    }
  }

  clearPreview() {
    this.revokeActivePreviewUrl()
    this.activePreview = null
    this.mappings = []
    this.copyButtonTarget.disabled = true
    this.resultPanelTarget.style.display = "none"
    this.resultBodyTarget.innerHTML = ""
  }

  keywords() {
    return parseKeywords(this.keywordTextTarget.value)
  }

  allowDuplicateVideos() {
    return this.duplicateModeTarget.value === "duplicate"
  }

  supportsFolderAccess() {
    return "showDirectoryPicker" in window
  }

  mappingFromEvent(event) {
    const index = Number.parseInt(event.currentTarget.dataset.sourceVideoIndex, 10)
    return this.mappings.find(mapping => mapping.index === index)
  }

  async ensureThumbnails(mappings) {
    for (const mapping of mappings) {
      mapping.thumbnail_url = await this.thumbnailForVideo(mapping.sourceFileHandle, mapping.source_filename)
    }
  }

  async thumbnailForVideo(sourceFileHandle, sourceFilename) {
    if (this.thumbnailCache.has(sourceFilename)) return this.thumbnailCache.get(sourceFilename)

    const sourceFile = await sourceFileHandle.getFile()
    const objectUrl = URL.createObjectURL(sourceFile)

    try {
      const thumbnailUrl = await this.captureVideoThumbnail(objectUrl)
      this.thumbnailCache.set(sourceFilename, thumbnailUrl)
      return thumbnailUrl
    } finally {
      URL.revokeObjectURL(objectUrl)
    }
  }

  captureVideoThumbnail(objectUrl) {
    return new Promise((resolve, reject) => {
      const video = document.createElement("video")
      video.muted = true
      video.preload = "metadata"
      video.playsInline = true

      const cleanup = () => {
        video.removeAttribute("src")
        video.load()
      }

      const drawThumbnail = () => {
        try {
          const canvas = document.createElement("canvas")
          canvas.width = 80
          canvas.height = 80
          const context = canvas.getContext("2d")
          context.drawImage(video, 0, 0, canvas.width, canvas.height)
          const thumbnailUrl = canvas.toDataURL("image/jpeg", 0.72)
          cleanup()
          resolve(thumbnailUrl)
        } catch (error) {
          cleanup()
          reject(error)
        }
      }

      video.addEventListener("loadedmetadata", () => {
        const duration = Number.isFinite(video.duration) ? video.duration : 0
        const seekTime = duration > 1 ? Math.min(0.5, duration - 0.1) : Math.max(duration * 0.25, 0)

        if (seekTime > 0) {
          video.currentTime = seekTime
        } else {
          drawThumbnail()
        }
      }, { once: true })

      video.addEventListener("seeked", drawThumbnail, { once: true })

      video.addEventListener("error", () => {
        cleanup()
        reject(new Error("Cannot generate video preview"))
      }, { once: true })

      video.src = objectUrl
      video.load()
    })
  }

  renderVideoThumbnail(mapping) {
    if (!mapping.thumbnail_url) return '<div class="source-video-thumb source-video-thumb--empty"></div>'

    return `<button type="button"
                    class="source-video-thumb-button"
                    data-source-video-index="${mapping.index}"
                    data-action="click->source-video#openImagePreview">
              <img class="source-video-thumb"
                   src="${this.escapeHtml(mapping.thumbnail_url)}"
                   alt="${this.escapeHtml(mapping.source_filename)}">
            </button>`
  }

  renderVideoSelect(mapping) {
    const query = (mapping.change_query || "").trim().toLowerCase()
    const filteredVideos = query
      ? this.sourceVideos.filter(video => video.name.toLowerCase().includes(query))
      : this.sourceVideos
    const options = filteredVideos.map(video => {
      const selected = video.name === mapping.source_filename ? " selected" : ""
      return `<option value="${this.escapeHtml(video.name)}"${selected}>${this.escapeHtml(video.name)}</option>`
    }).join("")

    return `
      <div class="source-audio-change-panel">
        <input type="search"
               class="form-control source-audio-change-search"
               value="${this.escapeHtml(mapping.change_query || "")}"
               placeholder="Search"
               data-source-video-index="${mapping.index}"
               data-source-video-search-index="${mapping.index}"
               data-action="input->source-video#filterVideoOptions">
        <select class="form-control source-audio-change-select"
                data-source-video-index="${mapping.index}"
                data-action="change->source-video#selectVideo"
                ${filteredVideos.length === 0 ? "disabled" : ""}>
          ${filteredVideos.length > 0 ? options : '<option>No matching video</option>'}
        </select>
      </div>
    `
  }

  renderImagePreviewModal() {
    if (!this.activePreview) return ""

    return `
      <tr class="source-video-preview-modal-row">
        <td colspan="8">
          <div class="source-video-preview-modal"
               data-close-on-backdrop="true"
               data-action="click->source-video#closeImagePreview">
            <div class="source-video-preview-dialog">
              <button type="button"
                      class="source-video-preview-close"
                      data-action="click->source-video#closeImagePreview">
                Close
              </button>
              <video class="source-video-preview-large"
                     src="${this.escapeHtml(this.activePreview.videoUrl)}"
                     poster="${this.escapeHtml(this.activePreview.imageUrl)}"
                     controls
                     autoplay
                     playsinline>
              </video>
              <div class="source-video-preview-caption">${this.escapeHtml(this.activePreview.filename)}</div>
            </div>
          </div>
        </td>
      </tr>
    `
  }

  escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  }

  revokeActivePreviewUrl() {
    if (this.activePreview?.videoUrl) {
      URL.revokeObjectURL(this.activePreview.videoUrl)
    }
  }

  csrfToken() {
    return document.querySelector("meta[name='csrf-token']")?.content
  }
}
