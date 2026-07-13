const SUPPORTED_VIDEO_EXTENSIONS = [".mp4", ".mov"]
const DEFAULT_CLIP_SECONDS = 6
const MIDDLE_7_SECONDS = 7
const MIDDLE_10_SECONDS = 10

export function isSupportedVideoFile(name) {
  const lowerName = name.toLowerCase()
  return SUPPORTED_VIDEO_EXTENSIONS.some(extension => lowerName.endsWith(extension))
}

export async function listSourceVideoFiles(directoryHandle) {
  const files = []

  for await (const [name, handle] of directoryHandle.entries()) {
    if (handle.kind === "file" && isSupportedVideoFile(name)) {
      files.push({ name, handle })
    }
  }

  return files.sort((a, b) => a.name.localeCompare(b.name))
}

export async function verifyPermission(directoryHandle, mode) {
  const options = { mode }
  if ((await directoryHandle.queryPermission(options)) === "granted") return true
  return (await directoryHandle.requestPermission(options)) === "granted"
}

export async function outputFileExists(outputDirectoryHandle, filename) {
  try {
    await outputDirectoryHandle.getFileHandle(filename)
    return true
  } catch (error) {
    if (error.name === "NotFoundError") return false
    throw error
  }
}

export async function copyFile(sourceFileHandle, outputDirectoryHandle, outputFilename) {
  const sourceFile = await sourceFileHandle.getFile()
  await copyBlobToOutput(sourceFile, outputDirectoryHandle, outputFilename)
}

export async function copyBlobToOutput(blob, outputDirectoryHandle, outputFilename) {
  const outputFileHandle = await outputDirectoryHandle.getFileHandle(outputFilename, { create: true })
  const writable = await outputFileHandle.createWritable()
  await writable.write(blob)
  await writable.close()
}

export async function prepareVideoForCopy(sourceFileHandle, clipMode) {
  const sourceFile = await sourceFileHandle.getFile()
  const sourceExtension = extensionFor(sourceFile.name)
  const clipSeconds = clipDuration(clipMode)

  if (clipMode === "keep") {
    return {
      blob: sourceFile,
      extension: sourceExtension,
      processed: false
    }
  }

  let duration
  try {
    duration = await videoDuration(sourceFile)
  } catch (error) {
    return {
      blob: sourceFile,
      extension: sourceExtension,
      processed: false,
      fallbackReason: error.message
    }
  }

  if (duration <= clipSeconds) {
    return {
      blob: sourceFile,
      extension: sourceExtension,
      processed: false,
      duration
    }
  }

  const startAt = clipStart(duration, clipMode)
  try {
    return {
      blob: await recordVideoClip(sourceFile, startAt, clipSeconds),
      extension: ".webm",
      processed: true,
      duration
    }
  } catch (error) {
    return {
      blob: sourceFile,
      extension: sourceExtension,
      processed: false,
      duration,
      fallbackReason: error.message
    }
  }
}

export async function processVideoClipWithFfmpeg(sourceFileHandle, clipMode, csrfToken) {
  const sourceFile = await sourceFileHandle.getFile()
  let lastError = null

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await fetchProcessedVideoClip(sourceFile, clipMode, csrfToken)
    } catch (error) {
      lastError = error
      if (attempt < 3) await wait(500 * attempt)
    }
  }

  throw new Error(`Cannot fetch processed video for ${sourceFile.name}: ${lastError?.message || "Unknown error"}`)
}

async function fetchProcessedVideoClip(sourceFile, clipMode, csrfToken) {
  const formData = new FormData()
  formData.append("video", sourceFile, sourceFile.name)
  formData.append("clip_mode", clipMode)

  const response = await fetch("/source_video_clip", {
    method: "POST",
    headers: {
      "X-CSRF-Token": csrfToken,
      "Accept": "application/octet-stream"
    },
    body: formData,
    credentials: "same-origin",
    cache: "no-store"
  })

  if (!response.ok) {
    throw new Error(await response.text())
  }

  let blob
  try {
    blob = await response.blob()
  } catch (error) {
    throw new Error(`Cannot read processed video response: ${error.message}`)
  }

  return {
    blob,
    extension: response.headers.get("X-Output-Extension") || ".mp4",
    processed: response.headers.get("X-Video-Processed") === "true"
  }
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function extensionFor(filename) {
  return filename.toLowerCase().endsWith(".mov") ? ".mov" : ".mp4"
}

export function clipStart(duration, clipMode) {
  const seconds = clipDuration(clipMode)
  if (clipMode === "middle_7") return Math.max(0, (duration - seconds) / 2)
  if (clipMode === "middle_10") return Math.max(0, Math.ceil((duration - seconds) / 2))
  if (clipMode === "middle") return Math.max(0, (duration - seconds) / 2)
  if (clipMode === "tail") return Math.max(0, duration - seconds)
  return 0
}

export function clipDuration(clipMode) {
  if (clipMode === "middle_7") return MIDDLE_7_SECONDS
  return clipMode === "middle_10" ? MIDDLE_10_SECONDS : DEFAULT_CLIP_SECONDS
}

function videoDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement("video")
    video.preload = "metadata"
    video.muted = true
    video.onloadedmetadata = () => {
      const duration = video.duration
      URL.revokeObjectURL(url)
      resolve(duration)
    }
    video.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(`Cannot read video duration for ${file.name}`))
    }
    video.src = url
  })
}

function recordVideoClip(file, startAt, duration) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement("video")
    const chunks = []
    let recorder = null
    let started = false

    video.muted = true
    video.playsInline = true
    video.preload = "auto"

    const startRecording = async () => {
      if (started) return
      started = true

      try {
        const stream = video.captureStream?.()
        if (!stream) throw new Error("Browser does not support video captureStream")

        const mimeType = preferredMediaRecorderType()
        recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
        recorder.ondataavailable = event => {
          if (event.data.size > 0) chunks.push(event.data)
        }
        recorder.onstop = () => {
          URL.revokeObjectURL(url)
          resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" }))
        }
        recorder.onerror = () => {
          URL.revokeObjectURL(url)
          reject(new Error("Video recording failed"))
        }

        recorder.start()
        await video.play()
        setTimeout(() => {
          video.pause()
          if (recorder?.state === "recording") recorder.stop()
        }, duration * 1000)
      } catch (error) {
        URL.revokeObjectURL(url)
        reject(error)
      }
    }

    video.onloadedmetadata = () => {
      if (startAt <= 0) {
        startRecording()
      } else {
        video.currentTime = startAt
      }
    }
    video.onseeked = startRecording

    video.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(`Cannot load video ${file.name}`))
    }

    video.src = url
  })
}

function preferredMediaRecorderType() {
  const types = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm"
  ]

  return types.find(type => MediaRecorder.isTypeSupported(type))
}
