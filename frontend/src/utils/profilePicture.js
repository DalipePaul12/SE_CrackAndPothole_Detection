export async function prepareProfilePicture(file) {
  if (!["image/jpeg", "image/png"].includes(file.type)) {
    throw new Error("Choose a JPEG or PNG image.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Choose an image of 5 MB or less.");
  }
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(1, 256 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } catch {
    throw new Error("Could not read this image. Try another picture.");
  } finally {
    URL.revokeObjectURL(source);
  }
}
