const SUPPORTED_AUDIO_EXTENSIONS = [".mp3", ".wav"]
const SILENCE_RMS_THRESHOLD = 0.01
const FRAME_SECONDS = 0.02

export function isSupportedAudioFile(name) {
  const lowerName = name.toLowerCase()
  return SUPPORTED_AUDIO_EXTENSIONS.some(extension => lowerName.endsWith(extension))
}

export async function listSourceAudioFiles(directoryHandle) {
  const files = []

  for await (const [name, handle] of directoryHandle.entries()) {
    if (handle.kind === "file" && isSupportedAudioFile(name)) {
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

export async function prepareAudioForCopy(sourceFileHandle, targetSeconds = 6) {
  const sourceFile = await sourceFileHandle.getFile()
  const outputSeconds = normalizedTargetSeconds(targetSeconds)
  const arrayBuffer = await sourceFile.arrayBuffer()
  const audioContext = new AudioContext()

  try {
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer.slice(0))
    const compacted = removeSilenceAndLimit(audioBuffer, outputSeconds)
    const fitted = fitChannelsToDuration(compacted.channels, compacted.sampleRate, compacted.length, outputSeconds)

    return {
      blob: encodeWav(fitted.channels, fitted.sampleRate, fitted.length),
      extension: ".wav",
      processed: true,
      duration: audioBuffer.duration
    }
  } finally {
    await audioContext.close()
  }
}

export async function processAudioClipWithFfmpeg(sourceFileHandle, clipMode, csrfToken) {
  const sourceFile = await sourceFileHandle.getFile()
  const formData = new FormData()
  formData.append("audio", sourceFile, sourceFile.name)
  formData.append("clip_mode", clipMode)

  const response = await fetch("/source_audio_clip", {
    method: "POST",
    headers: {
      "X-CSRF-Token": csrfToken,
      "Accept": "application/octet-stream"
    },
    body: formData
  })

  if (!response.ok) {
    throw new Error(await response.text())
  }

  return {
    blob: await response.blob(),
    extension: response.headers.get("X-Output-Extension") || ".wav",
    processed: response.headers.get("X-Audio-Processed") === "true"
  }
}

function removeSilenceAndLimit(audioBuffer, maxSeconds) {
  const sampleRate = audioBuffer.sampleRate
  const channelCount = audioBuffer.numberOfChannels
  const frameSize = Math.max(1, Math.floor(sampleRate * FRAME_SECONDS))
  const maxSamples = targetSampleLength(sampleRate, maxSeconds)
  const outputChannels = Array.from({ length: channelCount }, () => new Float32Array(maxSamples))
  let outputOffset = 0

  for (let start = 0; start < audioBuffer.length && outputOffset < maxSamples; start += frameSize) {
    const end = Math.min(start + frameSize, audioBuffer.length)
    if (isSilentFrame(audioBuffer, start, end)) continue

    const copyLength = Math.min(end - start, maxSamples - outputOffset)
    for (let channel = 0; channel < channelCount; channel++) {
      const input = audioBuffer.getChannelData(channel).subarray(start, start + copyLength)
      outputChannels[channel].set(input, outputOffset)
    }
    outputOffset += copyLength
  }

  if (outputOffset === 0) {
    const fallbackLength = Math.min(audioBuffer.length, maxSamples)
    for (let channel = 0; channel < channelCount; channel++) {
      outputChannels[channel].set(audioBuffer.getChannelData(channel).subarray(0, fallbackLength), 0)
    }
    outputOffset = fallbackLength
  }

  return {
    channels: outputChannels.map(channel => channel.subarray(0, outputOffset)),
    sampleRate,
    length: outputOffset
  }
}

function fitChannelsToDuration(channels, sampleRate, sourceLength, targetSeconds) {
  const targetLength = targetSampleLength(sampleRate, targetSeconds)
  const outputChannels = Array.from({ length: channels.length }, () => new Float32Array(targetLength))

  for (let channel = 0; channel < channels.length; channel++) {
    const input = channels[channel]
    const copySourceLength = Math.min(sourceLength, input.length)
    if (copySourceLength === 0) continue

    let offset = 0
    while (offset < targetLength) {
      const copyLength = Math.min(copySourceLength, targetLength - offset)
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

function isSilentFrame(audioBuffer, start, end) {
  let sumSquares = 0
  let sampleCount = 0

  for (let channel = 0; channel < audioBuffer.numberOfChannels; channel++) {
    const data = audioBuffer.getChannelData(channel)
    for (let i = start; i < end; i++) {
      sumSquares += data[i] * data[i]
      sampleCount += 1
    }
  }

  return Math.sqrt(sumSquares / sampleCount) < SILENCE_RMS_THRESHOLD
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

function normalizedTargetSeconds(value) {
  const seconds = Number.parseInt(value, 10)
  return [6, 7, 8, 10].includes(seconds) ? seconds : 6
}

function targetSampleLength(sampleRate, targetSeconds) {
  return Math.floor(sampleRate * targetSeconds)
}
