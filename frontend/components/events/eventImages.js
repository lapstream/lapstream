// Preparing an event's images for upload, in the browser.

// The longest side a logo is kept at. The largest an overlay draws one is the event logo in a
// pilot grid's empty cell, about 300px on the 1920x1080 canvas, so this leaves room to spare.
const MAX_SIDE = 800;

// A chosen image file (PNG, JPEG, WebP or SVG) as a PNG data URL for a logo upload: scaled down
// to fit MAX_SIDE, never up, with its transparency kept. The server stores only PNGs, and reads a
// logo's size from the file (routes/branding.js). An SVG with no size of its own comes out at the
// browser's default, 300x150.
export async function logoToPng(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`${file.name} isn't an image this browser can read`));
      img.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// A sponsor's name from its logo's file name, for the name box to start from:
// "northwind-props_v2.png" gives "northwind props v2".
export const nameFromFile = (file) => file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
