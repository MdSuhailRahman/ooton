export const photoTypes = 'image/jpeg,image/png,image/webp'
const invalid = 'Choose a JPEG, PNG or WebP image.'
const tooLarge = 'Choose a photo up to 25 MB and 50 megapixels.'

const messages:Record<string,string> = {
  KEYCHAIN:'OOton couldn’t unlock photo storage. Unlock your login keychain and try again.',
  MISSING_KEY:'The key for these photos is missing from this Mac’s Keychain.',
  MODULE:'OOton’s photo component could not load. Reinstall the app from the disk image.',
  SPACE:'There’s too little disk space. Free some space and try again.',
  PERMISSION:'OOton can’t write to the profile folder. Check your account’s folder permissions.',
  DAMAGED:'This saved photo or collection could not be verified. The original files were kept.',
  MISSING:'A saved photo is missing. Try another image.',
  LIMIT:'You can keep up to 12 wallpapers. Remove a photo to make room.',
  IMAGE:'Choose a smaller JPEG, PNG or WebP photo.',
  NAME:'Enter a name of 1–40 characters.',
  STORE:'OOton couldn’t access the photo folder. Quit OOton and try again.'
}

export function photoError(reason:unknown,fallback:string) {
  const message=reason && typeof reason==='object' && 'message' in reason ? String(reason.message) : ''
  const code=message.match(/\bOOTON_PHOTO_([A-Z_]+)\b/)?.[1]
  if(code)return messages[code]||fallback
  return message&&!message.startsWith('Error invoking remote method') ? message : fallback
}

// Read dimensions before decoding the pixels. File names and MIME types alone
// aren't sufficient to distinguish photos from other files.
function photoHeader(data: DataView): [string, number, number] {
  const tag = (offset:number) => data.getUint32(offset)
  if (tag(0) === 0x89504e47 && tag(4) === 0x0d0a1a0a && tag(12) === 0x49484452) {
    return ['image/png', tag(16), tag(20)]
  }
  if (tag(0) === 0x52494646 && tag(8) === 0x57454250) {
    const chunk = tag(12)
    if (chunk === 0x56503858) {
      const size = (at:number) => 1 + data.getUint16(at,true) + 65536 * data.getUint8(at+2)
      return ['image/webp', size(24), size(27)]
    }
    if (chunk === 0x56503820) return ['image/webp',data.getUint16(26,true)&16383,data.getUint16(28,true)&16383]
    if (chunk === 0x5650384c && data.getUint8(20) === 0x2f) {
      const size = data.getUint32(21,true)
      return ['image/webp',1+(size&16383),1+((size>>>14)&16383)]
    }
  }
  if (data.getUint16(0) === 0xffd8) {
    let offset = 2
    while (offset + 9 < data.byteLength && data.getUint8(offset) === 0xff) {
      const marker = data.getUint8(offset+1)
      if (marker === 0xff) { offset++; continue }
      if (marker >= 0xc0 && marker <= 0xc3) return ['image/jpeg',data.getUint16(offset+7),data.getUint16(offset+5)]
      const length = data.getUint16(offset+2)
      if (length < 2 || marker === 0xda) break
      offset += length + 2
    }
  }
  throw Error(invalid)
}

function checkDimensions(width:number,height:number) {
  if (!width || !height) throw Error(invalid)
  if (width > 16384 || height > 16384 || width * height > 50_000_000) throw Error(tooLarge)
}

async function decode(file:File) {
  if (file.size > 25 * 1024 * 1024) throw Error(tooLarge)
  if (file.size < 30) throw Error(invalid)
  const [type,w,h] = photoHeader(new DataView(await file.slice(0, 1024 * 1024).arrayBuffer()))
  checkDimensions(w,h)
  try {
    return await createImageBitmap(file.slice(0,file.size,type), {imageOrientation:'from-image'})
  } catch { throw Error('This photo could not be opened. Try another image.') }
}

// Re-encode pixels only. GPS, original filenames and other source metadata
// never enter the profile store.
function renderPhoto(image:ImageBitmap, maxSize:number, square:boolean, quality:number) {
  const side = Math.min(image.width,image.height)
  const width = square ? side : image.width
  const height = square ? side : image.height
  const scale = Math.min(1,maxSize/Math.max(width,height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1,Math.round(width*scale))
  canvas.height = Math.max(1,Math.round(height*scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('Could not prepare this photo.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image,(image.width-width)/2,(image.height-height)/2,width,height,0,0,canvas.width,canvas.height)
  return new Promise<string>((resolve,reject) => {
    canvas.toBlob(blob => {
      canvas.width = canvas.height = 0
      if (!blob || !['image/webp','image/jpeg'].includes(blob.type)) return reject(Error('Could not prepare this photo.'))
      if (blob.size > 5 * 1024 * 1024) return reject(Error('Try a smaller photo.'))
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(Error('Could not read this photo.'))
      reader.readAsDataURL(blob)
    },typeof window!=='undefined' && !window.nativeBrowser && !document.createElement('canvas').toDataURL('image/webp',.01).startsWith('data:image/webp')?'image/jpeg':'image/webp',quality)
  })
}

export async function preparePortrait(file:File) {
  const image = await decode(file)
  try {
    checkDimensions(image.width,image.height)
    return await renderPhoto(image,320,true,.92)
  } finally { image.close() }
}

export async function prepareWallpaper(file:File) {
  const image = await decode(file)
  try {
    checkDimensions(image.width,image.height)
    const preview = await renderPhoto(image,240,false,.8)
    return {preview,image:await renderPhoto(image,3200,false,.91)}
  } finally { image.close() }
}
