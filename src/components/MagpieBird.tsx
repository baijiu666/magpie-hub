import { useEffect, useRef } from "react";
import { initMagpieBird } from "@/lib/bird";

export function MagpieBird() {
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (ref.current) initMagpieBird(ref.current);
  }, []);

  return (
    <span ref={ref} className="mx-auto inline-flex size-[72px]">
      <img
        src={new URL("img/magpie.svg", document.baseURI).href}
        alt=""
        width={72}
        height={72}
        className="size-[72px] dark:invert"
      />
    </span>
  );
}
