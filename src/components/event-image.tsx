import { useEffect, useRef, useState, type ReactNode } from "react";
import { resolveEventImage } from "@/lib/event-image";

/** An event photo that never shows a broken-image icon: when there is no
 *  usable address, or the image fails to load, `fallback` renders instead.
 *  The caller's box reserves the space (aspect ratio or fixed height). */
export function EventImage({
  src,
  alt,
  className,
  fallback = null,
  priority = false,
  signed = false,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fallback?: ReactNode;
  /** True only for the one image a visitor sees first on the page. */
  priority?: boolean;
  /** `src` is already a short-lived signed address (staff previews): use it as is. */
  signed?: boolean;
}) {
  const resolved = signed ? (src ?? null) : resolveEventImage(src);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);

  useEffect(() => {
    // An image that failed before the page became interactive fires no error event.
    const el = ref.current;
    setFailed(!!el && el.complete && el.naturalWidth === 0);
  }, [resolved]);

  if (!resolved || failed) return <>{fallback}</>;
  return (
    <img
      ref={ref}
      src={resolved}
      alt={alt}
      data-event-image=""
      decoding="async"
      {...(priority ? { fetchPriority: "high" as const } : { loading: "lazy" as const })}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
