const STOP_WORDS = new Set([
  "a", "an", "the", "in", "on", "at", "of", "with", "and", "to", "for", "from"
])

const SYNONYMS = {
  cat: ["kitten", "kitty", "feline"],
  dog: ["puppy", "canine"],
  walking: ["walk", "walks", "strolling"],
  sleeping: ["sleep", "sleeps", "resting", "nap", "napping"],
  looking: ["look", "looks", "staring", "watching"],
  camera: ["lens", "viewer"],
  garden: ["yard", "backyard", "flower garden"],
  closeup: ["close up", "close-up", "macro"]
}

export function parseKeywords(text) {
  return text.split("\n").map(line => line.trim()).filter(Boolean)
}

export function normalizeText(value, { stripExtension = false } = {}) {
  let normalized = value.toLowerCase()
  if (stripExtension) normalized = normalized.replace(/\.(mp4|mov)$/i, "")

  return normalized
    .replace(/[_\-.]+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function keywordTokens(keyword) {
  return normalizeText(keyword)
    .split(" ")
    .filter(token => token && !STOP_WORDS.has(token))
}

export function matchVideos(keywords, sourceVideos, { allowDuplicate = false, historyFilenames = [], maxHistoryRatio = 1 } = {}) {
  const sortedVideos = [...sourceVideos].sort((a, b) => a.name.localeCompare(b.name))
  const usedIndexes = new Set()
  const historyNames = new Set(historyFilenames.map(name => name.toLowerCase()))
  const maxHistoryMatches = Math.ceil(keywords.length * maxHistoryRatio)
  let historyMatches = 0

  return keywords.map((keyword, index) => {
    const candidates = sortedVideos
      .map((video, videoIndex) => ({
        video,
        videoIndex,
        ...scoreVideo(keyword, video.name)
      }))
      .filter(candidate => allowDuplicate || !usedIndexes.has(candidate.videoIndex))
      .sort((a, b) => b.score - a.score || a.video.name.localeCompare(b.video.name))

    if (candidates.length === 0) {
      throw new Error("Not enough videos. Enable duplicate videos or add more source videos.")
    }

    const freshCandidates = candidates.filter(candidate => !historyNames.has(candidate.video.name.toLowerCase()))
    const historyCandidates = candidates.filter(candidate => historyNames.has(candidate.video.name.toLowerCase()))
    const candidatePool = freshCandidates.length > 0 ? freshCandidates : historyCandidates

    if (freshCandidates.length === 0 && historyCandidates.length > 0 && historyMatches >= maxHistoryMatches) {
      throw new Error(`Not enough unused videos. History reuse is limited to about ${Math.round(maxHistoryRatio * 100)}%.`)
    }

    const bestScore = candidatePool[0].score
    const bestCandidates = candidatePool.filter(candidate => candidate.score === bestScore)
    const selected = bestCandidates[Math.floor(Math.random() * bestCandidates.length)]
    if (historyNames.has(selected.video.name.toLowerCase())) historyMatches += 1
    if (!allowDuplicate) usedIndexes.add(selected.videoIndex)

    return {
      index: index + 1,
      keyword,
      source_filename: selected.video.name,
      output_filename: `${index + 1}.mp4`,
      score: selected.score,
      match_type: selected.match_type,
      sourceFileHandle: selected.video.handle
    }
  })
}

export function scoreVideo(keyword, filename) {
  const normalizedKeyword = normalizeText(keyword)
  const normalizedFilename = normalizeText(filename, { stripExtension: true })

  if (normalizedFilename === normalizedKeyword) {
    return { score: 100, match_type: "exact" }
  }

  if (normalizedFilename.includes(normalizedKeyword)) {
    return { score: 90, match_type: "contains" }
  }

  const tokens = keywordTokens(keyword)
  if (tokens.length === 0) return { score: 0, match_type: "fallback" }

  const filenameTokens = new Set(normalizedFilename.split(" ").filter(Boolean))
  let tokenMatches = 0
  let synonymMatches = 0
  let fuzzyMatches = 0

  for (const token of tokens) {
    if (filenameTokens.has(token) || filenameTokens.has(singularize(token))) {
      tokenMatches += 1
    } else if (hasSynonymMatch(token, normalizedFilename, filenameTokens)) {
      synonymMatches += 1
    } else if ([...filenameTokens].some(filenameToken => similar(token, filenameToken))) {
      fuzzyMatches += 1
    }
  }

  const weightedMatches = tokenMatches + synonymMatches * 0.85 + fuzzyMatches * 0.55
  const ratio = weightedMatches / tokens.length

  if (ratio >= 1) return { score: 88, match_type: "token_match" }
  if (ratio >= 0.75) return { score: Math.round(72 + ratio * 16), match_type: "token_match" }
  if (ratio > 0) return { score: Math.round(40 + ratio * 29), match_type: "partial_match" }

  return { score: 0, match_type: "fallback" }
}

function hasSynonymMatch(token, normalizedFilename, filenameTokens) {
  const synonyms = SYNONYMS[token] || []
  return synonyms.some(synonym => {
    const normalizedSynonym = normalizeText(synonym)
    return normalizedSynonym.includes(" ")
      ? normalizedFilename.includes(normalizedSynonym)
      : filenameTokens.has(normalizedSynonym)
  })
}

function singularize(token) {
  if (token.endsWith("ies")) return `${token.slice(0, -3)}y`
  if (token.endsWith("s") && token.length > 3) return token.slice(0, -1)
  return token
}

function similar(a, b) {
  if (Math.abs(a.length - b.length) > 2) return false
  return levenshtein(a, b) <= 1
}

function levenshtein(a, b) {
  const matrix = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0))
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      )
    }
  }

  return matrix[a.length][b.length]
}
