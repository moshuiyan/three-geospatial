function download(url, name) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
}

/**
 * @param {OffscreenCanvas | HTMLCanvasElement} canvas
 * @param {string} name
 */
export function saveCanvasAsImg(canvas, name = 'canvas') {
  return new Promise((resolve, reject) => {
    if (canvas.toDataURL) {
      const url = canvas.toDataURL('image/png', 1.0)
      download(url, name)
      resolve(url)
      URL.revokeObjectURL(url)
    } else {
      canvas.convertToBlob().then((blob: Blob) => {
        const url = URL.createObjectURL(blob)
        download(url, name)
        resolve(url)
        URL.revokeObjectURL(url)
      })
    }
  })
}
