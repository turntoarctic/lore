/** Single breakpoint, matched to AppShell's CSS: <768px is the mobile layout.
 *  The split is expressed in CSS (max-md:/md:) so first paint is correct;
 *  JS only owns what is stateful anyway (drawer open, inert rail). */
import { useEffect, useState } from "react";

const QUERY = "(max-width: 767px)";

export function useDevice(): { isMobile: boolean } {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia(QUERY).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    media.addEventListener("change", onChange);
    setIsMobile(media.matches);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return { isMobile };
}