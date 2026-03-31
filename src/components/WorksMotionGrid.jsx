import { useRef, useState } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import WorkCard from "./WorkCard";
import WorkDetailExperience from "./WorkDetailExperience";

const COL_OFFSETS = [0, 60, 20, 80, 10, 50];

function AnimatedCard({ work, normalizedPos, scrollYProgress, size, yOffset, onSelect }) {
  const scale = useTransform(
    scrollYProgress,
    [Math.max(0, normalizedPos - 0.45), normalizedPos, Math.min(1, normalizedPos + 0.45)],
    [0.85, 1.08, 0.85]
  );
  const opacity = useTransform(
    scrollYProgress,
    [Math.max(0, normalizedPos - 0.55), normalizedPos, Math.min(1, normalizedPos + 0.55)],
    [0.4, 1, 0.4]
  );
  const brightness = useTransform(
    scrollYProgress,
    [Math.max(0, normalizedPos - 0.45), normalizedPos, Math.min(1, normalizedPos + 0.45)],
    [0.6, 1, 0.6]
  );
  const filterVal = useTransform(brightness, v => `brightness(${v})`);

  return (
    <motion.div
      style={{ y: yOffset, scale, opacity, filter: filterVal, flexShrink: 0 }}
    >
      <WorkCard
        work={work}
        onClick={() => onSelect(work)}
        style={{ width: size.w, height: size.h }}
      />
    </motion.div>
  );
}

export default function WorksMotionGrid({ works, compact = false }) {
  const [selected, setSelected] = useState(null);
  const containerRef = useRef(null);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start end", "end start"],
  });

  const trackX = useTransform(
    scrollYProgress,
    [0, 1],
    compact ? ["6%", "-28%"] : ["4%", "-46%"]
  );
  const trackY = useTransform(scrollYProgress, [0, 1], ["0px", "-18px"]);

  const cardCount = works.length || 1;
  const size = compact ? { w: 210, h: 280 } : { w: 265, h: 350 };

  // Max height to cap the scroll zone
  const maxH = compact ? 900 : 1200;

  return (
    <>
      <WorkDetailExperience work={selected} onClose={() => setSelected(null)} />

      <div
        ref={containerRef}
        className="relative"
        style={{ height: maxH }}
      >
        {/* Sticky viewport */}
        <div className="sticky top-0 h-screen overflow-hidden flex items-center">
          {/* Edge fade */}
          <div className="absolute left-0 top-0 bottom-0 w-20 bg-gradient-to-r from-black to-transparent z-20 pointer-events-none" />
          <div className="absolute right-0 top-0 bottom-0 w-28 bg-gradient-to-l from-black to-transparent z-20 pointer-events-none" />

          {/* Moving track */}
          <motion.div
            style={{ x: trackX, y: trackY }}
            className="flex gap-5 items-start pl-8 will-change-transform"
          >
            {works.map((work, i) => (
              <AnimatedCard
                key={work.id || i}
                work={work}
                normalizedPos={i / (cardCount - 1)}
                scrollYProgress={scrollYProgress}
                size={size}
                yOffset={COL_OFFSETS[i % COL_OFFSETS.length]}
                onSelect={setSelected}
              />
            ))}
          </motion.div>
        </div>
      </div>
    </>
  );
}