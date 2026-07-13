const DB_NAME = "workflow_video_history"
const DB_VERSION = 1
const STORE_NAME = "source_video_handles"

export async function saveVideoHistoryHandle({ id, sourceFilename, sourceFolderName, directoryHandle }) {
  const db = await openDatabase()
  return requestToPromise(
    db
      .transaction(STORE_NAME, "readwrite")
      .objectStore(STORE_NAME)
      .put({
        id,
        sourceFilename,
        sourceFolderName,
        directoryHandle,
        savedAt: new Date().toISOString()
      })
  )
}

export async function getVideoHistoryHandle(id) {
  const db = await openDatabase()
  return requestToPromise(
    db
      .transaction(STORE_NAME, "readonly")
      .objectStore(STORE_NAME)
      .get(Number(id))
  )
}

export async function deleteVideoHistoryHandle(id) {
  const db = await openDatabase()
  return requestToPromise(
    db
      .transaction(STORE_NAME, "readwrite")
      .objectStore(STORE_NAME)
      .delete(Number(id))
  )
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
