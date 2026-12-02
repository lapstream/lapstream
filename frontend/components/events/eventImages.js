// Preparing an event's images for upload, in the browser.

// The longest side a logo is kept at. The largest an overlay draws one is the event logo in a
// pilot grid's empty cell, about 300px on the 1920x1080 canvas, so this leaves room to spare.
const MAX_SIDE = 800;
// The canvas a scene picture covers, and how hard it is compressed: a photo, so JPEG.
const SCENE = { width: 1920, height: 1080, quality: 0.85 };

// A chosen image file drawn onto a canvas, at the scale `scaleFor(width, height)` gives for its
// natural size, never above 1.
async function drawScaled(file, scaleFor) {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`${file.name} isn't an image this browser can read`));
      img.src = url;
    });
    const scale = Math.min(1, scaleFor(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// A chosen image file (PNG, JPEG, WebP or SVG) as a PNG data URL for a logo upload: scaled down
// to fit MAX_SIDE, never up, with its transparency kept. The server stores only PNGs, and reads a
// logo's size from the file (routes/branding.js). An SVG with no size of its own comes out at the
// browser's default, 300x150.
export async function logoToPng(file) {
  const canvas = await drawScaled(file, (width, height) => MAX_SIDE / Math.max(width, height));
  return canvas.toDataURL("image/png");
}

// A chosen image file as a JPEG data URL for a scene picture upload: scaled down until it just
// covers the 1920x1080 canvas, never up, keeping its shape. The overlays draw it to cover, so
// anything bigger is never seen, and a phone's photo can be ten times the size.
export async function sceneToJpeg(file) {
  const canvas = await drawScaled(file, (width, height) => Math.max(SCENE.width / width, SCENE.height / height));
  return canvas.toDataURL("image/jpeg", SCENE.quality);
}

// A sponsor's name from its logo's file name, for the name box to start from:
// "northwind-props_v2.png" gives "northwind props v2".
export const nameFromFile = (file) => file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
