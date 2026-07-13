const SUPPORTED_AUDIO_EXTENSIONS = [".mp3", ".wav"]

export function isSupportedAudioFile(name) {
  const lowerName = name.toLowerCase()
  return SUPPORTED_AUDIO_EXTENSIONS.some(extension => lowerName.endsWith(extension))
}

export async function listAudioFiles(directoryHandle) {
  const files = []

  for await (const [name, handle] of directoryHandle.entries()) {
    if (handle.kind === "file" && isSupportedAudioFile(name)) {
      files.push({ name, handle })
    }
  }

  return files.sort((a, b) => a.name.localeCompare(b.name))
}

export async function verifyPermission(handle, mode) {
  const options = { mode }
  if ((await handle.queryPermission(options)) === "granted") return true
  return (await handle.requestPermission(options)) === "granted"
}

export async function copyBlobToOutput(blob, outputDirectoryHandle, outputFilename) {
  const outputFileHandle = await outputDirectoryHandle.getFileHandle(outputFilename, { create: true })
  const writable = await outputFileHandle.createWritable()
  await writable.write({ type: "write", position: 0, data: blob })
  await writable.truncate(blob.size)
  await writable.close()

  const outputFile = await outputFileHandle.getFile()
  if (outputFile.size === 0 && blob.size > 0) {
    throw new Error(`Output file was created empty: ${outputFilename}`)
  }

  return outputFile
}

export async function formatAudioFile(sourceFileHandle, targetSeconds) {
  const sourceFile = await sourceFileHandle.getFile()
  const outputSeconds = normalizedTargetSeconds(targetSeconds)
  const arrayBuffer = await sourceFile.arrayBuffer()
  const audioContext = new AudioContext()

  try {
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer.slice(0))
    const fitted = fitAudioBufferToDuration(audioBuffer, outputSeconds)

    return {
      blob: encodeWav(fitted.channels, fitted.sampleRate, fitted.length),
      extension: ".wav",
      sourceDuration: audioBuffer.duration,
      action: audioBuffer.duration > outputSeconds ? "cut" : "duplicate"
    }
  } finally {
    await audioContext.close()
  }
}

export function outputFilenameFor(sourceFilename) {
  return `${cleanBaseName(sourceFilename)}.wav`
}

function fitAudioBufferToDuration(audioBuffer, targetSeconds) {
  const sampleRate = audioBuffer.sampleRate
  const channelCount = audioBuffer.numberOfChannels
  const targetLength = Math.floor(sampleRate * targetSeconds)
  const outputChannels = Array.from({ length: channelCount }, () => new Float32Array(targetLength))

  for (let channel = 0; channel < channelCount; channel++) {
    const input = audioBuffer.getChannelData(channel)
    if (input.length === 0) continue

    let offset = 0
    while (offset < targetLength) {
      const copyLength = Math.min(input.length, targetLength - offset)
      outputChannels[channel].set(input.subarray(0, copyLength), offset)
      offset += copyLength
    }
  }

  return {
    channels: outputChannels,
    sampleRate,
    length: targetLength
  }
}

function encodeWav(channels, sampleRate, length) {
  const channelCount = channels.length
  const bytesPerSample = 2
  const blockAlign = channelCount * bytesPerSample
  const dataSize = length * blockAlign
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  writeString(view, 0, "RIFF")
  view.setUint32(4, 36 + dataSize, true)
  writeString(view, 8, "WAVE")
  writeString(view, 12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channelCount, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  writeString(view, 36, "data")
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let i = 0; i < length; i++) {
    for (let channel = 0; channel < channelCount; channel++) {
      const sample = Math.max(-1, Math.min(1, channels[channel][i] || 0))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }

  return new Blob([buffer], { type: "audio/wav" })
}

function writeString(view, offset, value) {
  for (let i = 0; i < value.length; i++) {
    view.setUint8(offset + i, value.charCodeAt(i))
  }
}

function cleanBaseName(filename) {
  const basename = filename.replace(/\.[^.]+$/, "")
  const cleaned = basename
    .replace(/^[\s._-]*\d+[\s._-]*/, "")
    .replace(/[\s._-]*\d+[\s._-]*$/, "")
    .trim()
  const fallback = sanitizeFilename(basename)

  return sanitizeFilename(cleaned) || fallback || "audio"
}

function sanitizeFilename(value) {
  return value
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function normalizedTargetSeconds(value) {
  const seconds = Number.parseFloat(value)
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 3600) {
    throw new Error("Số giây cần cắt phải nằm trong khoảng 1 đến 3600.")
  }

  return seconds
}
