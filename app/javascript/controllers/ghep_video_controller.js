import { Controller } from "@hotwired/stimulus"
import { matchVideos, parseKeywords as parseVideoKeywords } from "services/video_matcher"
import { matchAudios, parseKeywords as parseAudioKeywords } from "services/audio_matcher"
import {
  clipDuration,
  copyBlobToOutput,
  listSourceVideoFiles,
  outputFileExists,
  processVideoClipWithFfmpeg,
  verifyPermission as verifyVideoPermission
} from "services/video_file_utils"
import {
  listSourceAudioFiles,
  processAudioClipWithFfmpeg,
  verifyPermission as verifyAudioPermission
} from "services/audio_file_utils"
import { saveVideoHistoryHandle } from "services/video_history_store"

export default class extends Controller {
  static targets = [
    "unsupportedMessage",
    "videoSourceStatus",
    "audioSourceStatus",
    "videoOutputStatus",
    "audioOutputStatus",
    "videoKeywordText",
    "audioKeywordText",
    "videoKeywordCount",
    "audioKeywordCount",
    "clipMode",
    "duplicateMode",
    "historyMode",
    "previewButton",
    "copyVideosButton",
    "copyAudiosButton",
    "status",
    "resultPanel",
    "resultBody"
  ]

  videoSourceDirectoryHandle = null
  audioSourceDirectoryHandle = null
  videoOutputDirectoryHandle = null
  audioOutputDirectoryHandle = null
  sourceVideos = []
  sourceAudios = []
  videoMappings = []
  audioMappings = []
  activePreview = null
  previewAudio = null
  previewAudioUrl = null

  connect() {
    this.updateKeywordCounts()
    if (!this.supportsFolderAccess()) {
      this.unsupportedMessageTarget.style.display = ""
      this.previewButtonTarget.disabled = true
      this.copyVideosButtonTarget.disabled = true
      this.copyAudiosButtonTarget.disabled = true
    }
  }

  disconnect() {
    this.stopAudioPreview()
    this.revokeActivePreviewUrl()
  }

  async chooseSourceVideoFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.videoSourceDirectoryHandle = await window.showDirectoryPicker({ mode: "read" })
      const hasPermission = await verifyVideoPermission(this.videoSourceDirectoryHandle, "read")
      if (!hasPermission) throw new Error("Không có quyền đọc source video folder")

      this.sourceVideos = await listSourceVideoFiles(this.videoSourceDirectoryHandle)
      this.videoSourceStatusTarget.textContent = `Selected source video folder: ${this.videoSourceDirectoryHandle.name} (${this.sourceVideos.length} mp4/mov videos)`
      this.clearPreview()
    } catch (error) {
      if (error.name === "AbortError") return
      this.videoSourceStatusTarget.textContent = `Không thể chọn source video folder: ${error.message}`
    }
  }

  async chooseSourceAudioFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.audioSourceDirectoryHandle = await window.showDirectoryPicker({ mode: "read" })
      const hasPermission = await verifyAudioPermission(this.audioSourceDirectoryHandle, "read")
      if (!hasPermission) throw new Error("Không có quyền đọc source audio folder")

      this.sourceAudios = await listSourceAudioFiles(this.audioSourceDirectoryHandle)
      this.audioSourceStatusTarget.textContent = `Selected source audio folder: ${this.audioSourceDirectoryHandle.name} (${this.sourceAudios.length} mp3/wav audios)`
      this.clearPreview()
    } catch (error) {
      if (error.name === "AbortError") return
      this.audioSourceStatusTarget.textContent = `Không thể chọn source audio folder: ${error.message}`
    }
  }

  async chooseVideoOutputFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.videoOutputDirectoryHandle = await window.showDirectoryPicker({ mode: "readwrite" })
      const hasPermission = await verifyVideoPermission(this.videoOutputDirectoryHandle, "readwrite")
      if (!hasPermission) throw new Error("Không có quyền ghi video output folder")

      this.videoOutputStatusTarget.textContent = `Selected video output folder: ${this.videoOutputDirectoryHandle.name}`
    } catch (error) {
      if (error.name === "AbortError") return
      this.videoOutputStatusTarget.textContent = `Không thể chọn video output folder: ${error.message}`
    }
  }

  async chooseAudioOutputFolder() {
    if (!this.supportsFolderAccess()) return

    try {
      this.audioOutputDirectoryHandle = await window.showDirectoryPicker({ mode: "readwrite" })
      const hasPermission = await verifyAudioPermission(this.audioOutputDirectoryHandle, "readwrite")
      if (!hasPermission) throw new Error("Không có quyền ghi audio output folder")

      this.audioOutputStatusTarget.textContent = `Selected audio output folder: ${this.audioOutputDirectoryHandle.name}`
    } catch (error) {
      if (error.name === "AbortError") return
      this.audioOutputStatusTarget.textContent = `Không thể chọn audio output folder: ${error.message}`
    }
  }

  updateKeywordCounts() {
    this.videoKeywordCountTarget.textContent = `Video output count: ${this.videoKeywords().length}`
    this.audioKeywordCountTarget.textContent = `Audio output count: ${this.audioKeywords().length}`
  }

  duplicateModeChanged() {
    this.clearPreview()
    this.statusTarget.textContent = ""
  }

  historyModeChanged() {
    this.clearPreview()
    this.statusTarget.textContent = ""
  }

  async preview() {
    try {
      this.statusTarget.textContent = ""
      this.copyVideosButtonTarget.disabled = true
      this.copyAudiosButtonTarget.disabled = true
      this.validatePreviewInputs()

      const videoKeywords = this.videoKeywords()
      const audioKeywords = this.audioKeywords()
      const shouldLimitHistory = this.limitHistoryVideos()
      const historyFilenames = videoKeywords.length > 0 && shouldLimitHistory ? await this.historyVideoFilenames() : []
      this.videoMappings = videoKeywords.length > 0
        ? matchVideos(videoKeywords, this.sourceVideos, {
            allowDuplicate: this.allowDuplicateVideos(),
            historyFilenames,
            maxHistoryRatio: shouldLimitHistory ? 0.2 : 1
          })
        : []
      this.audioMappings = audioKeywords.length > 0
        ? matchAudios(audioKeywords, this.sourceAudios)
        : []
      this.syncAudioOutputFilenames()

      this.renderMappings()
      this.copyVideosButtonTarget.disabled = this.videoMappings.length === 0
      this.copyAudiosButtonTarget.disabled = this.audioMappings.length === 0
      const historyNameSet = new Set(historyFilenames.map(filename => filename.toLowerCase()))
      const reusedCount = this.videoMappings.filter(mapping => historyNameSet.has(mapping.source_filename.toLowerCase())).length
      this.statusTarget.textContent = reusedCount > 0
        ? `Preview ready. ${reusedCount} video(s) came from history because fresh matches were limited.`
        : "Preview ready. Kiểm tra mapping rồi copy video hoặc audio."
    } catch (error) {
      this.statusTarget.textContent = error.message
      this.clearPreview()
    }
  }

  async copyVideos() {
    if (this.videoMappings.length === 0) return

    try {
      this.validateVideoOutputFolder()
      this.copyVideosButtonTarget.disabled = true
      this.statusTarget.textContent = this.clipModeTarget.value === "keep" ? "Preparing video files..." : "Processing video clips with ffmpeg..."

      const historyFailures = []
      const clipMode = this.clipModeTarget.value
      const total = this.videoMappings.length

      for (let index = 0; index < total; index++) {
        const mapping = this.videoMappings[index]
        this.statusTarget.textContent = clipMode === "keep"
          ? `Preparing ${index + 1}/${total}: ${mapping.source_filename}...`
          : `Processing ${index + 1}/${total} with ffmpeg: ${mapping.source_filename}...`

        const prepared = await this.prepareVideo(mapping.sourceFileHandle, clipMode)
        const plan = {
          mapping,
          blob: prepared.blob,
          processed: prepared.processed,
          outputFilename: `${mapping.index}${prepared.extension}`
        }

        if (await outputFileExists(this.videoOutputDirectoryHandle, plan.outputFilename)) {
          const ok = window.confirm(`Output folder already contains: ${plan.outputFilename}. Overwrite?`)
          if (!ok) {
            this.statusTarget.textContent = "Copy videos cancelled."
            return
          }
        }

        this.statusTarget.textContent = plan.processed
          ? `Copying trimmed video ${index + 1}/${total}: ${plan.outputFilename}...`
          : `Copying video ${index + 1}/${total}: ${plan.outputFilename}...`
        await copyBlobToOutput(plan.blob, this.videoOutputDirectoryHandle, plan.outputFilename)
        plan.blob = null
        plan.mapping.output_filename = plan.outputFilename
        try {
          await this.saveVideoHistory(plan)
        } catch (error) {
          historyFailures.push(`${plan.mapping.source_filename}: ${error.message}`)
        }
      }

      this.statusTarget.textContent = historyFailures.length > 0
        ? `Completed. Copied ${this.videoMappings.length} videos. History save failed for ${historyFailures.length} video(s).`
        : `Completed. Copied ${this.videoMappings.length} videos.`
      this.renderMappings()
    } catch (error) {
      this.statusTarget.textContent = `Copy videos failed: ${error.message}`
    } finally {
      this.copyVideosButtonTarget.disabled = this.videoMappings.length === 0
    }
  }

  async copyAudios() {
    if (this.audioMappings.length === 0) return

    try {
      this.validateAudioOutputFolder()
      this.copyAudiosButtonTarget.disabled = true
      this.statusTarget.textContent = `Preparing ${this.audioCopyModeLabel()} audio files with ffmpeg...`

      const copyPlans = await this.buildAudioCopyPlans()
      const conflicts = await this.conflictingOutputFiles(copyPlans, this.audioOutputDirectoryHandle)
      if (!(await this.confirmOverwrite(conflicts))) {
        this.statusTarget.textContent = "Copy audios cancelled."
        return
      }

      for (const plan of copyPlans) {
        this.statusTarget.textContent = `Processing ${plan.sourceFilename} -> ${plan.outputFilename}...`
        await copyBlobToOutput(plan.blob, this.audioOutputDirectoryHandle, plan.outputFilename)
        plan.mapping.output_filename = plan.outputFilename
      }

      this.statusTarget.textContent = `Completed. Copied ${this.audioMappings.length} audios.`
      this.renderMappings()
    } catch (error) {
      this.statusTarget.textContent = `Copy audios failed: ${error.message}`
    } finally {
      this.copyAudiosButtonTarget.disabled = this.audioMappings.length === 0
    }
  }

  async buildVideoCopyPlans() {
    const preparedBySource = new Map()
    const plans = []
    const clipMode = this.clipModeTarget.value

    for (const mapping of this.videoMappings) {
      const cacheKey = `${mapping.index}:${mapping.source_filename}:${clipMode}`
      if (!preparedBySource.has(cacheKey)) {
        preparedBySource.set(cacheKey, await this.prepareVideo(mapping.sourceFileHandle, clipMode))
      }

      const prepared = preparedBySource.get(cacheKey)
      plans.push({
        mapping,
        blob: prepared.blob,
        processed: prepared.processed,
        outputFilename: `${mapping.index}${prepared.extension}`
      })
    }

    return plans
  }

  async buildAudioCopyPlans() {
    const preparedBySource = new Map()
    const plans = []
    const clipMode = this.clipModeTarget.value

    for (const mapping of this.audioMappings) {
      const cacheKey = `${mapping.index}:${mapping.source_filename}:${clipMode}`
      if (!preparedBySource.has(cacheKey)) {
        preparedBySource.set(cacheKey, await this.prepareAudio(mapping.sourceFileHandle, clipMode))
      }

      const prepared = preparedBySource.get(cacheKey)
      plans.push({
        mapping,
        blob: prepared.blob,
        sourceFilename: mapping.source_filename,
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

  async prepareAudio(sourceFileHandle, clipMode) {
    return processAudioClipWithFfmpeg(sourceFileHandle, clipMode, this.csrfToken())
  }

  async saveVideoHistory(plan) {
    const response = await fetch("/history_videos", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": this.csrfToken(),
        "Accept": "application/json"
      },
      body: JSON.stringify({
        history_video: {
          source_filename: plan.mapping.source_filename,
          source_folder_name: this.videoSourceDirectoryHandle?.name,
          output_filename: plan.outputFilename,
          keyword: plan.mapping.keyword,
          match_type: plan.mapping.match_type,
          score: Number.isFinite(Number(plan.mapping.score)) ? Number(plan.mapping.score) : null
        }
      })
    })

    if (!response.ok) throw new Error((await response.json()).error || "Cannot save video history")

    const history = await response.json()
    await saveVideoHistoryHandle({
      id: history.id,
      sourceFilename: plan.mapping.source_filename,
      sourceFolderName: this.videoSourceDirectoryHandle?.name,
      directoryHandle: this.videoSourceDirectoryHandle
    })
  }

  async historyVideoFilenames() {
    const response = await fetch("/history_videos.json", {
      headers: { "Accept": "application/json" }
    })
    if (!response.ok) throw new Error(await response.text())

    const histories = await response.json()
    const currentFolderName = this.videoSourceDirectoryHandle?.name
    return histories
      .filter(history => !currentFolderName || history.source_folder_name === currentFolderName)
      .map(history => history.source_filename)
  }

  async conflictingOutputFiles(copyPlans, outputDirectoryHandle) {
    const conflicts = []
    for (const plan of copyPlans) {
      if (await outputFileExists(outputDirectoryHandle, plan.outputFilename)) {
        conflicts.push(plan.outputFilename)
      }
    }
    return conflicts
  }

  async confirmOverwrite(conflicts) {
    if (conflicts.length === 0) return true
    return window.confirm(`Output folder already contains: ${conflicts.join(", ")}. Overwrite?`)
  }

  openVideoPreview(event) {
    const mapping = this.videoMappingFromEvent(event)
    if (!mapping) return

    this.openVideoPreviewForMapping(mapping)
  }

  async openVideoPreviewForMapping(mapping) {
    try {
      this.revokeActivePreviewUrl()
      const file = await mapping.sourceFileHandle.getFile()
      this.activePreview = {
        videoUrl: URL.createObjectURL(file),
        filename: mapping.source_filename
      }
      this.renderMappings()
    } catch (error) {
      this.statusTarget.textContent = `Preview video failed: ${error.message}`
    }
  }

  closeVideoPreview(event) {
    if (event.target !== event.currentTarget && event.currentTarget.dataset.closeOnBackdrop === "true") return

    this.revokeActivePreviewUrl()
    this.activePreview = null
    this.renderMappings()
  }

  changeVideo(event) {
    const mapping = this.videoMappingFromEvent(event)
    if (!mapping) return

    mapping.change_open = !mapping.change_open
    mapping.change_query ||= ""
    this.renderMappings()
  }

  filterVideoOptions(event) {
    const mapping = this.videoMappingFromEvent(event)
    if (!mapping) return

    mapping.change_query = event.currentTarget.value
    const filteredVideos = this.filteredSourceVideos(mapping.change_query)
    if (mapping.change_query.trim() && filteredVideos.length === 1) {
      this.applySelectedVideo(mapping, filteredVideos[0])
      return
    }

    mapping.change_open = true
    this.renderMappings()
    this.refocusSearch(`[data-ghep-video-search-index="${mapping.index}"]`)
  }

  async selectVideo(event) {
    const mapping = this.videoMappingFromEvent(event)
    if (!mapping) return

    const selectedVideo = this.sourceVideos.find(video => video.name === event.currentTarget.value)
    if (!selectedVideo) {
      this.statusTarget.textContent = "Selected video was not found in Source video folder."
      return
    }

    this.applySelectedVideo(mapping, selectedVideo)
  }

  async runAudio(event) {
    const mapping = this.audioMappingFromEvent(event)
    if (!mapping) return

    try {
      this.stopAudioPreview()
      this.statusTarget.textContent = `Preparing ${this.audioCopyModeLabel()} preview for ${mapping.source_filename}...`
      const prepared = await this.prepareAudio(mapping.sourceFileHandle, this.clipModeTarget.value)
      this.previewAudioUrl = URL.createObjectURL(prepared.blob)
      this.previewAudio = new Audio(this.previewAudioUrl)
      this.previewAudio.addEventListener("ended", () => this.stopAudioPreview(), { once: true })
      await this.previewAudio.play()
      this.statusTarget.textContent = `Playing ${this.audioCopyModeLabel()} preview: ${mapping.source_filename}`
    } catch (error) {
      this.statusTarget.textContent = `Preview audio failed: ${error.message}`
    }
  }

  pauseAudio() {
    this.stopAudioPreview()
    this.statusTarget.textContent = "Audio preview stopped."
  }

  changeAudio(event) {
    const mapping = this.audioMappingFromEvent(event)
    if (!mapping) return

    mapping.change_open = !mapping.change_open
    mapping.change_query ||= ""
    this.renderMappings()
  }

  filterAudioOptions(event) {
    const mapping = this.audioMappingFromEvent(event)
    if (!mapping) return

    mapping.change_query = event.currentTarget.value
    const filteredAudios = this.filteredSourceAudios(mapping.change_query)
    if (mapping.change_query.trim() && filteredAudios.length === 1) {
      this.applySelectedAudio(mapping, filteredAudios[0])
      return
    }

    mapping.change_open = true
    this.renderMappings()
    this.refocusSearch(`[data-ghep-audio-search-index="${mapping.index}"]`)
  }

  selectAudio(event) {
    const mapping = this.audioMappingFromEvent(event)
    if (!mapping) return

    const selectedAudio = this.sourceAudios.find(audio => audio.name === event.currentTarget.value)
    if (!selectedAudio) {
      this.statusTarget.textContent = "Selected audio was not found in Source audio folder."
      return
    }

    this.applySelectedAudio(mapping, selectedAudio)
  }

  renderMappings() {
    const rowCount = Math.max(this.videoMappings.length, this.audioMappings.length)
    this.resultPanelTarget.style.display = ""
    this.resultBodyTarget.innerHTML = `
      ${Array.from({ length: rowCount }, (_, rowIndex) => this.renderRow(rowIndex + 1)).join("")}
      ${this.renderVideoPreviewModal()}
    `
  }

  renderRow(index) {
    const videoMapping = this.videoMappings.find(mapping => mapping.index === index)
    const audioMapping = this.audioMappings.find(mapping => mapping.index === index)

    return `
      <tr>
        <td>${index}</td>
        <td>${videoMapping ? this.renderVideoCell(videoMapping) : '<span class="text-muted">No video keyword</span>'}</td>
        <td>${audioMapping ? this.renderAudioCell(audioMapping) : '<span class="text-muted">No audio keyword</span>'}</td>
      </tr>
    `
  }

  renderVideoCell(mapping) {
    return `
      <div class="ghep-video-cell">
        <div>
          <button type="button"
                  class="btn btn-outline btn-sm"
                  data-ghep-video-index="${mapping.index}"
                  data-action="click->ghep-video#openVideoPreview">
            Preview video
          </button>
        </div>
        <div class="ghep-video-cell-main">
          <div><strong>${this.escapeHtml(mapping.keyword)}</strong></div>
          <div>${this.escapeHtml(mapping.source_filename)}</div>
          <div class="text-muted text-sm">Output: ${this.escapeHtml(mapping.output_filename)} | ${this.escapeHtml(mapping.match_type)} | score ${this.escapeHtml(mapping.score)}</div>
          <div class="source-audio-row-actions">
            <button type="button"
                    class="btn btn-outline btn-sm"
                    data-ghep-video-index="${mapping.index}"
                    data-action="click->ghep-video#changeVideo">
              Change
            </button>
          </div>
          ${mapping.change_open ? this.renderVideoSelect(mapping) : ""}
        </div>
      </div>
    `
  }

  renderAudioCell(mapping) {
    return `
      <div class="ghep-audio-cell">
        <div><strong>${this.escapeHtml(mapping.keyword)}</strong></div>
        <div>${this.escapeHtml(mapping.source_filename)}</div>
        <div class="text-muted text-sm">Output: ${this.escapeHtml(mapping.output_filename)} | ${this.escapeHtml(mapping.match_type)} | score ${this.escapeHtml(mapping.score)}</div>
        <div class="source-audio-row-actions">
          <button type="button"
                  class="btn btn-outline btn-sm"
                  data-ghep-audio-index="${mapping.index}"
                  data-action="click->ghep-video#runAudio">
            Run
          </button>
          <button type="button"
                  class="btn btn-outline btn-sm"
                  data-action="click->ghep-video#pauseAudio">
            Pause
          </button>
          <button type="button"
                  class="btn btn-outline btn-sm"
                  data-ghep-audio-index="${mapping.index}"
                  data-action="click->ghep-video#changeAudio">
            Change
          </button>
        </div>
        ${mapping.change_open ? this.renderAudioSelect(mapping) : ""}
      </div>
    `
  }

  renderVideoSelect(mapping) {
    const query = (mapping.change_query || "").trim().toLowerCase()
    const filteredVideos = this.filteredSourceVideos(query)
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
               data-ghep-video-index="${mapping.index}"
               data-ghep-video-search-index="${mapping.index}"
               data-action="input->ghep-video#filterVideoOptions">
        <select class="form-control source-audio-change-select"
                data-ghep-video-index="${mapping.index}"
                data-action="change->ghep-video#selectVideo"
                ${filteredVideos.length === 0 ? "disabled" : ""}>
          ${filteredVideos.length > 0 ? options : '<option>No matching video</option>'}
        </select>
      </div>
    `
  }

  renderAudioSelect(mapping) {
    const query = (mapping.change_query || "").trim().toLowerCase()
    const filteredAudios = this.filteredSourceAudios(query)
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
               data-ghep-audio-index="${mapping.index}"
               data-ghep-audio-search-index="${mapping.index}"
               data-action="input->ghep-video#filterAudioOptions">
        <select class="form-control source-audio-change-select"
                data-ghep-audio-index="${mapping.index}"
                data-action="change->ghep-video#selectAudio"
                ${filteredAudios.length === 0 ? "disabled" : ""}>
          ${filteredAudios.length > 0 ? options : '<option>No matching audio</option>'}
        </select>
      </div>
    `
  }

  filteredSourceVideos(query) {
    const normalizedQuery = String(query || "").trim().toLowerCase()
    return normalizedQuery
      ? this.sourceVideos.filter(video => video.name.toLowerCase().includes(normalizedQuery))
      : this.sourceVideos
  }

  filteredSourceAudios(query) {
    const normalizedQuery = String(query || "").trim().toLowerCase()
    return normalizedQuery
      ? this.sourceAudios.filter(audio => audio.name.toLowerCase().includes(normalizedQuery))
      : this.sourceAudios
  }

  applySelectedVideo(mapping, selectedVideo) {
    mapping.source_filename = selectedVideo.name
    mapping.sourceFileHandle = selectedVideo.handle
    mapping.score = "manual"
    mapping.match_type = "manual"
    mapping.change_open = false
    mapping.change_query = ""
    this.renderMappings()
    this.statusTarget.textContent = `Changed source video for #${mapping.index}: ${selectedVideo.name}`
  }

  applySelectedAudio(mapping, selectedAudio) {
    mapping.source_filename = selectedAudio.name
    mapping.sourceFileHandle = selectedAudio.handle
    mapping.output_filename = `${mapping.index}${this.audioOutputExtension(selectedAudio.name)}`
    mapping.score = "manual"
    mapping.match_type = "manual"
    mapping.change_open = false
    mapping.change_query = ""
    this.renderMappings()
    this.statusTarget.textContent = `Changed source audio for #${mapping.index}: ${selectedAudio.name}`
  }

  renderVideoPreviewModal() {
    if (!this.activePreview) return ""

    return `
      <tr class="source-video-preview-modal-row">
        <td colspan="3">
          <div class="source-video-preview-modal"
               data-close-on-backdrop="true"
               data-action="click->ghep-video#closeVideoPreview">
            <div class="source-video-preview-dialog">
              <button type="button"
                      class="source-video-preview-close"
                      data-action="click->ghep-video#closeVideoPreview">
                Close
              </button>
              <video class="source-video-preview-large"
                     src="${this.escapeHtml(this.activePreview.videoUrl)}"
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

  validatePreviewInputs() {
    const videoKeywords = this.videoKeywords()
    const audioKeywords = this.audioKeywords()
    if (videoKeywords.length === 0 && audioKeywords.length === 0) throw new Error("Please enter video or audio keywords.")
    if (videoKeywords.length > 0 && !this.videoSourceDirectoryHandle) throw new Error("Please choose a source video folder.")
    if (audioKeywords.length > 0 && !this.audioSourceDirectoryHandle) throw new Error("Please choose a source audio folder.")
    if (videoKeywords.length > 0 && this.sourceVideos.length === 0) throw new Error("No mp4 or mov videos found in the selected source video folder.")
    if (audioKeywords.length > 0 && this.sourceAudios.length === 0) throw new Error("No mp3 or wav audios found in the selected source audio folder.")
    if (!this.allowDuplicateVideos() && videoKeywords.length > this.sourceVideos.length) {
      throw new Error(`Not enough videos. You entered ${videoKeywords.length} video keywords but only ${this.sourceVideos.length} mp4/mov videos were found.`)
    }
  }

  validateVideoOutputFolder() {
    if (!this.videoOutputDirectoryHandle) throw new Error("Please choose a video output folder.")
  }

  validateAudioOutputFolder() {
    if (!this.audioOutputDirectoryHandle) throw new Error("Please choose an audio output folder.")
  }

  clearPreview() {
    this.stopAudioPreview()
    this.revokeActivePreviewUrl()
    this.activePreview = null
    this.videoMappings = []
    this.audioMappings = []
    this.copyVideosButtonTarget.disabled = true
    this.copyAudiosButtonTarget.disabled = true
    this.resultPanelTarget.style.display = "none"
    this.resultBodyTarget.innerHTML = ""
  }

  stopAudioPreview() {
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

  revokeActivePreviewUrl() {
    if (this.activePreview?.videoUrl) {
      URL.revokeObjectURL(this.activePreview.videoUrl)
    }
  }

  refocusSearch(selector) {
    const searchInput = this.resultBodyTarget.querySelector(selector)
    if (searchInput) {
      searchInput.focus()
      searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length)
    }
  }

  videoMappingFromEvent(event) {
    const index = Number.parseInt(event.currentTarget.dataset.ghepVideoIndex, 10)
    return this.videoMappings.find(mapping => mapping.index === index)
  }

  audioMappingFromEvent(event) {
    const index = Number.parseInt(event.currentTarget.dataset.ghepAudioIndex, 10)
    return this.audioMappings.find(mapping => mapping.index === index)
  }

  videoKeywords() {
    return parseVideoKeywords(this.videoKeywordTextTarget.value)
  }

  audioKeywords() {
    return parseAudioKeywords(this.audioKeywordTextTarget.value)
  }

  allowDuplicateVideos() {
    return this.duplicateModeTarget.value === "duplicate"
  }

  limitHistoryVideos() {
    return this.historyModeTarget.value === "limit_20"
  }

  clipModeChanged() {
    this.syncAudioOutputFilenames()
    this.renderMappings()
    this.statusTarget.textContent = ""
  }

  syncAudioOutputFilenames() {
    this.audioMappings.forEach(mapping => {
      mapping.output_filename = `${mapping.index}${this.audioOutputExtension(mapping.source_filename)}`
    })
  }

  audioOutputExtension(sourceFilename) {
    if (this.clipModeTarget.value !== "keep") return ".wav"
    return sourceFilename.toLowerCase().endsWith(".mp3") ? ".mp3" : ".wav"
  }

  audioCopyModeLabel() {
    if (this.clipModeTarget.value === "keep") return "original"
    return `${clipDuration(this.clipModeTarget.value)}s`
  }

  supportsFolderAccess() {
    return "showDirectoryPicker" in window
  }

  escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  }

  csrfToken() {
    return document.querySelector("meta[name='csrf-token']")?.content
  }
}
