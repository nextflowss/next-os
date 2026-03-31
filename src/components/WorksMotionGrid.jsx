import { useRef, useState, useEffect } from "react";
import { motion, useScroll, useTransform, AnimatePresence } from "framer-motion";
import WorkCard from "./WorkCard";
import WorkDetailExperience from "./WorkDetailExperience";

// Staggered vertical offsets for organic depth
const STAGGER_Y = [0, -44, 28, -18, 46, -8, 22, -36];

// Per-card animated wrapper — hooks outside loop
function AnimatedCard({ work, index, total, scrollYProgress, cardW, gap, startX, onSelect }) {
  const step = cardW + gap;
  const normalizedPos = total > 1 ? index / (total - 1) : 0.5;

  // Distance-based focus effect: card is "in focus" when scroll reaches its position
  const focusStart = Math.max(0, normalizedPos - 0.4);
  const focusEnd = Math.min(1, normalizedPos + 0.4);

  const scale = useTransform(
    scrollYProgress,
    [focusStart, normalizedPos, focusEnd],
    [0.82, 1.06, 0.82]
  );
  const opacity = useTransform(
    scrollYProgress,
    [Math.max(0, normalizedPos - 0.55), normalizedPos, Math.min(1, normalizedPos + 0.55)],
    [0.35, 1, 0.35]
  );
  const blur = useTransform(
    scrollYProgress,
    [focusStart, normalizedPos, focusEnd],
    [3, 0, 3]
  );
  const filterVal = useTransform(blur, v => `blur(${v}px) brightness(${v === 0 ? 1 : 0.7})`);
  const zIndex = useTransform(scale, s => Math.round(s * 10));

  const yOffset = STAGGER_Y[index % STAGGER_Y.length];

  return (
    <motion.div
      className="flex-shrink-0 cursor-pointer"
      style={{
        width: cardW,
        y: yOffset,
        scale,
        opacity,
        filter: filterVal,
        zIndex,
        willChange: "transform, opacity, filter",
      }}
      onClick={() => onSelect(work)}
    >
      <WorkCard work={work} cardH={Math.round(cardW * 1.32)} />
    </motion.div>
  );
}

// Desktop: scroll-driven horizontal pan
function DesktopGrid({ works, onSelect }) {
  const containerRef = useRef(null);
  const [vw, setVw] = useState(1280);

  useEffect(() => {
    const update = () => setVw(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start end", "end start"],
  });

  const cardW = 270;
  const gap = 22;
  const step = cardW + gap;
  const n = works.length;

  // Center first card at scroll=0, center last card at scroll=1
  const startX = vw / 2 - cardW / 2;
  const endX = startX - (n - 1) * step;

  const trackX = useTransform(scrollYProgress, [0, 1], [startX, endX]);
  const scrollZoneH = Math.max(1800, n * 320);

  return (
    <div ref={containerRef} className="relative hidden md:block" style={{ height: scrollZoneH }}>
      <div className="sticky top-0 h-screen overflow-hidden flex items-center">
        {/* Edge fades */}
        <div className="absolute left-0 top-0 bottom-0 w-32 bg-gradient-to-r from-black to-transparent z-30 pointer-events-none" />
        <div className="absolute right-0 top-0 bottom-0 w-32 bg-gradient-to-l from-black to-transparent z-30 pointer-events-none" />

        {/* Scroll hint */}
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 text-white/15 z-30 pointer-events-none">
          <div className="w-px h-8 bg-gradient-to-b from-transparent to-white/20" />
          <span className="text-[9px] tracking-[0.25em] uppercase">role</span>
        </div>

        {/* Moving track */}
        <motion.div
          className="flex items-start"
          style={{ x: trackX, gap, paddingLeft: 0, willChange: "transform" }}
        >
          {works.map((work, i) => (
            <AnimatedCard
              key={work.id ?? i}
              work={work}
              index={i}
              total={n}
              scrollYProgress={scrollYProgress}
              cardW={cardW}
              gap={gap}
              startX={startX}
              onSelect={onSelect}
            />
          ))}
        </motion.div>
      </div>
    </div>
  );
}

// Mobile: CSS snap scroll — zero JS, smooth, premium feel
function MobileGrid({ works, onSelect }) {
  return (
    <div className="block md:hidden py-4">
      <div
        className="flex gap-4 overflow-x-auto px-6 pb-4"
        style={{
          scrollSnapType: "x mandatory",
          WebkitOverflowScrolling: "touch",
          scrollbarWidth: "none",
          msOverflowStyle: "none",
        }}
      >
        {works.map((work, i) => (
          <div
            key={work.id ?? i}
            className="flex-shrink-0 cursor-pointer"
            style={{ width: "78vw", maxWidth: 320, scrollSnapAlign: "center" }}
            onClick={() => onSelect(work)}
          >
            <WorkCard work={work} cardH={420} mobile />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function WorksMotionGrid({ works }) {
  const [selected, setSelected] = useState(null);

  return (
    <>
      <AnimatePresence>
        {selected && (
          <WorkDetailExperience work={selected} onClose={() => setSelected(null)} />
        )}
      </AnimatePresence>
      <DesktopGrid works={works} onSelect={setSelected} />
      <MobileGrid works={works} onSelect={setSelected} />
    </>
  );
}