import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useNavigation } from "react-router";

/** A thin bar along the top while the next page's code is loading. Waits 120 ms so instant loads show nothing. */
export function RouteProgress() {
  const navigation = useNavigation();
  const loading = navigation.state !== "idle";
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!loading) {
      const t = setTimeout(() => setVisible(false), 0);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setVisible(true), 120);
    return () => clearTimeout(t);
  }, [loading]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="pointer-events-none fixed inset-x-0 top-0 z-[90] h-[3px] origin-left bg-accent"
          initial={{ scaleX: 0.08 }}
          animate={{ scaleX: loading ? 0.85 : 1 }}
          exit={{ opacity: 0, transition: { duration: 0.25, delay: 0.1 } }}
          transition={{ duration: loading ? 2.4 : 0.2, ease: [0.1, 0.7, 0.2, 1] }}
          role="progressbar"
          aria-label="Loading page"
        />
      )}
    </AnimatePresence>
  );
}
