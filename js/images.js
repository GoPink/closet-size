export async function resizeToJpeg(file, maxEdge, quality) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL('image/jpeg', quality);
    if (!jpeg.startsWith('data:image/jpeg;base64,')) throw new Error('JPEG encoding failed');
    return jpeg;
  } catch {
    throw new Error('이미지를 열거나 변환하지 못했어요.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
