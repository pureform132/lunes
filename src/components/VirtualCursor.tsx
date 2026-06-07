import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { MousePointer2 } from 'lucide-react';

interface Props {
  targetX: number;
  targetY: number;
  isActive: boolean;
  themeColor: string;
}

export const VirtualCursor: React.FC<Props> = ({ targetX, targetY, isActive, themeColor }) => {
  const [position, setPosition] = useState({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

  useEffect(() => {
    if (isActive) {
      setPosition({ x: targetX, y: targetY });
    }
  }, [targetX, targetY, isActive]);

  if (!isActive) return null;

  return (
    <motion.div
      animate={{ x: position.x, y: position.y }}
      transition={{ type: 'spring', stiffness: 100, damping: 20 }}
      className="fixed top-0 left-0 z-[9999] pointer-events-none flex flex-col items-center"
      style={{ filter: `drop-shadow(0 0 10px ${themeColor})` }}
    >
      <MousePointer2 
        size={32} 
        fill={themeColor} 
        color="white" 
        strokeWidth={1.5}
        className="transform -rotate-12"
      />
      <div className="mt-2 px-3 py-1 rounded-full bg-black/80 backdrop-blur-md border border-white/20 text-white text-xs font-medium shadow-xl">
        L.U.N.E.S. Control
      </div>
    </motion.div>
  );
};
