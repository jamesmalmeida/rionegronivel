'use client';

import React from 'react';

export default function AnimatedLogo({ 
  className = "", 
  isAnimating = false 
}: { 
  className?: string;
  isAnimating?: boolean;
}) {
  return (
    <div className={`relative overflow-hidden rounded-xl bg-sky-100 ${className}`}>
      {/* Background/Sky */}
      <div className="absolute inset-0 bg-gradient-to-b from-sky-200 to-sky-100"></div>

      {/* Ponte Metálica */}
      <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
        {/* Pilares */}
        <rect x="20" y="50" width="8" height="50" fill="#c2410c" />
        <rect x="72" y="50" width="8" height="50" fill="#c2410c" />
        
        {/* Base da ponte */}
        <rect x="0" y="46" width="100" height="4" fill="#ea580c" />
        
        {/* Treliça Superior */}
        <path d="M 10 46 L 24 20 L 76 20 L 90 46" fill="none" stroke="#ea580c" strokeWidth="3" strokeLinejoin="round" />
        
        {/* Diagonais da treliça */}
        <path d="M 24 20 L 24 46 M 24 20 L 37 46 M 37 20 L 37 46 M 37 20 L 24 46 M 37 20 L 50 46 M 50 20 L 50 46 M 50 20 L 37 46 M 50 20 L 63 46 M 63 20 L 63 46 M 63 20 L 50 46 M 63 20 L 76 46 M 76 20 L 76 46 M 76 20 L 63 46" fill="none" stroke="#f97316" strokeWidth="2" />
        
        {/* Barra superior */}
        <rect x="22" y="18" width="56" height="4" fill="#ea580c" />
      </svg>

      {/* Água */}
      <div 
        className="absolute left-0 right-0 bottom-0 w-full bg-blue-500/90 backdrop-blur-sm"
        style={{
          height: isAnimating ? '40%' : '35%',
          animation: isAnimating ? 'water-rise 3s ease-in-out infinite alternate' : 'none',
          boxShadow: '0 -2px 10px rgba(59, 130, 246, 0.5)'
        }}
      >
        {/* Ondas */}
        <svg className="absolute -top-4 w-[200%] h-4 text-blue-500/90" style={{ animation: isAnimating ? 'wave-move 4s linear infinite' : 'none' }} viewBox="0 0 100 20" preserveAspectRatio="none">
          <path d="M 0 20 L 0 10 Q 12.5 20 25 10 T 50 10 T 75 10 T 100 10 L 100 20 Z" fill="currentColor" />
        </svg>
      </div>

      <style jsx>{`
        @keyframes water-rise {
          0% { height: 25%; }
          100% { height: 60%; }
        }
        @keyframes wave-move {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
      `}</style>
    </div>
  );
}
