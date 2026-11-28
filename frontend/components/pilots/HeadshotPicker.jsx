import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import ImageCropperModal from "../ImageCropperModal";
import { api } from "@/lib/api";

// A saved pilot's headshot in their dialog: click the avatar, crop the chosen image square,
// and it uploads straight away. Calls `onUploaded` after, so the page shows the new image.
export default function HeadshotPicker({ pilot, headshotUrl, disabled, onUploaded, toast }) {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);

  // Drops the chosen file, so the same one can be chosen again.
  const reset = () => {
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const upload = async (imageData) => {
    if (!imageData) return;
    setUploading(true);
    try {
      await api.post(`/api/pilots/${pilot.id}/headshot`, { imageData });
      toast("Uploaded headshot", "success");
      await onUploaded();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setUploading(false);
      reset();
    }
  };

  return (
    <div className="flex items-center gap-4">
      <div
        className="group relative aspect-square h-20 w-20 flex-shrink-0 cursor-pointer overflow-hidden rounded-full bg-muted"
        onClick={() => {
          if (uploading || disabled) return;
          fileInputRef.current?.click();
        }}
      >
        <img
          src={headshotUrl || "/assets/user-placeholder.svg"}
          alt={pilot.name}
          className="w-full h-full object-cover"
          onError={(e) => {
            e.target.onerror = null;
            e.target.src = "/assets/user-placeholder.svg";
          }}
        />
        <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
          <Pencil size={18} className="text-foreground" />
        </div>
      </div>
      <div className="text-sm">
        <div className="font-semibold">Upload headshot</div>
        <div className="text-muted-foreground">Click the avatar to choose an image.</div>
        {uploading && <div className="text-xs text-faint-foreground">Uploading...</div>}
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && setFile(e.target.files[0])}
        disabled={uploading || disabled}
      />
      <ImageCropperModal file={file} isOpen={!!file} onCancel={reset} onComplete={upload} title="Crop headshot" aspect={1} />
    </div>
  );
}
