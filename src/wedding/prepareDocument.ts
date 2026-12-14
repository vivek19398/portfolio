const MiB = 1024 * 1024
const maxUpload = 1_000_000

async function preparePhoto(file: File): Promise<File> {
  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    // The browser applies the photo's orientation before we draw it.
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('This photo couldn’t be opened. Try a JPEG or PNG.'))
      image.src = url
    })
    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height || width * height > 50_000_000) {
      throw new Error('Try a smaller photo of up to 50 megapixels.')
    }

    // Flatten transparency onto white and leave camera metadata behind.
    const scale = Math.min(1, 2000 / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Couldn’t prepare this photo. Try a PDF instead.')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)

    for (const quality of [0.9, 0.75, 0.6, 0.45]) {
      const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (jpeg?.type === 'image/jpeg' && jpeg.size && jpeg.size <= maxUpload) {
        return new File([jpeg], 'document.jpg', { type: jpeg.type })
      }
    }
    throw new Error('Couldn’t prepare this photo. Try a smaller image.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function readBytes(part: Blob): Promise<string> {
  try {
    return String.fromCharCode(...new Uint8Array(await part.arrayBuffer()))
  } catch {
    throw new Error('Couldn’t read this file. Please select it again.')
  }
}

export async function prepareDocument(file: File): Promise<File> {
  if (!file.size) throw new Error('This file is empty. Choose another file.')
  const signature = await readBytes(file.slice(0, 12))
  if (signature.startsWith('%PDF-')) {
    if (file.size > maxUpload) throw new Error('Choose a PDF of 1 MB or less.')
    const tail = await readBytes(file.slice(-1024))
    if (!tail.includes('%%EOF')) throw new Error('This PDF looks incomplete. Choose another copy.')
    return file.type ? file : new File([file], file.name, { type: 'application/pdf' })
  }
  const photo = signature.startsWith('\xff\xd8\xff') || signature.startsWith('\x89PNG\r\n\x1a\n') ||
    (signature.startsWith('RIFF') && signature.endsWith('WEBP')) ||
    /^ftyp(heic|heix|hevc|hevx|heis|hevs|hevm|mif1|msf1)$/.test(signature.slice(4))
  if (!photo) throw new Error('Choose a JPEG, PNG, WebP, HEIC, HEIF or PDF file.')
  if (file.size > 12 * MiB) throw new Error('Choose a photo of 12 MB or less.')
  return preparePhoto(file)
}
