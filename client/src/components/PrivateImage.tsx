/** A receipt photo that starts blurred, so card numbers, addresses and names aren't on screen
 * until you ask. Click to show it; once shown, clicking opens the full-size photo. */
import { IconEye, IconEyeOff } from "@tabler/icons-react";
import { useState } from "react";

export function PrivateImage({ src, alt, compact = false, className = "" }: {
  src: string;
  alt: string;
  /** Small thumbnail: icon only, no label. */
  compact?: boolean;
  className?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className={`private-image${shown ? " shown" : ""}${compact ? " compact" : ""} ${className}`}>
      {shown ? (
        <>
          <a href={src} target="_blank" rel="noreferrer" title="Open Full Size"><img src={src} alt={alt} /></a>
          {!compact && (
            <button type="button" className="private-image-hide" onClick={() => setShown(false)}
              aria-label="Hide Receipt Photo" title="Hide Photo">
              <IconEyeOff size={16} aria-hidden="true" />
            </button>
          )}
        </>
      ) : (
        <>
          <img src={src} alt="" aria-hidden="true" draggable={false} />
          <button type="button" className="private-image-show" onClick={() => setShown(true)}
            aria-label="Show Receipt Photo" title="Show Photo">
            <span className="private-image-pill">
              <IconEye size={compact ? 18 : 16} aria-hidden="true" />
              {!compact && "Show receipt"}
            </span>
          </button>
        </>
      )}
    </div>
  );
}
