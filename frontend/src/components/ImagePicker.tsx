import React, { useRef } from 'react';
import { ImagePlus } from 'lucide-react';

interface ImagePickerProps {
  /** Current image (URL or data URL); null shows the placeholder */
  src: string | null;
  onPick: (file: File) => void;
  onRemove?: () => void;
  shape: 'logo' | 'banner';
  disabled?: boolean;
  label?: string;
}

/** Thumbnail with Upload / Change / Remove controls, used for partner logos and event banners. */
export const ImagePicker: React.FC<ImagePickerProps> = ({ src, onPick, onRemove, shape, disabled, label }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const box = shape === 'logo' ? 'w-12 h-12' : 'w-24 h-12';

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled}
        className={`${box} flex-shrink-0 flex items-center justify-center overflow-hidden disabled:opacity-50`}
        style={{ background: 'var(--gray-100)', border: '1px solid var(--gray-300)', borderRadius: '10px' }}
        title={src ? 'Change image' : 'Upload image'}
      >
        {src ? (
          <img src={src} alt="" className="w-full h-full object-cover" />
        ) : (
          <ImagePlus className="w-5 h-5" style={{ color: 'var(--gray-500)' }} />
        )}
      </button>
      <div className="flex flex-col items-start text-xs">
        {label && <span style={{ color: 'var(--gray-500)' }}>{label}</span>}
        <button type="button" onClick={() => inputRef.current?.click()} disabled={disabled}
          className="font-semibold hover:underline disabled:opacity-50" style={{ color: 'var(--green-800)' }}>
          {src ? 'Change' : 'Upload'}
        </button>
        {src && onRemove && (
          <button type="button" onClick={onRemove} disabled={disabled}
            className="font-semibold hover:underline disabled:opacity-50" style={{ color: 'var(--red)' }}>
            Remove
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onPick(file);
        }}
      />
    </div>
  );
};

export default ImagePicker;
