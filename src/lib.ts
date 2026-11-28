import { useCallback, useEffect, useState } from "react";

export function useHashRoute() {
  const [route, setRoute] = useState(
    () => window.location.hash.slice(1) || "/",
  );
  useEffect(() => {
    const update = () => {
      setRoute(window.location.hash.slice(1) || "/");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const navigate = useCallback((path: string) => {
    if ((window.location.hash.slice(1) || "/") === path)
      window.scrollTo({ top: 0, behavior: "smooth" });
    else window.location.hash = path;
  }, []);
  return { route, navigate };
}
