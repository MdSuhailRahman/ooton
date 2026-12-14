import { useEffect, useState } from 'react'

export const wallpaperThemes = ['Curated', 'Nature', 'Architecture', 'Atmosphere'] as const
export type WallpaperTheme = typeof wallpaperThemes[number]

type PhotoCredit = { title: string; author: string; source: string }
type Wallpaper = {
  id: string
  theme: Exclude<WallpaperTheme, 'Curated'>
  online: PhotoCredit & { imageId: string }
  offline: PhotoCredit & { file: string }
}

function bundled(file: string, title: string, original: string) {
  return { file, title, author: 'Greg Zaal', source: 'https://polyhaven.com/a/' + original }
}

export const wallpapers: readonly Wallpaper[] = [
  {
    id: 'braies', theme: 'Nature',
    online: { title: 'Lago di Braies, Italy', author: 'Luca Bravo', source: 'https://unsplash.com/photos/zAjdgNXsMeg', imageId: '1470770841072-f978cf4d019e' },
    offline: bundled('./wallpapers/meadow.jpg', 'Spruit at sunrise', 'spruit_sunrise'),
  },
  {
    id: 'arcades', theme: 'Architecture',
    online: { title: 'Pink arcades', author: 'Elina Ayupova', source: 'https://unsplash.com/photos/UialEeiSHsM', imageId: '1764157631823-9a4ebfa4ebe0' },
    offline: bundled('./wallpapers/waterfront.jpg', 'Venetian waterfront', 'venice_sunset'),
  },
  {
    id: 'lulea', theme: 'Atmosphere',
    online: { title: 'Luleå in the mist, Sweden', author: 'Alex Kulikov', source: 'https://unsplash.com/photos/GvvhfzaiEHg', imageId: '1790000922028-006b5711c9a5' },
    offline: bundled('./wallpapers/lagoon.jpg', 'Venice lagoon at dusk', 'venice_sunset'),
  },
  {
    id: 'sahara', theme: 'Nature',
    online: { title: 'Sahara dunes', author: 'Zouhair Majzoub', source: 'https://unsplash.com/photos/KaPKVIAEC1k', imageId: '1743842529923-70a6f93ff8ff' },
    offline: bundled('./wallpapers/garden.jpg', 'Ninomaru garden, Kyoto', 'ninomaru_teien'),
  },
  {
    id: 'victoria', theme: 'Architecture',
    online: { title: 'Victoria Harbour, Hong Kong', author: 'Shen Wenjie', source: 'https://unsplash.com/photos/YwXTcUrMmfY', imageId: '1790146200628-58ff3b65c9d7' },
    offline: bundled('./wallpapers/skyline.jpg', 'Portland skyline', 'portland_landing_pad'),
  },
  {
    id: 'woodland', theme: 'Atmosphere',
    online: { title: 'Bad Pyrmont, Germany', author: 'Sebastian Unrau', source: 'https://unsplash.com/photos/dJVU4jXV1Q8', imageId: '1440847899694-90043f91c7f9' },
    offline: bundled('./wallpapers/night-sky.jpg', 'Moonless sky', 'moonless_golf'),
  },
]

export function selectWallpaper(theme: WallpaperTheme, id?: string, next = false) {
  const pool = theme === 'Curated' ? wallpapers : wallpapers.filter(w => w.theme === theme)
  const index = Math.max(0, pool.findIndex(w => w.id === id))
  return pool[(index + Number(next)) % pool.length]
}

// The file-based Electron shell supports IndexedDB. Keep only one fixed-size image per catalog entry.
let database: Promise<IDBDatabase> | undefined
function openDatabase() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('untitled.wallpapers', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('photos')
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); database = undefined }
        resolve(db)
      }
      request.onerror = () => reject(request.error)
    }).catch(error => { database = undefined; throw error })
  }
  return database
}

async function readPhoto(key: string) {
  const db = await openDatabase()
  return new Promise<Blob | undefined>((resolve, reject) => {
    const req = db.transaction('photos').objectStore('photos').get(key)
    req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : undefined)
    req.onerror = () => reject(req.error)
  })
}

async function storePhoto(key: string, photo: Blob) {
  const db = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('photos', 'readwrite')
    tx.objectStore('photos').put(photo, key)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}

async function downloadPhoto(wallpaper: Wallpaper) {
  const id = wallpaper.online.imageId
  const cached = await readPhoto(id).catch(() => undefined)
  if (cached) return cached
  const url = 'https://images.unsplash.com/photo-' + id + '?fit=crop&w=2880&h=1800&q=85&fm=jpg'
  const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) })
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error('Wallpaper unavailable')
  const blob = await response.blob()
  if (!blob.size || blob.size > 8 * 1024 * 1024) throw new Error('Invalid wallpaper size')
  const bitmap = await createImageBitmap(blob)
  bitmap.close()
  await storePhoto(id, blob).catch(() => {}) // A full disk should still allow online viewing.
  return blob
}

// Reopening New Tab can reuse the last photo without reading its bytes from disk.
let recentPhoto: {id:string; blob:Blob} | undefined
const pending = new Map<string, Promise<Blob>>()
function getPhoto(wallpaper: Wallpaper) {
  if (recentPhoto?.id === wallpaper.id) return Promise.resolve(recentPhoto.blob)
  const existing = pending.get(wallpaper.id)
  if (existing) return existing
  const request = downloadPhoto(wallpaper).then(blob => {
    recentPhoto = {id:wallpaper.id, blob}
    return blob
  }).finally(() => pending.delete(wallpaper.id))
  pending.set(wallpaper.id, request)
  return request
}

export function useWallpaper(wallpaper: Wallpaper, enabled = true) {
  const [loaded, setLoaded] = useState<{ id: string; src: string }>()
  useEffect(() => {
    if (!enabled) {setLoaded(undefined);return}
    let mounted = true
    let objectURL: string | undefined
    const load = async () => {
      if (objectURL) return
      try {
        const blob = await getPhoto(wallpaper)
        if (!mounted || objectURL) return
        objectURL = URL.createObjectURL(blob)
        setLoaded({ id: wallpaper.id, src: objectURL })
      } catch { /* The bundled photograph is already visible. Retry when connectivity returns. */ }
    }
    void load()
    window.addEventListener('online', load)
    return () => {
      mounted = false
      window.removeEventListener('online', load)
      if (objectURL) URL.revokeObjectURL(objectURL)
    }
  }, [wallpaper,enabled])
  return enabled && loaded?.id === wallpaper.id ? loaded.src : undefined
}
