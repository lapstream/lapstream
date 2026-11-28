import { useEffect, useMemo, useState } from "react";
import ReactDOM from "react-dom";
import Cropper from "react-easy-crop";
import { Check, X } from "lucide-react";
import { Button } from "./ui/button";

const createImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load image"));
    img.src = src;
  });

const getCroppedImage = async (imageSrc, cropArea) => {
  const img = await createImage(imageSrc);
  const canvas = document.createElement("canvas");
  canvas.width = cropArea.width;
  canvas.height = cropArea.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  ctx.drawImage(
    img,
    cropArea.x,
    cropArea.y,
    cropArea.width,
    cropArea.height,
    0,
    0,
    cropArea.width,
    cropArea.height
  );
  return canvas.toDataURL("image/png");
};

export default function ImageCropperModal({
  file,
  isOpen,
  onCancel,
  onComplete,
  title = "Crop image",
  aspect = 1,
}) {
  const [imageSrc, setImageSrc] = useState(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
  const hasDocument = useMemo(() => typeof document !== "undefined", []);

  useEffect(() => {
    if (!file || !isOpen) {
      setImageSrc(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const src = e?.target?.result;
      setImageSrc(src || null);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
    };
    reader.readAsDataURL(file);
  }, [file, isOpen]);

  const handleComplete = async () => {
    if (!imageSrc || !croppedAreaPixels) return;
    try {
      const dataUrl = await getCroppedImage(imageSrc, croppedAreaPixels);
      onComplete?.(dataUrl);
    } catch (err) {
      console.error("Crop failed", err);
      onCancel?.();
    }
  };

  if (!hasDocument || !isOpen) return null;

  return ReactDOM.createPortal(
    // Portalled to the body, outside the admin frame, so it sets the dark scheme itself.
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 px-4 [color-scheme:dark]">
      <div className="w-full max-w-3xl overflow-hidden rounded-lg bg-card text-card-foreground shadow-[0_10px_30px_rgba(0,0,0,0.55)]">
        <div className="flex items-center justify-between px-4 py-3">
          <h2 className="font-cond text-xl font-semibold">{title}</h2>
          <Button tone="quiet" onClick={onCancel}>
            <X size={16} aria-hidden="true" />
            Cancel
          </Button>
        </div>

        <div className="relative h-[60vh] w-full bg-black">
          {imageSrc && (
            <Cropper
              image={imageSrc}
              crop={crop}
              zoom={zoom}
              aspect={aspect}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={(_, croppedPixels) => setCroppedAreaPixels(croppedPixels)}
              cropShape="round"
              showGrid={false}
            />
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground">Zoom</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-40 accent-primary"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={onCancel}>Cancel</Button>
            <Button tone="primary" onClick={handleComplete}>
              <Check size={16} aria-hidden="true" />
              Use Image
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
